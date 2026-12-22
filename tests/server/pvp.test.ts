import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRoutes } from '../../supabase/functions/_shared/app.ts'
import {
  cancelPvpRegistration,
  commitPvpBalance,
  createPvpTeam,
  createPvpTournament,
  updatePvpTournament,
  freezePvpMpiSnapshot,
  startPvpDraft,
  pausePvpDraft,
  resumePvpDraft,
  pickPvpDraftPlayer,
  correctPvpDraftPick,
  autoPickPvpDrafts,
  previewPvpSchedule,
  generatePvpSchedule,
  selectPvpQualifiers,
  recordPvpRound,
  undoPvpMatchWin,
  completePvpTournament,
  configurePvpRewards,
  issuePvpReward,
  confirmPvpRewardReceived,
  getPvpHallOfFame,
  getPvpTournament,
  getPvpPersonalHistory,
  getPvpPersonalMatches,
  getPvpJudgeMatches,
  listPvpTournamentEntries,
  listPvpTournamentTeams,
  listPvpTournamentMatches,
  listPvpDraftPool,
  invitePvpTeamMember,
  leavePvpTeam,
  lockPvpTeamRoster,
  replaceLockedPvpMember,
  respondPvpTeamRequest,
  setPvpTeamReady,
  transferPvpCaptain,
  publishPvpTournament,
  previewPvpBalance,
  registerPvpPlayer,
  removePvpRegistration,
  transitionPvpTournament,
} from '../../supabase/functions/_shared/pvp/service.ts'
import {
  savePvpNotifications,
  deliverPvpNotifications,
} from '../../supabase/functions/_shared/pvp/notifications.ts'
import { withTransaction } from '../../supabase/functions/_shared/db/client.ts'
import type { Json } from '../../supabase/functions/_shared/db/database.types.ts'
import { fakeMax, fakeTelegram, fakeVk } from './support.ts'
import {
  actorOf,
  createProfiledUser,
  resetAppData,
  testDb,
  testDeps,
} from './support.ts'

const db = testDb()
const baseDeps = testDeps(db)
let now = new Date('2027-01-01T10:00:00.000Z')
const deps = { ...baseDeps, now: () => now }
const routes = createRoutes(deps)
let classBaselinesBeforeTest: NonNullable<Json> | null = null

beforeEach(async () => {
  const config = await db
    .selectFrom('app.pvp_mpi_formula_configs')
    .select('class_baselines')
    .where('formula_version', '=', 'mpi-v2')
    .executeTakeFirst()
  classBaselinesBeforeTest = config?.class_baselines ?? null
  now = new Date('2027-01-01T10:00:00.000Z')
  await resetAppData(db)
})
afterEach(async () => {
  if (classBaselinesBeforeTest !== null) {
    await db
      .updateTable('app.pvp_mpi_formula_configs')
      .set({ class_baselines: classBaselinesBeforeTest })
      .where('formula_version', '=', 'mpi-v2')
      .execute()
  }
})
afterAll(() => db.destroy())

const tournament = {
  format: '3x3' as const,
  title: 'Тестовый турнир',
  startsAt: '2027-01-01T14:00:00.000Z',
  registrationClosesAt: '2027-01-01T13:00:00.000Z',
}

function callPvp(
  operation: string,
  actor: Awaited<ReturnType<typeof actorOf>>,
  body: unknown,
) {
  const route = routes[operation]
  expect(route, `${operation} is registered`).toBeTypeOf('function')
  return route!({ actor, body, headers: new Headers() })
}

function tournamentUpdateBody(
  tournamentId: string,
  expectedVersion: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    tournamentId,
    expectedVersion,
    title: 'Исправленный турнир',
    description: 'Новое описание',
    location: 'Новая площадка',
    teamLimit: 16,
    participantLimit: 50,
    startsAt: '2027-01-02T18:00:00.000Z',
    registrationClosesAt: '2027-01-02T17:00:00.000Z',
    ...overrides,
  }
}

