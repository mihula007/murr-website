import { sql } from 'kysely'
import type { PushCategory } from '../contracts/push.ts'
import type { Db, Executor } from '../db/client.ts'
import type { Database } from '../db/database.types.ts'

const RECIPIENT_BATCH = 50
const INTERNAL_ROLES = ['member', 'officer', 'master', 'admin'] as const
type OutboxInsert = Database['app']['Tables']['push_outbox']['Insert']
type SubscriptionInsert =
  Database['app']['Tables']['push_subscriptions']['Insert']

export type ClaimedDelivery = {
  deliveryId: string
  attempts: number
  category: PushCategory
  endpoint: string
  p256dh: string
  auth: string
  targetKind: string
  targetId: string
}

export const pushRepository = {
  preferences(db: Executor, userId: string) {
    return db
      .selectFrom('app.push_preferences')
      .select(['news', 'events', 'votes', 'personal'])
      .where('user_id', '=', userId)
      .executeTakeFirst()
  },

  devices(db: Executor, userId: string) {
    return db
      .selectFrom('app.push_subscriptions')
      .select(['id', 'created_at', 'endpoint'])
      .where('user_id', '=', userId)
      .orderBy('created_at', 'desc')
      .orderBy('id')
      .execute()
  },

  async setPreferences(
    db: Executor,
    userId: string,
    preferences: {
      news: boolean
      events: boolean
      votes: boolean
      personal: boolean
    },
  ) {
    await db
      .updateTable('app.push_preferences')
      .set({ ...preferences, updated_at: new Date().toISOString() })
      .where('user_id', '=', userId)
      .execute()
  },

  async unsubscribe(db: Executor, userId: string, subscriptionId: string) {
    const deleted = await db
      .deleteFrom('app.push_subscriptions')
      .where('id', '=', subscriptionId)
      .where('user_id', '=', userId)
      .returning('id')
      .executeTakeFirst()
    return Boolean(deleted)
  },

  async enqueueOnce(
    tx: Executor,
    event: {
      category: PushCategory
      sourceKind: string
      sourceId: string
      recipientId: string
      targetKind: string
      targetId: string
    },
  ) {
    let optedIn = tx
      .selectFrom('app.push_preferences as pref')
      .innerJoin('app.push_subscriptions as s', 's.user_id', 'pref.user_id')
      .select('s.id')
      .where('pref.user_id', '=', event.recipientId)
      .limit(1)
    switch (event.category) {
      case 'news':
        optedIn = optedIn.where('pref.news', '=', true)
        break
      case 'events':
        optedIn = optedIn.where('pref.events', '=', true)
        break
      case 'votes':
        optedIn = optedIn.where('pref.votes', '=', true)
        break
      case 'personal':
        optedIn = optedIn.where('pref.personal', '=', true)
        break
    }
    if (!(await optedIn.executeTakeFirst())) {
      return null
    }

    const row: OutboxInsert = {
      category: event.category,
      source_kind: event.sourceKind,
      source_id: event.sourceId,
      recipient_id: event.recipientId,
      target_kind: event.targetKind,
      target_id: event.targetId,
    }
    const inserted = await tx
      .insertInto('app.push_outbox')
      .values(row)
      .onConflict((conflict) =>
        conflict
          .columns(['category', 'source_kind', 'source_id', 'recipient_id'])
          .doNothing(),
      )
      .returning('id')
      .executeTakeFirst()
    if (!inserted) {
      return null
    }

    const subscriptions = await tx
      .selectFrom('app.push_subscriptions')
      .select('id')
      .where('user_id', '=', event.recipientId)
      .execute()
    await tx
      .insertInto('app.push_deliveries')
      .values(
        subscriptions.map(({ id }) => ({
          outbox_id: inserted.id,
          subscription_id: id,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(['outbox_id', 'subscription_id']).doNothing(),
      )
      .execute()
    return inserted.id
  },

  async recipientPage(
    db: Executor,
    afterId: string | null,
    category?: PushCategory,
  ) {
    let query = db
      .selectFrom('app.profiles as p')
      .leftJoin('app.push_preferences as pref', 'pref.user_id', 'p.id')
      .select(['p.id', 'p.access_role'])
      .where('p.access_role', 'in', INTERNAL_ROLES)
      .orderBy('p.id')
      .limit(RECIPIENT_BATCH)
    if (afterId) {
      query = query.where('p.id', '>', afterId)
    }
    if (category) {
      switch (category) {
        case 'news':
          query = query.where('pref.news', '=', true)
          break
        case 'events':
          query = query.where('pref.events', '=', true)
          break
        case 'votes':
          query = query.where('pref.votes', '=', true)
          break
        case 'personal':
          query = query.where('pref.personal', '=', true)
          break
      }
      query = query.where(({ exists, selectFrom }) =>
        exists(
          selectFrom('app.push_subscriptions as s')
            .select('s.id')
            .whereRef('s.user_id', '=', 'p.id'),
        ),
      )
    }
    return query.execute()
  },

  async enqueueBroadcast(
    tx: Executor,
    event: {
      category: Exclude<PushCategory, 'personal'>
      sourceKind: string
      sourceId: string
      targetKind: string
      targetId: string
    },
  ) {
    let afterId: string | null = null
    let insertedCount = 0
    while (true) {
      const recipients = await this.recipientPage(tx, afterId, event.category)
      if (recipients.length === 0) {
        break
      }
      afterId = recipients.at(-1)!.id
      const outboxRows = await tx
        .insertInto('app.push_outbox')
        .values(
          recipients.map(({ id: recipient_id }) => ({
            category: event.category,
            source_kind: event.sourceKind,
            source_id: event.sourceId,
            recipient_id,
            target_kind: event.targetKind,
            target_id: event.targetId,
          })),
        )
        .onConflict((conflict) =>
          conflict
            .columns(['category', 'source_kind', 'source_id', 'recipient_id'])
            .doNothing(),
        )
        .returning(['id', 'recipient_id'])
        .execute()
      if (outboxRows.length > 0) {
        const pairs = await tx
          .selectFrom('app.push_subscriptions as s')
          .innerJoin('app.push_outbox as o', 'o.recipient_id', 's.user_id')
          .select(['o.id as outbox_id', 's.id as subscription_id'])
          .where(
            'o.id',
            'in',
            outboxRows.map((row) => row.id),
          )
          .whereRef('s.user_id', '=', 'o.recipient_id')
          .execute()
        await tx
          .insertInto('app.push_deliveries')
          .values(pairs)
          .onConflict((conflict) =>
            conflict.columns(['outbox_id', 'subscription_id']).doNothing(),
          )
          .execute()
        insertedCount += outboxRows.length
      }
      if (recipients.length < RECIPIENT_BATCH) {
        break
      }
    }
    return insertedCount
  },

  async claimDue(
    tx: Executor,
    now: string,
    limit: number,
  ): Promise<ClaimedDelivery[]> {
    const query = tx
      .selectFrom('app.push_deliveries as d')
      .innerJoin('app.push_outbox as o', 'o.id', 'd.outbox_id')
      .innerJoin('app.push_subscriptions as s', 's.id', 'd.subscription_id')
      .innerJoin('app.profiles as p', 'p.id', 'o.recipient_id')
      .innerJoin(
        'app.push_preferences as pref',
        'pref.user_id',
        'o.recipient_id',
      )
      .select([
        'd.id as deliveryId',
        'd.attempts',
        'o.category',
        's.endpoint',
        's.p256dh',
        's.auth',
        'o.target_kind as targetKind',
        'o.target_id as targetId',
      ])
      .where('d.sent_at', 'is', null)
      .where('d.expired_at', 'is', null)
      .where('d.failed_at', 'is', null)
      .where('d.attempts', '<', 8)
      .where('d.next_attempt_at', '<=', now)
      .where((eb) =>
        eb.or([eb('d.claim_until', 'is', null), eb('d.claim_until', '<', now)]),
      )
      .where('p.access_role', 'in', [...INTERNAL_ROLES, 'applicant'])
      .whereRef('s.user_id', '=', 'o.recipient_id')
      .where((eb) =>
        eb.or([
          eb.and([eb('o.category', '=', 'news'), eb('pref.news', '=', true)]),
          eb.and([
            eb('o.category', '=', 'events'),
            eb('pref.events', '=', true),
          ]),
          eb.and([eb('o.category', '=', 'votes'), eb('pref.votes', '=', true)]),
          eb.and([
            eb('o.category', '=', 'personal'),
            eb('pref.personal', '=', true),
          ]),
        ]),
      )
      .orderBy('d.next_attempt_at')
      .orderBy('d.id')
      .limit(Math.max(1, Math.min(limit, RECIPIENT_BATCH)))
      .forUpdate('d')
      .skipLocked()
    const rows = (await query.execute()) as ClaimedDelivery[]
    if (!rows.length) {
      return rows
    }
    const claimUntil = new Date(Date.now() + 5 * 60_000).toISOString()
    await tx
      .updateTable('app.push_deliveries')
      .set({ claim_until: claimUntil, attempts: sql`attempts + 1` })
      .where(
        'id',
        'in',
        rows.map((row) => row.deliveryId),
      )
      .execute()
    return rows.map((row) => ({ ...row, attempts: row.attempts + 1 }))
  },

  async isDeliveryEligible(db: Executor, deliveryId: string) {
    return Boolean(
      await db
        .selectFrom('app.push_deliveries as d')
        .innerJoin('app.push_outbox as o', 'o.id', 'd.outbox_id')
        .innerJoin('app.push_subscriptions as s', 's.id', 'd.subscription_id')
        .innerJoin('app.profiles as p', 'p.id', 'o.recipient_id')
        .innerJoin(
          'app.push_preferences as pref',
          'pref.user_id',
          'o.recipient_id',
        )
        .select('d.id')
        .where('d.id', '=', deliveryId)
        .where('p.access_role', 'in', [...INTERNAL_ROLES, 'applicant'])
        .whereRef('s.user_id', '=', 'o.recipient_id')
        .where((eb) =>
          eb.or([
            eb.and([eb('o.category', '=', 'news'), eb('pref.news', '=', true)]),
            eb.and([
              eb('o.category', '=', 'events'),
              eb('pref.events', '=', true),
            ]),
            eb.and([
              eb('o.category', '=', 'votes'),
              eb('pref.votes', '=', true),
            ]),
            eb.and([
              eb('o.category', '=', 'personal'),
              eb('pref.personal', '=', true),
            ]),
          ]),
        )
        .executeTakeFirst(),
    )
  },

  async finish(
    db: Db,
    row: ClaimedDelivery,
    status: 'sent' | 'expired' | 'retry' | 'cancelled',
    now = new Date(),
  ) {
    if (status === 'expired') {
      await db
        .deleteFrom('app.push_subscriptions')
        .where('endpoint', '=', row.endpoint)
        .execute()
      return
    }
    if (status === 'sent') {
      await db
        .updateTable('app.push_deliveries')
        .set({ sent_at: now.toISOString(), claim_until: null })
        .where('id', '=', row.deliveryId)
        .execute()
      return
    }
    if (status === 'cancelled') {
      await db
        .updateTable('app.push_deliveries')
        .set({ failed_at: now.toISOString(), claim_until: null })
        .where('id', '=', row.deliveryId)
        .execute()
      return
    }
    if (row.attempts >= 8) {
      await db
        .updateTable('app.push_deliveries')
        .set({ failed_at: now.toISOString(), claim_until: null })
        .where('id', '=', row.deliveryId)
        .execute()
      return
    }
    const backoffMs = Math.min(15 * 60_000, 30_000 * 2 ** (row.attempts - 1))
    await db
      .updateTable('app.push_deliveries')
      .set({
        claim_until: null,
        next_attempt_at: new Date(now.getTime() + backoffMs).toISOString(),
      })
      .where('id', '=', row.deliveryId)
      .execute()
  },

  async upsertSubscription(
    db: Executor,
    userId: string,
    subscription: { endpoint: string; p256dh: string; auth: string },
  ) {
    const previous = await db
      .selectFrom('app.push_subscriptions')
      .select(['id', 'user_id'])
      .where('endpoint', '=', subscription.endpoint)
      .executeTakeFirst()
    if (previous && previous.user_id !== userId) {
      await db
        .deleteFrom('app.push_deliveries')
        .where('subscription_id', '=', previous.id)
        .execute()
    }
    const row: SubscriptionInsert = {
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.p256dh,
      auth: subscription.auth,
    }
    return db
      .insertInto('app.push_subscriptions')
      .values(row)
      .onConflict((conflict) =>
        conflict.column('endpoint').doUpdateSet({
          user_id: userId,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
          updated_at: new Date().toISOString(),
        }),
      )
      .returning(['id', 'created_at'])
      .executeTakeFirstOrThrow()
  },
}
