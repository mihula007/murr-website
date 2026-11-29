import {
  EVENT_ANSWER_LABELS,
  EVENT_ANSWERS,
  type EventAnswer,
} from '../contracts/events.ts'
import {
  CHANGE_LABEL,
  eventPlain,
  type AnnouncementText,
} from '../messenger/announcement.ts'
import { answerData, changeData } from '../messenger/callback-data.ts'
import {
  broadcastSiteUrl,
  type BroadcastSiteSource,
} from '../messenger/broadcast-buttons.ts'
import {
  renderVoteMessage,
  type VoteMessageOption,
} from '../messenger/vote-message.ts'
import type { VkButton, VkKeyboard } from './gateway.ts'

/**
 * Сообщение анонса события во ВКонтакте (VK-06, VK-07): простой текст,
 * три кнопки или строка ответа и «Изменить решение».
 */
export function vkEventMessage(
  announcement: AnnouncementText,
  eventId: string,
  answer: EventAnswer | null,
  choosing = false,
  siteUrl: string | null = null,
): { text: string; keyboard: VkKeyboard } {
  const keyboard =
    answer && !choosing
      ? [[button(CHANGE_LABEL, changeData(eventId))]]
      : [
          EVENT_ANSWERS.map((item) =>
            button(EVENT_ANSWER_LABELS[item], answerData(eventId, item)),
          ),
        ]
  return {
    text: eventPlain(announcement, answer),
    keyboard: withSiteLink(keyboard, siteUrl, { kind: 'event', id: eventId }),
  }
}

/** Простой текст и inline-кнопки голосования без оформления (VK-12). */
export function vkVoteMessage(
  announcement: AnnouncementText,
  options: readonly VoteMessageOption[],
  selectedOptionId: string | null,
  choosing = false,
  siteUrl: string | null = null,
  voteId?: string,
) {
  const message = renderVoteMessage(
    announcement,
    options,
    selectedOptionId,
    choosing,
    32,
  )
  const buttons = message.actions.map(({ label, data }) => button(label, data))
  const keyboard: VkKeyboard = []
  for (let index = 0; index < buttons.length; index += 2) {
    keyboard.push(buttons.slice(index, index + 2))
  }
  return {
    text: message.text,
    keyboard: withSiteLink(
      keyboard,
      siteUrl,
      voteId ? { kind: 'vote', id: voteId } : null,
    ),
  }
}

export function vkSiteMessage(
  text: string,
  siteUrl: string | null,
  source: BroadcastSiteSource,
) {
  return { text, keyboard: withSiteLink([], siteUrl, source) }
}

function withSiteLink(
  keyboard: VkKeyboard,
  siteUrl: string | null,
  source: BroadcastSiteSource,
): VkKeyboard {
  return siteUrl
    ? [
        ...keyboard,
        [
          {
            action: {
              type: 'open_link',
              label: 'Перейти на сайт',
              link: broadcastSiteUrl(siteUrl, source),
            },
          },
        ],
      ]
    : keyboard
}

/** `payload` кнопки — JSON-объект с данными `{ d }`, не длиннее 255. */
const button = (label: string, data: string): VkButton => ({
  action: { type: 'callback', label, payload: JSON.stringify({ d: data }) },
})