describe('Murr Arena tournament details and deletion', () => {
  it('returns live v2 stats then preserves frozen stats and MPI', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const playerUser = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, organizerUser.id)
    const player = await actorOf(db, playerUser.id)
    const baseline = { pa: 100, pz: 200, bu: 300, bd: 400, hp: 500 }
    const config = await db
      .selectFrom('app.pvp_mpi_formula_configs')
      .select('class_baselines')
      .where('formula_version', '=', 'mpi-v2')
      .executeTakeFirstOrThrow()
    await db
      .updateTable('app.pvp_mpi_formula_configs')
      .set({
        class_baselines: {
          ...(config.class_baselines as Record<string, unknown>),
          Оборотень: baseline,
          Друид: baseline,
        },
      })
      .where('formula_version', '=', 'mpi-v2')
      .execute()
    await db
      .updateTable('app.profiles')
      .set(baseline)
      .where('id', '=', playerUser.id)
      .execute()
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    await registerPvpPlayer(deps, player, {
      tournamentId: draft.id,
      consent: true,
    })
    await db
      .updateTable('app.profiles')
      .set({ game_nickname: 'Changed', class_id: 2 })
      .where('id', '=', playerUser.id)
      .execute()
    const live = await listPvpTournamentEntries(deps, player, {
      tournamentId: draft.id,
      limit: 10,
    })
    expect(live.items[0]).toMatchObject({
      character_name: 'Changed',
      character_class: 'Друид',
      pa: 100,
      pz: 200,
    })
    expect(live.items[0]?.mpi).toBeCloseTo(1000)
    await freezePvpMpiSnapshot(deps, organizer, { tournamentId: draft.id })
    await db
      .updateTable('app.profiles')
      .set({ pa: 999, game_nickname: 'Updated', class_id: 1 })
      .where('id', '=', playerUser.id)
      .execute()
    const frozen = await listPvpTournamentEntries(deps, player, {
      tournamentId: draft.id,
      limit: 10,
    })
    expect(frozen.items[0]).toMatchObject({
      pa: 100,
      pz: 200,
      character_name: 'Changed',
      character_class: 'Друид',
      mpi_formula_version: 'mpi-v2',
    })
    expect(frozen.items[0]?.mpi).toBeCloseTo(1000)
    await db
      .updateTable('app.pvp_registrations')
      .set({
        mpi_snapshot: {
          formulaVersion: 'mpi-v1',
          characterName: 'Historical',
          characterClass: 'Жрец',
          stats: { pa: 42, pz: 43, bu: 44, bd: 45, hp: 46 },
          mpi: 321,
        },
      })
      .where('tournament_id', '=', draft.id)
      .where('profile_id', '=', playerUser.id)
      .execute()
    const historical = await listPvpTournamentEntries(deps, player, {
      tournamentId: draft.id,
      limit: 10,
    })
    expect(historical.items[0]).toMatchObject({
      pa: 42,
      pz: 43,
      character_name: 'Historical',
      character_class: 'Жрец',
      mpi: 321,
      mpi_formula_version: 'mpi-v1',
    })

    const lateUser = await createProfiledUser(db, 'member')
    const lateActor = await actorOf(db, lateUser.id)
    await db
      .updateTable('app.profiles')
      .set({ class_id: 1, pa: 100, pz: 200, bu: 300, bd: 400, hp: 500 })
      .where('id', '=', lateUser.id)
      .execute()
    await registerPvpPlayer(deps, lateActor, {
      tournamentId: draft.id,
      consent: true,
    })
    await db
      .updateTable('app.profiles')
      .set({ pa: 999 })
      .where('id', '=', lateUser.id)
      .execute()
    const lateEntry = await listPvpTournamentEntries(deps, lateActor, {
      tournamentId: draft.id,
      limit: 10,
    })
    expect(lateEntry.items[1]).toMatchObject({ pa: null, pz: null, mpi: null })
    await freezePvpMpiSnapshot(deps, organizer, { tournamentId: draft.id })
    const refrozen = await listPvpTournamentEntries(deps, lateActor, {
      tournamentId: draft.id,
      limit: 10,
    })
    expect(refrozen.items[1]).toMatchObject({
      pa: 999,
      mpi_formula_version: 'mpi-v2',
    })
    expect(refrozen.items[1]?.mpi).toBeGreaterThan(0)
  })

  it('returns the current player registration and whether a match has started', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const participantUser = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, organizerUser.id)
    const participant = await actorOf(db, participantUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: created.id })

    const beforeRegistration = await getPvpTournament(deps, participant, {
      tournamentId: created.id,
    })
    expect(beforeRegistration).toMatchObject({
      current_user_registered: false,
      current_user_can_cancel_registration: false,
      has_started_match: false,
      registration_open: true,
      registration_count: 0,
    })

    await registerPvpPlayer(deps, participant, {
      tournamentId: created.id,
      consent: true,
    })
    const afterRegistration = await getPvpTournament(deps, participant, {
      tournamentId: created.id,
    })
    expect(afterRegistration).toMatchObject({
      current_user_registered: true,
      current_user_can_cancel_registration: true,
      has_started_match: false,
      registration_open: true,
      registration_count: 1,
    })
  })

  it('deletes a pre-start tournament and its records while retaining the audit without sending notices', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const participantUser = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, organizerUser.id)
    const participant = await actorOf(db, participantUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: created.id })
    await registerPvpPlayer(deps, participant, {
      tournamentId: created.id,
      consent: true,
    })
    const team = await createPvpTeam(deps, participant, {
      tournamentId: created.id,
      name: 'Команда перед удалением',
    })
    const match = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: created.id,
        stage: 'group',
        round_no: 1,
        match_no: 1,
        team_a_id: team.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await db
      .insertInto('app.pvp_match_lineups')
      .values({
        match_id: match.id,
        team_id: team.id,
        profile_id: participantUser.id,
      })
      .execute()
    const notificationsBefore = await db
      .selectFrom('app.user_notifications')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()

    const result = await callPvp('pvp/tournament-delete', organizer, {
      tournamentId: created.id,
    })

    expect(result).toEqual({ deleted: true })
    expect(
      await db
        .selectFrom('app.pvp_tournaments')
        .select('id')
        .where('id', '=', created.id)
        .execute(),
    ).toHaveLength(0)
    expect(
      await db
        .selectFrom('app.pvp_registrations')
        .select('id')
        .where('tournament_id', '=', created.id)
        .execute(),
    ).toHaveLength(0)
    expect(
      await db
        .selectFrom('app.pvp_teams')
        .select('id')
        .where('tournament_id', '=', created.id)
        .execute(),
    ).toHaveLength(0)
    expect(
      await db
        .selectFrom('app.pvp_matches')
        .select('id')
        .where('tournament_id', '=', created.id)
        .execute(),
    ).toHaveLength(0)
    const auditRows = await db
      .selectFrom('app.pvp_audit')
      .select(['action', 'tournament_id', 'target_id'])
      .where('target_id', '=', created.id)
      .execute()
    expect(auditRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'created',
          tournament_id: null,
          target_id: created.id,
        }),
        expect.objectContaining({
          action: 'deleted',
          tournament_id: null,
          target_id: created.id,
        }),
      ]),
    )
    const notificationsAfter = await db
      .selectFrom('app.user_notifications')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()
    expect(notificationsAfter.count).toBe(notificationsBefore.count)
  })

  it('rejects deletion after a match started even when the tournament was later cancelled', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)
    const startedAt = now.toISOString()
    await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: created.id,
        stage: 'group',
        round_no: 1,
        match_no: 1,
        status: 'cancelled',
        started_at: startedAt,
      })
      .execute()
    await db
      .updateTable('app.pvp_tournaments')
      .set({ state: 'cancelled' })
      .where('id', '=', created.id)
      .execute()

    await expect(
      callPvp('pvp/tournament-delete', organizer, {
        tournamentId: created.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
  })

  it('allows deletion after the scheduled tournament start when no match was recorded', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)
    now = new Date('2027-01-01T14:00:00.000Z')

    await expect(
      callPvp('pvp/tournament-delete', organizer, {
        tournamentId: created.id,
      }),
    ).resolves.toEqual({ deleted: true })
  })

  it('rejects tournament deletion by a member without organizer permission', async () => {
    const memberUser = await createProfiledUser(db, 'member')
    const organizerUser = await createProfiledUser(db, 'admin')
    const member = await actorOf(db, memberUser.id)
    const organizer = await actorOf(db, organizerUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)

    await expect(
      callPvp('pvp/tournament-delete', member, {
        tournamentId: created.id,
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('Murr Arena tournament lifecycle', () => {
  it('lists only eligible tournament managers and marks the current manager', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const managerOfficer = await createProfiledUser(db, 'officer', {
      officerPermissions: ['pvp.manage'],
    })
    const otherOfficer = await createProfiledUser(db, 'officer', {
      officerPermissions: [],
    })
    const member = await createProfiledUser(db, 'member')

    const result = (await callPvp(
      'pvp/eligible-organizers',
      await actorOf(db, admin.id),
      {},
    )) as { currentProfileId: string; items: Array<{ id: string }> }

    expect(result).toMatchObject({ currentProfileId: admin.id })
    expect(result.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([admin.id, master.id, managerOfficer.id]),
    )
    expect(result.items.map((item: { id: string }) => item.id)).not.toEqual(
      expect.arrayContaining([otherOfficer.id, member.id]),
    )
  })

  it('saves formation method and responsible manager while preserving old-client defaults', async () => {
    const admin = await createProfiledUser(db, 'admin')
    const master = await createProfiledUser(db, 'master')
    const member = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, admin.id)
    const masterId = master.id

    const defaultDraft = await createPvpTournament(deps, organizer, tournament)
    expect(defaultDraft.settings).toMatchObject({
      teamFormation: 'mpi',
      responsibleProfileId: admin.id,
    })

    const manualDraft = await createPvpTournament(deps, organizer, {
      ...tournament,
      teamFormation: 'manual',
      responsibleProfileId: masterId,
    })
    expect(manualDraft.settings).toMatchObject({
      teamFormation: 'manual',
      responsibleProfileId: masterId,
    })

    await expect(
      createPvpTournament(deps, organizer, {
        ...tournament,
        responsibleProfileId: member.id,
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })

    const updated = await updatePvpTournament(deps, organizer, {
      tournamentId: manualDraft.id,
      expectedVersion: manualDraft.version,
      title: manualDraft.title,
      description: '',
      location: '',
      teamLimit: manualDraft.team_limit,
      participantLimit: manualDraft.participant_limit,
      startsAt: '2027-01-01T14:00:00.000Z',
      registrationClosesAt: '2027-01-01T13:00:00.000Z',
    })
    expect(updated.settings).toMatchObject({
      teamFormation: 'manual',
      responsibleProfileId: masterId,
    })
  })

  it('saves an optional reward plan when creating and updating a draft', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const firstPlan = [
      {
        place: 1,
        description: 'Первое место',
        kind: 'currency' as const,
        quantity: 300_000_000,
        distribution: 'team' as const,
      },
    ]
    const secondPlan = [
      {
        place: 2,
        description: 'Второе место',
        kind: 'currency' as const,
        quantity: 150_000_000,
        distribution: 'per_player' as const,
      },
    ]
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      rewards: firstPlan,
    })
    expect(draft.settings).toMatchObject({ rewards: firstPlan })

    const updated = await updatePvpTournament(deps, organizer, {
      tournamentId: draft.id,
      expectedVersion: draft.version,
      title: draft.title,
      description: '',
      location: '',
      teamLimit: draft.team_limit,
      participantLimit: draft.participant_limit,
      startsAt: '2027-01-01T14:00:00.000Z',
      registrationClosesAt: '2027-01-01T13:00:00.000Z',
      rewards: secondPlan,
    })
    expect(updated.settings).toMatchObject({ rewards: secondPlan })

    const legacyUpdate = await updatePvpTournament(deps, organizer, {
      tournamentId: draft.id,
      expectedVersion: updated.version,
      title: draft.title,
      description: '',
      location: '',
      teamLimit: draft.team_limit,
      participantLimit: draft.participant_limit,
      startsAt: '2027-01-01T14:00:00.000Z',
      registrationClosesAt: '2027-01-01T13:00:00.000Z',
    })
    expect(legacyUpdate.settings).toMatchObject({ rewards: secondPlan })

    const cleared = await updatePvpTournament(deps, organizer, {
      tournamentId: draft.id,
      expectedVersion: legacyUpdate.version,
      title: draft.title,
      description: '',
      location: '',
      teamLimit: draft.team_limit,
      participantLimit: draft.participant_limit,
      startsAt: '2027-01-01T14:00:00.000Z',
      registrationClosesAt: '2027-01-01T13:00:00.000Z',
      rewards: [],
    })
    expect(cleared.settings).toMatchObject({ rewards: [] })
  })

  it('allows an organizer to edit every draft field', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    const updated = await updatePvpTournament(deps, organizer, {
      tournamentId: draft.id,
      expectedVersion: draft.version,
      title: 'Обновлённый турнир',
      description: 'Новое описание',
      location: 'Город свободы',
      teamLimit: 12,
      participantLimit: 36,
      startsAt: '2027-01-02T18:00:00.000Z',
      registrationClosesAt: '2027-01-02T17:00:00.000Z',
    })
    expect(updated.title).toBe('Обновлённый турнир')
    expect(updated.team_limit).toBe(12)
    expect(updated.participant_limit).toBe(36)
    expect(updated.settings).toMatchObject({
      description: 'Новое описание',
      location: 'Город свободы',
    })
    expect(updated.state).toBe('draft')
  })

  it('allows an organizer to edit every setting during open registration and records an audit without notices', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const responsible = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const rewardPlan = [
      {
        place: 1,
        description: 'Победителям',
        kind: 'currency' as const,
        quantity: 250_000,
        distribution: 'team' as const,
      },
    ]
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      rewards: rewardPlan,
    })
    const opened = await publishPvpTournament(deps, organizer, {
      tournamentId: draft.id,
    })
    const noticesBefore = await db
      .selectFrom('app.user_notifications')
      .select('id')
      .execute()
    const nextRewards = [
      {
        place: 2,
        description: 'Серебро',
        kind: 'item' as const,
        quantity: 2,
        distribution: 'per_player' as const,
      },
    ]

    await callPvp(
      'pvp/tournament-update',
      organizer,
      tournamentUpdateBody(draft.id, opened.version, {
        title: 'Изменённый турнир',
        teamLimit: 12,
        participantLimit: 36,
        teamFormation: 'manual',
        responsibleProfileId: responsible.id,
        rewards: nextRewards,
      }),
    )

    const updated = await db
      .selectFrom('app.pvp_tournaments')
      .selectAll()
      .where('id', '=', draft.id)
      .executeTakeFirstOrThrow()
    expect(updated).toMatchObject({
      title: 'Изменённый турнир',
      state: 'registration',
      team_limit: 12,
      participant_limit: 36,
      settings: {
        description: 'Новое описание',
        location: 'Новая площадка',
        teamFormation: 'manual',
        responsibleProfileId: responsible.id,
        rewards: nextRewards,
      },
    })
    expect(new Date(updated.starts_at).toISOString()).toBe(
      '2027-01-02T18:00:00.000Z',
    )
    expect(new Date(updated.registration_closes_at).toISOString()).toBe(
      '2027-01-02T17:00:00.000Z',
    )
    expect(
      await db
        .selectFrom('app.pvp_audit')
        .select('id')
        .where('tournament_id', '=', draft.id)
        .where('action', '=', 'updated')
        .execute(),
    ).toHaveLength(1)
    expect(
      await db.selectFrom('app.user_notifications').select('id').execute(),
    ).toHaveLength(noticesBefore.length)
  })

  it('rejects a participant limit below current registrations without changing data', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 7 }, () => createProfiledUser(db, 'member')),
    )
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      participantLimit: 8,
    })
    const opened = await publishPvpTournament(deps, organizer, {
      tournamentId: draft.id,
    })
    for (const player of players) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }

    await expect(
      callPvp(
        'pvp/tournament-update',
        organizer,
        tournamentUpdateBody(draft.id, opened.version, {
          title: 'Не должно сохраниться',
          participantLimit: 6,
        }),
      ),
    ).rejects.toMatchObject({
      code: 'validation_failed',
      fields: { participantLimit: 'below_registrations:7' },
    })
    expect(
      await db
        .selectFrom('app.pvp_tournaments')
        .select(['title', 'participant_limit', 'version'])
        .where('id', '=', draft.id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({
      title: draft.title,
      participant_limit: 8,
      version: opened.version,
    })
  })

  it('rejects a team limit below existing teams without changing data', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 3 }, () => createProfiledUser(db, 'member')),
    )
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      teamLimit: 3,
      participantLimit: 12,
    })
    const opened = await publishPvpTournament(deps, organizer, {
      tournamentId: draft.id,
    })
    for (const player of players) {
      const actor = await actorOf(db, player.id)
      await registerPvpPlayer(deps, actor, {
        tournamentId: draft.id,
        consent: true,
      })
      await createPvpTeam(deps, actor, {
        tournamentId: draft.id,
        name: `Команда ${player.id}`,
      })
    }

    await expect(
      callPvp(
        'pvp/tournament-update',
        organizer,
        tournamentUpdateBody(draft.id, opened.version, {
          title: 'Не должно сохраниться',
          teamLimit: 2,
        }),
      ),
    ).rejects.toMatchObject({
      code: 'validation_failed',
      fields: { teamLimit: 'below_teams:3' },
    })
    expect(
      await db
        .selectFrom('app.pvp_tournaments')
        .select(['title', 'team_limit', 'version'])
        .where('id', '=', draft.id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({
      title: draft.title,
      team_limit: 3,
      version: opened.version,
    })
  })

  it('preserves teams when the formation method changes during open registration', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const captainUser = await createProfiledUser(db, 'member')
    const captain = await actorOf(db, captainUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    const opened = await publishPvpTournament(deps, organizer, {
      tournamentId: draft.id,
    })
    await registerPvpPlayer(deps, captain, {
      tournamentId: draft.id,
      consent: true,
    })
    const team = await createPvpTeam(deps, captain, {
      tournamentId: draft.id,
      name: 'Сохранённая команда',
    })

    await callPvp(
      'pvp/tournament-update',
      organizer,
      tournamentUpdateBody(draft.id, opened.version, {
        teamFormation: 'manual',
      }),
    )

    expect(
      await db
        .selectFrom('app.pvp_teams')
        .select(['id', 'name'])
        .where('tournament_id', '=', draft.id)
        .execute(),
    ).toEqual([{ id: team.id, name: 'Сохранённая команда' }])
    expect(
      (
        await db
          .selectFrom('app.pvp_tournaments')
          .select('settings')
          .where('id', '=', draft.id)
          .executeTakeFirstOrThrow()
      ).settings,
    ).toMatchObject({ teamFormation: 'manual' })
  })

  it('rejects an expired registration or stale tournament version', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    const opened = await publishPvpTournament(deps, organizer, {
      tournamentId: draft.id,
    })
    const body = tournamentUpdateBody(draft.id, opened.version)

    now = new Date('2027-01-01T13:00:00.000Z')
    await expect(
      callPvp('pvp/tournament-update', organizer, body),
    ).rejects.toMatchObject({ code: 'state_conflict' })

    now = new Date('2027-01-01T10:00:00.000Z')
    await expect(
      callPvp(
        'pvp/tournament-update',
        organizer,
        tournamentUpdateBody(draft.id, opened.version - 1),
      ),
    ).rejects.toMatchObject({ code: 'state_conflict' })
  })

  it('serializes a concurrent registration and participant limit update', async () => {
    const organizerUser = await createProfiledUser(db, 'admin')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 7 }, () => createProfiledUser(db, 'member')),
    )
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      participantLimit: 7,
    })
    const opened = await publishPvpTournament(deps, organizer, {
      tournamentId: draft.id,
    })
    for (const player of players.slice(0, 6)) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }

    const results = await Promise.allSettled([
      registerPvpPlayer(deps, await actorOf(db, players[6]!.id), {
        tournamentId: draft.id,
        consent: true,
      }),
      callPvp(
        'pvp/tournament-update',
        organizer,
        tournamentUpdateBody(draft.id, opened.version, {
          participantLimit: 6,
        }),
      ),
    ])
    const current = await db
      .selectFrom('app.pvp_tournaments')
      .select('participant_limit')
      .where('id', '=', draft.id)
      .executeTakeFirstOrThrow()
    const registrationCount = await db
      .selectFrom('app.pvp_registrations')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('tournament_id', '=', draft.id)
      .executeTakeFirstOrThrow()

    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1)
    expect(Number(registrationCount.count)).toBeLessThanOrEqual(
      current.participant_limit,
    )
  })

  it('stores deduplicated bell notices and delivers to active linked channels independently', async () => {
    const actorUser = await createProfiledUser(db, 'member')
    const threeChannelUser = await createProfiledUser(db, 'member')
    const telegramOnlyUser = await createProfiledUser(db, 'member')
    const blockedUser = await createProfiledUser(db, 'member')
    const at = now.toISOString()
    for (const [user, telegramId, chatId] of [
      [threeChannelUser, 910001, 920001],
      [telegramOnlyUser, 910002, 920002],
      [blockedUser, 910003, 920003],
    ] as const) {
      await db
        .insertInto('app.telegram_links')
        .values({
          user_id: user.id,
          telegram_user_id: telegramId,
          chat_id: chatId,
          display_name: 'Игрок',
          linked_at: at,
          blocked_at: user.id === blockedUser.id ? at : null,
        })
        .execute()
    }
    await db
      .insertInto('app.max_links')
      .values({
        user_id: threeChannelUser.id,
        max_user_id: 930001,
        chat_id: 940001,
        display_name: 'Игрок MAX',
        linked_at: at,
      })
      .execute()
    await db
      .insertInto('app.vk_links')
      .values({
        user_id: threeChannelUser.id,
        vk_user_id: 950001,
        chat_id: 960001,
        display_name: 'Игрок VK',
        linked_at: at,
      })
      .execute()
    const telegram = fakeTelegram()
    const max = fakeMax()
    const vk = fakeVk()
    const notice = {
      kind: 'pvp_registration_open' as const,
      title: 'Открыта регистрация',
      body: 'Запись на Murr Arena уже доступна.',
      source: { kind: 'pvp_registration_open', id: 'notice-source-1' },
      target: { kind: 'pvp_tournament', id: 'tournament-1' },
    }
    const queued = await withTransaction(db, (tx) =>
      savePvpNotifications(tx, {
        ...notice,
        actorId: actorUser.id,
        recipientIds: [actorUser.id, threeChannelUser.id],
      }),
    )
    expect(queued.map((item) => item.recipientId)).toEqual([
      threeChannelUser.id,
    ])
    const repeated = await withTransaction(db, (tx) =>
      savePvpNotifications(tx, {
        ...notice,
        actorId: actorUser.id,
        recipientIds: [actorUser.id, threeChannelUser.id],
      }),
    )
    expect(repeated).toEqual([])

    const allChannels = await withTransaction(db, (tx) =>
      savePvpNotifications(tx, {
        ...notice,
        source: { kind: 'pvp_registration_open', id: 'notice-source-2' },
        actorId: null,
        recipientIds: [
          threeChannelUser.id,
          telegramOnlyUser.id,
          blockedUser.id,
        ],
      }),
    )
    telegram.blocked.add(920002)
    let maxAttempts = 0
    max.max.gateway.sendText = async () => {
      maxAttempts += 1
      throw new Error('test-token-and-private-message-body')
    }
    const originalWarn = console.warn
    const warnings: unknown[][] = []
    console.warn = (...args: unknown[]) => warnings.push(args)
    try {
      await deliverPvpNotifications(
        { ...baseDeps, telegram: telegram.telegram, max: max.max, vk: vk.vk },
        allChannels,
      )
    } finally {
      console.warn = originalWarn
    }
    expect(
      telegram.calls.filter((call) => call.method === 'sendText'),
    ).toHaveLength(2)
    expect(maxAttempts).toBe(1)
    expect(vk.calls.filter((call) => call.method === 'send')).toHaveLength(1)
    expect(warnings).toEqual([
      [
        'Arena personal message delivery failed',
        { channel: 'max', status: 'error' },
      ],
    ])
    expect(JSON.stringify(warnings)).not.toContain('test-token')
    expect(
      await db
        .selectFrom('app.user_notifications')
        .select('id')
        .where('kind', '=', 'pvp_registration_open')
        .execute(),
    ).toHaveLength(4)
    expect(
      (
        await db
          .selectFrom('app.telegram_links')
          .select('blocked_at')
          .where('user_id', '=', telegramOnlyUser.id)
          .executeTakeFirstOrThrow()
      ).blocked_at,
    ).not.toBeNull()
  })

  it('lets an organizer close registration early into team formation', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    now = new Date('2027-01-01T12:59:00.000Z')

    await expect(
      transitionPvpTournament(deps, organizer, {
        tournamentId: draft.id,
        state: 'check_in',
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    await expect(
      transitionPvpTournament(deps, organizer, {
        tournamentId: draft.id,
        state: 'team_formation',
      }),
    ).resolves.toMatchObject({ state: 'team_formation' })
  })

  it('lets an organizer select group qualifiers only after every group match is approved', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)
    const teams = [] as Array<{ id: string }>
    for (let index = 1; index <= 4; index += 1) {
      teams.push(
        await db
          .insertInto('app.pvp_teams')
          .values({
            tournament_id: created.id,
            name: `Группа ${index}`,
            status: 'locked',
            created_by: organizerUser.id,
          })
          .returning('id')
          .executeTakeFirstOrThrow(),
      )
    }
    const groupOne = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: created.id,
        stage: 'group-1',
        round_no: 1,
        match_no: 1,
        team_a_id: teams[0]!.id,
        team_b_id: teams[1]!.id,
        winner_team_id: teams[0]!.id,
        status: 'approved',
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: created.id,
        stage: 'group-2',
        round_no: 1,
        match_no: 1,
        team_a_id: teams[2]!.id,
        team_b_id: teams[3]!.id,
        winner_team_id: teams[2]!.id,
        status: 'pending_approval',
      })
      .execute()
    const playoff = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: created.id,
        stage: 'playoff',
        round_no: 1,
        match_no: 1,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await db
      .updateTable('app.pvp_tournaments')
      .set({
        state: 'scheduled',
        settings: {
          schedule: {
            system: 'groups_playoffs',
            groups: {
              group1: [teams[0]!.id, teams[1]!.id],
              group2: [teams[2]!.id, teams[3]!.id],
            },
            groupCount: 2,
            qualifiersPerGroup: 1,
            qualifiersSelected: false,
          },
        },
      })
      .where('id', '=', created.id)
      .execute()

    await expect(
      selectPvpQualifiers(deps, organizer, {
        tournamentId: created.id,
        groups: { group1: [teams[0]!.id], group2: [teams[2]!.id] },
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await db
      .updateTable('app.pvp_matches')
      .set({ status: 'approved' })
      .where(
        'id',
        '=',
        (
          await db
            .selectFrom('app.pvp_matches')
            .select('id')
            .where('tournament_id', '=', created.id)
            .where('stage', '=', 'group-2')
            .executeTakeFirstOrThrow()
        ).id,
      )
      .execute()
    const result = await selectPvpQualifiers(deps, organizer, {
      tournamentId: created.id,
      groups: { group1: [teams[0]!.id], group2: [teams[2]!.id] },
    })
    expect(result).toEqual({ selected: 2 })
    expect(
      await db
        .selectFrom('app.pvp_matches')
        .select(['team_a_id', 'team_b_id'])
        .where('id', '=', playoff.id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ team_a_id: teams[0]!.id, team_b_id: teams[2]!.id })
    await expect(
      selectPvpQualifiers(deps, organizer, {
        tournamentId: created.id,
        groups: { group1: [teams[0]!.id], group2: [teams[2]!.id] },
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    expect(groupOne.id).toBeTruthy()
  })

  it('paginates bounded Arena collections and scopes personal and judge match lists', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const playerOne = await createProfiledUser(db, 'member')
    const playerTwo = await createProfiledUser(db, 'member')
    const judge = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, organizerUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)
    for (const [index, player] of [playerOne, playerTwo].entries()) {
      await db
        .insertInto('app.pvp_registrations')
        .values({
          tournament_id: created.id,
          profile_id: player.id,
          character_name: `Игрок${index + 1}`,
          character_class: 'Воин',
        })
        .execute()
    }
    const teamOne = await db
      .insertInto('app.pvp_teams')
      .values({
        tournament_id: created.id,
        name: 'Первые',
        created_by: organizerUser.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    const teamTwo = await db
      .insertInto('app.pvp_teams')
      .values({
        tournament_id: created.id,
        name: 'Вторые',
        created_by: organizerUser.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await db
      .insertInto('app.pvp_team_members')
      .values({
        tournament_id: created.id,
        team_id: teamOne.id,
        profile_id: playerOne.id,
        position: 'captain',
      })
      .execute()
    const match = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: created.id,
        stage: 'round_robin',
        round_no: 1,
        match_no: 1,
        team_a_id: teamOne.id,
        team_b_id: teamTwo.id,
        judge_id: judge.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await db
      .insertInto('app.pvp_match_lineups')
      .values({
        match_id: match.id,
        profile_id: playerOne.id,
        team_id: teamOne.id,
      })
      .execute()
    const first = await listPvpTournamentEntries(deps, organizer, {
      tournamentId: created.id,
      limit: 1,
    })
    expect(first.items).toHaveLength(1)
    expect(first.nextCursor).toBeTruthy()
    const second = await listPvpTournamentEntries(deps, organizer, {
      tournamentId: created.id,
      limit: 1,
      cursor: first.nextCursor,
    })
    expect(second.items).toHaveLength(1)
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id)
    const teamPage = await listPvpTournamentTeams(deps, organizer, {
      tournamentId: created.id,
      limit: 1,
    })
    expect(teamPage.nextCursor).toBeTruthy()
    expect(
      teamPage.items.find((item) => item.id === teamOne.id)?.members,
    ).toEqual([
      expect.objectContaining({
        profile_id: playerOne.id,
        character_name: 'Игрок1',
        character_class: 'Воин',
        mpi: null,
      }),
    ])
    expect(
      (
        await listPvpTournamentMatches(deps, organizer, {
          tournamentId: created.id,
          limit: 1,
        })
      ).items,
    ).toHaveLength(1)
    expect(
      (
        await listPvpDraftPool(deps, organizer, {
          tournamentId: created.id,
          limit: 1,
        })
      ).items,
    ).toHaveLength(1)
    expect(
      (
        await getPvpPersonalMatches(deps, await actorOf(db, playerOne.id), {
          limit: 5,
        })
      ).items,
    ).toHaveLength(1)
    expect(
      (
        await getPvpJudgeMatches(deps, await actorOf(db, judge.id), {
          limit: 5,
        })
      ).items,
    ).toHaveLength(1)
    await expect(
      listPvpTournamentEntries(deps, organizer, {
        tournamentId: created.id,
        limit: 1,
        cursor: 'bad',
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    await expect(
      getPvpPersonalMatches(deps, organizer, { limit: 101 }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
  })

  it('stores final places and waits for every real match and dispute before completion', async () => {
    const organizerUser = await createProfiledUser(db, 'officer', {
      officerPermissions: ['pvp.manage'],
    })
    const playerOne = await createProfiledUser(db, 'member')
    const playerTwo = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    const teamOne = await db
      .insertInto('app.pvp_teams')
      .values({
        tournament_id: draft.id,
        name: 'Команда 1',
        created_by: organizerUser.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    const teamTwo = await db
      .insertInto('app.pvp_teams')
      .values({
        tournament_id: draft.id,
        name: 'Команда 2',
        created_by: organizerUser.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await db
      .insertInto('app.pvp_team_members')
      .values({
        tournament_id: draft.id,
        team_id: teamOne.id,
        profile_id: playerOne.id,
        position: 'captain',
      })
      .execute()
    await db
      .insertInto('app.pvp_team_members')
      .values({
        tournament_id: draft.id,
        team_id: teamTwo.id,
        profile_id: playerTwo.id,
        position: 'captain',
      })
      .execute()
    const match = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: draft.id,
        stage: 'round_robin',
        round_no: 1,
        match_no: 1,
        team_a_id: teamOne.id,
        team_b_id: teamTwo.id,
        status: 'pending_approval',
        winner_team_id: teamOne.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()

    await expect(
      completePvpTournament(deps, organizer, { tournamentId: draft.id }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await db
      .updateTable('app.pvp_matches')
      .set({ status: 'approved' })
      .where('id', '=', match.id)
      .execute()
    await db
      .updateTable('app.pvp_teams')
      .set({ status: 'locked' })
      .where('tournament_id', '=', draft.id)
      .execute()
    await db
      .updateTable('app.pvp_tournaments')
      .set({ state: 'running' })
      .where('id', '=', draft.id)
      .execute()
    await db
      .insertInto('app.pvp_disputes')
      .values({
        tournament_id: draft.id,
        match_id: match.id,
        opened_by: playerTwo.id,
        reason: 'Проверка спорного результата',
      })
      .execute()
    await expect(
      completePvpTournament(deps, organizer, { tournamentId: draft.id }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await db
      .updateTable('app.pvp_disputes')
      .set({ state: 'resolved' })
      .where('match_id', '=', match.id)
      .execute()
    await expect(
      transitionPvpTournament(deps, organizer, {
        tournamentId: draft.id,
        state: 'completed',
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await configurePvpRewards(deps, organizer, {
      tournamentId: draft.id,
      rewards: [
        {
          place: 1,
          description: 'Золотая награда',
          kind: 'item',
          quantity: 1,
          distribution: 'per_player',
        },
        {
          place: 1,
          description: 'Монеты команды',
          kind: 'currency',
          quantity: 500,
          distribution: 'team',
        },
      ],
    })
    await completePvpTournament(deps, organizer, { tournamentId: draft.id })
    await expect(
      completePvpTournament(deps, organizer, { tournamentId: draft.id }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    const places = await db
      .selectFrom('app.pvp_team_results')
      .select(['team_id', 'place'])
      .where('tournament_id', '=', draft.id)
      .execute()
    expect(places).toHaveLength(2)
    expect(places.find((row) => row.team_id === teamOne.id)?.place).toBe(1)
    const hall = await getPvpHallOfFame(deps, organizer, {
      format: '3x3',
      limit: 10,
    })
    expect(hall.items.some((row) => row.tournament_id === draft.id)).toBe(true)
    const allFormatsHall = await getPvpHallOfFame(deps, organizer, {
      format: 'all',
      limit: 10,
    })
    expect(allFormatsHall.items).toContainEqual(
      expect.objectContaining({
        tournament_id: draft.id,
        format: '3x3',
        place: 1,
      }),
    )
    expect(
      (await getPvpHallOfFame(deps, organizer, { format: '6x6', limit: 10 }))
        .items,
    ).toEqual([])
    const reward = await db
      .selectFrom('app.pvp_rewards')
      .selectAll()
      .where('tournament_id', '=', draft.id)
      .where('profile_id', 'is not', null)
      .executeTakeFirstOrThrow()
    expect(
      await db
        .selectFrom('app.pvp_rewards')
        .select('id')
        .where('tournament_id', '=', draft.id)
        .where('profile_id', 'is', null)
        .execute(),
    ).toHaveLength(1)
    await issuePvpReward(deps, organizer, { rewardId: reward.id })
    await expect(
      issuePvpReward(deps, organizer, { rewardId: reward.id }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await confirmPvpRewardReceived(deps, await actorOf(db, playerOne.id), {
      rewardId: reward.id,
    })
    expect(
      (
        await db
          .selectFrom('app.pvp_rewards')
          .select('awarded_at')
          .where('id', '=', reward.id)
          .executeTakeFirstOrThrow()
      ).awarded_at,
    ).not.toBeNull()
    const history = await getPvpPersonalHistory(
      deps,
      await actorOf(db, playerOne.id),
      { limit: 10 },
    )
    expect(history.items.some((row) => row.tournament_id === draft.id)).toBe(
      true,
    )
  })
  it('lets only an authorized organizer create and publish a tournament', async () => {
    const member = await createProfiledUser(db, 'member')
    const memberActor = await actorOf(db, member.id)
    await expect(
      createPvpTournament(deps, memberActor, tournament),
    ).rejects.toMatchObject({
      code: 'forbidden',
    })

    const officer = await createProfiledUser(db, 'officer', {
      officerPermissions: ['pvp.manage'],
    })
    const officerActor = await actorOf(db, officer.id)
    const draft = await createPvpTournament(deps, officerActor, tournament)
    expect(draft.state).toBe('draft')
    const published = await publishPvpTournament(deps, officerActor, {
      tournamentId: draft.id,
    })
    expect(published.state).toBe('registration')
  })

  it('rejects candidates and readers from tournament registration', async () => {
    const master = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, master.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const role of ['applicant', 'reader'] as const) {
      const outsider = await createProfiledUser(db, role)
      const outsiderActor = await actorOf(db, outsider.id)
      await expect(
        registerPvpPlayer(deps, outsiderActor, {
          tournamentId: draft.id,
          consent: true,
        }),
      ).rejects.toMatchObject({ code: 'forbidden' })
    }
  })

  it('allows registration and self-cancellation only before the close time', async () => {
    const master = await createProfiledUser(db, 'master')
    const member = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, master.id)
    const participant = await actorOf(db, member.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })

    const firstRegistration = await registerPvpPlayer(deps, participant, {
      tournamentId: draft.id,
      consent: true,
    })
    expect(firstRegistration.alreadyRegistered).toBe(false)
    expect(
      (
        await registerPvpPlayer(deps, participant, {
          tournamentId: draft.id,
          consent: true,
        })
      ).alreadyRegistered,
    ).toBe(true)
    const cancelled = await cancelPvpRegistration(deps, participant, {
      tournamentId: draft.id,
    })
    expect(cancelled.cancelled).toBe(true)

    await registerPvpPlayer(deps, participant, {
      tournamentId: draft.id,
      consent: true,
    })
    now = new Date('2027-01-01T13:00:00.000Z')
    await expect(
      cancelPvpRegistration(deps, participant, { tournamentId: draft.id }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    expect(
      await removePvpRegistration(deps, organizer, {
        tournamentId: draft.id,
        profileId: member.id,
      }),
    ).toEqual({ removed: true })
  })

  it('ignores legacy check-in and reserve settings when creating a tournament', async () => {
    const master = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, master.id)
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      conditions: 'Условие',
      allowReserves: true,
      reserveSlots: 5,
      requireCheckIn: true,
      checkInOpensAt: '2027-01-01T12:50:00.000Z',
      checkInClosesAt: '2027-01-01T13:30:00.000Z',
    })
    const saved = await db
      .selectFrom('app.pvp_tournaments')
      .select([
        'reserve_slots',
        'require_check_in',
        'check_in_opens_at',
        'check_in_closes_at',
        'settings',
      ])
      .where('id', '=', draft.id)
      .executeTakeFirstOrThrow()
    expect(saved.reserve_slots).toBe(0)
    expect(saved.require_check_in).toBe(false)
    expect(saved.check_in_opens_at).toBeNull()
    expect(saved.check_in_closes_at).toBeNull()
    expect(saved.settings).not.toHaveProperty('conditions')
  })

  it('lets a registered captain invite a player and lets that player join or leave before close', async () => {
    const captainUser = await createProfiledUser(db, 'member')
    const playerUser = await createProfiledUser(db, 'member')
    const reserveUser = await createProfiledUser(db, 'member')
    const captain = await actorOf(db, captainUser.id)
    const player = await actorOf(db, playerUser.id)
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const created = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: created.id })
    await registerPvpPlayer(deps, captain, {
      tournamentId: created.id,
      consent: true,
    })
    await registerPvpPlayer(deps, player, {
      tournamentId: created.id,
      consent: true,
    })
    await registerPvpPlayer(deps, await actorOf(db, reserveUser.id), {
      tournamentId: created.id,
      consent: true,
    })

    const team = await createPvpTeam(deps, captain, {
      tournamentId: created.id,
      name: 'Команда теста',
    })
    await expect(
      invitePvpTeamMember(deps, player, {
        tournamentId: created.id,
        teamId: team.id,
        profileId: captainUser.id,
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const invite = await invitePvpTeamMember(deps, captain, {
      tournamentId: created.id,
      teamId: team.id,
      profileId: playerUser.id,
      position: 'player',
    })
    expect(
      await respondPvpTeamRequest(deps, player, {
        requestId: invite.id,
        accept: true,
      }),
    ).toMatchObject({ accepted: true })
    await expect(
      invitePvpTeamMember(deps, captain, {
        tournamentId: created.id,
        teamId: team.id,
        profileId: reserveUser.id,
        position: 'reserve',
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    await expect(
      createPvpTeam(deps, player, {
        tournamentId: created.id,
        name: 'Вторая команда',
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await setPvpTeamReady(deps, player, { teamId: team.id, ready: true })
    expect(
      await transferPvpCaptain(deps, captain, {
        teamId: team.id,
        profileId: playerUser.id,
      }),
    ).toEqual({ captainId: playerUser.id })
    expect(
      await transferPvpCaptain(deps, player, {
        teamId: team.id,
        profileId: captainUser.id,
      }),
    ).toEqual({ captainId: captainUser.id })
    await leavePvpTeam(deps, player, { tournamentId: created.id })

    const memberships = await db
      .selectFrom('app.pvp_team_members')
      .select(['profile_id', 'position', 'ready'])
      .where('team_id', '=', team.id)
      .execute()
    expect(memberships).toHaveLength(1)
    expect(
      memberships.find((row) => row.profile_id === captainUser.id),
    ).toMatchObject({
      profile_id: captainUser.id,
      position: 'captain',
    })
    expect(memberships.some((row) => row.profile_id === reserveUser.id)).toBe(
      false,
    )
  })

  it('locks a full roster and lets only the organizer replace a player with a reason', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const captainUser = await createProfiledUser(db, 'member')
    const playerOne = await createProfiledUser(db, 'member')
    const playerTwo = await createProfiledUser(db, 'member')
    const replacement = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, organizerUser.id)
    const captain = await actorOf(db, captainUser.id)
    const players = [playerOne, playerTwo, replacement]
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    await registerPvpPlayer(deps, captain, {
      tournamentId: draft.id,
      consent: true,
    })
    for (const player of players) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    const team = await createPvpTeam(deps, captain, {
      tournamentId: draft.id,
      name: 'Полный состав',
    })
    await expect(
      lockPvpTeamRoster(deps, organizer, { teamId: team.id }),
    ).rejects.toMatchObject({
      code: 'validation_failed',
    })
    for (const player of [playerOne, playerTwo]) {
      const request = await invitePvpTeamMember(deps, captain, {
        tournamentId: draft.id,
        teamId: team.id,
        profileId: player.id,
      })
      await respondPvpTeamRequest(deps, await actorOf(db, player.id), {
        requestId: request.id,
        accept: true,
      })
    }
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    await expect(
      leavePvpTeam(deps, await actorOf(db, playerOne.id), {
        tournamentId: draft.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await expect(
      lockPvpTeamRoster(deps, captain, { teamId: team.id }),
    ).rejects.toMatchObject({
      code: 'forbidden',
    })
    expect(
      await lockPvpTeamRoster(deps, organizer, { teamId: team.id }),
    ).toEqual({
      locked: true,
    })
    await expect(
      leavePvpTeam(deps, await actorOf(db, playerOne.id), {
        tournamentId: draft.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    const [match] = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: draft.id,
        stage: 'group',
        round_no: 1,
        match_no: 1,
        team_a_id: team.id,
      })
      .returning('id')
      .execute()
    await db
      .insertInto('app.pvp_match_lineups')
      .values({
        match_id: match!.id,
        team_id: team.id,
        profile_id: playerOne.id,
      })
      .execute()
    const [approvedMatch] = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: draft.id,
        stage: 'group',
        round_no: 1,
        match_no: 2,
        team_a_id: team.id,
        status: 'approved',
      })
      .returning('id')
      .execute()
    await db
      .insertInto('app.pvp_match_lineups')
      .values({
        match_id: approvedMatch!.id,
        team_id: team.id,
        profile_id: playerOne.id,
      })
      .execute()
    await expect(
      replaceLockedPvpMember(deps, captain, {
        teamId: team.id,
        oldProfileId: playerOne.id,
        newProfileId: replacement.id,
        reason: 'Игрок сообщил о невозможности участия',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    expect(
      await replaceLockedPvpMember(deps, organizer, {
        teamId: team.id,
        oldProfileId: playerOne.id,
        newProfileId: replacement.id,
        reason: 'Игрок сообщил о невозможности участия',
      }),
    ).toEqual({ replaced: true })
    const lineup = await db
      .selectFrom('app.pvp_match_lineups')
      .select('profile_id')
      .where('match_id', '=', match!.id)
      .where('team_id', '=', team.id)
      .execute()
    expect(lineup.map((entry) => entry.profile_id)).toEqual([replacement.id])
    const historicalLineup = await db
      .selectFrom('app.pvp_match_lineups')
      .select('profile_id')
      .where('match_id', '=', approvedMatch!.id)
      .where('team_id', '=', team.id)
      .execute()
    expect(historicalLineup.map((entry) => entry.profile_id)).toEqual([
      playerOne.id,
    ])
    const audit = await db
      .selectFrom('app.pvp_audit')
      .select('action')
      .where('tournament_id', '=', draft.id)
      .where('action', '=', 'locked_roster_replaced')
      .executeTakeFirst()
    expect(audit?.action).toBe('locked_roster_replaced')
  })

  it('freezes MPI, previews without writes, and validates the final balanced teams', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 6 }, () => createProfiledUser(db, 'member')),
    )
    const freePlayer = await createProfiledUser(db, 'member')
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      teamLimit: 2,
      participantLimit: 7,
    })
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const [index, player] of [...players, freePlayer].entries()) {
      await db
        .updateTable('app.profiles')
        .set({
          pa: 100 + index * 10,
          pz: 200 + index * 10,
          bu: 300 + index * 10,
          bd: 400 + index * 10,
          hp: 500 + index * 10,
        })
        .where('id', '=', player.id)
        .execute()
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        rolePreference: 'ДД',
        consent: true,
      })
    }
    const snapshot = await freezePvpMpiSnapshot(deps, organizer, {
      tournamentId: draft.id,
    })
    expect(snapshot.participantCount).toBe(7)
    expect(snapshot.formulaVersion).toBe('mpi-v2')
    const storedBefore = await db
      .selectFrom('app.pvp_registrations')
      .select('mpi_snapshot')
      .where('tournament_id', '=', draft.id)
      .where('profile_id', '=', players[0]!.id)
      .executeTakeFirstOrThrow()
    await db
      .updateTable('app.profiles')
      .set({ pa: 9999 })
      .where('id', '=', players[0]!.id)
      .execute()
    const storedAfter = await db
      .selectFrom('app.pvp_registrations')
      .select('mpi_snapshot')
      .where('tournament_id', '=', draft.id)
      .where('profile_id', '=', players[0]!.id)
      .executeTakeFirstOrThrow()
    expect(storedAfter.mpi_snapshot).toEqual(storedBefore.mpi_snapshot)

    const preview = await previewPvpBalance(deps, organizer, {
      tournamentId: draft.id,
      seed: 123,
    })
    expect(preview.teams).toEqual(
      (
        await previewPvpBalance(deps, organizer, {
          tournamentId: draft.id,
          seed: 123,
        })
      ).teams,
    )
    expect(
      await db.selectFrom('app.pvp_teams').select('id').execute(),
    ).toHaveLength(0)
    expect(Object.keys(preview.teams)).toHaveLength(2)

    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        assignments: players.map((player, index) => ({
          profileId: player.id,
          teamNo: index < 3 ? 1 : 2,
          position: index % 3 === 0 ? 'captain' : 'player',
        })),
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        assignments: players.map((player, index) => ({
          profileId: player.id,
          teamNo: index < 3 ? 1 : 2,
          position: index % 3 === 0 ? 'captain' : 'player',
        })),
      }),
    ).resolves.toMatchObject({ teamsCreated: 2 })
    expect(
      await db.selectFrom('app.pvp_team_members').select('id').execute(),
    ).toHaveLength(6)
    expect(
      await db
        .selectFrom('app.pvp_team_members')
        .select('id')
        .where('profile_id', '=', freePlayer.id)
        .execute(),
    ).toHaveLength(0)
  })

  it('forms the maximum number of full balanced teams and leaves the remainder free', async () => {
    const config = await db
      .selectFrom('app.pvp_mpi_formula_configs')
      .select('class_baselines')
      .where('formula_version', '=', 'mpi-v2')
      .executeTakeFirstOrThrow()
    await db
      .updateTable('app.pvp_mpi_formula_configs')
      .set({
        class_baselines: {
          ...(config.class_baselines as Record<string, unknown>),
          Оборотень: { pa: 100, pz: 200, bu: 300, bd: 400, hp: 500 },
        },
      })
      .where('formula_version', '=', 'mpi-v2')
      .execute()
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 13 }, () => createProfiledUser(db, 'member')),
    )
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      format: '6x6',
      teamLimit: 2,
      participantLimit: 13,
    })
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const [index, player] of players.entries()) {
      await db
        .updateTable('app.profiles')
        .set({
          pa: 100 + index * 10,
          pz: 200 + index * 10,
          bu: 300 + index * 10,
          bd: 400 + index * 10,
          hp: 500 + index * 10,
        })
        .where('id', '=', player.id)
        .execute()
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    await db
      .updateTable('app.profiles')
      .set({ pa: null })
      .where('id', '=', players[0]!.id)
      .execute()
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })

    await expect(
      commitPvpBalance(deps, organizer, { tournamentId: draft.id }),
    ).resolves.toMatchObject({
      teamsCreated: 2,
      freePlayerCount: 1,
      incompleteMpiCount: 1,
    })
    const teams = await db
      .selectFrom('app.pvp_teams')
      .select('id')
      .where('tournament_id', '=', draft.id)
      .execute()
    expect(teams).toHaveLength(2)
    const members = await db
      .selectFrom('app.pvp_team_members')
      .select(['team_id', 'profile_id', 'position'])
      .where('tournament_id', '=', draft.id)
      .execute()
    expect(members).toHaveLength(12)
    expect(new Set(members.map((member) => member.team_id)).size).toBe(2)
    expect(
      members.filter((member) => member.position === 'captain'),
    ).toHaveLength(2)
    const registrations = await db
      .selectFrom('app.pvp_registrations')
      .select('mpi_snapshot')
      .where('tournament_id', '=', draft.id)
      .execute()
    expect(registrations.every((entry) => entry.mpi_snapshot !== null)).toBe(
      true,
    )
    const incomplete = registrations.find(
      (entry) =>
        (entry.mpi_snapshot as { missingFields?: string[] }).missingFields
          ?.length,
    )
    expect(incomplete).toBeDefined()
    expect(
      (incomplete!.mpi_snapshot as { missingFields: string[] }).missingFields,
    ).toContain('pa')
    expect(
      await db
        .selectFrom('app.pvp_audit')
        .select('action')
        .where('tournament_id', '=', draft.id)
        .where('action', 'in', [
          'mpi_snapshot_frozen',
          'balanced_teams_committed',
        ])
        .execute(),
    ).toHaveLength(2)
    const frozenSnapshots = registrations.map((entry) => entry.mpi_snapshot)
    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        reform: true,
      }),
    ).resolves.toMatchObject({ teamsCreated: 2, freePlayerCount: 1 })
    const reformedRegistrations = await db
      .selectFrom('app.pvp_registrations')
      .select('mpi_snapshot')
      .where('tournament_id', '=', draft.id)
      .execute()
    expect(reformedRegistrations.map((entry) => entry.mpi_snapshot)).toEqual(
      frozenSnapshots,
    )
    expect(
      await db
        .selectFrom('app.pvp_audit')
        .select('action')
        .where('tournament_id', '=', draft.id)
        .where('action', '=', 'teams_reformed')
        .execute(),
    ).toHaveLength(1)
    await expect(
      commitPvpBalance(deps, organizer, { tournamentId: draft.id }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
  })

  it('rejects automatic formation below two full teams without writing snapshots', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 11 }, () => createProfiledUser(db, 'member')),
    )
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      format: '6x6',
      teamLimit: 2,
      participantLimit: 11,
    })
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const player of players) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    await expect(
      commitPvpBalance(deps, organizer, { tournamentId: draft.id }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    expect(
      await db
        .selectFrom('app.pvp_teams')
        .select('id')
        .where('tournament_id', '=', draft.id)
        .execute(),
    ).toHaveLength(0)
    expect(
      await db
        .selectFrom('app.pvp_registrations')
        .select('mpi_snapshot')
        .where('tournament_id', '=', draft.id)
        .where('mpi_snapshot', 'is not', null)
        .execute(),
    ).toHaveLength(0)
    expect(
      await db
        .selectFrom('app.pvp_audit')
        .select('id')
        .where('tournament_id', '=', draft.id)
        .where('action', '=', 'balanced_teams_committed')
        .execute(),
    ).toHaveLength(0)
  })

  it('preserves an existing MPI snapshot during automatic formation', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 6 }, () => createProfiledUser(db, 'member')),
    )
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      teamLimit: 2,
      participantLimit: 6,
    })
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const player of players) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    await freezePvpMpiSnapshot(deps, organizer, { tournamentId: draft.id })
    const frozenTournament = await db
      .selectFrom('app.pvp_tournaments')
      .select('mpi_snapshot')
      .where('id', '=', draft.id)
      .executeTakeFirstOrThrow()
    const oldTournamentSnapshot = {
      ...(frozenTournament.mpi_snapshot as Record<string, unknown>),
      formulaVersion: 'mpi-v1',
    } as NonNullable<Json>
    await db
      .updateTable('app.pvp_tournaments')
      .set({ mpi_snapshot: oldTournamentSnapshot })
      .where('id', '=', draft.id)
      .execute()
    const frozenRows = await db
      .selectFrom('app.pvp_registrations')
      .select(['id', 'mpi_snapshot'])
      .where('tournament_id', '=', draft.id)
      .execute()
    for (const row of frozenRows) {
      const oldEntrySnapshot = {
        ...(row.mpi_snapshot as Record<string, unknown>),
        formulaVersion: 'mpi-v1',
      } as NonNullable<Json>
      await db
        .updateTable('app.pvp_registrations')
        .set({ mpi_snapshot: oldEntrySnapshot })
        .where('id', '=', row.id)
        .execute()
    }
    const before = await db
      .selectFrom('app.pvp_registrations')
      .select(['id', 'mpi_snapshot'])
      .where('tournament_id', '=', draft.id)
      .orderBy('created_at')
      .execute()
    const tournamentSnapshotBefore = await db
      .selectFrom('app.pvp_tournaments')
      .select('mpi_snapshot')
      .where('id', '=', draft.id)
      .executeTakeFirstOrThrow()
    await db
      .updateTable('app.profiles')
      .set({ pa: 9999 })
      .where('id', '=', players[0]!.id)
      .execute()
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })

    await expect(
      commitPvpBalance(deps, organizer, { tournamentId: draft.id }),
    ).resolves.toMatchObject({ teamsCreated: 2 })
    const after = await db
      .selectFrom('app.pvp_registrations')
      .select(['id', 'mpi_snapshot'])
      .where('tournament_id', '=', draft.id)
      .orderBy('created_at')
      .execute()
    const tournamentSnapshotAfter = await db
      .selectFrom('app.pvp_tournaments')
      .select('mpi_snapshot')
      .where('id', '=', draft.id)
      .executeTakeFirstOrThrow()
    expect(after).toEqual(before)
    expect(tournamentSnapshotAfter.mpi_snapshot).toEqual(
      tournamentSnapshotBefore.mpi_snapshot,
    )
  })

  it('lets managers manually assign full teams without MPI and records the change without notices', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const organizer = await actorOf(db, organizerUser.id)
    const players = await Promise.all(
      Array.from({ length: 6 }, () => createProfiledUser(db, 'member')),
    )
    const nonRegistered = await createProfiledUser(db, 'member')
    const freePlayer = await createProfiledUser(db, 'member')
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      teamLimit: 2,
      participantLimit: 7,
      teamFormation: 'manual',
    })
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const player of [...players, freePlayer]) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    const assignments = players.map((player, index) => ({
      profileId: player.id,
      teamNo: index < 3 ? 1 : 2,
      position: index % 3 === 0 ? ('captain' as const) : ('player' as const),
    }))
    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        assignments: assignments.map((entry) => ({
          ...entry,
          position: 'player' as const,
        })),
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        assignments: assignments.slice(0, 5),
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        assignments: [
          assignments[0]!,
          ...assignments.slice(1).map((entry) => ({
            ...entry,
            profileId: assignments[0]!.profileId,
          })),
        ],
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        assignments: assignments.map((entry, index) =>
          index === 0 ? { ...entry, profileId: nonRegistered.id } : entry,
        ),
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    expect(
      await db.selectFrom('app.pvp_teams').select('id').execute(),
    ).toHaveLength(0)
    const noticesBefore = await db
      .selectFrom('app.user_notifications')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()

    await expect(
      commitPvpBalance(deps, organizer, {
        tournamentId: draft.id,
        assignments,
      }),
    ).resolves.toEqual({ teamsCreated: 2 })

    expect(
      await db
        .selectFrom('app.pvp_team_members')
        .select('id')
        .where('tournament_id', '=', draft.id)
        .execute(),
    ).toHaveLength(6)
    expect(
      await db
        .selectFrom('app.pvp_team_members')
        .select('id')
        .where('profile_id', '=', freePlayer.id)
        .execute(),
    ).toHaveLength(0)
    expect(
      await db
        .selectFrom('app.pvp_audit')
        .select('action')
        .where('tournament_id', '=', draft.id)
        .where('action', '=', 'manual_teams_committed')
        .executeTakeFirst(),
    ).toEqual({ action: 'manual_teams_committed' })
    const noticesAfter = await db
      .selectFrom('app.user_notifications')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()
    expect(noticesAfter.count).toBe(noticesBefore.count)
  })

  it('runs snake draft atomically, enforces captain turns, pause and correction', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const captainOne = await createProfiledUser(db, 'member')
    const captainTwo = await createProfiledUser(db, 'member')
    const players = await Promise.all(
      Array.from({ length: 4 }, () => createProfiledUser(db, 'member')),
    )
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const player of [captainOne, captainTwo, ...players]) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    await freezePvpMpiSnapshot(deps, organizer, {
      tournamentId: draft.id,
    })
    const teamOne = await createPvpTeam(
      deps,
      await actorOf(db, captainOne.id),
      {
        tournamentId: draft.id,
        name: 'Команда A',
      },
    )
    const teamTwo = await createPvpTeam(
      deps,
      await actorOf(db, captainTwo.id),
      {
        tournamentId: draft.id,
        name: 'Команда B',
      },
    )
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    const started = await startPvpDraft(deps, organizer, {
      tournamentId: draft.id,
      captainOrder: [teamOne.id, teamTwo.id],
      turnSeconds: 60,
      autoPick: true,
    })
    expect(started.currentTeamId).toBe(teamOne.id)

    const firstPick = {
      tournamentId: draft.id,
      profileId: players[0]!.id,
    }
    const attempts = await Promise.allSettled([
      pickPvpDraftPlayer(deps, await actorOf(db, captainOne.id), firstPick),
      pickPvpDraftPlayer(deps, await actorOf(db, captainOne.id), firstPick),
    ])
    expect(
      attempts.filter((attempt) => attempt.status === 'fulfilled'),
    ).toHaveLength(1)
    await expect(
      pickPvpDraftPlayer(deps, await actorOf(db, captainOne.id), {
        tournamentId: draft.id,
        profileId: players[1]!.id,
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    expect(
      await pausePvpDraft(deps, organizer, { tournamentId: draft.id }),
    ).toMatchObject({ status: 'paused' })
    await expect(
      pickPvpDraftPlayer(deps, await actorOf(db, captainTwo.id), {
        tournamentId: draft.id,
        profileId: players[1]!.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await resumePvpDraft(deps, organizer, { tournamentId: draft.id })
    await correctPvpDraftPick(deps, organizer, {
      tournamentId: draft.id,
      turnNo: 1,
      profileId: players[1]!.id,
      reason: 'Исправлена ошибка выбора',
    })
    const picks = await db
      .selectFrom('app.pvp_draft_picks')
      .select(['turn_no', 'profile_id', 'team_id'])
      .where('tournament_id', '=', draft.id)
      .orderBy('turn_no')
      .execute()
    expect(picks).toHaveLength(1)
    expect(picks[0]).toMatchObject({
      turn_no: 1,
      profile_id: players[1]!.id,
      team_id: teamOne.id,
    })
  })

  it('rejects draft auto-pick calls without the schedule secret', async () => {
    await expect(autoPickPvpDrafts(deps, null)).rejects.toMatchObject({
      code: 'forbidden',
    })
    const secured = { ...deps, cronSecret: 'test-secret' }
    await expect(
      autoPickPvpDrafts(secured, 'wrong-secret'),
    ).rejects.toMatchObject({
      code: 'forbidden',
    })
  })

  it('auto-picks one due turn once and leaves the next turn for its own deadline', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const captainOne = await createProfiledUser(db, 'member')
    const captainTwo = await createProfiledUser(db, 'member')
    const players = await Promise.all(
      Array.from({ length: 4 }, () => createProfiledUser(db, 'member')),
    )
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const player of [captainOne, captainTwo, ...players]) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    const teamOne = await createPvpTeam(
      deps,
      await actorOf(db, captainOne.id),
      {
        tournamentId: draft.id,
        name: 'Команда A',
      },
    )
    const teamTwo = await createPvpTeam(
      deps,
      await actorOf(db, captainTwo.id),
      {
        tournamentId: draft.id,
        name: 'Команда B',
      },
    )
    await freezePvpMpiSnapshot(deps, organizer, { tournamentId: draft.id })
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    await startPvpDraft(deps, organizer, {
      tournamentId: draft.id,
      captainOrder: [teamOne.id, teamTwo.id],
      turnSeconds: 60,
      autoPick: true,
    })
    now = new Date('2027-01-01T13:01:01.000Z')
    const secured = { ...deps, cronSecret: 'test-secret' }
    await expect(autoPickPvpDrafts(secured, 'test-secret')).resolves.toEqual({
      picked: 1,
    })
    await expect(autoPickPvpDrafts(secured, 'test-secret')).resolves.toEqual({
      picked: 0,
    })
    const picks = await db
      .selectFrom('app.pvp_draft_picks')
      .select(['turn_no', 'team_id'])
      .where('tournament_id', '=', draft.id)
      .execute()
    expect(picks).toEqual([{ turn_no: 1, team_id: teamOne.id }])
    await pausePvpDraft(deps, organizer, { tournamentId: draft.id })
  })

  it('previews schedules without writes and commits the server-generated schedule once', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const captainOne = await createProfiledUser(db, 'member')
    const captainTwo = await createProfiledUser(db, 'member')
    const players = await Promise.all(
      Array.from({ length: 4 }, () => createProfiledUser(db, 'member')),
    )
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const player of [captainOne, captainTwo, ...players]) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    const teams = [
      await createPvpTeam(deps, await actorOf(db, captainOne.id), {
        tournamentId: draft.id,
        name: 'Команда A',
      }),
      await createPvpTeam(deps, await actorOf(db, captainTwo.id), {
        tournamentId: draft.id,
        name: 'Команда B',
      }),
    ]
    for (const [teamIndex, team] of teams.entries()) {
      const captain = teamIndex === 0 ? captainOne : captainTwo
      for (const player of players.slice(teamIndex * 2, teamIndex * 2 + 2)) {
        const request = await invitePvpTeamMember(
          deps,
          await actorOf(db, captain.id),
          {
            tournamentId: draft.id,
            teamId: team.id,
            profileId: player.id,
          },
        )
        await respondPvpTeamRequest(deps, await actorOf(db, player.id), {
          requestId: request.id,
          accept: true,
        })
      }
    }
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    const scheduleInput = {
      tournamentId: draft.id,
      system: 'round_robin' as const,
    }
    await expect(
      previewPvpSchedule(deps, organizer, scheduleInput),
    ).resolves.toMatchObject({
      teamCount: 2,
      matches: [{ teamAId: teams[0]!.id, teamBId: teams[1]!.id }],
    })
    expect(
      await db.selectFrom('app.pvp_matches').select('id').execute(),
    ).toHaveLength(0)
    await expect(
      generatePvpSchedule(deps, organizer, scheduleInput),
    ).resolves.toEqual({
      scheduleGenerated: true,
      matchCount: 1,
    })
    expect(
      await db
        .selectFrom('app.pvp_teams')
        .select(['id', 'status'])
        .where('tournament_id', '=', draft.id)
        .execute(),
    ).toEqual(
      expect.arrayContaining(teams.map(({ id }) => ({ id, status: 'locked' }))),
    )
    await expect(
      generatePvpSchedule(deps, organizer, scheduleInput),
    ).rejects.toMatchObject({
      code: 'state_conflict',
    })
    expect(
      await db.selectFrom('app.pvp_matches').select('id').execute(),
    ).toHaveLength(1)
  })

  it('lets organizers score BO3 matches, advances winners, and safely undo wins', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const captainOne = await createProfiledUser(db, 'member')
    const captainTwo = await createProfiledUser(db, 'member')
    const players = await Promise.all(
      Array.from({ length: 4 }, () => createProfiledUser(db, 'member')),
    )
    const organizer = await actorOf(db, organizerUser.id)
    const draft = await createPvpTournament(deps, organizer, tournament)
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    for (const player of [captainOne, captainTwo, ...players]) {
      await registerPvpPlayer(deps, await actorOf(db, player.id), {
        tournamentId: draft.id,
        consent: true,
      })
    }
    const teams = [
      await createPvpTeam(deps, await actorOf(db, captainOne.id), {
        tournamentId: draft.id,
        name: 'Команда A',
      }),
      await createPvpTeam(deps, await actorOf(db, captainTwo.id), {
        tournamentId: draft.id,
        name: 'Команда B',
      }),
    ]
    for (const [teamIndex, team] of teams.entries()) {
      const captain = teamIndex === 0 ? captainOne : captainTwo
      for (const player of players.slice(teamIndex * 2, teamIndex * 2 + 2)) {
        const request = await invitePvpTeamMember(
          deps,
          await actorOf(db, captain.id),
          {
            tournamentId: draft.id,
            teamId: team.id,
            profileId: player.id,
          },
        )
        await respondPvpTeamRequest(deps, await actorOf(db, player.id), {
          requestId: request.id,
          accept: true,
        })
      }
    }
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    for (const team of teams) {
      await lockPvpTeamRoster(deps, organizer, { teamId: team.id })
    }
    await generatePvpSchedule(deps, organizer, {
      tournamentId: draft.id,
      system: 'single_elimination',
    })
    const match = await db
      .selectFrom('app.pvp_matches')
      .select('id')
      .where('tournament_id', '=', draft.id)
      .executeTakeFirstOrThrow()
    const dependent = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: draft.id,
        stage: 'elimination',
        round_no: 2,
        match_no: 1,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    const round = {
      matchId: match.id,
      roundNo: 1,
      result: 'win' as const,
      winnerTeamId: teams[0]!.id,
      comment: null,
    }
    const score = await recordPvpRound(deps, organizer, round)
    await expect(recordPvpRound(deps, organizer, round)).resolves.toMatchObject(
      {
        id: score.id,
        idempotent: true,
      },
    )
    await expect(
      recordPvpRound(deps, organizer, {
        ...round,
        winnerTeamId: teams[1]!.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    const finished = await recordPvpRound(deps, organizer, {
      ...round,
      roundNo: 2,
    })
    expect(finished).toMatchObject({
      matchComplete: true,
      winnerTeamId: teams[0]!.id,
    })
    expect(
      await db
        .selectFrom('app.pvp_matches')
        .select('team_a_id')
        .where('id', '=', dependent.id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ team_a_id: teams[0]!.id })
    await undoPvpMatchWin(deps, organizer, {
      matchId: match.id,
      teamId: teams[0]!.id,
    })
    expect(
      await db
        .selectFrom('app.pvp_matches')
        .select(['status', 'winner_team_id'])
        .where('id', '=', match.id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ status: 'running', winner_team_id: null })
    expect(
      await db
        .selectFrom('app.pvp_matches')
        .select('team_a_id')
        .where('id', '=', dependent.id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ team_a_id: null })
    await recordPvpRound(deps, organizer, { ...round, roundNo: 2 })
    await db
      .updateTable('app.pvp_matches')
      .set({ status: 'running' })
      .where('id', '=', dependent.id)
      .execute()
    await expect(
      undoPvpMatchWin(deps, organizer, {
        matchId: match.id,
        teamId: teams[0]!.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    const audit = await db
      .selectFrom('app.pvp_audit')
      .select('action')
      .where('tournament_id', '=', draft.id)
      .where('action', '=', 'match_win_undone')
      .executeTakeFirst()
    expect(audit?.action).toBe('match_win_undone')
  })
})
