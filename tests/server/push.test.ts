import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { AppDeps } from '../../supabase/functions/_shared/app.ts'
import {
  GUEST,
  loadActor,
} from '../../supabase/functions/_shared/auth/actor.ts'
import {
  getPushPublicKey,
  getPushStatus,
  savePushPreferences,
  subscribePush,
  unsubscribePush,
} from '../../supabase/functions/_shared/push/service.ts'
import {
  createProfiledUser,
  resetAppData,
  testDb,
  testDeps,
} from './support.ts'

const db = testDb()
const settings = {
  publicKey: 'public-key-for-test',
  privateKey: 'private-key-never-returned',
  subject: 'mailto:admin@pwmurr.ru',
}
const deps: AppDeps = { ...testDeps(db), pushSettings: settings }
const key =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const auth = 'BTBZMqHH6r4Tts7J_aSIgg'

beforeEach(() => resetAppData(db))
afterAll(() => db.destroy())

async function memberActor() {
  const user = await createProfiledUser(db, 'member')
  return loadActor(db, user.id)
}

describe('push account API', () => {
  it('starts with every push category disabled and exposes only the public key', async () => {
    const actor = await memberActor()
    const status = await getPushStatus(deps, actor)
    expect(status.preferences).toEqual({
      news: false,
      events: false,
      votes: false,
      personal: false,
    })
    expect(status.publicKey).toBe(settings.publicKey)
    expect(JSON.stringify(status)).not.toContain(settings.privateKey)
    expect(await getPushPublicKey(deps, actor)).toEqual({
      publicKey: settings.publicKey,
    })
  })

  it('updates only the authenticated account preferences', async () => {
    const first = await memberActor()
    const second = await memberActor()
    await savePushPreferences(deps, first, {
      news: true,
      events: false,
      votes: true,
      personal: false,
    })
    expect((await getPushStatus(deps, first)).preferences).toEqual({
      news: true,
      events: false,
      votes: true,
      personal: false,
    })
    expect((await getPushStatus(deps, second)).preferences).toEqual({
      news: false,
      events: false,
      votes: false,
      personal: false,
    })
  })

  it('stores a valid subscription without returning the endpoint or encryption keys', async () => {
    const actor = await memberActor()
    const saved = await subscribePush(deps, actor, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
      keys: { p256dh: key, auth },
    })
    expect(saved.id).toBeTruthy()
    const status = await getPushStatus(deps, actor)
    expect(status.devices).toHaveLength(1)
    expect(JSON.stringify({ saved, status })).not.toContain(
      'fcm.googleapis.com',
    )
    expect(JSON.stringify({ saved, status })).not.toContain(key)
    expect(status.devices[0]?.endpointFingerprint).toHaveLength(43)
  })

  it('cannot remove another account device and lets the owner remove theirs', async () => {
    const owner = await memberActor()
    const other = await memberActor()
    const saved = await subscribePush(deps, owner, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/owned-device',
      keys: { p256dh: key, auth },
    })
    expect(await unsubscribePush(deps, other, { id: saved.id })).toEqual({
      removed: false,
    })
    expect(await unsubscribePush(deps, owner, { id: saved.id })).toEqual({
      removed: true,
    })
  })

  it('rejects a guest and leaves the account usable if VAPID is not configured', async () => {
    await expect(getPushStatus(deps, GUEST)).rejects.toMatchObject({
      code: 'not_authenticated',
    })
    const actor = await memberActor()
    const withoutKeys: AppDeps = { ...deps, pushSettings: null }
    expect((await getPushStatus(withoutKeys, actor)).publicKey).toBeNull()
    await expect(
      subscribePush(withoutKeys, actor, {
        endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
        keys: { p256dh: key, auth },
      }),
    ).rejects.toMatchObject({ code: 'push_unavailable' })
  })
})
