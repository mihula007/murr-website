import type { Executor } from '../db/client.ts'
import type { PvpFormat, PvpTournamentState } from '../contracts/pvp.ts'

export const pvpRepository = {
  createTournament(
    tx: Executor,
    values: {
      format: PvpFormat
      title: string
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
