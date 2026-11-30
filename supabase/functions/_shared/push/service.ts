import type { Db } from '../db/client.ts'
import { withTransaction } from '../db/client.ts'
import type { PushCategory } from '../contracts/push.ts'
import type { AppDeps } from '../app.ts'
import { runInBackground } from '../background.ts'
import { requireRole, type Actor } from '../auth/actor.ts'
import type { AccessRole } from '../contracts/account.ts'
import {
  pushPreferencesRequestSchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
  type PushPreferences,
  type PushStatusResponse,
} from '../contracts/push.ts'
import { ApiError } from '../http/errors.ts'
import { parseBody } from '../http/validation.ts'
import { sendWebPush, type PushAttempt, type VapidSettings } from './client.ts'
import { pushRepository } from './repository.ts'

const MAX_BATCH = 50
const SEND_CONCURRENCY = 10
const MAX_BACKGROUND_DELIVERIES = 1000

export type DispatchSummary = {
  sent: number
  expired: number
  retry: number
  skipped: number
}

const PUSH_USER_ROLES = [
  'applicant',
  'member',
  'officer',
  'master',
  'admin',
] as const satisfies readonly AccessRole[]

export async function getPushStatus(
  deps: AppDeps,
  actor: Actor,
): Promise<PushStatusResponse> {
  const user = requireRole(actor, PUSH_USER_ROLES)
  const [preferences, devices] = await Promise.all([
    pushRepository.preferences(deps.db, user.userId),
    pushRepository.devices(deps.db, user.userId),
  ])
  return {
    publicKey: deps.pushSettings?.publicKey ?? null,
    preferences: preferences ?? {
      news: false,
      events: false,
      votes: false,
      personal: false,
    },
    devices: await Promise.all(
      devices.map(async (device) => ({
        id: device.id,
        createdAt: device.created_at,
        endpointFingerprint: await endpointFingerprint(device.endpoint),
      })),
    ),
  }
}

export async function subscribePush(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = requireRole(actor, PUSH_USER_ROLES)
  if (!deps.pushSettings) {
    throw new ApiError('push_unavailable')
  }
  const input = parseBody(pushSubscriptionSchema, body)
  const saved = await withTransaction(deps.db, (tx) =>
    pushRepository.upsertSubscription(tx, user.userId, {
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
    }),
  )
  return { id: saved.id, createdAt: saved.created_at }
}

export async function savePushPreferences(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<PushPreferences> {
  const user = requireRole(actor, PUSH_USER_ROLES)
  const preferences = parseBody(pushPreferencesRequestSchema, body)
  await pushRepository.setPreferences(deps.db, user.userId, preferences)
  return preferences
}

export async function unsubscribePush(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = requireRole(actor, PUSH_USER_ROLES)
  const input = parseBody(pushUnsubscribeSchema, body)
  let id = 'id' in input ? input.id : null
  if (!id && 'endpointFingerprint' in input) {
    const devices = await pushRepository.devices(deps.db, user.userId)
    const device = await findDeviceByFingerprint(
      devices,
      input.endpointFingerprint,
    )
    id = device?.id ?? null
  }
  const removed = id
    ? await pushRepository.unsubscribe(deps.db, user.userId, id)
    : false
  return { removed }
}

export async function getPushPublicKey(deps: AppDeps, actor: Actor) {
  requireRole(actor, PUSH_USER_ROLES)
  return { publicKey: deps.pushSettings?.publicKey ?? null }
}

export async function fingerprintPushEndpoint(endpoint: string) {
  return endpointFingerprint(endpoint)
}

async function findDeviceByFingerprint(
  devices: Array<{ id: string; endpoint: string }>,
  fingerprint: string,
) {
  for (const device of devices) {
    if ((await endpointFingerprint(device.endpoint)) === fingerprint) {
      return device
    }
  }
  return null
}

async function endpointFingerprint(endpoint: string) {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)),
  )
  let binary = ''
  for (const byte of digest) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Adds one neutral outbox event per opted-in internal account, in pages of 50. */
export async function enqueueBroadcastPush(
  tx: Parameters<typeof pushRepository.enqueueBroadcast>[0],
  event: {
    category: Exclude<PushCategory, 'personal'>
    sourceKind: string
    sourceId: string
    targetKind: string
    targetId: string
  },
) {
  return pushRepository.enqueueBroadcast(tx, event)
}

/** Claims a bounded batch, then sends outside the transaction. */
export async function dispatchPushOutbox(
  db: Db,
  settings: VapidSettings,
  fetcher: typeof fetch = fetch,
  limit = MAX_BATCH,
): Promise<DispatchSummary> {
  const now = new Date().toISOString()
  const claimed = await withTransaction(db, (tx) =>
    pushRepository.claimDue(tx, now, Math.min(limit, MAX_BATCH)),
  )
  const summary: DispatchSummary = { sent: 0, expired: 0, retry: 0, skipped: 0 }
  for (let offset = 0; offset < claimed.length; offset += SEND_CONCURRENCY) {
    const batch = claimed.slice(offset, offset + SEND_CONCURRENCY)
    await Promise.all(
      batch.map(async (row) => {
        if (!(await pushRepository.isDeliveryEligible(db, row.deliveryId))) {
          await pushRepository.finish(db, row, 'cancelled')
          summary.skipped += 1
          return
        }
        const result: PushAttempt = await sendWebPush(
          row,
          {
            title: 'Murr',
            body: 'У вас новое уведомление в Murr клане.',
            target: { kind: row.targetKind, id: row.targetId },
          },
          settings,
          fetcher,
        )
        await pushRepository.finish(db, row, result)
        summary[result] += 1
      }),
    )
  }
  return summary
}

/** Drains ready rows in bounded batches after the creating transaction commits. */
export async function dispatchPushQueueAfterCommit(
  deps: Pick<AppDeps, 'db' | 'pushSettings' | 'background'>,
) {
  if (!deps.pushSettings) {
    return
  }
  await runInBackground(deps, async () => {
    try {
      let processed = 0
      while (processed < MAX_BACKGROUND_DELIVERIES) {
        const batch = await dispatchPushOutbox(
          deps.db,
          deps.pushSettings!,
          fetch,
          MAX_BATCH,
        )
        const count = batch.sent + batch.expired + batch.retry + batch.skipped
        if (count === 0) {
          break
        }
        processed += count
        if (count < MAX_BATCH) {
          break
        }
      }
    } catch {
      // The business transaction already committed; leave durable rows for retry.
      console.error('Не удалось обработать очередь push-уведомлений')
    }
  })
}
