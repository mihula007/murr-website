import { sql } from 'kysely'
import type { Executor } from '../db/client.ts'
import type { KhQueueId } from '../contracts/kh.ts'
import { KH_QUEUE_IDS } from '../contracts/kh.ts'

const ENTRIES = 'app.kh_queue_entries' as const
const SETTINGS = 'app.kh_queue_settings' as const
const WAITLIST = 'app.kh_queue_rejoin_waitlist' as const

type QueueEntryRow = {
  id: number
  queue_key: string
  user_id: string | null
  game_nickname: string
  auto_rejoin: boolean
}

type HistoryKey = { issuedAt: string; id: string }
type KhQueueSettings = {
  maxActiveQueues: number
  limitedQueueKeys: KhQueueId[]
}

async function lockSettings(db: Executor, mode: 'share' | 'update') {
  const query = db
    .selectFrom(SETTINGS)
    .select(['max_active_queues', 'limited_queue_keys'])
    .where('id', '=', true)
  const row = await (
    mode === 'share' ? query.forShare() : query.forUpdate()
  ).executeTakeFirstOrThrow()
  return {
    maxActiveQueues: Number(row.max_active_queues),
    limitedQueueKeys: row.limited_queue_keys as KhQueueId[],
  }
}

async function lockUser(db: Executor, userId: string) {
  await db
    .selectFrom('app.profiles')
    .select('id')
    .where('id', '=', userId)
    .forUpdate()
    .executeTakeFirstOrThrow()
}

async function countEntries(
  db: Executor,
  userId: string,
  limitedQueueKeys: readonly KhQueueId[] = KH_QUEUE_IDS,
) {
  if (limitedQueueKeys.length === 0) {
    return 0
  }
  const result = await db
    .selectFrom(ENTRIES)
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('user_id', '=', userId)
    .where('queue_key', 'in', [...limitedQueueKeys])
    .executeTakeFirstOrThrow()
  return Number(result.count)
}

async function refillWaitlist(
  db: Executor,
  userId: string,
  settings: KhQueueSettings,
) {
  let active = await countEntries(db, userId, settings.limitedQueueKeys)
  const waiting = await db
    .selectFrom(WAITLIST)
    .select(['id', 'queue_key', 'game_nickname'])
    .where('user_id', '=', userId)
    .orderBy('requested_at', 'asc')
    .orderBy('id', 'asc')
    .execute()
  for (const entry of waiting) {
    if (
      settings.limitedQueueKeys.includes(entry.queue_key as KhQueueId) &&
      active >= settings.maxActiveQueues
    ) {
      continue
    }
    await db
      .insertInto(ENTRIES)
      .values({
        queue_key: entry.queue_key,
        user_id: userId,
        game_nickname: entry.game_nickname,
        auto_rejoin: true,
      })
      .execute()
    await db.deleteFrom(WAITLIST).where('id', '=', entry.id).execute()
    if (settings.limitedQueueKeys.includes(entry.queue_key as KhQueueId)) {
      active += 1
    }
  }
}

