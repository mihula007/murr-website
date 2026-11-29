import {
  EVENT_ANSWER_LABELS,
  EVENT_ANSWERS,
  type EventAnswer,
} from '../contracts/events.ts'
import {
  announcementHtml,
  announcementPlain,
  CHANGE_LABEL,
  eventHtml,
  type AnnouncementText,
} from '../messenger/announcement.ts'
import { answerData, changeData } from '../messenger/callback-data.ts'
import {
  renderVoteMessage,
  type VoteMessageOption,
} from '../messenger/vote-message.ts'
import {
  broadcastSiteUrl,
  type BroadcastSiteSource,
} from '../messenger/broadcast-buttons.ts'
import type { InlineKeyboard } from './gateway.ts'

export {
  announcementHtml,
  escapeHtml,
  type AnnouncementText,
} from '../messenger/announcement.ts'

/**
 * Сообщение анонса события для участника (TGM-18, TGM-19): без ответа — три
 * кнопки; с ответом — строка «Ваш ответ» и «Изменить решение».
 * `choosing` — участник нажал «Изменить решение»: ответ остаётся в тексте,
 * снова видны три кнопки (Q-76).
 */
export function eventMessage(
  announcement: AnnouncementText,
  eventId: string,
  answer: EventAnswer | null,
  choosing = false,
  siteUrl: string | null = null,
): { html: string; keyboard: InlineKeyboard } {
  const source: BroadcastSiteSource = { kind: 'event', id: eventId }
  const keyboard =
    answer && !choosing ? changeKeyboard(eventId) : answerKeyboard(eventId)
  return {
    html: eventHtml(announcement, answer),
    keyboard: withSiteLink(keyboard, siteUrl, source),
  }
}

/** Прежнее или закрытое сообщение — только текст анонса, без кнопок (Q-78). */
export function plainEventMessage(announcement: AnnouncementText) {
  return announcementHtml(announcement)
}

export function answerKeyboard(eventId: string): InlineKeyboard {
  return {
    inline_keyboard: [
      EVENT_ANSWERS.map((answer) => ({
        text: EVENT_ANSWER_LABELS[answer],
        callback_data: answerData(eventId, answer),
      })),
    ],
  }
}

export function changeKeyboard(eventId: string): InlineKeyboard {
  return {
    inline_keyboard: [
      [{ text: CHANGE_LABEL, callback_data: changeData(eventId) }],
    ],
  }
}

/** Сообщение голосования: варианты сеткой по два, чтобы не терять читаемость. */
export function voteMessage(
  announcement: AnnouncementText,
  options: readonly VoteMessageOption[],
  selectedOptionId: string | null,
  choosing = false,
  siteUrl: string | null = null,
  voteId: string | null = null,
) {
  const message = renderVoteMessage(
    announcement,
    options,
    selectedOptionId,
    choosing,
    32,
  )
  const buttons = message.actions.map(({ label, data }) => ({
    text: label,
    callback_data: data,
  }))
  const rows: InlineKeyboard['inline_keyboard'] = []
  for (let index = 0; index < buttons.length; index += 2) {
    rows.push(buttons.slice(index, index + 2))
  }
  return {
    html: `${announcementHtml(announcement)}${message.text.slice(announcementPlain(announcement).length)}`,
    keyboard: withSiteLink(
      { inline_keyboard: rows },
      siteUrl,
      voteId ? { kind: 'vote', id: voteId } : null,
    ),
  }
}

function withSiteLink(
  keyboard: InlineKeyboard,
  siteUrl: string | null,
  source: BroadcastSiteSource,
): InlineKeyboard {
  const url = siteUrl ? broadcastSiteUrl(siteUrl, source) : null
  return url
    ? {
        inline_keyboard: [
          ...keyboard.inline_keyboard,
          [{ text: 'Перейти на сайт', url }],
        ],
      }
    : keyboard
}
