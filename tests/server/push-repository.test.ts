import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { pushRepository } from '../../supabase/functions/_shared/push/repository.ts'
import { pushSubscriptionSchema } from '../../supabase/functions/_shared/contracts/push.ts'
import { resetAppData, testDb } from './support.ts'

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
  })

  it('does not enqueue the same source and recipient twice', async () => {
    const recipientId = (await createRecipients(1))[0]!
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
})
