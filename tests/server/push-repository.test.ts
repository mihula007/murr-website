import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { pushRepository } from '../../supabase/functions/_shared/push/repository.ts'
import { pushSubscriptionSchema } from '../../supabase/functions/_shared/contracts/push.ts'
import { resetAppData, testDb } from './support.ts'
import { withTransaction } from '../../supabase/functions/_shared/db/client.ts'

const db = testDb()

beforeEach(() => resetAppData(db))
afterAll(() => db.destroy())

async function createRecipients(count: number) {
  const ids = Array.from({ length: count }, () => randomUUID())
  await sql`insert into auth.users (id, email, email_confirmed_at, aud, role)
    select id, id || '@example.test', now(), 'authenticated', 'authenticated'
    from unnest(${ids}::uuid[]) as id`.execute(db)
  await db
    .insertInto('app.profiles')
    .values(
      ids.map((id, i) => ({
        id,
        display_name: `Test ${i}`,
        game_nickname: `P${i}${id.slice(0, 4)}`,
        class_id: 1,
        access_role: 'member' as const,
      })),
    )
    .execute()
  return ids.sort()
}

describe('pushRepository', () => {
  it('rejects a malformed browser endpoint and keys', () => {
    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: 'http://push.example.test',
        keys: { p256dh: 'bad', auth: 'bad' },
      }).success,
    ).toBe(false)
    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: 'https://fcm.googleapis.com/fcm/send/example',
        keys: {
          p256dh:
            'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
          auth: 'BTBZMqHH6r4Tts7J_aSIgg',
        },
      }).success,
    ).toBe(true)
    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: 'https://127.0.0.1/admin',
        keys: {
          p256dh: 'abcdefghijklmnopqrstuvwxyz0123456789',
          auth: 'abcdefghijklmnopqrstuv',
        },
      }).success,
    ).toBe(false)
  })

  it('does not enqueue the same source and recipient twice', async () => {
    const recipientId = (await createRecipients(1))[0]!
    await db
      .updateTable('app.push_preferences')
      .set({ news: true })
      .where('user_id', '=', recipientId)
      .execute()
    await pushRepository.upsertSubscription(db, recipientId, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/dedupe-token',
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzRcx',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    })
    const item = {
      category: 'news' as const,
      sourceKind: 'publication',
      sourceId: randomUUID(),
      recipientId,
      targetKind: 'publication',
      targetId: randomUUID(),
    }
    const first = await pushRepository.enqueueOnce(db, item)
    const duplicate = await pushRepository.enqueueOnce(db, item)
    expect(first).toBeTruthy()
    expect(duplicate).toBeNull()
  })

  it('pages active recipients in batches no larger than 50', async () => {
    const ids = await createRecipients(117)
    const first = await pushRepository.recipientPage(db, null)
    const second = await pushRepository.recipientPage(
      db,
      first.at(-1)?.id ?? null,
    )
    const third = await pushRepository.recipientPage(
      db,
      second.at(-1)?.id ?? null,
    )
    expect(first).toHaveLength(50)
    expect(second).toHaveLength(50)
    expect(third).toHaveLength(17)
    expect([...first, ...second, ...third].map((row) => row.id)).toEqual(ids)
  })

  it('claims each due delivery once when two dispatchers overlap', async () => {
    const recipientId = (await createRecipients(1))[0]!
    await db
      .updateTable('app.push_preferences')
      .set({ personal: true })
      .where('user_id', '=', recipientId)
      .execute()
    await pushRepository.upsertSubscription(db, recipientId, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-token',
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzRcx',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    })
    const outboxId = await pushRepository.enqueueOnce(db, {
      category: 'personal',
      sourceKind: 'test',
      sourceId: randomUUID(),
      recipientId,
      targetKind: 'event',
      targetId: randomUUID(),
    })
    expect(outboxId).toBeTruthy()
    await db
      .updateTable('app.push_deliveries')
      .set({ next_attempt_at: new Date(0).toISOString() })
      .where('outbox_id', '=', outboxId!)
      .execute()
    const now = new Date().toISOString()
    const claim = () =>
      withTransaction(db, (tx) => pushRepository.claimDue(tx, now, 50))
    const [first, second] = await Promise.all([claim(), claim()])
    expect(first.length + second.length).toBe(1)
  })

  it('does not let a new account inherit a previous account device delivery', async () => {
    const [formerOwner, newOwner] = await createRecipients(2)
    const endpoint = 'https://fcm.googleapis.com/fcm/send/account-switch-token'
    for (const userId of [formerOwner!, newOwner!]) {
      await db
        .updateTable('app.push_preferences')
        .set({ personal: true })
        .where('user_id', '=', userId)
        .execute()
    }
    const sub = {
      endpoint,
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzRcx',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    }
    await pushRepository.upsertSubscription(db, formerOwner!, sub)
    await pushRepository.enqueueOnce(db, {
      category: 'personal',
      sourceKind: 'test',
      sourceId: randomUUID(),
      recipientId: formerOwner!,
      targetKind: 'event',
      targetId: randomUUID(),
    })
    await pushRepository.upsertSubscription(db, newOwner!, sub)
    expect(
      await db.selectFrom('app.push_deliveries').select('id').execute(),
    ).toHaveLength(0)
  })
})
