import { sql } from 'kysely'
import type { Executor } from '../db/client.ts'
import { INTERNAL_ROLES } from '../membership.ts'

export type LinkValues = {
  userId: string
  vkUserId: number
  chatId: number
  username: string | null
  displayName: string
}

export type VkLink = LinkValues & {
  linkedAt: string
  blockedAt: string | null
}

export type VkActiveVoteMessage = VkActiveMessage & {
  voteId: string
  userId: string
}

const LINK_COLUMNS = [
  'user_id',
  'vk_user_id',
  'chat_id',
  'username',
  'display_name',
  'linked_at',
  'blocked_at',
] as const

type LinkRow = {
  user_id: string
  vk_user_id: number
  chat_id: number
  username: string | null
  display_name: string
  linked_at: string
  blocked_at: string | null
}

// postgres.js отдаёт bigint строкой; ID ВКонтакте меньше 2^53 — безопасно в number.
const toLink = (row: LinkRow): VkLink => ({
  userId: row.user_id,
  vkUserId: Number(row.vk_user_id),
  chatId: Number(row.chat_id),
  username: row.username,
  displayName: row.display_name,
  linkedAt: row.linked_at,
  blockedAt: row.blocked_at,
})

/** Ограничение «один ВКонтакте — один аккаунт» (VK-01). */
export const VK_USER_CONSTRAINT = 'vk_links_vk_user_id_key'