export const khQueueRepository = {
  lockSettings,

  async settings(db: Executor) {
    const row = await db
      .selectFrom(SETTINGS)
      .select(['max_active_queues', 'limited_queue_keys'])
      .where('id', '=', true)
      .executeTakeFirstOrThrow()
    return {
      maxActiveQueues: Number(row.max_active_queues),
      limitedQueueKeys: row.limited_queue_keys as KhQueueId[],
    }
  },

  lockUser,

  countEntries,

  async listPage(
    db: Executor,
    queueKey: KhQueueId,
    afterId: string | null,
    limit: number,
  ) {
    let query = db
      .selectFrom(`${ENTRIES} as e`)
      .leftJoin('app.profiles as p', 'p.id', 'e.user_id')
      .select([
        'e.id',
        'e.queue_key',
        'e.user_id',
        sql<string>`coalesce(p.game_nickname, e.game_nickname)`.as(
          'game_nickname',
        ),
        'e.auto_rejoin',
      ])
      .where('e.queue_key', '=', queueKey)
    if (afterId) {
      query = query.where('e.id', '>', sql<number>`cast(${afterId} as bigint)`)
    }
    return query.orderBy('e.id', 'asc').limit(limit).execute()
  },

  async entryById(db: Executor, queueKey: KhQueueId, entryId: string) {
    return db
      .selectFrom(`${ENTRIES} as e`)
      .leftJoin('app.profiles as p', 'p.id', 'e.user_id')
      .select([
        'e.id',
        'e.queue_key',
        'e.user_id',
        sql<string>`coalesce(p.game_nickname, e.game_nickname)`.as(
          'game_nickname',
        ),
        'e.auto_rejoin',
      ])
      .where('e.queue_key', '=', queueKey)
      .where('e.id', '=', sql<number>`cast(${entryId} as bigint)`)
      .executeTakeFirst()
  },

  async lockEntryById(db: Executor, queueKey: KhQueueId, entryId: string) {
    return db
      .selectFrom(`${ENTRIES} as e`)
      .leftJoin('app.profiles as p', 'p.id', 'e.user_id')
      .select([
        'e.id',
        'e.queue_key',
        'e.user_id',
        sql<string>`coalesce(p.game_nickname, e.game_nickname)`.as(
          'game_nickname',
        ),
        'e.auto_rejoin',
      ])
      .where('e.queue_key', '=', queueKey)
      .where('e.id', '=', sql<number>`cast(${entryId} as bigint)`)
      .forUpdate('e')
      .executeTakeFirst()
  },

  async recordIssue(db: Executor, entry: QueueEntryRow, issuedBy: string) {
    return db
      .insertInto('app.kh_reward_history')
      .values({
        queue_key: entry.queue_key,
        user_id: entry.user_id,
        game_nickname: entry.game_nickname,
        issued_by: issuedBy,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
  },

  async history(
    db: Executor,
    options: {
      dateFrom: string | null
      dateTo: string | null
      after: HistoryKey | null
      limit: number
    },
  ) {
    let query = db
      .selectFrom('app.kh_reward_history')
      .select(['id', 'queue_key', 'user_id', 'game_nickname', 'issued_at'])
    if (options.dateFrom) {
      query = query.where(
        sql<boolean>`issued_at >= (${options.dateFrom}::date::timestamp at time zone 'Europe/Moscow')`,
      )
    }
    if (options.dateTo) {
      query = query.where(
        sql<boolean>`issued_at < ((${options.dateTo}::date + interval '1 day')::timestamp at time zone 'Europe/Moscow')`,
      )
    }
    if (options.after) {
      query = query.where((eb) =>
        eb.or([
          eb('issued_at', '<', options.after!.issuedAt),
          eb.and([
            eb('issued_at', '=', options.after!.issuedAt),
            eb('id', '<', sql<number>`cast(${options.after!.id} as bigint)`),
          ]),
        ]),
      )
    }
    return query
      .orderBy('issued_at', 'desc')
      .orderBy('id', 'desc')
      .limit(options.limit)
      .execute()
  },

  async join(
    db: Executor,
    queueKey: KhQueueId,
    userId: string,
    gameNickname: string,
    cap: number,
    limitedQueueKeys: readonly KhQueueId[],
  ) {
    await lockUser(db, userId)
    if (
      limitedQueueKeys.includes(queueKey) &&
      (await countEntries(db, userId, limitedQueueKeys)) >= cap
    ) {
      return null
    }
    const row = await db
      .insertInto(ENTRIES)
      .values({
        queue_key: queueKey,
        user_id: userId,
        game_nickname: gameNickname,
      })
      .returning('id')
      .executeTakeFirst()
    return row
  },

  async setLimit(
    db: Executor,
    maxActiveQueues: number,
    limitedQueueKeys: readonly KhQueueId[],
  ) {
    await db
      .updateTable(SETTINGS)
      .set({
        max_active_queues: maxActiveQueues,
        limited_queue_keys: [...limitedQueueKeys],
        updated_at: new Date().toISOString(),
      })
      .where('id', '=', true)
      .execute()

    const waiters = await db
      .selectFrom(WAITLIST)
      .select('user_id')
      .distinct()
      .execute()
    for (const waiter of waiters) {
      await lockUser(db, waiter.user_id)
      await refillWaitlist(db, waiter.user_id, {
        maxActiveQueues,
        limitedQueueKeys: [...limitedQueueKeys],
      })
    }
  },

  async setRepeat(
    db: Executor,
    queueKey: KhQueueId,
    entryId: string,
    userId: string,
    autoRejoin: boolean,
  ) {
    return db
      .updateTable(ENTRIES)
      .set({ auto_rejoin: autoRejoin })
      .where('queue_key', '=', queueKey)
      .where('id', '=', sql<number>`cast(${entryId} as bigint)`)
      .where('user_id', '=', userId)
      .returning('id')
      .executeTakeFirst()
  },

  async leave(
    db: Executor,
    queueKey: KhQueueId,
    entryId: string,
    userId: string,
    settings: KhQueueSettings,
  ) {
    const removed = await db
      .deleteFrom(ENTRIES)
      .where('queue_key', '=', queueKey)
      .where('id', '=', sql<number>`cast(${entryId} as bigint)`)
      .where('user_id', '=', userId)
      .returning('id')
      .executeTakeFirst()
    if (removed) {
      await refillWaitlist(db, userId, settings)
    }
    return removed
  },

  async remove(db: Executor, entry: QueueEntryRow, settings: KhQueueSettings) {
    const removed = await db
      .deleteFrom(ENTRIES)
      .where('queue_key', '=', entry.queue_key)
      .where('id', '=', entry.id)
      .returning('id')
      .executeTakeFirst()
    if (removed && entry.user_id) {
      await refillWaitlist(db, entry.user_id, settings)
    }
    return removed
  },

  async issue(db: Executor, entry: QueueEntryRow, settings: KhQueueSettings) {
    const removed = await db
      .deleteFrom(ENTRIES)
      .where('queue_key', '=', entry.queue_key)
      .where('id', '=', entry.id)
      .returning('id')
      .executeTakeFirst()
    if (!removed || !entry.user_id) {
      return removed
    }
    const user = await db
      .selectFrom('app.profiles')
      .select('game_nickname')
      .where('id', '=', entry.user_id)
      .executeTakeFirst()
    const nickname = user?.game_nickname ?? entry.game_nickname
    if (entry.auto_rejoin) {
      await db
        .insertInto(WAITLIST)
        .values({
          queue_key: entry.queue_key,
          user_id: entry.user_id,
          game_nickname: nickname,
        })
        .execute()
    }
    await refillWaitlist(db, entry.user_id, settings)
    return removed
  },

  async deleteForUser(db: Executor, userId: string) {
    await db.deleteFrom(WAITLIST).where('user_id', '=', userId).execute()
    await db.deleteFrom(ENTRIES).where('user_id', '=', userId).execute()
  },
}
