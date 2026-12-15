import type { Actor } from '../auth/actor.ts'
import { requireRole } from '../auth/actor.ts'
import {
  KH_QUEUE_IDS,
  KH_QUEUE_LABELS,
  KH_REWARD_HISTORY_PAGE_SIZE,
  khQueueActionSchema,
  khEligibleMembersRequestSchema,
  khEligibleMembersResponseSchema,
  khHistoryColumnsRequestSchema,
  khHistoryColumnsResponseSchema,
  khQueueAddSchema,
  khQueueEntryActionSchema,
  khQueueEntryIdSchema,
  khQueueLimitSchema,
  khQueueMarksResponseSchema,
  khQueueRepeatSchema,
  khQueuesRequestSchema,
  khRewardHistoryRequestSchema,
  khSetMarkSchema,
  type KhHistoryColumnsResponse,
  type KhQueueEntry,
  type KhQueueId,
  type KhRewardHistoryResponse,
  type KhQueuesResponse,
} from '../contracts/kh.ts'
import { PAGE_SIZE } from '../contracts/paging.ts'
import type { AppDeps } from '../app.ts'
import { withTransaction } from '../db/client.ts'
import { ApiError } from '../http/errors.ts'
import { decodeCursor, splitPage } from '../http/cursor.ts'
import { parseBody } from '../http/validation.ts'
import { khQueueRepository } from './repository.ts'
import { requireOfficerPermission } from '../officer-permissions/service.ts'
import { z } from 'zod'

const cursorSchema = z.tuple([khQueueEntryIdSchema])
const READ_ROLES = ['member', 'officer', 'master', 'admin'] as const
const JOIN_ROLES = ['member', 'officer', 'admin'] as const
const historyCursor = z.tuple([z.string().min(1).max(64), khQueueEntryIdSchema])
const memberCursor = z.tuple([z.string().min(1).max(40), z.string().uuid()])
const ELIGIBLE_MEMBER_PAGE_SIZE = 24

export async function listKhQueues(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<KhQueuesResponse> {
  const viewer = requireRole(actor, READ_ROLES)
  const canSeeMarks =
    viewer.profile.access_role === 'master' ||
    viewer.profile.access_role === 'admin'
  const input = parseBody(khQueuesRequestSchema, body)
  const pages = await Promise.all(
    KH_QUEUE_IDS.map(async (queueKey) => {
      const cursor = input.cursors?.[queueKey]
      if (input.cursors !== undefined && !cursor) {
        return [queueKey, { items: [], nextCursor: null }] as const
      }
      const afterId = cursor ? decodeCursor(cursorSchema, cursor)[0] : null
      const rows = await khQueueRepository.listPage(
        deps.db,
        queueKey,
        afterId,
        PAGE_SIZE + 1,
        canSeeMarks,
      )
      const page = splitPage(rows, PAGE_SIZE, (row) => [String(row.id)])
      return [
        queueKey,
        {
          items: page.rows.map((row) => ({
            id: String(row.id),
            userId: row.user_id,
            gameNickname: row.game_nickname,
            autoRejoin: row.auto_rejoin,
            isMarked: canSeeMarks && row.is_marked,
            marks: canSeeMarks ? (row.marks as KhQueueEntry['marks']) : [],
          })),
          nextCursor: page.nextCursor,
        },
      ] as const
    }),
  )
  return { queues: Object.fromEntries(pages) } as KhQueuesResponse
}

export async function listKhEligibleMembers(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, ['master', 'admin'])
  const input = parseBody(khEligibleMembersRequestSchema, body ?? {})
  const after = input.cursor ? decodeCursor(memberCursor, input.cursor) : null
  const rows = await khQueueRepository.eligibleMembers(
    deps.db,
    input.search || undefined,
    after ? { gameNickname: after[0], id: after[1] } : null,
    ELIGIBLE_MEMBER_PAGE_SIZE + 1,
  )
  const page = splitPage(rows, ELIGIBLE_MEMBER_PAGE_SIZE, (row) => [
    row.game_nickname,
    row.id,
  ])
  return khEligibleMembersResponseSchema.parse({
    items: page.rows.map((row) => ({
      userId: row.id,
      gameNickname: row.game_nickname,
      role: row.access_role,
    })),
    nextCursor: page.nextCursor,
  })
}

