import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { GUEST } from '../../supabase/functions/_shared/auth/actor.ts'
import { createRoutes } from '../../supabase/functions/_shared/app.ts'
import {
  issueKhReward,
  getKhQueueSettings,
  joinKhQueue,
  leaveKhQueue,
  listKhQueues,
  removeKhQueueEntry,
  setKhQueueLimit,
  setKhQueueRepeat,
  khRewardHistory,
  listKhEligibleMembers,
  addKhQueueMember,
  listKhQueueMarks,
  setKhQueueMark,
  khRewardHistoryColumns,
} from '../../supabase/functions/_shared/kh/service.ts'
import { setRole } from '../../supabase/functions/_shared/accounts/service.ts'
import { KH_QUEUE_IDS } from '../../supabase/functions/_shared/contracts/kh.ts'
import { saveOfficerPermissions } from '../../supabase/functions/_shared/officer-permissions/service.ts'
import { actorOf, createProfiledUser, testDb, testDeps } from './support.ts'

const db = testDb()
const deps = testDeps(db)
beforeEach(async () => {
  await db.deleteFrom('app.kh_reward_history').execute()
  await db.deleteFrom('app.kh_queue_marks').execute()
  await db.deleteFrom('app.kh_queue_rejoin_waitlist').execute()
  await db.deleteFrom('app.kh_queue_entries').execute()
  await db
    .updateTable('app.kh_queue_settings')
    .set({ max_active_queues: 14, limited_queue_keys: [...KH_QUEUE_IDS] })
    .where('id', '=', true)
    .execute()
})
afterAll(() => db.destroy())

async function createPageMembers(count: number) {
  const prefix = randomUUID().replaceAll('-', '').slice(0, 8)
  const users = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(),
    email: `kh-page-${randomUUID()}@example.test`,
    nickname: `q${prefix}${String(index).padStart(6, '0')}`,
  }))
  await sql`
    insert into auth.users (id, email, email_confirmed_at, aud, role)
    values ${sql.join(
      users.map(
        (user) =>
          sql`(${user.id}::uuid, ${user.email}, now(), 'authenticated', 'authenticated')`,
      ),
      sql`,`,
    )}
  `.execute(db)
  await db
    .insertInto('app.profiles')
    .values(
      users.map((user) => ({
        id: user.id,
        display_name: 'КХ1',
        game_nickname: user.nickname,
        class_id: 1,
        access_role: 'member',
        is_primary_admin: false,
      })),
    )
    .execute()
  return users
}

