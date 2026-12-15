import type { AppDeps } from '../app.ts'
import { loadActor, requireRole, type Actor } from '../auth/actor.ts'
import { auditPerson, writeAudit } from '../audit/service.ts'
import { runInBackground } from '../background.ts'
import {
  SENDABLE_CHANNELS,
  type ChannelDelivery,
  type SendableChannel,
  type SendAnnouncementResponse,
} from '../contracts/broadcasts.ts'
import {
  pvpBroadcastPreviewSchema,
  pvpBroadcastSendSchema,
  type ArenaCallbackAction,
  type PvpBroadcastPreviewResponse,
} from '../contracts/pvp-broadcast.ts'
import { pvpTournamentRewardPlanSchema } from '../contracts/pvp.ts'
import { utcToMoscow } from '../contracts/moscow-time.ts'
import { withTransaction, type Executor } from '../db/client.ts'
import { parseBody } from '../http/validation.ts'
import { ApiError } from '../http/errors.ts'
import { INTERNAL_ROLES } from '../membership.ts'
import { serializeMessageUpdate } from '../messenger/message-queue.ts'
import { requireOfficerPermission } from '../officer-permissions/service.ts'
import { pvpRepository } from './repository.ts'
import {
  arenaBroadcastRepository,
  type ArenaMessage,
} from './broadcasts/repository.ts'
import {
  arenaChannel,
  arenaMessage,
  type ArenaRecipient,
} from './broadcast-channels.ts'
import { registerPvpPlayer, cancelPvpRegistration } from './service.ts'

type Tournament = NonNullable<
  Awaited<ReturnType<typeof pvpRepository.findTournament>>
>
const open = (deps: AppDeps, tournament: Tournament) =>
  tournament.state === 'registration' &&
  deps.now() < new Date(tournament.registration_closes_at) &&
  deps.now() < new Date(tournament.starts_at)
const date = (value: string) => value.split('-').reverse().join('.')

function announcement(tournament: Tournament) {
  const start = utcToMoscow(tournament.starts_at)
  const closes = utcToMoscow(tournament.registration_closes_at)
  const settings = tournament.settings as Record<string, unknown> | null
  const rewards = pvpTournamentRewardPlanSchema.safeParse(
    settings?.rewards ?? [],
  )
  const prizes =
    rewards.success && rewards.data.length
      ? rewards.data
          .map(
            (reward) =>
              `${reward.place} место: ${new Intl.NumberFormat('ru-RU').format(reward.quantity)}${reward.kind === 'currency' ? ' монет' : ''}${reward.description ? ` — ${reward.description.slice(0, 100)}` : ''}${reward.distribution === 'per_player' ? ' каждому игроку' : ' команде'}`,
          )
          .join('; ')
      : 'не указан'
  return {
    subject: tournament.title,
    body: `Начало: ${date(start.date)}, ${start.time} МСК\nРегистрация до: ${date(closes.date)}\nПризовой фонд: ${prizes}`,
  }
}

async function findOpen(deps: AppDeps, tournamentId: string) {
  const tournament = await pvpRepository.findTournament(deps.db, tournamentId)
  if (!tournament) {
    throw new ApiError('not_found')
  }
  if (!open(deps, tournament)) {
    throw new ApiError('state_conflict')
  }
  return tournament
}

async function recipients(
  deps: AppDeps,
  tournamentId: string,
  channels: readonly SendableChannel[],
) {
  const registered = new Set(
    (await arenaBroadcastRepository.registered(deps.db, tournamentId)).map(
      (row) => row.profile_id,
    ),
  )
  const result: Partial<Record<SendableChannel, ArenaRecipient[]>> = {}
  await Promise.all(
    channels.map(async (channel) => {
      const adapter = arenaChannel(deps, channel)
      result[channel] = adapter
        ? (await adapter.recipients()).filter(
            (row) => !registered.has(row.userId),
          )
        : []
    }),
  )
  return result
}