export async function addKhQueueMember(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, ['master', 'admin'])
  const input = parseBody(khQueueAddSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const settings = await khQueueRepository.lockSettings(tx, 'share')
    const profile = await khQueueRepository.lockEligibleMember(tx, input.userId)
    if (!profile) {
      throw new ApiError('not_found')
    }
    if (!JOIN_ROLES.some((role) => role === profile.access_role)) {
      throw new ApiError('state_conflict')
    }
    if (
      await khQueueRepository.entryForUser(tx, input.queueKey, input.userId)
    ) {
      throw new ApiError('state_conflict')
    }
    const row = await khQueueRepository.join(
      tx,
      input.queueKey,
      input.userId,
      profile.game_nickname,
      settings.maxActiveQueues,
      settings.limitedQueueKeys,
    )
    if (!row) {
      throw new ApiError('state_conflict')
    }
    return { entryId: String(row.id) }
  })
}

export async function listKhQueueMarks(
  deps: AppDeps,
  actor: Actor,
  legacy = false,
) {
  requireRole(actor, ['master', 'admin'])
  const profiles = await khQueueRepository.markedProfiles(deps.db)
  const userIds = profiles.flatMap((profile) =>
    profile.user_id ? [profile.user_id] : [],
  )
  const [activeEntries, nicknameEntries] = await Promise.all([
    khQueueRepository.markedProfileQueueKeys(deps.db, userIds),
    khQueueRepository.markedNicknameEntries(deps.db),
  ])
  const queuesByUser = new Map<string, Set<KhQueueId>>()
  for (const entry of activeEntries) {
    if (!entry.user_id) {
      continue
    }
    const queues = queuesByUser.get(entry.user_id) ?? new Set<KhQueueId>()
    queues.add(entry.queue_key as KhQueueId)
    queuesByUser.set(entry.user_id, queues)
  }
  return khQueueMarksResponseSchema.parse({
    items: [
      ...profiles.flatMap((profile) => {
        if (!profile.user_id || (legacy && profile.queue_key === 'fu_si')) {
          return []
        }
        const activeQueues = queuesByUser.get(profile.user_id) ?? new Set()
        return [
          {
            kind: 'profile' as const,
            markId: String(profile.mark_id),
            userId: profile.user_id,
            gameNickname: profile.game_nickname,
            title: profile.title,
            scope:
              profile.queue_key === null
                ? ('all' as const)
                : ('queue' as const),
            queueKey: profile.queue_key as KhQueueId | null,
            activeQueueKeys: KH_QUEUE_IDS.filter(
              (queueKey) =>
                activeQueues.has(queueKey) && (!legacy || queueKey !== 'fu_si'),
            ),
          },
        ]
      }),
      ...nicknameEntries
        .filter((entry) => !legacy || entry.queue_key !== 'fu_si')
        .map((entry) => ({
          kind: 'entry' as const,
          markId: String(entry.mark_id),
          entryId: String(entry.entry_id),
          queueKey: entry.queue_key as KhQueueId,
          gameNickname: entry.game_nickname,
          title: entry.title,
        })),
    ],
  })
}

export async function setKhQueueMark(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, ['master', 'admin'])
  const input = parseBody(khSetMarkSchema, body)
  return withTransaction(deps.db, async (tx) => {
    if (input.target.kind === 'profile') {
      const { userId } = input.target
      if (input.marked) {
        const profile = await khQueueRepository.profileForMark(tx, userId)
        if (!profile) {
          throw new ApiError('state_conflict')
        }
        const queueKey = input.scope === 'queue' ? input.queueKey : null
        await khQueueRepository.replaceProfileMark(
          tx,
          userId,
          queueKey ?? null,
          input.title ?? 'Отметка',
        )
      } else {
        await khQueueRepository.profileForMark(tx, userId)
        if (input.markId) {
          await khQueueRepository.deleteMarkById(tx, input.markId)
        } else {
          await khQueueRepository.deleteProfileMarks(tx, userId)
        }
      }
      return { ok: true }
    }

    const { entryId } = input.target
    if (input.marked) {
      const entry = await khQueueRepository.queueEntryForMark(tx, entryId)
      if (!entry) {
        throw new ApiError('not_found')
      }
      if (entry.user_id !== null) {
        throw new ApiError('state_conflict')
      }
      await khQueueRepository.addEntryMark(
        tx,
        entryId,
        input.title ?? 'Отметка',
      )
    } else {
      await khQueueRepository.queueEntryForMark(tx, entryId)
      if (input.markId) {
        await khQueueRepository.deleteMarkById(tx, input.markId)
      } else {
        await khQueueRepository.deleteEntryMark(tx, entryId)
      }
    }
    return { ok: true }
  })
}

