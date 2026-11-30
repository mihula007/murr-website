import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { AppDeps } from '../../supabase/functions/_shared/app.ts'
import {
  actorOf,
  createProfiledUser,
  resetAppData,
  testDb,
  testDeps,
} from './support.ts'
import {
  createEvent,
  updateEvent,
} from '../../supabase/functions/_shared/events/service.ts'
import {
  createVote,
  updateVote,
} from '../../supabase/functions/_shared/votes/service.ts'
import { savePublication } from '../../supabase/functions/_shared/publications/service.ts'
import { notify } from '../../supabase/functions/_shared/notifications/service.ts'

const db = testDb()
const deps: AppDeps = testDeps(db)
const key =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const auth = 'BTBZMqHH6r4Tts7J_aSIgg'

beforeEach(() => resetAppData(db))
afterAll(() => db.destroy())

async function recipientWithPush() {
  const user = await createProfiledUser(db, 'member')
  await db
    .updateTable('app.push_preferences')
    .set({ news: true, events: true, votes: true, personal: true })
    .where('user_id', '=', user.id)
    .execute()
  await db
    .insertInto('app.push_subscriptions')
    .values({
      user_id: user.id,
      endpoint: `https://fcm.googleapis.com/fcm/send/${user.id}`,
      p256dh: key,
      auth,
    })
    .execute()
  return user
}

async function outboxCount(category: 'news' | 'events' | 'votes' | 'personal') {
  const row = await db
    .selectFrom('app.push_outbox')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('category', '=', category)
    .executeTakeFirstOrThrow()
  return Number(row.count)
}

describe('push event wiring', () => {
  it('creates one broadcast per new event, vote and first publication only', async () => {
    await recipientWithPush()
    const officer = await createProfiledUser(db, 'officer')
    const actor = await actorOf(db, officer.id)

    const event = await createEvent(deps, actor, {
      title: 'Проверка push',
      type: 'pve',
      date: '2027-01-14',
      time: '20:00',
      description: 'Тест',
    })
    expect(await outboxCount('events')).toBe(1)
    await updateEvent(deps, actor, {
      id: event.id,
      title: 'Изменённое событие',
      type: 'pve',
      date: '2027-01-14',
      time: '20:30',
      description: 'Тест',
    })
    expect(await outboxCount('events')).toBe(1)

    const vote = await createVote(deps, actor, {
      title: 'Проверка голосования',
      context: 'Тест',
      options: ['Первый', 'Второй'],
      isPublic: true,
    })
    expect(await outboxCount('votes')).toBe(1)
    await updateVote(deps, actor, {
      id: vote.id,
      title: 'Изменённый опрос',
      context: 'Тест',
    })
    expect(await outboxCount('votes')).toBe(1)

    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Новая публикация' }],
        },
      ],
    }
    const publication = await savePublication(deps, actor, {
      status: 'published',
      category: 'news',
      title: 'Новости Murr',
      summary: null,
      content,
      showAuthor: false,
      discussionEnabled: false,
      attachments: [],
    })
    expect(await outboxCount('news')).toBe(1)
    await savePublication(deps, actor, {
      id: publication.id,
      expectedUpdatedAt: publication.updatedAt,
      status: 'published',
      category: 'news',
      title: 'Новости Murr: правка',
      summary: null,
      content,
      showAuthor: false,
      discussionEnabled: false,
      attachments: [],
    })
    expect(await outboxCount('news')).toBe(1)
  })

  it('creates personal push only for a new opted-in bell notification', async () => {
    const user = await recipientWithPush()
    const notification = {
      recipientId: user.id,
      actorId: null,
      kind: 'discussion_mention' as const,
      title: 'Секретный текст не должен попасть в push',
      body: 'Личное сообщение',
      source: { kind: 'discussion_message', id: 'message-once' },
      target: { kind: 'discussion', id: 'thread-1' },
    }
    await notify(db, notification)
    await notify(db, notification)
    expect(await outboxCount('personal')).toBe(1)
    const row = await db
      .selectFrom('app.push_outbox')
      .selectAll()
      .where('category', '=', 'personal')
      .executeTakeFirstOrThrow()
    expect(JSON.stringify(row)).not.toContain('Личное сообщение')
    expect(JSON.stringify(row)).not.toContain('Секретный текст')
  })
})
