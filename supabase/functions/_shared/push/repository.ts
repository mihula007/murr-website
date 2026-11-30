import type { PushCategory } from '../contracts/push.ts'
import type { Executor } from '../db/client.ts'
import type { Database } from '../db/database.types.ts'

const RECIPIENT_BATCH = 50
type OutboxInsert = Database['app']['Tables']['push_outbox']['Insert']
type SubscriptionInsert =
  Database['app']['Tables']['push_subscriptions']['Insert']

export const pushRepository = {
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
    return inserted?.id ?? null
  },

  async recipientPage(db: Executor, afterId: string | null) {
    let query = db
      .selectFrom('app.profiles')
      .select(['id', 'access_role'])
      .where('access_role', 'in', ['member', 'officer', 'master', 'admin'])
      .orderBy('id')
      .limit(RECIPIENT_BATCH)
    if (afterId) {
      query = query.where('id', '>', afterId)
    }
    return query.execute()
  },

  upsertSubscription(
    db: Executor,
    userId: string,
    subscription: { endpoint: string; p256dh: string; auth: string },
  ) {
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