function compatibleSettings<
  T extends { maxActiveQueues: number; limitedQueueKeys: KhQueueId[] },
>(settings: T, legacy: boolean): T {
  if (!legacy) {
    return settings
  }
  const limitedQueueKeys = settings.limitedQueueKeys.filter(
    (key) => key !== 'fu_si',
  )
  return {
    ...settings,
    limitedQueueKeys,
    maxActiveQueues: Math.min(
      settings.maxActiveQueues,
      limitedQueueKeys.length,
    ),
  }
}

export async function getKhQueueSettings(
  deps: AppDeps,
  actor: Actor,
  legacy = false,
) {
  const user = requireRole(actor, READ_ROLES)
  const settings = await khQueueRepository.settings(deps.db)
  const activeQueueCount =
    user.profile.access_role === 'master'
      ? 0
      : await khQueueRepository.countEntries(
          deps.db,
          user.userId,
          settings.limitedQueueKeys,
        )
  return compatibleSettings({ ...settings, activeQueueCount }, legacy)
}

export async function setKhQueueLimit(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
  legacy = false,
) {
  const user = await requireOfficerPermission(deps, actor, 'kh.configure_limit')
  const input = parseBody(khQueueLimitSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const current = await khQueueRepository.lockSettings(tx, 'update')
    const limitedQueueKeys = input.limitedQueueKeys
      ? [
          ...input.limitedQueueKeys,
          ...(legacy &&
          current.limitedQueueKeys.includes('fu_si') &&
          !input.limitedQueueKeys.includes('fu_si')
            ? ['fu_si' as const]
            : []),
        ]
      : current.limitedQueueKeys
    const maxActiveQueues = Math.min(
      input.maxActiveQueues,
      limitedQueueKeys.length,
    )
    await khQueueRepository.setLimit(tx, maxActiveQueues, limitedQueueKeys)
    const activeQueueCount =
      user.profile.access_role === 'master'
        ? 0
        : await khQueueRepository.countEntries(
            tx,
            user.userId,
            limitedQueueKeys,
          )
    return compatibleSettings(
      { maxActiveQueues, limitedQueueKeys, activeQueueCount },
      legacy,
    )
  })
}

export async function joinKhQueue(deps: AppDeps, actor: Actor, body: unknown) {
  const member = requireRole(actor, JOIN_ROLES)
  const { queueKey } = parseBody(khQueueActionSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const settings = await khQueueRepository.lockSettings(tx, 'share')
    const row = await khQueueRepository.join(
      tx,
      queueKey,
      member.userId,
      member.profile.game_nickname,
      settings.maxActiveQueues,
      settings.limitedQueueKeys,
    )
    if (!row) {
      throw new ApiError('state_conflict')
    }
    return { entryId: String(row.id) }
  })
}

export async function leaveKhQueue(deps: AppDeps, actor: Actor, body: unknown) {
  const member = requireRole(actor, JOIN_ROLES)
  const { queueKey, entryId } = parseBody(khQueueEntryActionSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const settings = await khQueueRepository.lockSettings(tx, 'share')
    await khQueueRepository.lockUser(tx, member.userId)
    const row = await khQueueRepository.leave(
      tx,
      queueKey,
      entryId,
      member.userId,
      settings,
    )
    if (!row) {
      throw new ApiError('not_found')
    }
    return { ok: true }
  })
}

export async function setKhQueueRepeat(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const member = requireRole(actor, JOIN_ROLES)
  const input = parseBody(khQueueRepeatSchema, body)
  return withTransaction(deps.db, async (tx) => {
    await khQueueRepository.lockUser(tx, member.userId)
    const row = await khQueueRepository.setRepeat(
      tx,
      input.queueKey,
      input.entryId,
      member.userId,
      input.autoRejoin,
    )
    if (!row) {
      throw new ApiError('not_found')
    }
    return { autoRejoin: input.autoRejoin }
  })
}