export async function previewPvpBroadcast(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<PvpBroadcastPreviewResponse> {
  await requireOfficerPermission(deps, actor, 'pvp.manage')
  const { tournamentId } = parseBody(pvpBroadcastPreviewSchema, body)
  await findOpen(deps, tournamentId)
  const users = await recipients(deps, tournamentId, SENDABLE_CHANNELS)
  return {
    channels: {
      telegram: {
        configured: Boolean(deps.telegram),
        count: users.telegram?.length ?? 0,
      },
      max: { configured: Boolean(deps.max), count: users.max?.length ?? 0 },
      vk: { configured: Boolean(deps.vk), count: users.vk?.length ?? 0 },
    },
  }
}

export async function sendPvpBroadcast(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<SendAnnouncementResponse> {
  const organizer = await requireOfficerPermission(deps, actor, 'pvp.manage')
  const input = parseBody(pvpBroadcastSendSchema, body)
  const tournament = await findOpen(deps, input.tournamentId)
  const users = await recipients(deps, tournament.id, input.channels)
  if (input.channels.some((channel) => !deps[channel])) {
    throw new ApiError('validation_failed', { channels: 'unavailable' })
  }
  if (!Object.values(users).some((rows) => rows.length)) {
    throw new ApiError('validation_failed', { recipients: 'empty' })
  }
  const channels: Partial<Record<SendableChannel, ChannelDelivery>> = {}
  await Promise.all(
    input.channels.map(async (channel) => {
      const adapter = arenaChannel(deps, channel)!
      const result = { recipients: 0, sent: 0, failed: 0 }
      channels[channel] = result
      const imageUrl = adapter.siteUrl
        ? new URL(
            'images/broadcasts/arena-registration.png',
            adapter.siteUrl.endsWith('/')
              ? adapter.siteUrl
              : `${adapter.siteUrl}/`,
          ).toString()
        : null
      let media: string | null = null
      try {
        media = await adapter.image(imageUrl)
      } catch {
        /* Текст доставляется при сбое изображения. */
      }
      const list = users[channel] ?? []
      const deliver = async (recipient: ArenaRecipient) => {
        // Повторная проверка перед отправкой исключает записавшихся после подтверждения.
        if (
          await pvpRepository.findRegistration(
            deps.db,
            tournament.id,
            recipient.userId,
          )
        ) {
          return
        }
        result.recipients++
        const row: ArenaMessage = {
          id: crypto.randomUUID(),
          tournament_id: tournament.id,
          user_id: recipient.userId,
          channel,
          chat_id: recipient.chatId,
          recipient_id: recipient.recipientId,
          message_id: '',
          media: null,
          revision: 0,
          decided: false,
          choosing: false,
          ...announcement(tournament),
        }
        const rendered = arenaMessage(
          row,
          false,
          true,
          adapter.siteUrl,
          tournament.format,
        )
        try {
          let sent = await adapter.send(recipient, rendered, media)
          if (sent.status === 'failed' && media) {
            sent = await adapter.send(recipient, rendered, null)
          }
          if (sent.status !== 'ok') {
            if (sent.status === 'blocked') {
              await adapter.markBlocked(recipient.userId)
            }
            result.failed++
            return
          }
          row.message_id = sent.messageId
          row.media = sent.media
          if (channel === 'telegram' && sent.media) {
            media = sent.media
          }
          try {
            const previous = await withTransaction(deps.db, async (tx) => {
              const current = await pvpRepository.lockTournament(
                tx,
                tournament.id,
              )
              if (!current) {
                throw new ApiError('not_found')
              }
              return arenaBroadcastRepository.replace(tx, row)
            })
            if (previous) {
              await adapter.edit(
                previous,
                arenaMessage(
                  previous,
                  false,
                  false,
                  adapter.siteUrl,
                  tournament.format,
                ),
                true,
              )
            }
          } catch {
            await adapter.edit(row, rendered, true)
            result.failed++
            return
          }
          result.sent++
          await syncPvpMessages(deps, recipient.userId, tournament.id)
        } catch {
          result.failed++
        }
      }
      // Первый Telegram-получатель сохраняет file_id картинки для остальных.
      if (list.length) {
        await deliver(list[0]!)
      }
      for (let i = 1; i < list.length; i += 20) {
        await Promise.all(list.slice(i, i + 20).map(deliver))
        if (i + 20 < list.length) {
          await new Promise((resolve) => setTimeout(resolve, 800))
        }
      }
    }),
  )
  const total = Object.values(channels).reduce(
    (sum, item) => ({
      recipients: sum.recipients + item.recipients,
      sent: sum.sent + item.sent,
      failed: sum.failed + item.failed,
    }),
    { recipients: 0, sent: 0, failed: 0 },
  )
  await withTransaction(deps.db, (tx) =>
    writeAudit(tx, {
      category: 'broadcast',
      action: 'broadcast_sent',
      summary: 'Отправка анонса турнира Arena',
      actor: auditPerson(organizer),
      target: { kind: 'pvp_tournament', id: tournament.id },
      details: {
        title: tournament.title,
        tournament_id: tournament.id,
        channels: input.channels,
        ...total,
        ...Object.fromEntries(
          Object.entries(channels).flatMap(([channel, result]) => [
            [`${channel}_sent`, result.sent],
            [`${channel}_failed`, result.failed],
          ]),
        ),
      },
    }),
  )
  return { ...total, channels }
}

export async function syncPvpMessages(
  deps: AppDeps,
  userId: string,
  tournamentId: string,
) {
  await Promise.all(
    SENDABLE_CHANNELS.map(async (channel) => {
      const adapter = arenaChannel(deps, channel)
      if (!adapter) {
        return
      }
      try {
        await serializeMessageUpdate(
          `arena:${channel}:${tournamentId}:${userId}`,
          async () => {
            for (let attempt = 0; attempt < 8; attempt++) {
              const row = await arenaBroadcastRepository.active(
                deps.db,
                tournamentId,
                userId,
                channel,
              )
              if (!row || !(await adapter.owns(deps.db, row))) {
                return
              }
              const tournament = await pvpRepository.findTournament(
                deps.db,
                tournamentId,
              )
              if (!tournament) {
                return
              }
              const registered = Boolean(
                await pvpRepository.findRegistration(
                  deps.db,
                  tournamentId,
                  userId,
                ),
              )
              const rendered = arenaMessage(
                row,
                registered,
                open(deps, tournament),
                adapter.siteUrl,
                tournament.format,
              )
              const result = await adapter.edit(row, rendered)
              if (result === 'blocked') {
                await adapter.markBlocked(userId)
              }
              if (result === 'failed' || result === 'gone') {
                console.error(`Сообщение Arena ${channel} не обновлено`)
              }
              const latest = await arenaBroadcastRepository.active(
                deps.db,
                tournamentId,
                userId,
                channel,
              )
              if (!latest || latest.id !== row.id) {
                await adapter.edit(row, rendered, true)
                return
              }
              if (latest.revision === row.revision) {
                return
              }
            }
          },
        )
      } catch {
        console.error(`Сообщение Arena ${channel} не обновлено`)
      }
    }),
  )
}

function refusal(error: unknown) {
  if (!(error instanceof ApiError)) {
    return 'Не удалось сохранить решение. Попробуйте ещё раз.'
  }
  if (error.fields?.registration === 'full') {
    return 'Все места на турнире уже заняты.'
  }
  if (error.fields?.button === 'stale') {
    return 'Кнопка устарела. Используйте последнее сообщение.'
  }
  if (error.code === 'not_found') {
    return 'Турнир или сообщение больше недоступны.'
  }
  if (error.code === 'state_conflict') {
    return 'Регистрация закрыта: турнир уже начался, отменён или набор завершён.'
  }
  if (error.code === 'registration_incomplete') {
    return 'Сначала заполните профиль персонажа на сайте.'
  }
  return 'Это действие доступно только участникам клана.'
}

/** Источник, текущая привязка, версия кнопки и права проверяются под замком турнира. */
export async function pressArenaButton(
  deps: AppDeps,
  channel: SendableChannel,
  userId: string,
  target: { chatId: number; messageId: string | number },
  action: ArenaCallbackAction,
): Promise<string> {
  const active = await arenaBroadcastRepository.byId(deps.db, action.messageId)
  if (
    !active ||
    active.user_id !== userId ||
    active.channel !== channel ||
    Number(active.chat_id) !== target.chatId ||
    active.message_id !== String(target.messageId)
  ) {
    return 'Кнопка устарела. Используйте последнее сообщение.'
  }
  const adapter = arenaChannel(deps, channel)
  const validate = async (tx: Executor) => {
    const latest = await arenaBroadcastRepository.byId(tx, active.id)
    requireRole(await loadActor(tx, userId), INTERNAL_ROLES)
    if (
      !adapter ||
      !latest ||
      latest.revision !== action.revision ||
      !(await adapter.owns(tx, latest))
    ) {
      throw new ApiError('state_conflict', { button: 'stale' })
    }
    if ((latest.decided && !latest.choosing) !== (action.decision === 'c')) {
      throw new ApiError('state_conflict', { button: 'stale' })
    }
    const registered = Boolean(
      await pvpRepository.findRegistration(tx, active.tournament_id, userId),
    )
    if (action.decision !== 'c' && (action.decision === 'x') !== registered) {
      throw new ApiError('state_conflict', { button: 'stale' })
    }
  }
  try {
    const actor = await loadActor(deps.db, userId)
    if (action.decision === 'c') {
      await withTransaction(deps.db, async (tx) => {
        const tournament = await pvpRepository.lockTournament(
          tx,
          active.tournament_id,
        )
        if (!tournament) {
          throw new ApiError('not_found')
        }
        if (!open(deps, tournament)) {
          throw new ApiError('state_conflict')
        }
        await validate(tx)
        await arenaBroadcastRepository.decisionChanged(
          tx,
          active.tournament_id,
          userId,
          true,
        )
      })
    } else if (action.decision === 'r') {
      await registerPvpPlayer(
        deps,
        actor,
        { tournamentId: active.tournament_id, consent: true },
        validate,
      )
    } else {
      await cancelPvpRegistration(
        deps,
        actor,
        { tournamentId: active.tournament_id },
        validate,
      )
    }
    await runInBackground(deps, () =>
      syncPvpMessages(deps, userId, active.tournament_id),
    )
    return action.decision === 'r'
      ? 'Вы зарегистрированы на турнир.'
      : action.decision === 'x'
        ? 'Ваша регистрация отменена.'
        : 'Выберите действие.'
  } catch (error) {
    await runInBackground(deps, () =>
      syncPvpMessages(deps, userId, active.tournament_id),
    )
    return refusal(error)
  }
}
