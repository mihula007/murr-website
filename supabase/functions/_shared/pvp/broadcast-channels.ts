import type { AppDeps } from '../app.ts'
import type { SendableChannel } from '../contracts/broadcasts.ts'
import { arenaCallbackData } from '../contracts/pvp-broadcast.ts'
import {
  announcementHtml,
  announcementPlain,
} from '../messenger/announcement.ts'
import { telegramRepository } from '../telegram/repository.ts'
import { maxRepository } from '../max/repository.ts'
import { vkRepository } from '../vk/repository.ts'
import type { InlineKeyboard } from '../telegram/gateway.ts'
import type { MaxKeyboard } from '../max/gateway.ts'
import type { VkKeyboard } from '../vk/gateway.ts'
import type { ArenaMessage } from './broadcasts/repository.ts'

export type ArenaRecipient = {
  userId: string
  chatId: number
  recipientId: number
}
export type ArenaRendered = {
  html: string
  text: string
  telegram: InlineKeyboard
  max: MaxKeyboard
  vk: VkKeyboard
}

export function arenaMessage(
  row: ArenaMessage,
  registered: boolean,
  open: boolean,
  siteUrl: string | null,
  format: string,
): ArenaRendered {
  const announcement = {
    subject: row.subject,
    body:
      row.body +
      (row.decided || registered
        ? `\n\n${registered ? 'Вы зарегистрированы на турнир.' : 'Ваша регистрация отменена.'}`
        : ''),
  }
  const label =
    row.decided && !row.choosing
      ? 'Изменить решение'
      : registered
        ? 'Отменить регистрацию'
        : 'Зарегистрироваться на турнир'
  const decision = row.decided && !row.choosing ? 'c' : registered ? 'x' : 'r'
  const data = arenaCallbackData(row.id, row.revision, decision)
  const telegram: InlineKeyboard = {
    inline_keyboard: open ? [[{ text: label, callback_data: data }]] : [],
  }
  const max: MaxKeyboard = open
    ? [[{ type: 'callback', text: label, payload: data }]]
    : []
  const vk: VkKeyboard = open
    ? [
        [
          {
            action: {
              type: 'callback',
              label,
              payload: JSON.stringify({ data }),
            },
          },
        ],
      ]
    : []
  if (siteUrl) {
    const url = new URL(siteUrl)
    url.hash = `/arena/${format}?tournament=${row.tournament_id}`
    telegram.inline_keyboard.push([
      { text: 'Перейти на сайт', url: url.toString() },
    ])
    max.push([{ type: 'link', text: 'Перейти на сайт', url: url.toString() }])
    vk.push([
      {
        action: {
          type: 'open_link',
          label: 'Перейти на сайт',
          link: url.toString(),
        },
      },
    ])
  }
  return {
    html: announcementHtml(announcement),
    text: announcementPlain(announcement),
    telegram,
    max,
    vk,
  }
}

export function arenaChannel(deps: AppDeps, channel: SendableChannel) {
  const integration = deps[channel]
  if (!integration) {
    return null
  }
  const repository =
    channel === 'telegram'
      ? telegramRepository
      : channel === 'max'
        ? maxRepository
        : vkRepository
  return {
    siteUrl: integration.siteUrl,
    async recipients(): Promise<ArenaRecipient[]> {
      if (channel === 'max') {
        return (await maxRepository.recipients(deps.db, null)).map((row) => ({
          ...row,
          recipientId: row.maxUserId,
        }))
      }
      return (await repository.recipients(deps.db, null)).map((row) => ({
        ...row,
        recipientId: row.chatId,
      }))
    },
    async owns(
      db: Parameters<typeof telegramRepository.linkByUser>[0],
      row: ArenaMessage,
    ) {
      const link = await repository.linkByUser(db, row.user_id)
      return Boolean(
        link &&
        link.chatId === Number(row.chat_id) &&
        !link.blockedAt &&
        (channel !== 'max' ||
          ('maxUserId' in link && link.maxUserId === Number(row.recipient_id))),
      )
    },
    markBlocked: (userId: string) =>
      repository.markBlocked(deps.db, userId, deps.now().toISOString()),
    async image(url: string | null) {
      if (!url) {
        return null
      }
      if (channel === 'max') {
        return deps.max!.gateway.uploadImage(url)
      }
      if (channel === 'vk') {
        return deps.vk!.gateway.uploadPhoto(url)
      }
      return url
    },
    async send(
      recipient: ArenaRecipient,
      message: ArenaRendered,
      media: string | null,
    ): Promise<
      | { status: 'ok'; messageId: string; media: string | null }
      | { status: 'blocked' | 'failed' }
    > {
      if (channel === 'telegram') {
        const result = await deps.telegram!.gateway.sendHtml(
          recipient.chatId,
          message.html,
          message.telegram,
          media ?? undefined,
        )
        return result.status === 'ok'
          ? {
              status: 'ok',
              messageId: String(result.messageId),
              media: result.photoId ?? media,
            }
          : result
      }
      const result =
        channel === 'max'
          ? await deps.max!.gateway.sendHtml(
              recipient.recipientId,
              message.html,
              message.max,
              media ?? undefined,
            )
          : await deps.vk!.gateway.send(
              recipient.chatId,
              message.text,
              message.vk,
              media ?? undefined,
            )
      return result.status === 'ok'
        ? { status: 'ok', messageId: String(result.messageId), media }
        : result
    },
    async edit(row: ArenaMessage, message: ArenaRendered, remove = false) {
      if (channel === 'telegram') {
        return deps.telegram!.gateway.editHtml(
          Number(row.chat_id),
          Number(row.message_id),
          message.html,
          remove ? null : message.telegram,
          row.media !== null,
        )
      }
      if (channel === 'max') {
        return deps.max!.gateway.editHtml(
          row.message_id,
          message.html,
          remove ? null : message.max,
          row.media,
        )
      }
      return deps.vk!.gateway.edit(
        Number(row.chat_id),
        Number(row.message_id),
        message.text,
        remove ? null : message.vk,
        row.media,
      )
    },
  }
}