export const vkRepository = {
  async linkByUser(db: Executor, userId: string) {
    const row = await db
      .selectFrom('app.vk_links')
      .select(LINK_COLUMNS)
      .where('user_id', '=', userId)
      .executeTakeFirst()
    return row ? toLink(row) : null
  },

  async linkByVk(db: Executor, vkUserId: number) {
    const row = await db
      .selectFrom('app.vk_links')
      .select(LINK_COLUMNS)
      .where('vk_user_id', '=', vkUserId)
      .executeTakeFirst()
    return row ? toLink(row) : null
  },

  /** Новый код заменяет прежний код пользователя. */
  async saveCode(
    db: Executor,
    values: { userId: string; codeHash: string; expiresAt: string },
  ) {
    await db
      .insertInto('app.vk_link_codes')
      .values({
        user_id: values.userId,
        code_hash: values.codeHash,
        expires_at: values.expiresAt,
      })
      .onConflict((oc) =>
        oc.column('user_id').doUpdateSet({
          code_hash: values.codeHash,
          expires_at: values.expiresAt,
        }),
      )
      .execute()
  },

  /**
   * Забирает код одним `DELETE … RETURNING`: при двух одновременных
   * сообщения с кодом он достаётся только одному (VK-01).
   */
  takeCode(tx: Executor, codeHash: string) {
    return tx
      .deleteFrom('app.vk_link_codes')
      .where('code_hash', '=', codeHash)
      .returning(['user_id', 'expires_at'])
      .executeTakeFirst()
  },

  async deleteCode(db: Executor, userId: string) {
    await db
      .deleteFrom('app.vk_link_codes')
      .where('user_id', '=', userId)
      .execute()
  },

  /** Привязка или перепривязка своего аккаунта к другому ВКонтакте (VK-01). */
  async saveLink(tx: Executor, values: LinkValues, at: string) {
    const row = {
      vk_user_id: values.vkUserId,
      chat_id: values.chatId,
      username: values.username,
      display_name: values.displayName,
      linked_at: at,
      blocked_at: null,
    }
    await tx
      .insertInto('app.vk_links')
      .values({ user_id: values.userId, ...row })
      .onConflict((oc) => oc.column('user_id').doUpdateSet(row))
      .execute()
  },

  async deleteLink(db: Executor, userId: string) {
    await db.deleteFrom('app.vk_links').where('user_id', '=', userId).execute()
  },

  /** Обращение привязанного пользователя: имя для показа, снятие блокировки бота. */
  async touchLink(
    db: Executor,
    vkUserId: number,
    values: { chatId: number; username: string | null; displayName: string },
  ) {
    await db
      .updateTable('app.vk_links')
      .set({
        chat_id: values.chatId,
        username: values.username,
        display_name: values.displayName,
        blocked_at: null,
      })
      .where('vk_user_id', '=', vkUserId)
      .execute()
  },

  /** Сообщения от сообщества запрещены (`message_deny`, VK-03). */
  async markBlockedByVk(db: Executor, vkUserId: number, at: string) {
    await db
      .updateTable('app.vk_links')
      .set({ blocked_at: at })
      .where('vk_user_id', '=', vkUserId)
      .where('blocked_at', 'is', null)
      .execute()
  },

  /** Сообщения снова разрешены (`message_allow`, VK-03). */
  async unblockByVk(db: Executor, vkUserId: number) {
    await db
      .updateTable('app.vk_links')
      .set({ blocked_at: null })
      .where('vk_user_id', '=', vkUserId)
      .execute()
  },

  async markBlocked(db: Executor, userId: string, at: string) {
    await db
      .updateTable('app.vk_links')
      .set({ blocked_at: at })
      .where('user_id', '=', userId)
      .where('blocked_at', 'is', null)
      .execute()
  },

  async activeArenaLinks(db: Executor, userIds: readonly string[]) {
    if (userIds.length === 0) {
      return []
    }
    const rows = await db
      .selectFrom('app.vk_links as l')
      .innerJoin('app.profiles as p', 'p.id', 'l.user_id')
      .select(['l.user_id', 'l.chat_id'])
      .where('l.user_id', 'in', [...userIds])
      .where('p.access_role', 'in', INTERNAL_ROLES)
      .where('l.blocked_at', 'is', null)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('app.user_deletions as d')
              .select('d.user_id')
              .whereRef('d.user_id', '=', 'l.user_id'),
          ),
        ),
      )
      .execute()
    return rows.map((row) => ({
      userId: row.user_id,
      peerId: Number(row.chat_id),
    }))
  },

  /**
   * Получатели анонса во ВКонтакте (VK-05, как TGM-14): член, офицер, администратор с активной
   * связью, кроме удаляемых аккаунтов; для анонса события — без ответивших на него (Q-109).
   */
  async recipients(
    db: Executor,
    eventId: string | null,
    groupId: string | null = null,
  ) {
    const rows = await recipientsQuery(db, groupId, eventId)
      .select(['l.user_id', 'l.chat_id'])
      .orderBy('l.user_id')
      .execute()
    return rows.map((row) => ({
      userId: row.user_id,
      chatId: Number(row.chat_id),
    }))
  },

  /**
   * `groupId` — только участники группы события (Q-104); `eventId` — без
   * ответивших на событие (Q-109).
   */
  async recipientCount(
    db: Executor,
    groupId: string | null = null,
    eventId: string | null = null,
    excludedUserIds: string[] = [],
  ) {
    let query = recipientsQuery(db, groupId, eventId)
    if (excludedUserIds.length > 0) {
      query = query.where('l.user_id', 'not in', excludedUserIds)
    }
    const row = await query
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow()
    return Number(row.count)
  },

  async createAnnouncement(
    tx: Executor,
    values: { eventId: string; subject: string | null; body: string },
  ) {
    const row = await tx
      .insertInto('app.vk_announcements')
      .values({
        event_id: values.eventId,
        subject: values.subject,
        body: values.body,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    return row.id
  },

  /** Заменяет рассылку голосования и возвращает её старые сообщения. */
  async replaceVoteAnnouncement(
    tx: Executor,
    values: { voteId: string; subject: string | null; body: string },
  ) {
    const previousMessages = await activeVoteMessageQuery(tx)
      .where('m.vote_id', '=', values.voteId)
      .execute()
    await tx
      .deleteFrom('app.vk_vote_announcements')
      .where('vote_id', '=', values.voteId)
      .execute()
    const announcement = await tx
      .insertInto('app.vk_vote_announcements')
      .values({
        vote_id: values.voteId,
        subject: values.subject,
        body: values.body,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    return {
      announcementId: announcement.id,
      previousMessages: previousMessages.map(toActiveVoteMessage),
    }
  },

  /** Сохраняет последнее активное сообщение участника по голосованию. */
  async saveActiveVoteMessage(
    tx: Executor,
    values: {
      voteId: string
      userId: string
      announcementId: string
      chatId: number
      messageId: number
      media: string | null
    },
  ) {
    await tx
      .insertInto('app.vk_vote_messages')
      .values({
        vote_id: values.voteId,
        user_id: values.userId,
        announcement_id: values.announcementId,
        chat_id: values.chatId,
        message_id: values.messageId,
        media: values.media,
      })
      .onConflict((oc) =>
        oc.columns(['vote_id', 'user_id']).doUpdateSet({
          announcement_id: values.announcementId,
          chat_id: values.chatId,
          message_id: values.messageId,
          media: values.media,
          sent_at: sql<string>`now()`,
        }),
      )
      .execute()
  },

  async deleteVoteMessagesForUser(tx: Executor, userId: string) {
    await tx
      .deleteFrom('app.vk_vote_messages')
      .where('user_id', '=', userId)
      .execute()
  },

  async activeVoteMessage(db: Executor, voteId: string, userId: string) {
    const row = await activeVoteMessageQuery(db)
      .where('m.vote_id', '=', voteId)
      .where('m.user_id', '=', userId)
      .executeTakeFirst()
    return row ? toActiveVoteMessage(row) : null
  },

  async activeVoteMessages(db: Executor, voteId: string) {
    const rows = await activeVoteMessageQuery(db)
      .where('m.vote_id', '=', voteId)
      .execute()
    return rows.map(toActiveVoteMessage)
  },

  /** Проверяет владельца и идентификаторы callback-сообщения VK. */
  async activeVoteMessageByTarget(
    db: Executor,
    chatId: number,
    messageId: number,
  ) {
    const row = await activeVoteMessageQuery(db)
      .where('m.chat_id', '=', chatId)
      .where('m.message_id', '=', messageId)
      .executeTakeFirst()
    return row ? toActiveVoteMessage(row) : null
  },

  /** Активное сообщение участника по событию с текстом его анонса. */
  async activeMessage(db: Executor, eventId: string, userId: string) {
    const row = await activeMessageQuery(db)
      .where('m.event_id', '=', eventId)
      .where('m.user_id', '=', userId)
      .executeTakeFirst()
    return row ? toActiveMessage(row) : null
  },

  /**
   * Новое активное сообщение вместо прежнего (TGM-22, Q-78). Возвращает
   * прежнее, чтобы снять с него кнопки; анонс без сообщений удаляется.
   */
  async replaceActiveMessage(
    tx: Executor,
    values: {
      eventId: string
      userId: string
      announcementId: string
      chatId: number
      messageId: number
      /** Картинка сообщения (TGM-27); null — без картинки. */
      media: string | null
    },
  ) {
    const previousRow = await activeMessageQuery(tx)
      .where('m.event_id', '=', values.eventId)
      .where('m.user_id', '=', values.userId)
      .forUpdate()
      .executeTakeFirst()
    const row = {
      announcement_id: values.announcementId,
      chat_id: values.chatId,
      message_id: values.messageId,
      media: values.media,
      sent_at: sql<string>`now()`,
    }
    await tx
      .insertInto('app.vk_event_messages')
      .values({ event_id: values.eventId, user_id: values.userId, ...row })
      .onConflict((oc) => oc.columns(['event_id', 'user_id']).doUpdateSet(row))
      .execute()
    if (!previousRow) {
      return null
    }
    if (previousRow.announcement_id !== values.announcementId) {
      await tx
        .deleteFrom('app.vk_announcements')
        .where('id', '=', previousRow.announcement_id)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('app.vk_event_messages')
                .select('event_id')
                .whereRef('announcement_id', '=', 'app.vk_announcements.id'),
            ),
          ),
        )
        .execute()
    }
    return toActiveMessage(previousRow)
  },
}

