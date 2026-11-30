import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { dispatchPushOutbox } from '../../supabase/functions/_shared/push/service.ts'
import { resetAppData, testDb } from './support.ts'

const db = testDb()
const receiverPublicKey =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const authSecret = 'BTBZMqHH6r4Tts7J_aSIgg'

beforeEach(() => resetAppData(db))
afterAll(() => db.destroy())

describe('dispatchPushOutbox', () => {
  it('delivers one bounded batch to 200 opted-in devices with neutral content', async () => {
    const ids = Array.from({ length: 200 }, () => randomUUID())
    await sql`insert into auth.users (id, email, email_confirmed_at, aud, role)
      select id, id || '@example.test', now(), 'authenticated', 'authenticated'
      from unnest(${ids}::uuid[]) as id`.execute(db)
    await db
      .insertInto('app.profiles')
      .values(
        ids.map((id, index) => ({
          id,
          display_name: `Member ${index}`,
          game_nickname: `P${index}`,
          class_id: 1,
          access_role: 'member' as const,
        })),
      )
      .execute()
    await db.updateTable('app.push_preferences').set({ events: true }).execute()
    await db
      .insertInto('app.push_subscriptions')
      .values(
        ids.map((user_id, index) => ({
          user_id,
          endpoint: `https://fcm.googleapis.com/fcm/send/benchmark-${index}`,
          p256dh: receiverPublicKey,
          auth: authSecret,
        })),
      )
      .execute()
    await db
      .insertInto('app.push_outbox')
      .values(
        ids.map((recipient_id) => ({
          category: 'events' as const,
          source_kind: 'benchmark',
          source_id: randomUUID(),
          recipient_id,
          target_kind: 'event',
          target_id: randomUUID(),
        })),
      )
      .execute()
    await sql`insert into app.push_deliveries (outbox_id, subscription_id)
      select o.id, s.id from app.push_outbox o
      join app.push_subscriptions s on s.user_id = o.recipient_id`.execute(db)

    const signing = (await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair
    const signingJwk = await crypto.subtle.exportKey('jwk', signing.privateKey)
    const signingPublic = Buffer.from(
      await crypto.subtle.exportKey('raw', signing.publicKey),
    ).toString('base64url')
    const settings = {
      publicKey: signingPublic,
      privateKey: signingJwk.d!,
      subject: 'mailto:admin@pwmurr.ru',
    }
    let active = 0
    let maxActive = 0
    const fetcher: typeof fetch = async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 10))
      active -= 1
      return new Response(null, { status: 201 })
    }

    const started = performance.now()
    const batches = []
    for (let index = 0; index < 4; index += 1) {
      batches.push(await dispatchPushOutbox(db, settings, fetcher))
    }
    const elapsedMs = Math.round(performance.now() - started)
    const sent = batches.reduce((count, batch) => count + batch.sent, 0)
    expect(sent).toBe(200)
    expect(
      batches.every((batch) => batch.retry === 0 && batch.expired === 0),
    ).toBe(true)
    expect(maxActive).toBeLessThanOrEqual(10)
    expect(maxActive).toBeGreaterThan(1)
    console.info(
      `PWA push benchmark: 200 deliveries, ${elapsedMs} ms, max concurrency ${maxActive}`,
    )
  })
})
