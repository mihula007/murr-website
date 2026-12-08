import type { AppDeps } from '../app.ts'
import type {
  Notification,
  NotificationKind,
} from '../notifications/service.ts'
import { notify } from '../notifications/service.ts'
import type { Executor } from '../db/client.ts'
import { runInBackground } from '../background.ts'
import { telegramRepository } from '../telegram/repository.ts'
import { maxRepository } from '../max/repository.ts'
import { vkRepository } from '../vk/repository.ts'

export type PvpNotificationInput = Omit<Notification, 'recipientId'> & {
  recipientIds: readonly string[]
}

export type PvpMessengerNotice = {
  recipientId: string
  title: string
  body: string
}

/** Сохраняет колокольчик и push-запись в транзакции Arena. */
export async function savePvpNotifications(
  tx: Executor,
  input: PvpNotificationInput,
): Promise<PvpMessengerNotice[]> {
  const notices: PvpMessengerNotice[] = []
  for (const recipientId of new Set(input.recipientIds)) {
    const notification: Notification = {
      recipientId,
      actorId: input.actorId,
      kind: input.kind as NotificationKind,
      title: input.title,
      source: input.source,
      ...(input.body === undefined ? {} : { body: input.body }),
      ...(input.target ? { target: input.target } : {}),
    }
    const id = await notify(tx, notification)
    if (id) {
      notices.push({ recipientId, title: input.title, body: input.body ?? '' })
    }
  }
  return notices
}

function safeText(notice: PvpMessengerNotice) {
  return [notice.title, notice.body].filter(Boolean).join('\n').slice(0, 1000)
}

function deliveryWarning(channel: string, status: string) {
  console.warn('Arena personal message delivery failed', { channel, status })
}

/** Отправляет уже зафиксированные уведомления по активным привязкам. */
export async function deliverPvpNotifications(
  deps: AppDeps,
  notices: readonly PvpMessengerNotice[],
) {
  if (notices.length === 0) {
    return
  }
  const messages = new Map(
    notices.map((notice) => [notice.recipientId, safeText(notice)]),
  )
  const userIds = [...messages.keys()]
  await runInBackground(deps, async () => {
    const channels = [
      deps.telegram
        ? async () => {
            try {
              const links = await telegramRepository.activeArenaLinks(
                deps.db,
                userIds,
              )
              for (const link of links) {
                try {
                  const result = await deps.telegram!.gateway.sendText(
                    link.chatId,
                    messages.get(link.userId)!,
                  )
                  if (result.status === 'blocked') {
                    await telegramRepository.markBlocked(
                      deps.db,
                      link.userId,
                      deps.now().toISOString(),
                    )
                  } else if (result.status === 'failed') {
                    deliveryWarning('telegram', 'failed')
                  }
                } catch {
                  deliveryWarning('telegram', 'error')
                }
              }
            } catch {
              deliveryWarning('telegram', 'lookup_error')
            }
          }
        : null,
      deps.max
        ? async () => {
            try {
              const links = await maxRepository.activeArenaLinks(
                deps.db,
                userIds,
              )
              for (const link of links) {
                try {
                  const result = await deps.max!.gateway.sendText(
                    link.maxUserId,
                    messages.get(link.userId)!,
                  )
                  if (result.status === 'blocked') {
                    await maxRepository.markBlocked(
                      deps.db,
                      link.userId,
                      deps.now().toISOString(),
                    )
                  } else if (result.status === 'failed') {
                    deliveryWarning('max', 'failed')
                  }
                } catch {
                  deliveryWarning('max', 'error')
                }
              }
            } catch {
              deliveryWarning('max', 'lookup_error')
            }
          }
        : null,
      deps.vk
        ? async () => {
            try {
              const links = await vkRepository.activeArenaLinks(
                deps.db,
                userIds,
              )
              for (const link of links) {
                try {
                  const result = await deps.vk!.gateway.send(
                    link.peerId,
                    messages.get(link.userId)!,
                  )
                  if (result.status === 'blocked') {
                    await vkRepository.markBlocked(
                      deps.db,
                      link.userId,
                      deps.now().toISOString(),
                    )
                  } else if (result.status === 'failed') {
                    deliveryWarning('vk', 'failed')
                  }
                } catch {
                  deliveryWarning('vk', 'error')
                }
              }
            } catch {
              deliveryWarning('vk', 'lookup_error')
            }
          }
        : null,
    ].filter((send): send is () => Promise<void> => send !== null)
    await Promise.all(channels.map((send) => send()))
  })
}