/** Получатели; с `groupId` — только участники этой группы (Q-104). */
function recipientsQuery(
  db: Executor,
  groupId: string | null,
  eventId: string | null = null,
) {
  const base = db
    .selectFrom('app.vk_links as l')
    .innerJoin('app.profiles as p', 'p.id', 'l.user_id')
    .where('p.access_role', 'in', INTERNAL_ROLES)
    .where('l.blocked_at', 'is', null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('app.user_deletions as d')
            .select('d.user_id')
            .whereRef('d.user_id', '=', 'l.user_id'),
        ),
      ),
    )
  // Анонс события не получают уже ответившие на него (Q-109).
  const query =
    eventId === null
      ? base
      : base.where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('app.event_attendance as a')
                .select('a.user_id')
                .whereRef('a.user_id', '=', 'l.user_id')
                .where('a.event_id', '=', eventId),
            ),
          ),
        )
  return groupId === null
    ? query
    : query.where('l.user_id', 'in', (eb) =>
        eb
          .selectFrom('app.event_group_members as g')
          .select('g.user_id')
          .where('g.group_id', '=', groupId),
      )
}

function activeMessageQuery(db: Executor) {
  return db
    .selectFrom('app.vk_event_messages as m')
    .innerJoin('app.vk_announcements as t', 't.id', 'm.announcement_id')
    .select([
      'm.announcement_id',
      'm.chat_id',
      'm.message_id',
      'm.media',
      't.subject',
      't.body',
    ])
}

function activeVoteMessageQuery(db: Executor) {
  return db
    .selectFrom('app.vk_vote_messages as m')
    .innerJoin('app.vk_vote_announcements as a', 'a.id', 'm.announcement_id')
    .select([
      'm.vote_id',
      'm.user_id',
      'm.announcement_id',
      'm.chat_id',
      'm.message_id',
      'm.media',
      'a.subject',
      'a.body',
    ])
}

export type VkActiveMessage = {
  announcementId: string
  chatId: number
  messageId: number
  subject: string | null
  body: string
  /** Картинка сообщения (TGM-27); null — без картинки. */
  media: string | null
}

const toActiveVoteMessage = (row: {
  vote_id: string
  user_id: string
  announcement_id: string
  chat_id: number
  message_id: number
  subject: string | null
  body: string
  media: string | null
}): VkActiveVoteMessage => ({
  ...toActiveMessage(row),
  voteId: row.vote_id,
  userId: row.user_id,
})

const toActiveMessage = (row: {
  announcement_id: string
  chat_id: number
  message_id: number
  subject: string | null
  body: string
  media: string | null
}): VkActiveMessage => ({
  announcementId: row.announcement_id,
  chatId: Number(row.chat_id),
  messageId: Number(row.message_id),
  subject: row.subject,
  body: row.body,
  media: row.media,
})
