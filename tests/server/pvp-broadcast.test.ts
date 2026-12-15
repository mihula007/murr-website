import { afterAll, beforeEach, expect, it } from 'vitest'
import { createRoutes } from '../../supabase/functions/_shared/app.ts'
import {
  actorOf,
  createProfiledUser,
  resetAppData,
  testDb,
  testDeps,
} from './support.ts'

const db = testDb()
beforeEach(() => resetAppData(db))
afterAll(() => db.destroy())

it('registers Arena announcement operations and refuses recipients without pvp.manage', async () => {
  const member = await createProfiledUser(db, 'member')
  const routes = createRoutes(testDeps(db))
  for (const name of ['pvp/broadcast-preview', 'pvp/broadcast-send']) {
    expect(routes[name]).toBeTypeOf('function')
    await expect(
      routes[name]!({
        actor: await actorOf(db, member.id),
        body: { tournamentId: crypto.randomUUID(), channels: ['telegram'] },
        headers: new Headers(),
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  }
})
