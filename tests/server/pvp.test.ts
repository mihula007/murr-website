import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  cancelPvpRegistration,
  checkInPvpPlayer,
  commitPvpBalance,
  createPvpTeam,
  createPvpTournament,
  freezePvpMpiSnapshot,
  startPvpDraft,
  pausePvpDraft,
  resumePvpDraft,
  pickPvpDraftPlayer,
  correctPvpDraftPick,
  autoPickPvpDrafts,
  previewPvpSchedule,
  generatePvpSchedule,
  assignPvpJudge,
  setPvpMatchReady,
  startPvpMatch,
  recordPvpRound,
  approvePvpMatch,
  openPvpDispute,
  resolvePvpDispute,
  correctPvpResult,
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

beforeEach(async () => {
  now = new Date('2027-01-01T10:00:00.000Z')
  await resetAppData(db)
})
afterAll(() => db.destroy())

const tournament = {
  format: '3x3' as const,
  title: 'Тестовый турнир',
  startsAt: '2027-01-01T14:00:00.000Z',
  registrationClosesAt: '2027-01-01T13:00:00.000Z',
}

describe('Murr Arena tournament lifecycle', () => {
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

  it('uses the account character and enforces the check-in window', async () => {
    const master = await createProfiledUser(db, 'master')
    const member = await createProfiledUser(db, 'member')
    const organizer = await actorOf(db, master.id)
    const participant = await actorOf(db, member.id)
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      requireCheckIn: true,
      checkInOpensAt: '2027-01-01T12:50:00.000Z',
      checkInClosesAt: '2027-01-01T13:30:00.000Z',
    })
    await publishPvpTournament(deps, organizer, { tournamentId: draft.id })
    await registerPvpPlayer(deps, participant, {
      tournamentId: draft.id,
      characterName: 'Чужой персонаж',
      characterClass: 'Чужой класс',
      consent: true,
    })
    now = new Date('2027-01-01T13:00:00.000Z')
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'check_in',
    })
    expect(
      await checkInPvpPlayer(deps, participant, { tournamentId: draft.id }),
    ).toEqual({
      checkedIn: true,
    })
    const saved = await db
      .selectFrom('app.pvp_registrations')
      .select(['character_name', 'character_class', 'checked_in_at'])
      .where('tournament_id', '=', draft.id)
      .executeTakeFirstOrThrow()
    expect(saved.character_name).toBe(member.nickname)
    expect(saved.character_class).toBe('Оборотень')
    expect(saved.checked_in_at).not.toBeNull()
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
    const reserveInvite = await invitePvpTeamMember(deps, captain, {
      tournamentId: created.id,
      teamId: team.id,
      profileId: reserveUser.id,
      position: 'reserve',
    })
    await respondPvpTeamRequest(deps, await actorOf(db, reserveUser.id), {
      requestId: reserveInvite.id,
      accept: true,
    })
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
    expect(memberships).toHaveLength(2)
    expect(
      memberships.find((row) => row.profile_id === captainUser.id),
    ).toMatchObject({
      profile_id: captainUser.id,
      position: 'captain',
    })
    expect(
      memberships.find((row) => row.profile_id === reserveUser.id)?.position,
    ).toBe('reserve')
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
      state: 'check_in',
    })
    await expect(
      leavePvpTeam(deps, await actorOf(db, playerOne.id), {
        tournamentId: draft.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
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
    expect(
      await replaceLockedPvpMember(deps, organizer, {
        teamId: team.id,
        oldProfileId: playerOne.id,
        newProfileId: replacement.id,
        reason: 'Игрок сообщил о невозможности участия',
      }),
    ).toEqual({ replaced: true })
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
    const draft = await createPvpTournament(deps, organizer, {
      ...tournament,
      teamLimit: 2,
      participantLimit: 6,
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
        rolePreference: 'ДД',
        consent: true,
      })
    }
    const snapshot = await freezePvpMpiSnapshot(deps, organizer, {
      tournamentId: draft.id,
    })
    expect(snapshot.participantCount).toBe(6)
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
      state: 'check_in',
    })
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
      state: 'check_in',
    })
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
      state: 'check_in',
    })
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
      state: 'check_in',
    })
    await transitionPvpTournament(deps, organizer, {
      tournamentId: draft.id,
      state: 'team_formation',
    })
    for (const team of teams) {
      await lockPvpTeamRoster(deps, organizer, { teamId: team.id })
    }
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
    await expect(
      generatePvpSchedule(deps, organizer, scheduleInput),
    ).rejects.toMatchObject({
      code: 'state_conflict',
    })
    expect(
      await db.selectFrom('app.pvp_matches').select('id').execute(),
    ).toHaveLength(1)
  })

  it('requires both captains ready and judge approval, permits only pre-approval disputes', async () => {
    const organizerUser = await createProfiledUser(db, 'master')
    const captainOne = await createProfiledUser(db, 'member')
    const captainTwo = await createProfiledUser(db, 'member')
    const judge = await createProfiledUser(db, 'member')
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
      state: 'check_in',
    })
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
    await expect(
      assignPvpJudge(deps, organizer, {
        matchId: match.id,
        judgeId: captainOne.id,
        bestOf: 3,
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' })
    await assignPvpJudge(deps, organizer, {
      matchId: match.id,
      judgeId: judge.id,
      bestOf: 3,
    })
    const judgeActor = await actorOf(db, judge.id)
    await expect(
      startPvpMatch(deps, judgeActor, { matchId: match.id }),
    ).rejects.toMatchObject({
      code: 'state_conflict',
    })
    await setPvpMatchReady(deps, await actorOf(db, captainOne.id), {
      matchId: match.id,
    })
    await setPvpMatchReady(deps, await actorOf(db, captainTwo.id), {
      matchId: match.id,
    })
    await startPvpMatch(deps, judgeActor, { matchId: match.id })
    const round = {
      matchId: match.id,
      roundNo: 1,
      result: 'win' as const,
      winnerTeamId: teams[0]!.id,
      comment: null,
    }
    const score = await recordPvpRound(deps, judgeActor, round)
    await expect(
      recordPvpRound(deps, judgeActor, round),
    ).resolves.toMatchObject({
      id: score.id,
      idempotent: true,
    })
    await expect(
      recordPvpRound(deps, judgeActor, {
        ...round,
        winnerTeamId: teams[1]!.id,
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    await recordPvpRound(deps, judgeActor, { ...round, roundNo: 2 })
    const dispute = await openPvpDispute(
      deps,
      await actorOf(db, captainTwo.id),
      {
        matchId: match.id,
        reason: 'Оспариваем запись результата',
      },
    )
    await expect(
      approvePvpMatch(deps, judgeActor, { matchId: match.id }),
    ).rejects.toMatchObject({
      code: 'state_conflict',
    })
    await resolvePvpDispute(deps, organizer, {
      disputeId: dispute.id,
      decision: 'reject',
      resolution: 'Оснований менять результат нет',
    })
    await approvePvpMatch(deps, judgeActor, { matchId: match.id })
    await expect(
      openPvpDispute(deps, await actorOf(db, captainTwo.id), {
        matchId: match.id,
        reason: 'Запоздалый спор',
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    const dependent = await db
      .insertInto('app.pvp_matches')
      .values({
        tournament_id: draft.id,
        stage: 'elimination',
        round_no: 2,
        match_no: 1,
        team_a_id: teams[0]!.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await correctPvpResult(deps, organizer, {
      matchId: match.id,
      winnerTeamId: teams[1]!.id,
      reason: 'Исправлено по записи судьи',
    })
    expect(
      await db
        .selectFrom('app.pvp_matches')
        .select('team_a_id')
        .where('id', '=', dependent.id)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ team_a_id: teams[1]!.id })
    await db
      .updateTable('app.pvp_matches')
      .set({ status: 'running' })
      .where('id', '=', dependent.id)
      .execute()
    await expect(
      correctPvpResult(deps, organizer, {
        matchId: match.id,
        winnerTeamId: teams[0]!.id,
        reason: 'Нельзя менять уже начавшуюся следующую игру',
      }),
    ).rejects.toMatchObject({ code: 'state_conflict' })
    const audit = await db
      .selectFrom('app.pvp_audit')
      .select('action')
      .where('tournament_id', '=', draft.id)
      .where('action', '=', 'match_result_corrected')
      .executeTakeFirst()
    expect(audit?.action).toBe('match_result_corrected')
  })
})