describe('kh/queues', () => {
  it('returns every queue to internal roles and denies guests, candidates, and readers', async () => {
    for (const role of ['member', 'officer', 'master', 'admin'] as const) {
      const user = await createProfiledUser(db, role)
      const response = await listKhQueues(deps, await actorOf(db, user.id), {})
      expect(Object.keys(response.queues)).toEqual(KH_QUEUE_IDS)
    }

    await expect(listKhQueues(deps, GUEST, {})).rejects.toMatchObject({
      code: 'not_authenticated',
    })
    for (const role of ['applicant', 'reader'] as const) {
      const user = await createProfiledUser(db, role)
      await expect(
        listKhQueues(deps, await actorOf(db, user.id), {}),
      ).rejects.toMatchObject({ code: 'forbidden' })
    }
  })

  it('pages one queue independently without gaps or duplicates', async () => {
    const viewer = await createProfiledUser(db, 'member')
    const users = await createPageMembers(51)
    await db
      .insertInto('app.kh_queue_entries')
      .values(
        users.map((user) => ({
          queue_key: 'summons',
          user_id: user.id,
          game_nickname: user.nickname,
        })),
      )
      .execute()
    await db
      .insertInto('app.kh_queue_entries')
      .values({
        queue_key: 'pet',
        user_id: users[0]!.id,
        game_nickname: users[0]!.nickname,
      })
      .execute()

    const actor = await actorOf(db, viewer.id)
    const first = await listKhQueues(deps, actor, {})
    expect(first.queues.summons.items).toHaveLength(50)
    expect(first.queues.summons.nextCursor).toBeTruthy()

    const second = await listKhQueues(deps, actor, {
      cursors: { summons: first.queues.summons.nextCursor },
    })
    expect(second.queues.summons.items).toHaveLength(1)
    expect(second.queues.summons.nextCursor).toBeNull()
    expect(second.queues.pet.items).toHaveLength(0)
    expect(second.queues.pet.nextCursor).toBeNull()
    expect(first.queues.summons.items.at(-1)?.id).not.toBe(
      second.queues.summons.items[0]?.id,
    )
  })

  it('lets an eligible account join all queues once and prevents a duplicate', async () => {
    const member = await createProfiledUser(db, 'member')
    const actor = await actorOf(db, member.id)
    await db
      .updateTable('app.kh_queue_settings')
      .set({ max_active_queues: 15 })
      .where('id', '=', true)
      .execute()

    const entries = await Promise.all(
      KH_QUEUE_IDS.map((queueKey) => joinKhQueue(deps, actor, { queueKey })),
    )
    expect(entries).toHaveLength(KH_QUEUE_IDS.length)
    await expect(
      joinKhQueue(deps, actor, { queueKey: KH_QUEUE_IDS[0] }),
    ).rejects.toMatchObject({ code: 'state_conflict' })

    const queues = await listKhQueues(deps, actor, {})
    expect(queues.queues.summons.items).toHaveLength(1)
    expect(queues.queues.pet.items).toHaveLength(1)
  })

  it('allows officers and administrators to join but not masters', async () => {
    const officer = await createProfiledUser(db, 'officer')
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')

    await joinKhQueue(deps, await actorOf(db, officer.id), {
      queueKey: 'summons',
    })
    await joinKhQueue(deps, await actorOf(db, admin.id), {
      queueKey: 'pet',
    })
    await expect(
      joinKhQueue(deps, await actorOf(db, master.id), {
        queueKey: 'summons',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('keeps concurrent attempts from creating duplicate entries', async () => {
    const member = await createProfiledUser(db, 'member')
    const actor = await actorOf(db, member.id)
    const results = await Promise.allSettled([
      joinKhQueue(deps, actor, { queueKey: 'summons' }),
      joinKhQueue(deps, actor, { queueKey: 'summons' }),
    ])

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1)
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1)
    const queues = await listKhQueues(deps, actor, {})
    expect(queues.queues.summons.items).toHaveLength(1)
  })

  it('allows only a participant to remove their own entry', async () => {
    const member = await createProfiledUser(db, 'member')
    const other = await createProfiledUser(db, 'officer')
    const memberActor = await actorOf(db, member.id)
    const entry = await joinKhQueue(deps, memberActor, {
      queueKey: 'summons',
    })

    await expect(
      leaveKhQueue(deps, await actorOf(db, other.id), {
        queueKey: 'summons',
        entryId: entry.entryId,
      }),
    ).rejects.toMatchObject({ code: 'not_found' })

    await leaveKhQueue(deps, memberActor, {
      queueKey: 'summons',
      entryId: entry.entryId,
    })
    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.summons.items).toHaveLength(0)
  })

  it('allows the master and administrator to issue and removes the active entry', async () => {
    const member = await createProfiledUser(db, 'member')
    const officer = await createProfiledUser(db, 'officer')
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const memberActor = await actorOf(db, member.id)
    const entry = await joinKhQueue(deps, memberActor, {
      queueKey: 'summons',
    })

    for (const user of [member, officer]) {
      await expect(
        issueKhReward(deps, await actorOf(db, user.id), {
          queueKey: 'summons',
          entryId: entry.entryId,
        }),
      ).rejects.toMatchObject({ code: 'forbidden' })
    }

    await issueKhReward(deps, await actorOf(db, admin.id), {
      queueKey: 'summons',
      entryId: entry.entryId,
    })
    const secondEntry = await joinKhQueue(deps, memberActor, {
      queueKey: 'summons',
    })
    await issueKhReward(deps, await actorOf(db, master.id), {
      queueKey: 'summons',
      entryId: secondEntry.entryId,
    })
    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.summons.items).toHaveLength(0)
    const history = await khRewardHistory(deps, await actorOf(db, admin.id), {})
    expect(history.items).toHaveLength(2)
  })

  it('removes queue entries in the same role change that removes access', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const memberActor = await actorOf(db, member.id)
    await joinKhQueue(deps, memberActor, { queueKey: 'summons' })

    await setRole(deps, await actorOf(db, admin.id), {
      userId: member.id,
      role: 'reader',
    })

    const rows = await db
      .selectFrom('app.kh_queue_entries')
      .select('id')
      .where('user_id', '=', member.id)
      .execute()
    expect(rows).toHaveLength(0)
  })

  it('defaults to fourteen entries and applies the shared cap to every join role', async () => {
    const member = await createProfiledUser(db, 'member')
    const officer = await createProfiledUser(db, 'officer')
    const admin = await createProfiledUser(db, 'admin')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    const officerActor = await actorOf(db, officer.id)

    await expect(getKhQueueSettings(deps, adminActor)).resolves.toEqual({
      maxActiveQueues: 14,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 0,
    })
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })
    await joinKhQueue(deps, memberActor, { queueKey: 'summons' })
    await joinKhQueue(deps, officerActor, { queueKey: 'pet' })
    await joinKhQueue(deps, adminActor, { queueKey: 'meteorites' })

    await expect(
      joinKhQueue(deps, memberActor, { queueKey: 'pet' }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await expect(
      joinKhQueue(deps, officerActor, { queueKey: 'summons' }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await expect(
      joinKhQueue(deps, adminActor, { queueKey: 'pet' }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
  })

  it('allows only administrators and masters to view and change the global cap', async () => {
    const member = await createProfiledUser(db, 'member')
    const officer = await createProfiledUser(db, 'officer')
    const master = await createProfiledUser(db, 'master')
    const admin = await createProfiledUser(db, 'admin')

    for (const user of [member, officer]) {
      const actor = await actorOf(db, user.id)
      await expect(
        setKhQueueLimit(deps, actor, { maxActiveQueues: 3 }),
      ).rejects.toMatchObject({ code: 'forbidden' })
    }
    await expect(
      setKhQueueLimit(deps, await actorOf(db, master.id), {
        maxActiveQueues: 14,
      }),
    ).resolves.toEqual({
      maxActiveQueues: 14,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 0,
    })
    await expect(
      setKhQueueLimit(deps, await actorOf(db, admin.id), {
        maxActiveQueues: 1,
      }),
    ).resolves.toEqual({
      maxActiveQueues: 1,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 0,
    })
  })

  it('does not remove existing entries when the cap is lowered', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 2 })
    await joinKhQueue(deps, memberActor, { queueKey: 'summons' })
    await joinKhQueue(deps, memberActor, { queueKey: 'pet' })

    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })
    await expect(
      joinKhQueue(deps, memberActor, { queueKey: 'meteorites' }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.summons.items).toHaveLength(1)
    expect(queues.queues.pet.items).toHaveLength(1)
  })

  it('limits only selected queues and lowers the cap when fewer are selected', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await joinKhQueue(deps, memberActor, { queueKey: 'summons' })
    await joinKhQueue(deps, memberActor, { queueKey: 'pet' })

    await expect(
      setKhQueueLimit(deps, adminActor, {
        maxActiveQueues: 14,
        limitedQueueKeys: ['summons'],
      }),
    ).resolves.toEqual({
      maxActiveQueues: 1,
      limitedQueueKeys: ['summons'],
      activeQueueCount: 0,
    })
    await expect(getKhQueueSettings(deps, memberActor)).resolves.toEqual({
      maxActiveQueues: 1,
      limitedQueueKeys: ['summons'],
      activeQueueCount: 1,
    })
    await setKhQueueLimit(deps, adminActor, {
      maxActiveQueues: 1,
      limitedQueueKeys: ['summons', 'meteorites'],
    })
    await expect(
      joinKhQueue(deps, memberActor, { queueKey: 'meteorites' }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await expect(
      joinKhQueue(deps, memberActor, { queueKey: 'disc' }),
    ).resolves.toMatchObject({ entryId: expect.any(String) })
    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.summons.items).toHaveLength(1)
    expect(queues.queues.pet.items).toHaveLength(1)
    expect(queues.queues.disc.items).toHaveLength(1)
  })

  it('requires the КХ settings permission for officers and grants masters and admins access', async () => {
    const officer = await createProfiledUser(db, 'officer')
    const master = await createProfiledUser(db, 'master')
    const admin = await createProfiledUser(db, 'admin')
    const masterActor = await actorOf(db, master.id)
    const officerActor = await actorOf(db, officer.id)

    await expect(
      setKhQueueLimit(deps, officerActor, {
        maxActiveQueues: 14,
        limitedQueueKeys: ['summons'],
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await saveOfficerPermissions(deps, masterActor, {
      officerId: officer.id,
      permissions: ['kh.configure_limit'],
    })
    await expect(
      setKhQueueLimit(deps, officerActor, {
        maxActiveQueues: 14,
        limitedQueueKeys: ['summons', 'pet'],
      }),
    ).resolves.toEqual({
      maxActiveQueues: 2,
      limitedQueueKeys: ['summons', 'pet'],
      activeQueueCount: 0,
    })
    await expect(
      setKhQueueLimit(deps, await actorOf(db, admin.id), {
        maxActiveQueues: 2,
      }),
    ).resolves.toMatchObject({ maxActiveQueues: 2 })
  })

  it('does not allow disabling the last queue in the shared limit', async () => {
    const admin = await createProfiledUser(db, 'admin')
    await expect(
      setKhQueueLimit(deps, await actorOf(db, admin.id), {
        maxActiveQueues: 1,
        limitedQueueKeys: [],
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
  })

  it('serializes concurrent joins to different queues against the same cap', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })

    const results = await Promise.allSettled([
      joinKhQueue(deps, memberActor, { queueKey: 'summons' }),
      joinKhQueue(deps, memberActor, { queueKey: 'pet' }),
    ])
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1)
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1)
    const rows = await db
      .selectFrom('app.kh_queue_entries')
      .select('id')
      .where('user_id', '=', member.id)
      .execute()
    expect(rows).toHaveLength(1)
  })

  it('shows nickname-only rows without an account', async () => {
    const member = await createProfiledUser(db, 'member')
    await db
      .insertInto('app.kh_queue_entries')
      .values({
        queue_key: 'summons',
        user_id: null,
        game_nickname: 'Вне аккаунта',
      })
      .execute()

    const queues = await listKhQueues(deps, await actorOf(db, member.id), {})
    expect(queues.queues.summons.items).toContainEqual(
      expect.objectContaining({ userId: null, gameNickname: 'Вне аккаунта' }),
    )
  })

  it('lets a master and administrator remove another participant', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const member = await createProfiledUser(db, 'member')
    const entry = await joinKhQueue(deps, await actorOf(db, member.id), {
      queueKey: 'summons',
    })

    await expect(
      removeKhQueueEntry(deps, await actorOf(db, admin.id), {
        queueKey: 'summons',
        entryId: entry.entryId,
      }),
    ).resolves.toEqual({ ok: true })
    const nextEntry = await joinKhQueue(deps, await actorOf(db, member.id), {
      queueKey: 'summons',
    })
    await expect(
      removeKhQueueEntry(deps, await actorOf(db, master.id), {
        queueKey: 'summons',
        entryId: nextEntry.entryId,
      }),
    ).resolves.toEqual({ ok: true })
  })

  it('preserves enabled repeat and appends the member after an issue', async () => {
    const member = await createProfiledUser(db, 'member')
    const master = await createProfiledUser(db, 'master')
    const memberActor = await actorOf(db, member.id)
    const entry = await joinKhQueue(deps, memberActor, { queueKey: 'summons' })
    await setKhQueueRepeat(deps, memberActor, {
      queueKey: 'summons',
      entryId: entry.entryId,
      autoRejoin: true,
    })

    await issueKhReward(deps, await actorOf(db, master.id), {
      queueKey: 'summons',
      entryId: entry.entryId,
    })
    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.summons.items).toContainEqual(
      expect.objectContaining({
        userId: member.id,
        gameNickname: member.nickname,
        autoRejoin: true,
      }),
    )
  })

  it('holds auto-repeat until the member is under the lowered cap', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const master = await createProfiledUser(db, 'master')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 2 })
    const summons = await joinKhQueue(deps, memberActor, {
      queueKey: 'summons',
    })
    await joinKhQueue(deps, memberActor, { queueKey: 'pet' })
    await setKhQueueRepeat(deps, memberActor, {
      queueKey: 'summons',
      entryId: summons.entryId,
      autoRejoin: true,
    })
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })

    await issueKhReward(deps, await actorOf(db, master.id), {
      queueKey: 'summons',
      entryId: summons.entryId,
    })
    expect(
      await db
        .selectFrom('app.kh_queue_rejoin_waitlist')
        .select('id')
        .where('user_id', '=', member.id)
        .execute(),
    ).toHaveLength(1)

    await leaveKhQueue(deps, memberActor, {
      queueKey: 'pet',
      entryId: (await listKhQueues(deps, memberActor, {})).queues.pet.items[0]!
        .id,
    })
    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.summons.items).toContainEqual(
      expect.objectContaining({ userId: member.id, autoRejoin: true }),
    )
    expect(
      await db
        .selectFrom('app.kh_queue_rejoin_waitlist')
        .select('id')
        .where('user_id', '=', member.id)
        .execute(),
    ).toHaveLength(0)
  })

  it('returns repeat entries immediately for queues outside the limit', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const master = await createProfiledUser(db, 'master')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await setKhQueueLimit(deps, adminActor, {
      maxActiveQueues: 1,
      limitedQueueKeys: ['summons'],
    })
    const pet = await joinKhQueue(deps, memberActor, { queueKey: 'pet' })
    await setKhQueueRepeat(deps, memberActor, {
      queueKey: 'pet',
      entryId: pet.entryId,
      autoRejoin: true,
    })
    await issueKhReward(deps, await actorOf(db, master.id), {
      queueKey: 'pet',
      entryId: pet.entryId,
    })

    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.pet.items).toContainEqual(
      expect.objectContaining({ userId: member.id, autoRejoin: true }),
    )
    await expect(
      db
        .selectFrom('app.kh_queue_rejoin_waitlist')
        .select('id')
        .where('user_id', '=', member.id)
        .execute(),
    ).resolves.toHaveLength(0)
  })

  it('returns a waiting repeat when its queue is removed from the limit', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const master = await createProfiledUser(db, 'master')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 2 })
    const summons = await joinKhQueue(deps, memberActor, {
      queueKey: 'summons',
    })
    await setKhQueueRepeat(deps, memberActor, {
      queueKey: 'summons',
      entryId: summons.entryId,
      autoRejoin: true,
    })
    const pet = await joinKhQueue(deps, memberActor, { queueKey: 'pet' })
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })
    await issueKhReward(deps, await actorOf(db, master.id), {
      queueKey: 'summons',
      entryId: summons.entryId,
    })
    await expect(
      db
        .selectFrom('app.kh_queue_rejoin_waitlist')
        .select('id')
        .where('user_id', '=', member.id)
        .execute(),
    ).resolves.toHaveLength(1)

    await setKhQueueLimit(deps, adminActor, {
      maxActiveQueues: 1,
      limitedQueueKeys: ['pet'],
    })
    const queues = await listKhQueues(deps, memberActor, {})
    expect(queues.queues.summons.items).toContainEqual(
      expect.objectContaining({ userId: member.id, autoRejoin: true }),
    )
    expect(queues.queues.pet.items).toContainEqual(
      expect.objectContaining({ id: pet.entryId }),
    )
    await expect(
      db
        .selectFrom('app.kh_queue_rejoin_waitlist')
        .select('id')
        .where('user_id', '=', member.id)
        .execute(),
    ).resolves.toHaveLength(0)
  })

  it('records a master issue and exposes history only to administrators and masters', async () => {
    const member = await createProfiledUser(db, 'member')
    const officer = await createProfiledUser(db, 'officer')
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const memberActor = await actorOf(db, member.id)
    const entry = await joinKhQueue(deps, memberActor, { queueKey: 'summons' })

    await issueKhReward(deps, await actorOf(db, master.id), {
      queueKey: 'summons',
      entryId: entry.entryId,
    })

    for (const user of [member, officer]) {
      await expect(
        khRewardHistory(deps, await actorOf(db, user.id), {}),
      ).rejects.toMatchObject({ code: 'forbidden' })
    }
    for (const user of [admin, master]) {
      const history = await khRewardHistory(
        deps,
        await actorOf(db, user.id),
        {},
      )
      expect(history.items[0]).toMatchObject({
        queueKey: 'summons',
        rewardName: 'призывы',
        userId: member.id,
        gameNickname: member.nickname,
      })
      expect(history.items[0]?.issuedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
    }
  })

  it('filters history by inclusive Moscow calendar dates', async () => {
    const admin = await createProfiledUser(db, 'admin')
    await db
      .insertInto('app.kh_reward_history')
      .values([
        {
          queue_key: 'summons',
          user_id: null,
          issued_by: null,
          game_nickname: 'До начала',
          issued_at: '2026-11-25T20:59:59.999Z',
        },
        {
          queue_key: 'pet',
          user_id: null,
          issued_by: null,
          game_nickname: 'Внутри периода',
          issued_at: '2026-11-25T21:00:00.000Z',
        },
        {
          queue_key: 'disc',
          user_id: null,
          issued_by: null,
          game_nickname: 'До конца дня',
          issued_at: '2026-11-26T20:59:59.999Z',
        },
        {
          queue_key: 'disc',
          user_id: null,
          issued_by: null,
          game_nickname: 'После конца',
          issued_at: '2026-11-26T21:00:00.000Z',
        },
      ])
      .execute()

    const history = await khRewardHistory(deps, await actorOf(db, admin.id), {
      dateFrom: '2026-11-26',
      dateTo: '2026-11-26',
    })
    expect(history.items.map((row) => row.gameNickname)).toEqual([
      'До конца дня',
      'Внутри периода',
    ])
  })

  it('pages history by issue time and ID without duplicates', async () => {
    const admin = await createProfiledUser(db, 'admin')
    await db
      .insertInto('app.kh_reward_history')
      .values(
        Array.from({ length: 21 }, (_, index) => ({
          queue_key: 'summons' as const,
          user_id: null,
          issued_by: null,
          game_nickname: `Запись ${index}`,
          issued_at: '2026-11-10T12:00:00.000Z',
        })),
      )
      .execute()

    const actor = await actorOf(db, admin.id)
    const first = await khRewardHistory(deps, actor, {
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
    })
    expect(first.items).toHaveLength(20)
    expect(first.nextCursor).toBeTruthy()
    const second = await khRewardHistory(deps, actor, {
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      cursor: first.nextCursor,
    })
    expect(second.items).toHaveLength(1)
    expect(second.nextCursor).toBeNull()
    expect(first.items.at(-1)?.id).not.toBe(second.items[0]?.id)
  })

  it('rejects an inverted history date range', async () => {
    const admin = await createProfiledUser(db, 'admin')
    await expect(
      khRewardHistory(deps, await actorOf(db, admin.id), {
        dateFrom: '2026-11-27',
        dateTo: '2026-11-26',
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
  })
})

describe('kh queue management', () => {
  it('keeps the new reward in the limit when an older client changes settings', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const actor = await actorOf(db, admin.id)
    const legacy = await getKhQueueSettings(deps, actor, true)
    expect(legacy.limitedQueueKeys).not.toContain('fu_si')
    await setKhQueueLimit(
      deps,
      actor,
      {
        maxActiveQueues: 2,
        limitedQueueKeys: ['summons', 'pet'],
      },
      true,
    )
    await expect(getKhQueueSettings(deps, actor)).resolves.toMatchObject({
      maxActiveQueues: 2,
      limitedQueueKeys: ['summons', 'pet', 'fu_si'],
    })
  })

  it('counts the new reward toward the shared cap', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })
    await joinKhQueue(deps, memberActor, { queueKey: 'fu_si' })
    await expect(
      joinKhQueue(deps, memberActor, { queueKey: 'summons' }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
  })
  it('registers the five new operations on the shared api', () => {
    const routes = createRoutes(deps)
    for (const operation of [
      'kh/eligible-members',
      'kh/add',
      'kh/marks',
      'kh/set-mark',
      'kh/history-columns',
    ]) {
      expect(routes[operation]).toEqual(expect.any(Function))
    }
  })

  it('searches and pages only eligible clan roles', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const officer = await createProfiledUser(db, 'officer')
    const targetAdmin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const applicant = await createProfiledUser(db, 'applicant')
    const reader = await createProfiledUser(db, 'reader')
    const users = await createPageMembers(26)
    const actor = await actorOf(db, admin.id)
    const search = users[0]!.nickname.slice(0, 9)

    const first = await listKhEligibleMembers(deps, actor, { search })
    expect(first.items).toHaveLength(24)
    expect(first.items.every((item) => item.role === 'member')).toBe(true)
    expect(first.nextCursor).toBeTruthy()

    const second = await listKhEligibleMembers(deps, actor, {
      search,
      cursor: first.nextCursor,
    })
    expect(second.items).toHaveLength(2)
    expect(second.nextCursor).toBeNull()
    expect(
      [...first.items, ...second.items].map((item) => item.userId),
    ).toHaveLength(26)

    for (const user of [member, officer, targetAdmin]) {
      const result = await listKhEligibleMembers(deps, actor, {
        search: user.nickname,
      })
      expect(result.items).toContainEqual({
        userId: user.id,
        gameNickname: user.nickname,
        role:
          user === member ? 'member' : user === officer ? 'officer' : 'admin',
      })
    }
    for (const user of [master, applicant, reader]) {
      const result = await listKhEligibleMembers(deps, actor, {
        search: user.nickname,
      })
      expect(result.items).toHaveLength(0)
    }
  })

  it('adds members at the end and enforces duplicates and the shared limit', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const first = await createProfiledUser(db, 'member')
    const target = await createProfiledUser(db, 'officer')
    const limited = await createProfiledUser(db, 'admin')
    const masterTarget = await createProfiledUser(db, 'master')
    const applicantTarget = await createProfiledUser(db, 'applicant')
    const readerTarget = await createProfiledUser(db, 'reader')
    const adminActor = await actorOf(db, admin.id)
    const firstEntry = await joinKhQueue(deps, await actorOf(db, first.id), {
      queueKey: 'summons',
    })
    const noSideEffectsBefore = await khSideEffectCounts()

    const added = await addKhQueueMember(deps, adminActor, {
      queueKey: 'summons',
      userId: target.id,
    })
    expect(added.entryId).toBeTruthy()
    expect(await khSideEffectCounts()).toEqual(noSideEffectsBefore)

    const queue = await listKhQueues(deps, adminActor, {})
    expect(queue.queues.summons.items.map((item) => item.userId)).toEqual([
      first.id,
      target.id,
    ])
    expect(BigInt(queue.queues.summons.items[1]!.id)).toBeGreaterThan(
      BigInt(firstEntry.entryId),
    )
    await expect(
      addKhQueueMember(deps, adminActor, {
        queueKey: 'summons',
        userId: target.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })

    await addKhQueueMember(deps, await actorOf(db, master.id), {
      queueKey: 'pet',
      userId: target.id,
    })
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })
    await joinKhQueue(deps, await actorOf(db, limited.id), { queueKey: 'pet' })
    await expect(
      addKhQueueMember(deps, adminActor, {
        queueKey: 'summons',
        userId: limited.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })

    for (const ineligible of [masterTarget, applicantTarget, readerTarget]) {
      await expect(
        addKhQueueMember(deps, adminActor, {
          queueKey: 'kh_hands',
          userId: ineligible.id,
        }),
      ).rejects.toMatchObject({ code: 'state_conflict' })
    }
  })

  it('serializes a manual add and a self join against one shared queue limit', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const member = await createProfiledUser(db, 'member')
    const adminActor = await actorOf(db, admin.id)
    const memberActor = await actorOf(db, member.id)
    await setKhQueueLimit(deps, adminActor, { maxActiveQueues: 1 })

    const results = await Promise.allSettled([
      addKhQueueMember(deps, adminActor, {
        queueKey: 'summons',
        userId: member.id,
      }),
      joinKhQueue(deps, memberActor, { queueKey: 'pet' }),
    ])

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1)
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1)
    const rows = await db
      .selectFrom('app.kh_queue_entries')
      .select(['queue_key'])
      .where('user_id', '=', member.id)
      .execute()
    expect(rows).toHaveLength(1)
  })

  it('shares profile marks across queues and keeps nickname marks with one entry', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const member = await createProfiledUser(db, 'member')
    const observer = await createProfiledUser(db, 'member')
    const adminActor = await actorOf(db, admin.id)
    const masterActor = await actorOf(db, master.id)
    const memberActor = await actorOf(db, member.id)
    const summons = await joinKhQueue(deps, memberActor, {
      queueKey: 'summons',
    })
    const pet = await joinKhQueue(deps, memberActor, { queueKey: 'pet' })
    const sideEffectsBefore = await khSideEffectCounts()

    await setKhQueueMark(deps, adminActor, {
      target: { kind: 'profile', userId: member.id },
      marked: true,
      title: 'Общая отметка',
      scope: 'all',
    })
    await setKhQueueMark(deps, masterActor, {
      target: { kind: 'profile', userId: member.id },
      marked: true,
      title: 'Только призывы',
      scope: 'queue',
      queueKey: 'summons',
    })
    expect(await khSideEffectCounts()).toEqual(sideEffectsBefore)

    const adminQueue = await listKhQueues(deps, adminActor, {})
    const masterQueue = await listKhQueues(deps, masterActor, {})
    const memberQueue = await listKhQueues(
      deps,
      await actorOf(db, observer.id),
      {},
    )
    expect(
      adminQueue.queues.summons.items.find(
        (item) => item.id === summons.entryId,
      )?.marks,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: 'Общая отметка', scope: 'all' }),
        expect.objectContaining({ title: 'Только призывы', scope: 'queue' }),
      ]),
    )
    expect(
      masterQueue.queues.pet.items.find((item) => item.id === pet.entryId)
        ?.isMarked,
    ).toBe(true)
    expect(
      memberQueue.queues.summons.items.find(
        (item) => item.id === summons.entryId,
      )?.isMarked,
    ).toBe(false)

    const allEntries = [
      ...adminQueue.queues.summons.items,
      ...adminQueue.queues.pet.items,
    ]
    for (const entry of allEntries) {
      await removeKhQueueEntry(deps, adminActor, {
        queueKey: entry.id === summons.entryId ? 'summons' : 'pet',
        entryId: entry.id,
      })
    }

    let marks = await listKhQueueMarks(deps, adminActor)
    expect(marks.items).toContainEqual(
      expect.objectContaining({
        kind: 'profile',
        title: 'Общая отметка',
        scope: 'all',
        queueKey: null,
        userId: member.id,
        gameNickname: member.nickname,
        activeQueueKeys: [],
      }),
    )
    await addKhQueueMember(deps, adminActor, {
      queueKey: 'pet',
      userId: member.id,
    })
    expect(
      (await listKhQueues(deps, masterActor, {})).queues.pet.items[0]?.isMarked,
    ).toBe(true)
    await removeKhQueueEntry(deps, adminActor, {
      queueKey: 'pet',
      entryId: (await listKhQueues(deps, adminActor, {})).queues.pet.items[0]!
        .id,
    })
    const savedMarks = await listKhQueueMarks(deps, adminActor)
    const queueMark = savedMarks.items.find(
      (item) => item.kind === 'profile' && item.title === 'Только призывы',
    )
    const allQueueMark = savedMarks.items.find(
      (item) => item.kind === 'profile' && item.title === 'Общая отметка',
    )
    expect(queueMark?.kind).toBe('profile')
    expect(allQueueMark?.kind).toBe('profile')
    await setKhQueueMark(deps, masterActor, {
      target: { kind: 'profile', userId: member.id },
      marked: false,
      markId: queueMark!.markId,
    })
    expect(
      (await listKhQueueMarks(deps, adminActor)).items.some(
        (item) => item.kind === 'profile' && item.title === 'Общая отметка',
      ),
    ).toBe(true)
    await setKhQueueMark(deps, masterActor, {
      target: { kind: 'profile', userId: member.id },
      marked: false,
      markId: allQueueMark!.markId,
    })

    const nickRows = await db
      .insertInto('app.kh_queue_entries')
      .values([
        {
          queue_key: 'summons',
          user_id: null,
          game_nickname: 'НикБезАккаунта',
        },
        { queue_key: 'pet', user_id: null, game_nickname: 'НикБезАккаунта' },
      ])
      .returning(['id', 'queue_key'])
      .execute()
    const nicknameEntry = nickRows.find((row) => row.queue_key === 'summons')!
    await setKhQueueMark(deps, masterActor, {
      target: { kind: 'entry', entryId: String(nicknameEntry.id) },
      marked: true,
      title: 'Ник только здесь',
      scope: 'queue',
    })

    const nicknameQueues = await listKhQueues(deps, adminActor, {})
    expect(
      nicknameQueues.queues.summons.items.find(
        (item) => item.id === String(nicknameEntry.id),
      )?.isMarked,
    ).toBe(true)
    expect(
      nicknameQueues.queues.pet.items.find(
        (item) => item.gameNickname === 'НикБезАккаунта',
      )?.isMarked,
    ).toBe(false)
    expect((await listKhQueueMarks(deps, masterActor)).items).toContainEqual(
      expect.objectContaining({
        kind: 'entry',
        entryId: String(nicknameEntry.id),
        queueKey: 'summons',
        gameNickname: 'НикБезАккаунта',
        title: 'Ник только здесь',
      }),
    )

    await removeKhQueueEntry(deps, adminActor, {
      queueKey: 'summons',
      entryId: String(nicknameEntry.id),
    })
    marks = await listKhQueueMarks(deps, adminActor)
    expect(marks.items.some((item) => item.kind === 'entry')).toBe(false)
  })

  it('lets staff mark an existing queue entry after its owner becomes a master', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const adminActor = await actorOf(db, admin.id)
    const member = await createProfiledUser(db, 'member')
    const memberActor = await actorOf(db, member.id)
    const entry = await joinKhQueue(deps, memberActor, { queueKey: 'summons' })
    await setRole(deps, adminActor, { userId: member.id, role: 'master' })

    await setKhQueueMark(deps, adminActor, {
      target: { kind: 'profile', userId: member.id },
      marked: true,
    })

    expect(
      (
        await listKhQueues(deps, await actorOf(db, member.id), {})
      ).queues.summons.items.find((item) => item.id === entry.entryId)
        ?.isMarked,
    ).toBe(true)
  })

  it('denies queue-management operations to roles without staff access', async () => {
    const member = await createProfiledUser(db, 'member')
    const officer = await createProfiledUser(db, 'officer')
    const target = await createProfiledUser(db, 'member')
    const memberActor = await actorOf(db, member.id)
    const officerActor = await actorOf(db, officer.id)
    const addBody = { queueKey: 'summons', userId: target.id }
    const markBody = {
      target: { kind: 'profile', userId: target.id },
      marked: true,
    }
    for (const actor of [memberActor, officerActor]) {
      await expect(
        listKhEligibleMembers(deps, actor, {}),
      ).rejects.toMatchObject({
        code: 'forbidden',
      })
      await expect(
        addKhQueueMember(deps, actor, addBody),
      ).rejects.toMatchObject({
        code: 'forbidden',
      })
      await expect(listKhQueueMarks(deps, actor)).rejects.toMatchObject({
        code: 'forbidden',
      })
      await expect(setKhQueueMark(deps, actor, markBody)).rejects.toMatchObject(
        {
          code: 'forbidden',
        },
      )
      await expect(
        khRewardHistoryColumns(deps, actor, {}),
      ).rejects.toMatchObject({
        code: 'forbidden',
      })
    }
    await expect(listKhEligibleMembers(deps, GUEST, {})).rejects.toMatchObject({
      code: 'not_authenticated',
    })
  })

  it('filters history dates and advances each reward column independently', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const commonSummons = Array.from({ length: 21 }, (_, index) => ({
      queue_key: 'summons' as const,
      user_id: null,
      issued_by: null,
      game_nickname: `Выдача ${index}`,
      issued_at: '2026-11-26T12:00:00.000Z',
    }))
    await db
      .insertInto('app.kh_reward_history')
      .values([
        ...commonSummons,
        {
          queue_key: 'summons',
          user_id: null,
          issued_by: null,
          game_nickname: 'На границе начала',
          issued_at: '2026-11-25T21:00:00.000Z',
        },
        {
          queue_key: 'summons',
          user_id: null,
          issued_by: null,
          game_nickname: 'До начала',
          issued_at: '2026-11-25T20:59:59.999Z',
        },
        {
          queue_key: 'pet',
          user_id: null,
          issued_by: null,
          game_nickname: 'Чуть до конца',
          issued_at: '2026-11-26T20:59:59.999Z',
        },
        {
          queue_key: 'pet',
          user_id: null,
          issued_by: null,
          game_nickname: 'После конца',
          issued_at: '2026-11-26T21:00:00.000Z',
        },
      ])
      .execute()

    const actor = await actorOf(db, admin.id)
    const first = await khRewardHistoryColumns(deps, actor, {
      dateFrom: '2026-11-26',
      dateTo: '2026-11-26',
    })
    expect(first.queues.summons.items).toHaveLength(20)
    expect(first.queues.summons.items[0]?.rewardName).toBe('призывы')
    expect(
      first.queues.summons.items.every(
        (row) => row.gameNickname !== 'До начала',
      ),
    ).toBe(true)
    expect(first.queues.pet.items.map((row) => row.gameNickname)).toEqual([
      'Чуть до конца',
    ])
    expect(first.queues.summons.nextCursor).toBeTruthy()

    const second = await khRewardHistoryColumns(deps, actor, {
      dateFrom: '2026-11-26',
      dateTo: '2026-11-26',
      cursors: { summons: first.queues.summons.nextCursor! },
    })
    expect(second.queues.summons.items).toHaveLength(2)
    expect(
      second.queues.summons.items.map((row) => row.gameNickname),
    ).toContain('На границе начала')
    expect(second.queues.summons.nextCursor).toBeNull()
    expect(second.queues.pet.items).toHaveLength(0)
  })
})

async function khSideEffectCounts() {
  const [audit, notifications] = await Promise.all([
    db
      .selectFrom('app.audit_log')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('app.user_notifications')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow(),
  ])
  return {
    audit: Number(audit.count),
    notifications: Number(notifications.count),
  }
}
