import { sql } from 'kysely'
import type { Executor } from '../db/client.ts'
import type { KhQueueId } from '../contracts/kh.ts'
import { KH_QUEUE_IDS } from '../contracts/kh.ts'

const ENTRIES = 'app.kh_queue_entries' as const
const MARKS = 'app.kh_queue_marks' as const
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
type MemberKey = { gameNickname: string; id: string }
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
    withMarks = false,
  ) {
    const markState = withMarks
      ? sql<boolean>`exists (
          select 1 from app.kh_queue_marks m
          where (e.user_id is not null and m.user_id = e.user_id
            and (m.queue_key is null or m.queue_key = e.queue_key))
            or m.entry_id = e.id
        )`.as('is_marked')
      : sql<boolean>`false`.as('is_marked')
    const marks = withMarks
      ? sql<unknown[]>`coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'markId', m.id::text,
              'title', m.title,
              'scope', case when m.queue_key is null then 'all' else 'queue' end
            ) order by m.id asc
          )
          from app.kh_queue_marks m
          where (e.user_id is not null and m.user_id = e.user_id
            and (m.queue_key is null or m.queue_key = e.queue_key))
            or m.entry_id = e.id
        ), '[]'::jsonb)`.as('marks')
      : sql<unknown[]>`'[]'::jsonb`.as('marks')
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
      .select(markState)
      .select(marks)
      .where('e.queue_key', '=', queueKey)
    if (afterId) {
      query = query.where('e.id', '>', sql<number>`cast(${afterId} as bigint)`)
    }
    return query.orderBy('e.id', 'asc').limit(limit).execute()
  },

  async eligibleMembers(
    db: Executor,
    search: string | undefined,
    after: MemberKey | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.profiles')
      .select(['id', 'game_nickname', 'access_role'])
      .where('access_role', 'in', ['member', 'officer', 'admin'])
    if (search) {
      query = query.where('game_nickname', 'ilike', `%${search}%`)
    }
    if (after) {
      query = query.where((eb) =>
        eb.or([
          eb('game_nickname', '>', after.gameNickname),
          eb.and([
            eb('game_nickname', '=', after.gameNickname),
            eb('id', '>', after.id),
          ]),
        ]),
      )
    }
    return query
      .orderBy('game_nickname', 'asc')
      .orderBy('id', 'asc')
      .limit(limit)
      .execute()
  },

  async lockEligibleMember(db: Executor, userId: string) {
    return db
      .selectFrom('app.profiles')
      .select(['id', 'game_nickname', 'access_role'])
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirst()
  },

  async entryForUser(db: Executor, queueKey: KhQueueId, userId: string) {
    return db
      .selectFrom(ENTRIES)
      .select('id')
      .where('queue_key', '=', queueKey)
      .where('user_id', '=', userId)
      .executeTakeFirst()
  },

  async queueEntryForMark(db: Executor, entryId: string) {
    return db
      .selectFrom(ENTRIES)
      .select(['id', 'queue_key', 'user_id', 'game_nickname'])
      .where('id', '=', sql<number>`cast(${entryId} as bigint)`)
      .forUpdate()
      .executeTakeFirst()
  },

  async profileForMark(db: Executor, userId: string) {
    return db
      .selectFrom('app.profiles')
      .select(['id', 'game_nickname', 'access_role'])
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirst()
  },

  async replaceProfileMark(
    db: Executor,
    userId: string,
    queueKey: KhQueueId | null,
    title: string,
  ) {
    let deleteQuery = db.deleteFrom(MARKS).where('user_id', '=', userId)
    deleteQuery = queueKey
      ? deleteQuery.where('queue_key', '=', queueKey)
      : deleteQuery.where('queue_key', 'is', null)
    await deleteQuery.execute()
    return db
      .insertInto(MARKS)
      .values({ user_id: userId, queue_key: queueKey, title })
      .execute()
  },

  async deleteProfileMarks(db: Executor, userId: string) {
    return db.deleteFrom(MARKS).where('user_id', '=', userId).execute()
  },

  async addEntryMark(db: Executor, entryId: string, title: string) {
    const id = sql<number>`cast(${entryId} as bigint)`
    const existing = await db
      .selectFrom(MARKS)
      .select('id')
      .where('entry_id', '=', id)
      .executeTakeFirst()
    if (existing) {
      return db
        .updateTable(MARKS)
        .set({ title })
        .where('id', '=', existing.id)
        .execute()
    }
    return db.insertInto(MARKS).values({ entry_id: id, title }).execute()
  },

  async deleteEntryMark(db: Executor, entryId: string) {
    return db
      .deleteFrom(MARKS)
      .where('entry_id', '=', sql<number>`cast(${entryId} as bigint)`)
      .execute()
  },

  async deleteMarkById(db: Executor, markId: string) {
    return db
      .deleteFrom(MARKS)
      .where('id', '=', sql<number>`cast(${markId} as bigint)`)
      .execute()
  },

  async markedProfiles(db: Executor) {
    return db
      .selectFrom(`${MARKS} as m`)
      .innerJoin('app.profiles as p', 'p.id', 'm.user_id')
      .select([
        'm.id as mark_id',
        'm.title',
        'm.queue_key',
        'p.id as user_id',
        'p.game_nickname',
      ])
      .where('m.user_id', 'is not', null)
      .orderBy('m.id', 'asc')
      .execute()
  },

  async markedProfileQueueKeys(db: Executor, userIds: string[]) {
    if (userIds.length === 0) {
      return []
    }
    return db
      .selectFrom(ENTRIES)
      .select(['user_id', 'queue_key'])
      .where('user_id', 'in', userIds)
      .execute()
  },

  async markedNicknameEntries(db: Executor) {
    return db
      .selectFrom(`${MARKS} as m`)
      .innerJoin(`${ENTRIES} as e`, 'e.id', 'm.entry_id')
      .select([
        'm.id as mark_id',
        'm.title',
        'e.id as entry_id',
        'e.queue_key',
        'e.game_nickname',
      ])
      .where('m.entry_id', 'is not', null)
      .where('e.user_id', 'is', null)
      .orderBy('m.id', 'asc')
      .execute()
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
      queueKey?: KhQueueId
      dateFrom: string | null
      dateTo: string | null
      after: HistoryKey | null
      limit: number
    },
  ) {
    let query = db
      .selectFrom('app.kh_reward_history')
      .select(['id', 'queue_key', 'user_id', 'game_nickname', 'issued_at'])
    if (options.queueKey) {
      query = query.where('queue_key', '=', options.queueKey)
    }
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