export async function removeKhQueueEntry(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, ['master', 'admin'])
  const { queueKey, entryId } = parseBody(khQueueEntryActionSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const settings = await khQueueRepository.lockSettings(tx, 'share')
    const first = await khQueueRepository.entryById(tx, queueKey, entryId)
    if (!first) {
      throw new ApiError('not_found')
    }
    if (first.user_id) {
      await khQueueRepository.lockUser(tx, first.user_id)
    }
    const entry = await khQueueRepository.lockEntryById(tx, queueKey, entryId)
    if (!entry) {
      throw new ApiError('not_found')
    }
    const row = await khQueueRepository.remove(tx, entry, settings)
    if (!row) {
      throw new ApiError('not_found')
    }
    return { ok: true }
  })
}

export async function issueKhReward(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const issuer = requireRole(actor, ['master', 'admin'])
  const { queueKey, entryId } = parseBody(khQueueEntryActionSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const settings = await khQueueRepository.lockSettings(tx, 'share')
    const first = await khQueueRepository.entryById(tx, queueKey, entryId)
    if (!first) {
      throw new ApiError('not_found')
    }
    if (first.user_id) {
      await khQueueRepository.lockUser(tx, first.user_id)
    }
    const entry = await khQueueRepository.lockEntryById(tx, queueKey, entryId)
    if (!entry) {
      throw new ApiError('not_found')
    }
    await khQueueRepository.recordIssue(tx, entry, issuer.userId)
    const row = await khQueueRepository.issue(tx, entry, settings)
    if (!row) {
      throw new ApiError('not_found')
    }
    return { ok: true }
  })
}

/** История выдач КХ: новые сверху, московский период и курсор `(date, id)`. */
export async function khRewardHistory(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<KhRewardHistoryResponse> {
  requireRole(actor, ['admin', 'master'])
  const input = parseBody(khRewardHistoryRequestSchema, body ?? {})
  const after = input.cursor ? decodeCursor(historyCursor, input.cursor) : null
  const rows = await khQueueRepository.history(deps.db, {
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    after: after ? { issuedAt: after[0], id: after[1] } : null,
    limit: KH_REWARD_HISTORY_PAGE_SIZE + 1,
  })
  const page = splitPage(rows, KH_REWARD_HISTORY_PAGE_SIZE, (row) => [
    row.issued_at,
    String(row.id),
  ])
  return {
    items: page.rows.map((row) => {
      const queueKey = row.queue_key as (typeof KH_QUEUE_IDS)[number]
      return {
        id: String(row.id),
        queueKey,
        rewardName: KH_QUEUE_LABELS[queueKey],
        userId: row.user_id,
        gameNickname: row.game_nickname,
        issuedAt: new Date(row.issued_at).toISOString(),
      }
    }),
    nextCursor: page.nextCursor,
  }
}

/** История выдач по наградам с отдельным курсором для каждой колонки. */
export async function khRewardHistoryColumns(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<KhHistoryColumnsResponse> {
  requireRole(actor, ['admin', 'master'])
  const input = parseBody(khHistoryColumnsRequestSchema, body ?? {})
  const pages = await Promise.all(
    KH_QUEUE_IDS.map(async (queueKey) => {
      const cursor = input.cursors?.[queueKey]
      if (input.cursors !== undefined && !cursor) {
        return [queueKey, { items: [], nextCursor: null }] as const
      }
      const after = cursor ? decodeCursor(historyCursor, cursor) : null
      const rows = await khQueueRepository.history(deps.db, {
        queueKey,
        dateFrom: input.dateFrom,
        dateTo: input.dateTo,
        after: after ? { issuedAt: after[0], id: after[1] } : null,
        limit: KH_REWARD_HISTORY_PAGE_SIZE + 1,
      })
      const page = splitPage(rows, KH_REWARD_HISTORY_PAGE_SIZE, (row) => [
        row.issued_at,
        String(row.id),
      ])
      return [
        queueKey,
        {
          items: page.rows.map((row) => {
            const rewardQueueKey = row.queue_key as KhQueueId
            return {
              id: String(row.id),
              queueKey: rewardQueueKey,
              rewardName: KH_QUEUE_LABELS[rewardQueueKey],
              userId: row.user_id,
              gameNickname: row.game_nickname,
              issuedAt: new Date(row.issued_at).toISOString(),
            }
          }),
          nextCursor: page.nextCursor,
        },
      ] as const
    }),
  )
  return khHistoryColumnsResponseSchema.parse({
    queues: Object.fromEntries(pages),
  })
}
