import type { Executor } from '../db/client.ts'
import type { Json } from '../db/database.types.ts'
import { sql } from 'kysely'
import type { PvpFormat, PvpTournamentState } from '../contracts/pvp.ts'

export const pvpRepository = {
  createTournament(
    tx: Executor,
    values: {
      format: PvpFormat
      title: string
      teamLimit: number
      participantLimit: number
      reserveSlots: number
      startsAt: string
      registrationClosesAt: string
      requireCheckIn: boolean
      checkInOpensAt: string | null
      checkInClosesAt: string | null
      createdBy: string
    },
  ) {
    return tx
      .insertInto('app.pvp_tournaments')
      .values({
        format: values.format,
        title: values.title,
        team_limit: values.teamLimit,
        participant_limit: values.participantLimit,
        reserve_slots: values.reserveSlots,
        starts_at: values.startsAt,
        registration_closes_at: values.registrationClosesAt,
        require_check_in: values.requireCheckIn,
        check_in_opens_at: values.checkInOpensAt,
        check_in_closes_at: values.checkInClosesAt,
        created_by: values.createdBy,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  findTournament(db: Executor, tournamentId: string) {
    return db
      .selectFrom('app.pvp_tournaments')
      .selectAll()
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  lockTournament(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_tournaments')
      .selectAll()
      .where('id', '=', tournamentId)
      .forUpdate()
      .executeTakeFirst()
  },

  listRegistrationStats(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_registrations as r')
      .innerJoin('app.profiles as p', 'p.id', 'r.profile_id')
      .select([
        'r.id as registration_id',
        'r.profile_id',
        'r.character_name',
        'r.character_class',
        'r.role_preference',
        'p.updated_at as profile_updated_at',
        'p.pa',
        'p.pz',
        'p.bu',
        'p.bd',
        'p.hp',
      ])
      .where('r.tournament_id', '=', tournamentId)
      .orderBy('r.created_at', 'asc')
      .orderBy('r.id', 'asc')
      .execute()
  },

  listRegistrationSnapshots(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_registrations')
      .select(['id', 'profile_id', 'mpi_snapshot'])
      .where('tournament_id', '=', tournamentId)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute()
  },

  countRegistrations(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_registrations')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('tournament_id', '=', tournamentId)
      .executeTakeFirstOrThrow()
  },

  saveTournamentMpiSnapshot(
    tx: Executor,
    tournamentId: string,
    snapshot: NonNullable<import('../db/database.types.ts').Json>,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set((eb) => ({
        mpi_snapshot: snapshot,
        version: eb('version', '+', 1),
        updated_at: at,
      }))
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  saveRegistrationMpiSnapshot(
    tx: Executor,
    registrationId: string,
    snapshot: import('../db/database.types.ts').Json,
  ) {
    return tx
      .updateTable('app.pvp_registrations')
      .set({ mpi_snapshot: snapshot })
      .where('id', '=', registrationId)
      .executeTakeFirst()
  },

  saveRegistrationMpiSnapshots(
    tx: Executor,
    snapshots: Array<{ registrationId: string; snapshot: NonNullable<Json> }>,
  ) {
    return (async () => {
      for (const { registrationId, snapshot } of snapshots) {
        await tx
          .updateTable('app.pvp_registrations')
          .set({ mpi_snapshot: snapshot })
          .where('id', '=', registrationId)
          .executeTakeFirst()
      }
    })()
  },

  setGenerationSeed(tx: Executor, tournamentId: string, seed: number) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set({ generation_seed: seed })
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  saveScheduleSettings(
    tx: Executor,
    tournamentId: string,
    settings: NonNullable<Json>,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set((eb) => ({
        settings,
        settings_version: eb('settings_version', '+', 1),
        version: eb('version', '+', 1),
        updated_at: at,
      }))
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  existingTeamCount(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_teams')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('tournament_id', '=', tournamentId)
      .executeTakeFirstOrThrow()
  },

  listDraftTeams(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_teams as t')
      .innerJoin('app.pvp_team_members as m', (join) =>
        join.onRef('m.team_id', '=', 't.id').on('m.position', '=', 'captain'),
      )
      .select([
        't.id as teamId',
        't.created_at as createdAt',
        'm.profile_id as captainId',
      ])
      .where('t.tournament_id', '=', tournamentId)
      .orderBy('t.created_at', 'asc')
      .orderBy('t.id', 'asc')
      .execute()
  },

  listDraftPicks(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_draft_picks')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .orderBy('turn_no', 'asc')
      .execute()
  },

  findDraftPick(tx: Executor, tournamentId: string, turnNo: number) {
    return tx
      .selectFrom('app.pvp_draft_picks')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .where('turn_no', '=', turnNo)
      .executeTakeFirst()
  },

  insertDraftPick(
    tx: Executor,
    values: {
      tournamentId: string
      teamId: string
      profileId: string
      turnNo: number
      pickedBy: string
    },
  ) {
    return tx
      .insertInto('app.pvp_draft_picks')
      .values({
        tournament_id: values.tournamentId,
        team_id: values.teamId,
        profile_id: values.profileId,
        turn_no: values.turnNo,
        picked_by: values.pickedBy,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  updateDraftPick(
    tx: Executor,
    pickId: string,
    profileId: string,
    pickedBy: string,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_draft_picks')
      .set({ profile_id: profileId, picked_by: pickedBy, picked_at: at })
      .where('id', '=', pickId)
      .executeTakeFirst()
  },

  deleteDraftPick(tx: Executor, pickId: string) {
    return tx
      .deleteFrom('app.pvp_draft_picks')
      .where('id', '=', pickId)
      .execute()
  },

  setDraftState(
    tx: Executor,
    tournamentId: string,
    values: {
      state?: PvpTournamentState
      status: 'idle' | 'active' | 'paused' | 'completed'
      captainOrder?: NonNullable<Json>
      turnNo: number
      turnEndsAt: string | null
      turnSeconds?: number
      autoPick?: boolean
      startedAt?: string | null
      pausedAt?: string | null
      at: string
    },
  ) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set((eb) => ({
        ...(values.state ? { state: values.state } : {}),
        draft_status: values.status,
        ...(values.captainOrder
          ? { draft_captain_order: values.captainOrder }
          : {}),
        draft_turn_no: values.turnNo,
        draft_turn_ends_at: values.turnEndsAt,
        ...(values.turnSeconds === undefined
          ? {}
          : { draft_turn_seconds: values.turnSeconds }),
        ...(values.autoPick === undefined
          ? {}
          : { draft_auto_pick: values.autoPick }),
        ...(values.startedAt === undefined
          ? {}
          : { draft_started_at: values.startedAt }),
        ...(values.pausedAt === undefined
          ? {}
          : { draft_paused_at: values.pausedAt }),
        version: eb('version', '+', 1),
        updated_at: values.at,
      }))
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  countMainTeamMembers(tx: Executor, tournamentId: string, teamId: string) {
    return tx
      .selectFrom('app.pvp_team_members')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('tournament_id', '=', tournamentId)
      .where('team_id', '=', teamId)
      .where('position', '!=', 'reserve')
      .executeTakeFirstOrThrow()
  },

  listDueAutoDrafts(db: Executor, at: string) {
    return db
      .selectFrom('app.pvp_tournaments')
      .select('id')
      .where('draft_status', '=', 'active')
      .where('draft_auto_pick', '=', true)
      .where('draft_turn_ends_at', '<=', at)
      .orderBy('draft_turn_ends_at', 'asc')
      .execute()
  },

  syncDraftCron(tx: Executor) {
    return sql`select app.pvp_sync_draft_cron()`.execute(tx)
  },

  listTournamentTeams(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_teams')
      .select(['id', 'status', 'created_at'])
      .where('tournament_id', '=', tournamentId)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute()
  },

  countMatches(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_matches')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('tournament_id', '=', tournamentId)
      .executeTakeFirstOrThrow()
  },

  createMatches(
    tx: Executor,
    tournamentId: string,
    matches: Array<{
      stage: string
      roundNo: number
      matchNo: number
      teamAId: string | null
      teamBId: string | null
    }>,
  ) {
    if (matches.length === 0) {
      return Promise.resolve([])
    }
    return tx
      .insertInto('app.pvp_matches')
      .values(
        matches.map((match) => ({
          tournament_id: tournamentId,
          stage: match.stage,
          round_no: match.roundNo,
          match_no: match.matchNo,
          team_a_id: match.teamAId,
          team_b_id: match.teamBId,
        })),
      )
      .returningAll()
      .execute()
  },

  findCharacterClass(db: Executor, profileId: string) {
    return db
      .selectFrom('app.profiles as p')
      .innerJoin('app.character_classes as c', 'c.id', 'p.class_id')
      .select(['p.game_nickname as characterName', 'c.name as characterClass'])
      .where('p.id', '=', profileId)
      .executeTakeFirst()
  },

  markCheckedIn(
    tx: Executor,
    tournamentId: string,
    profileId: string,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_registrations')
      .set({ checked_in_at: at })
      .where('tournament_id', '=', tournamentId)
      .where('profile_id', '=', profileId)
      .returning('id')
      .executeTakeFirst()
  },

  createTeam(
    tx: Executor,
    values: { tournamentId: string; name: string; createdBy: string },
  ) {
    return tx
      .insertInto('app.pvp_teams')
      .values({
        tournament_id: values.tournamentId,
        name: values.name,
        created_by: values.createdBy,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  findTeam(tx: Executor, teamId: string) {
    return tx
      .selectFrom('app.pvp_teams')
      .selectAll()
      .where('id', '=', teamId)
      .executeTakeFirst()
  },

  lockTeam(tx: Executor, teamId: string) {
    return tx
      .selectFrom('app.pvp_teams')
      .selectAll()
      .where('id', '=', teamId)
      .forUpdate()
      .executeTakeFirst()
  },

  findMembership(tx: Executor, tournamentId: string, profileId: string) {
    return tx
      .selectFrom('app.pvp_team_members')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .where('profile_id', '=', profileId)
      .forUpdate()
      .executeTakeFirst()
  },

  addTeamMember(
    tx: Executor,
    values: {
      tournamentId: string
      teamId: string
      profileId: string
      position: 'captain' | 'player' | 'reserve'
    },
  ) {
    return tx
      .insertInto('app.pvp_team_members')
      .values({
        tournament_id: values.tournamentId,
        team_id: values.teamId,
        profile_id: values.profileId,
        position: values.position,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  createTeamRequest(
    tx: Executor,
    values: {
      tournamentId: string
      teamId: string
      profileId: string
      kind: 'application' | 'invitation'
      position: 'player' | 'reserve'
      createdBy: string
    },
  ) {
    return tx
      .insertInto('app.pvp_team_requests')
      .values({
        tournament_id: values.tournamentId,
        team_id: values.teamId,
        profile_id: values.profileId,
        kind: values.kind,
        requested_position: values.position,
        created_by: values.createdBy,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  findTeamRequest(tx: Executor, requestId: string) {
    return tx
      .selectFrom('app.pvp_team_requests')
      .selectAll()
      .where('id', '=', requestId)
      .forUpdate()
      .executeTakeFirst()
  },

  setTeamRequestState(
    tx: Executor,
    requestId: string,
    state: 'accepted' | 'declined',
  ) {
    return tx
      .updateTable('app.pvp_team_requests')
      .set({ state })
      .where('id', '=', requestId)
      .executeTakeFirst()
  },

  async teamCounts(tx: Executor, teamId: string) {
    const row = await tx
      .selectFrom('app.pvp_team_members')
      .select((eb) => [
        eb.fn.countAll<string>().as('total'),
        eb.fn
          .countAll<string>()
          .filterWhere('position', '!=', 'reserve')
          .as('players'),
      ])
      .where('team_id', '=', teamId)
      .executeTakeFirstOrThrow()
    return { total: Number(row.total), players: Number(row.players) }
  },

  setMemberReady(tx: Executor, membershipId: string, ready: boolean) {
    return tx
      .updateTable('app.pvp_team_members')
      .set({ ready })
      .where('id', '=', membershipId)
      .executeTakeFirst()
  },

  async setCaptain(tx: Executor, teamId: string, profileId: string) {
    await tx
      .updateTable('app.pvp_team_members')
      .set({ position: 'player' })
      .where('team_id', '=', teamId)
      .where('position', '=', 'captain')
      .execute()
    await tx
      .updateTable('app.pvp_team_members')
      .set({ position: 'captain' })
      .where('team_id', '=', teamId)
      .where('profile_id', '=', profileId)
      .execute()
  },

  setTeamStatus(
    tx: Executor,
    teamId: string,
    status: 'forming' | 'ready' | 'locked',
  ) {
    return tx
      .updateTable('app.pvp_teams')
      .set({ status })
      .where('id', '=', teamId)
      .executeTakeFirst()
  },

  removeTeamMember(tx: Executor, membershipId: string) {
    return tx
      .deleteFrom('app.pvp_team_members')
      .where('id', '=', membershipId)
      .executeTakeFirst()
  },

  setState(
    tx: Executor,
    tournamentId: string,
    state: PvpTournamentState,
    version: number,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set({ state, version: version + 1, updated_at: at })
      .where('id', '=', tournamentId)
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  listTournaments(
    db: Executor,
    options: {
      format: PvpFormat
      states: readonly PvpTournamentState[]
      after: { createdAt: string; id: string } | null
      limit: number
    },
  ) {
    let query = db
      .selectFrom('app.pvp_tournaments')
      .selectAll()
      .where('format', '=', options.format)
    if (options.states.length > 0) {
      query = query.where('state', 'in', [...options.states])
    }
    if (options.after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('created_at', 'id'),
          '<',
          eb.tuple(options.after!.createdAt, options.after!.id),
        ),
      )
    }
    return query
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(options.limit)
      .execute()
  },

  findRegistration(tx: Executor, tournamentId: string, profileId: string) {
    return tx
      .selectFrom('app.pvp_registrations')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .where('profile_id', '=', profileId)
      .forUpdate()
      .executeTakeFirst()
  },

  createRegistration(
    tx: Executor,
    values: {
      tournamentId: string
      profileId: string
      characterName: string
      characterClass: string
      rolePreference: string | null
    },
  ) {
    return tx
      .insertInto('app.pvp_registrations')
      .values({
        tournament_id: values.tournamentId,
        profile_id: values.profileId,
        character_name: values.characterName,
        character_class: values.characterClass,
        role_preference: values.rolePreference,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  deleteRegistration(tx: Executor, registrationId: string) {
    return tx
      .deleteFrom('app.pvp_registrations')
      .where('id', '=', registrationId)
      .executeTakeFirst()
  },

  writeAudit(
    tx: Executor,
    values: {
      tournamentId: string
      actorId: string
      action: string
      targetKind: string
      targetId: string | null
      details: Record<string, string | number | boolean | null>
    },
  ) {
    return tx
      .insertInto('app.pvp_audit')
      .values({
        tournament_id: values.tournamentId,
        actor_id: values.actorId,
        action: values.action,
        target_kind: values.targetKind,
        target_id: values.targetId,
        details: values.details,
      })
      .executeTakeFirst()
  },
}
