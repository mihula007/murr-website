import type { Actor } from '../auth/actor.ts'
import { requireRole } from '../auth/actor.ts'
import {
  KH_QUEUE_IDS,
  KH_QUEUE_LABELS,
  KH_REWARD_HISTORY_PAGE_SIZE,
  khQueueActionSchema,
  khQueueEntryActionSchema,
  khQueueEntryIdSchema,
  khQueueLimitSchema,
  khQueueRepeatSchema,
  khQueuesRequestSchema,
  khRewardHistoryRequestSchema,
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

export async function listKhQueues(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<KhQueuesResponse> {
  requireRole(actor, READ_ROLES)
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
          })),
          nextCursor: page.nextCursor,
        },
      ] as const
    }),
  )
  return { queues: Object.fromEntries(pages) } as KhQueuesResponse
}

export async function getKhQueueSettings(deps: AppDeps, actor: Actor) {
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
  return { ...settings, activeQueueCount }
}

export async function setKhQueueLimit(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = await requireOfficerPermission(deps, actor, 'kh.configure_limit')
  const input = parseBody(khQueueLimitSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const current = await khQueueRepository.lockSettings(tx, 'update')
    const limitedQueueKeys = input.limitedQueueKeys ?? current.limitedQueueKeys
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
    return { maxActiveQueues, limitedQueueKeys, activeQueueCount }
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
