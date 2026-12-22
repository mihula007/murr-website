import type { Executor } from '../db/client.ts'
import type { Json } from '../db/database.types.ts'
import { sql } from 'kysely'
import type {
  PvpFormat,
  PvpHallFormat,
  PvpTournamentState,
} from '../contracts/pvp.ts'
import {
  computeClassBaselines,
  normalizeMpiStats,
  type ClassBaselines,
  type MpiStats,
} from './algorithms/mpi.ts'

export const pvpRepository = {
  async getMpiFormulaConfig(db: Executor) {
    return db
      .selectFrom('app.pvp_mpi_formula_configs')
      .select(['formula_version', 'weights', 'class_baselines'])
      .where('formula_version', '=', 'mpi-v2')
      .executeTakeFirst()
  },
  getTournamentMpiSnapshot(db: Executor, tournamentId: string) {
    return db
      .selectFrom('app.pvp_tournaments')
      .select('mpi_snapshot')
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },
  async initializeMpiClassBaseline(tx: Executor, classId: number, at: string) {
    const config = await tx
      .selectFrom('app.pvp_mpi_formula_configs')
      .select(['class_baselines'])
      .where('formula_version', '=', 'mpi-v2')
      .forUpdate()
      .executeTakeFirst()
    if (!config) {
      return false
    }
    const current = config.class_baselines as ClassBaselines
    const classInfo = await tx
      .selectFrom('app.character_classes')
      .select('name')
      .where('id', '=', classId)
      .executeTakeFirst()
    if (!classInfo || Object.hasOwn(current, classInfo.name)) {
      return false
    }
    const profiles = await tx
      .selectFrom('app.profiles')
      .select(['pa', 'pz', 'bu', 'bd', 'hp'])
      .where('class_id', '=', classId)
      .where('access_role', 'in', ['member', 'officer', 'admin', 'master'])
      .execute()
    const statsOf = (row: (typeof profiles)[number]): MpiStats => ({
      pa: row.pa,
      pz: row.pz,
      bu: row.bu,
      bd: row.bd,
      hp: row.hp,
    })
    const baseline = computeClassBaselines(
      profiles.map((profile) => ({
        characterClass: classInfo.name,
        stats: normalizeMpiStats(statsOf(profile)),
      })),
    )[classInfo.name]
    if (!baseline || Object.keys(baseline).length === 0) {
      return false
    }
    await tx
      .updateTable('app.pvp_mpi_formula_configs')
      .set({
        class_baselines: { ...current, [classInfo.name]: baseline },
        updated_at: at,
      })
      .where('formula_version', '=', 'mpi-v2')
      .executeTakeFirst()
    return true
  },
  listInternalUserIds(tx: Executor) {
    return tx
      .selectFrom('app.profiles')
      .select('id')
      .where('access_role', 'in', [
        'reader',
        'member',
        'officer',
        'admin',
        'master',
      ])
      .execute()
  },
  listTournamentParticipantIds(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_registrations')
      .select('profile_id as id')
      .where('tournament_id', '=', tournamentId)
      .execute()
  },
  async listPvpManagerIds(tx: Executor) {
    const managers = await tx
      .selectFrom('app.profiles')
      .select('id')
      .where('access_role', 'in', ['admin', 'master'])
      .execute()
    const officers = await tx
      .selectFrom('app.officer_permissions as op')
      .innerJoin('app.profiles as p', 'p.id', 'op.officer_id')
      .select('op.officer_id as id')
      .where('op.permission_code', '=', 'pvp.manage')
      .where('p.access_role', '=', 'officer')
      .execute()
    return [...new Set([...managers, ...officers].map(({ id }) => id))]
  },
  async listPvpManagerProfiles(tx: Executor) {
    const managerIds = await pvpRepository.listPvpManagerIds(tx)
    if (managerIds.length === 0) {
      return []
    }
    return tx
      .selectFrom('app.profiles')
      .select(['id', 'game_nickname', 'access_role'])
      .where('id', 'in', managerIds)
      .orderBy('game_nickname')
      .orderBy('id')
      .limit(51)
      .execute()
  },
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
      settings?: NonNullable<Json>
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
        ...(values.settings ? { settings: values.settings } : {}),
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  updateTournament(
    tx: Executor,
    values: {
      tournamentId: string
      expectedVersion: number
      state: Extract<PvpTournamentState, 'draft' | 'registration'>
      title: string
      teamLimit: number
      participantLimit: number
      startsAt: string
      registrationClosesAt: string
      settings: NonNullable<Json>
      updatedAt: string
    },
  ) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set((eb) => ({
        title: values.title,
        team_limit: values.teamLimit,
        participant_limit: values.participantLimit,
        starts_at: values.startsAt,
        registration_closes_at: values.registrationClosesAt,
        settings: values.settings,
        version: eb('version', '+', 1),
        updated_at: values.updatedAt,
      }))
      .where('id', '=', values.tournamentId)
      .where('state', '=', values.state)
      .where('version', '=', values.expectedVersion)
      .returningAll()
      .executeTakeFirst()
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

  hasStartedMatch(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_matches')
      .select('id')
      .where('tournament_id', '=', tournamentId)
      .where('started_at', 'is not', null)
      .executeTakeFirst()
  },

  async deleteTournament(tx: Executor, tournamentId: string) {
    await tx
      .deleteFrom('app.pvp_matches')
      .where('tournament_id', '=', tournamentId)
      .execute()
    await tx
      .deleteFrom('app.pvp_teams')
      .where('tournament_id', '=', tournamentId)
      .execute()
    await tx
      .deleteFrom('app.pvp_tournaments')
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  async clearTournamentTeams(tx: Executor, tournamentId: string) {
    await tx
      .deleteFrom('app.pvp_matches')
      .where('tournament_id', '=', tournamentId)
      .execute()
    await tx
      .deleteFrom('app.pvp_teams')
      .where('tournament_id', '=', tournamentId)
      .execute()
  },

  resetTournamentForTeamReformation(
    tx: Executor,
    tournamentId: string,
    version: number,
    settings: NonNullable<Json>,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set((eb) => ({
        state: 'team_formation',
        settings,
        settings_version: eb('settings_version', '+', 1),
        version: version + 1,
        updated_at: at,
      }))
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  listRegistrationStats(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_registrations as r')
      .innerJoin('app.profiles as p', 'p.id', 'r.profile_id')
      .innerJoin('app.character_classes as c', 'c.id', 'p.class_id')
      .select([
        'r.id as registration_id',
        'r.profile_id',
        'p.game_nickname as character_name',
        'c.name as character_class',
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

  countTournamentTeams(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_teams')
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

  listTournamentEntries(
    db: Executor,
    tournamentId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_registrations as r')
      .innerJoin('app.profiles as p', 'p.id', 'r.profile_id')
      .innerJoin('app.character_classes as c', 'c.id', 'p.class_id')
      .select([
        'r.id',
        'r.profile_id',
        'p.game_nickname as character_name',
        'c.name as character_class',
        'r.character_name as registered_character_name',
        'r.character_class as registered_character_class',
        'r.role_preference',
        'r.mpi_snapshot',
        'r.created_at',
        'p.pa',
        'p.pz',
        'p.bu',
        'p.hp',
        'p.bd',
        'p.updated_at as profile_updated_at',
      ])
      .where('r.tournament_id', '=', tournamentId)
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('r.created_at', 'r.id'),
          '>',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .orderBy('r.created_at', 'asc')
      .orderBy('r.id', 'asc')
      .limit(limit)
      .execute()
  },

  listTournamentTeamsPage(
    db: Executor,
    tournamentId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_teams')
      .select((eb) => [
        'app.pvp_teams.id',
        'app.pvp_teams.name',
        'app.pvp_teams.status',
        'app.pvp_teams.created_at',
        eb
          .selectFrom('app.pvp_team_members as m')
          .select(eb.fn.countAll<string>().as('count'))
          .whereRef('m.team_id', '=', 'app.pvp_teams.id')
          .where('m.position', '!=', 'reserve')
          .as('main_member_count'),
      ])
      .where('tournament_id', '=', tournamentId)
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('created_at', 'id'),
          '>',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .limit(limit)
      .execute()
  },

  listTournamentTeamMembers(
    db: Executor,
    tournamentId: string,
    teamIds: string[],
  ) {
    if (teamIds.length === 0) {
      return Promise.resolve([])
    }
    return db
      .selectFrom('app.pvp_team_members as m')
      .innerJoin('app.pvp_registrations as r', (join) =>
        join
          .onRef('r.profile_id', '=', 'm.profile_id')
          .onRef('r.tournament_id', '=', 'm.tournament_id'),
      )
      .select([
        'm.team_id',
        'm.profile_id',
        'm.position',
        'r.character_name',
        'r.character_class',
        'r.mpi_snapshot',
      ])
      .where('m.tournament_id', '=', tournamentId)
      .where('m.team_id', 'in', teamIds)
      .where('m.position', '!=', 'reserve')
      .orderBy('m.team_id', 'asc')
      .orderBy('m.position', 'asc')
      .orderBy('m.joined_at', 'asc')
      .execute()
  },

  listTournamentMatchesPage(
    db: Executor,
    tournamentId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_matches')
      .select([
        'id',
        'stage',
        'round_no',
        'match_no',
        'team_a_id',
        'team_b_id',
        'winner_team_id',
        'judge_id',
        'status',
        'best_of',
        'scheduled_at',
        'approved_at',
        'created_at',
        'started_at',
      ])
      .select((eb) => [
        eb
          .selectFrom('app.pvp_round_scores as s')
          .select(eb.fn.countAll<string>().as('count'))
          .whereRef('s.match_id', '=', 'app.pvp_matches.id')
          .where('s.result', '=', 'win')
          .whereRef('s.winner_team_id', '=', 'app.pvp_matches.team_a_id')
          .as('team_a_wins'),
        eb
          .selectFrom('app.pvp_round_scores as s')
          .select(eb.fn.countAll<string>().as('count'))
          .whereRef('s.match_id', '=', 'app.pvp_matches.id')
          .where('s.result', '=', 'win')
          .whereRef('s.winner_team_id', '=', 'app.pvp_matches.team_b_id')
          .as('team_b_wins'),
        eb
          .selectFrom('app.pvp_round_scores as s')
          .select(eb.fn.countAll<string>().as('count'))
          .whereRef('s.match_id', '=', 'app.pvp_matches.id')
          .as('round_count'),
      ])
      .where('tournament_id', '=', tournamentId)
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('created_at', 'id'),
          '>',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .limit(limit)
      .execute()
  },

  listTournamentRewardsPage(
    db: Executor,
    tournamentId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_rewards')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('created_at', 'id'),
          '>',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .limit(limit)
      .execute()
  },

  listTournamentDraftPool(
    db: Executor,
    tournamentId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_registrations as r')
      .select([
        'r.id',
        'r.profile_id',
        'r.character_name',
        'r.character_class',
        'r.role_preference',
        'r.mpi_snapshot',
        'r.created_at',
      ])
      .where('r.tournament_id', '=', tournamentId)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('app.pvp_draft_picks as p')
              .select('p.id')
              .whereRef('p.tournament_id', '=', 'r.tournament_id')
              .whereRef('p.profile_id', '=', 'r.profile_id'),
          ),
        ),
      )
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('app.pvp_team_members as m')
              .select('m.id')
              .whereRef('m.tournament_id', '=', 'r.tournament_id')
              .whereRef('m.profile_id', '=', 'r.profile_id'),
          ),
        ),
      )
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('r.created_at', 'r.id'),
          '>',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .orderBy('r.created_at', 'asc')
      .orderBy('r.id', 'asc')
      .limit(limit)
      .execute()
  },

  listPersonalMatches(
    db: Executor,
    profileId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_match_lineups as l')
      .innerJoin('app.pvp_matches as m', 'm.id', 'l.match_id')
      .innerJoin('app.pvp_tournaments as t', 't.id', 'm.tournament_id')
      .select([
        'm.id',
        'm.tournament_id',
        't.title as tournament_title',
        't.format',
        'm.stage',
        'm.round_no',
        'm.match_no',
        'm.team_a_id',
        'm.team_b_id',
        'm.winner_team_id',
        'm.status',
        'l.team_id as player_team_id',
        'm.created_at',
      ])
      .where('l.profile_id', '=', profileId)
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('m.created_at', 'm.id'),
          '<',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .distinct()
      .orderBy('m.created_at', 'desc')
      .orderBy('m.id', 'desc')
      .limit(limit)
      .execute()
  },

  listJudgeMatches(
    db: Executor,
    judgeId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_matches as m')
      .innerJoin('app.pvp_tournaments as t', 't.id', 'm.tournament_id')
      .select([
        'm.id',
        'm.tournament_id',
        't.title as tournament_title',
        't.format',
        'm.stage',
        'm.round_no',
        'm.match_no',
        'm.team_a_id',
        'm.team_b_id',
        'm.winner_team_id',
        'm.status',
        'm.scheduled_at',
        'm.created_at',
      ])
      .where('m.judge_id', '=', judgeId)
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('m.created_at', 'm.id'),
          '<',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .orderBy('m.created_at', 'desc')
      .orderBy('m.id', 'desc')
      .limit(limit)
      .execute()
  },

  countMatches(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_matches')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('tournament_id', '=', tournamentId)
      .executeTakeFirstOrThrow()
  },

  listTournamentMatchesForResults(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_matches')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .orderBy('stage', 'asc')
      .orderBy('round_no', 'asc')
      .orderBy('match_no', 'asc')
      .execute()
  },

  listTournamentRoundScores(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_round_scores as s')
      .innerJoin('app.pvp_matches as m', 'm.id', 's.match_id')
      .select(['s.match_id', 's.round_no', 's.result', 's.winner_team_id'])
      .where('m.tournament_id', '=', tournamentId)
      .orderBy('s.match_id', 'asc')
      .orderBy('s.round_no', 'asc')
      .execute()
  },

  countOpenTournamentDisputes(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_disputes')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('tournament_id', '=', tournamentId)
      .where('state', '=', 'open')
      .executeTakeFirstOrThrow()
  },

  saveTeamResults(
    tx: Executor,
    results: Array<{
      tournamentId: string
      teamId: string
      place: number
      played: number
      wins: number
      losses: number
      roundsWon: number
      roundsLost: number
      points: number
    }>,
  ) {
    if (results.length === 0) {
      return Promise.resolve([])
    }
    return tx
      .insertInto('app.pvp_team_results')
      .values(
        results.map((result) => ({
          tournament_id: result.tournamentId,
          team_id: result.teamId,
          place: result.place,
          played: result.played,
          wins: result.wins,
          losses: result.losses,
          rounds_won: result.roundsWon,
          rounds_lost: result.roundsLost,
          points: result.points,
        })),
      )
      .returningAll()
      .execute()
  },

  savePlayerResults(
    tx: Executor,
    results: Array<{
      tournamentId: string
      teamId: string
      profileId: string
      place: number
    }>,
  ) {
    if (results.length === 0) {
      return Promise.resolve([])
    }
    return tx
      .insertInto('app.pvp_player_results')
      .values(
        results.map((result) => ({
          tournament_id: result.tournamentId,
          team_id: result.teamId,
          profile_id: result.profileId,
          place: result.place,
        })),
      )
      .returningAll()
      .execute()
  },

  saveTournamentCompletedAt(tx: Executor, tournamentId: string, at: string) {
    return tx
      .updateTable('app.pvp_tournaments')
      .set({ completed_at: at, updated_at: at })
      .where('id', '=', tournamentId)
      .executeTakeFirst()
  },

  createPvpRewards(
    tx: Executor,
    rewards: Array<{
      tournamentId: string
      teamId: string
      profileId: string | null
      place: number
      description: string
      rewardKind: 'currency' | 'item' | 'resource' | 'other'
      quantity: number
      distribution: 'team' | 'per_player'
    }>,
  ) {
    if (rewards.length === 0) {
      return Promise.resolve([])
    }
    return tx
      .insertInto('app.pvp_rewards')
      .values(
        rewards.map((reward) => ({
          tournament_id: reward.tournamentId,
          team_id: reward.teamId,
          profile_id: reward.profileId,
          place: reward.place,
          description: reward.description,
          reward_kind: reward.rewardKind,
          quantity: reward.quantity,
          distribution: reward.distribution,
        })),
      )
      .returningAll()
      .execute()
  },

  findReward(tx: Executor, rewardId: string) {
    return tx
      .selectFrom('app.pvp_rewards')
      .selectAll()
      .where('id', '=', rewardId)
      .executeTakeFirst()
  },

  markRewardIssued(
    tx: Executor,
    rewardId: string,
    actorId: string,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_rewards')
      .set({ awarded_by: actorId, awarded_at: at })
      .where('id', '=', rewardId)
      .where('awarded_at', 'is', null)
      .executeTakeFirst()
  },

  markRewardReceived(
    tx: Executor,
    rewardId: string,
    profileId: string,
    at: string,
  ) {
    return tx
      .updateTable('app.pvp_rewards')
      .set({ received_by: profileId, received_at: at })
      .where('id', '=', rewardId)
      .where('profile_id', '=', profileId)
      .where('awarded_at', 'is not', null)
      .where('received_at', 'is', null)
      .executeTakeFirst()
  },

  listTournamentRewards(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_rewards')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .orderBy('place', 'asc')
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute()
  },

  listTeamResults(tx: Executor, tournamentId: string) {
    return tx
      .selectFrom('app.pvp_team_results')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .orderBy('place', 'asc')
      .execute()
  },

  listHallOfFame(
    db: Executor,
    format: PvpHallFormat,
    after: { place: number; createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_team_results as r')
      .select([
        'r.id',
        'r.tournament_id',
        'r.team_id',
        'r.place',
        'r.created_at',
      ])
      .where((eb) => {
        const completedTournament = eb
          .selectFrom('app.pvp_tournaments as t')
          .select('t.id')
          .whereRef('t.id', '=', 'r.tournament_id')
          .where('t.completed_at', 'is not', null)
        const matchingTournament =
          format === 'all'
            ? completedTournament
            : completedTournament.where('t.format', '=', format)
        return eb.exists(matchingTournament)
      })
    if (after) {
      query = query.where((eb) =>
        eb.or([
          eb('r.place', '>', after.place),
          eb.and([
            eb('r.place', '=', after.place),
            eb.or([
              eb('r.created_at', '<', after.createdAt),
              eb.and([
                eb('r.created_at', '=', after.createdAt),
                eb('r.id', '<', after.id),
              ]),
            ]),
          ]),
        ]),
      )
    }
    return query
      .orderBy('r.place', 'asc')
      .orderBy('r.created_at', 'desc')
      .orderBy('r.id', 'desc')
      .limit(limit)
      .execute()
  },

  getHallDetails(db: Executor, resultIds: readonly string[]) {
    if (resultIds.length === 0) {
      return Promise.resolve([])
    }
    return db
      .selectFrom('app.pvp_team_results as r')
      .innerJoin('app.pvp_tournaments as t', 't.id', 'r.tournament_id')
      .innerJoin('app.pvp_teams as tm', 'tm.id', 'r.team_id')
      .select([
        'r.id',
        't.title as tournament_title',
        't.format',
        'tm.name as team_name',
      ])
      .where('r.id', 'in', [...resultIds])
      .execute()
  },

  listPlayerHistory(
    db: Executor,
    profileId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) {
    let query = db
      .selectFrom('app.pvp_player_results as r')
      .innerJoin('app.pvp_tournaments as t', 't.id', 'r.tournament_id')
      .innerJoin('app.pvp_teams as tm', 'tm.id', 'r.team_id')
      .select([
        'r.id',
        'r.tournament_id',
        'r.team_id',
        'r.place',
        'r.created_at',
        't.title as tournament_title',
        't.format',
        'tm.name as team_name',
      ])
      .where('r.profile_id', '=', profileId)
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('r.created_at', 'r.id'),
          '<',
          eb.tuple(after.createdAt, after.id),
        ),
      )
    }
    return query
      .orderBy('r.created_at', 'desc')
      .orderBy('r.id', 'desc')
      .limit(limit)
      .execute()
  },

  saveSettings(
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
          best_of: 3,
        })),
      )
      .returningAll()
      .execute()
  },

  findMatch(tx: Executor, matchId: string, lock = false) {
    let query = tx
      .selectFrom('app.pvp_matches')
      .selectAll()
      .where('id', '=', matchId)
    if (lock) {
      query = query.forUpdate()
    }
    return query.executeTakeFirst()
  },

  findUserRole(tx: Executor, profileId: string) {
    return tx
      .selectFrom('app.profiles')
      .select('access_role')
      .where('id', '=', profileId)
      .executeTakeFirst()
  },

  listTeamMembers(tx: Executor, tournamentId: string, teamId: string) {
    return tx
      .selectFrom('app.pvp_team_members')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .where('team_id', '=', teamId)
      .orderBy('position', 'asc')
      .orderBy('joined_at', 'asc')
      .execute()
  },

  setMatch(
    tx: Executor,
    matchId: string,
    values: {
      status?:
        | 'scheduled'
        | 'ready'
        | 'running'
        | 'pending_approval'
        | 'disputed'
        | 'approved'
        | 'cancelled'
      judgeId?: string | null
      bestOf?: 1 | 3 | 5
      teamAReadyAt?: string | null
      teamBReadyAt?: string | null
      startedAt?: string | null
      approvedAt?: string | null
      winnerTeamId?: string | null
      technicalReason?: string | null
      teamAId?: string | null
      teamBId?: string | null
    },
  ) {
    return tx
      .updateTable('app.pvp_matches')
      .set((eb) => ({
        ...(values.status === undefined ? {} : { status: values.status }),
        ...(values.judgeId === undefined ? {} : { judge_id: values.judgeId }),
        ...(values.bestOf === undefined ? {} : { best_of: values.bestOf }),
        ...(values.teamAReadyAt === undefined
          ? {}
          : { team_a_ready_at: values.teamAReadyAt }),
        ...(values.teamBReadyAt === undefined
          ? {}
          : { team_b_ready_at: values.teamBReadyAt }),
        ...(values.startedAt === undefined
          ? {}
          : { started_at: values.startedAt }),
        ...(values.approvedAt === undefined
          ? {}
          : { approved_at: values.approvedAt }),
        ...(values.winnerTeamId === undefined
          ? {}
          : { winner_team_id: values.winnerTeamId }),
        ...(values.technicalReason === undefined
          ? {}
          : { technical_reason: values.technicalReason }),
        ...(values.teamAId === undefined ? {} : { team_a_id: values.teamAId }),
        ...(values.teamBId === undefined ? {} : { team_b_id: values.teamBId }),
        version: eb('version', '+', 1),
      }))
      .where('id', '=', matchId)
      .executeTakeFirst()
  },

  listMatchLineups(tx: Executor, matchId: string) {
    return tx
      .selectFrom('app.pvp_match_lineups')
      .selectAll()
      .where('match_id', '=', matchId)
      .orderBy('team_id', 'asc')
      .orderBy('profile_id', 'asc')
      .execute()
  },

  saveMatchLineup(
    tx: Executor,
    matchId: string,
    teamId: string,
    profileIds: readonly string[],
    recordedAt: string,
  ) {
    if (profileIds.length === 0) {
      return Promise.resolve([])
    }
    return tx
      .insertInto('app.pvp_match_lineups')
      .values(
        profileIds.map((profileId) => ({
          match_id: matchId,
          team_id: teamId,
          profile_id: profileId,
          recorded_at: recordedAt,
        })),
      )
      .onConflict((oc) =>
        oc.columns(['match_id', 'team_id', 'profile_id']).doNothing(),
      )
      .returningAll()
      .execute()
  },

  async replaceOpenMatchLineup(
    tx: Executor,
    values: {
      teamId: string
      oldProfileId: string
      newProfileId: string
      recordedAt: string
    },
  ) {
    const matches = await tx
      .selectFrom('app.pvp_matches')
      .select('id')
      .where((eb) =>
        eb.or([
          eb('team_a_id', '=', values.teamId),
          eb('team_b_id', '=', values.teamId),
        ]),
      )
      .where('status', 'in', ['scheduled', 'ready'])
      .execute()
    if (matches.length === 0) {
      return []
    }
    const matchIds = matches.map((match) => match.id)
    await tx
      .deleteFrom('app.pvp_match_lineups')
      .where('team_id', '=', values.teamId)
      .where('profile_id', '=', values.oldProfileId)
      .where('match_id', 'in', matchIds)
      .execute()
    await tx
      .insertInto('app.pvp_match_lineups')
      .values(
        matchIds.map((matchId) => ({
          match_id: matchId,
          team_id: values.teamId,
          profile_id: values.newProfileId,
          recorded_at: values.recordedAt,
        })),
      )
      .onConflict((oc) =>
        oc.columns(['match_id', 'team_id', 'profile_id']).doNothing(),
      )
      .execute()
    return matchIds
  },

  listRoundScores(tx: Executor, matchId: string) {
    return tx
      .selectFrom('app.pvp_round_scores')
      .selectAll()
      .where('match_id', '=', matchId)
      .orderBy('round_no', 'asc')
      .execute()
  },

  listMatchDisputes(tx: Executor, matchId: string) {
    return tx
      .selectFrom('app.pvp_disputes')
      .select([
        'id',
        'opened_by',
        'reason',
        'state',
        'resolution',
        'created_at',
        'resolved_at',
      ])
      .where('match_id', '=', matchId)
      .orderBy('created_at', 'asc')
      .limit(50)
      .execute()
  },

  findRoundScore(tx: Executor, matchId: string, roundNo: number) {
    return tx
      .selectFrom('app.pvp_round_scores')
      .selectAll()
      .where('match_id', '=', matchId)
      .where('round_no', '=', roundNo)
      .executeTakeFirst()
  },

  createRoundScore(
    tx: Executor,
    values: {
      matchId: string
      roundNo: number
      winnerTeamId: string | null
      result: 'win' | 'draw' | 'replay' | 'warning' | 'technical'
      comment: string | null
      recordedBy: string
    },
  ) {
    return tx
      .insertInto('app.pvp_round_scores')
      .values({
        match_id: values.matchId,
        round_no: values.roundNo,
        winner_team_id: values.winnerTeamId,
        result: values.result,
        comment: values.comment,
        recorded_by: values.recordedBy,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  deleteRoundScore(tx: Executor, scoreId: string) {
    return tx
      .deleteFrom('app.pvp_round_scores')
      .where('id', '=', scoreId)
      .executeTakeFirst()
  },

  async renumberRoundScores(
    tx: Executor,
    matchId: string,
    rows: Array<{ id: string }>,
  ) {
    if (rows.length === 0) {
      return
    }
    await tx
      .updateTable('app.pvp_round_scores')
      .set((eb) => ({ round_no: eb('round_no', '+', 1000000000) }))
      .where('match_id', '=', matchId)
      .execute()
    for (const [index, row] of rows.entries()) {
      await tx
        .updateTable('app.pvp_round_scores')
        .set({ round_no: index + 1 })
        .where('id', '=', row.id)
        .execute()
    }
  },

  createDispute(
    tx: Executor,
    values: {
      tournamentId: string
      matchId: string
      openedBy: string
      reason: string
    },
  ) {
    return tx
      .insertInto('app.pvp_disputes')
      .values({
        tournament_id: values.tournamentId,
        match_id: values.matchId,
        opened_by: values.openedBy,
        reason: values.reason,
      })
      .returningAll()
      .executeTakeFirstOrThrow()
  },

  findDispute(tx: Executor, disputeId: string) {
    return tx
      .selectFrom('app.pvp_disputes')
      .selectAll()
      .where('id', '=', disputeId)
      .executeTakeFirst()
  },

  countOpenDisputes(tx: Executor, matchId: string) {
    return tx
      .selectFrom('app.pvp_disputes')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('match_id', '=', matchId)
      .where('state', '=', 'open')
      .executeTakeFirstOrThrow()
  },

  setDispute(
    tx: Executor,
    disputeId: string,
    values: {
      state: 'resolved' | 'rejected'
      resolution: string
      resolvedBy: string
      resolvedAt: string
    },
  ) {
    return tx
      .updateTable('app.pvp_disputes')
      .set({
        state: values.state,
        resolution: values.resolution,
        resolved_by: values.resolvedBy,
        resolved_at: values.resolvedAt,
      })
      .where('id', '=', disputeId)
      .executeTakeFirst()
  },

  findNextEliminationMatch(
    tx: Executor,
    tournamentId: string,
    stage: string,
    roundNo: number,
    matchNo: number,
  ) {
    return tx
      .selectFrom('app.pvp_matches')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .where('stage', '=', stage)
      .where('round_no', '=', roundNo + 1)
      .where('match_no', '=', Math.ceil(matchNo / 2))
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
      profileId: string
      after: { createdAt: string; id: string } | null
      limit: number
    },
  ) {
    let query = db
      .selectFrom('app.pvp_tournaments as t')
      .selectAll('t')
      .select((eb) =>
        eb
          .selectFrom('app.pvp_registrations as r')
          .select(eb.fn.countAll<number>().as('count'))
          .whereRef('r.tournament_id', '=', 't.id')
          .as('registration_count'),
      )
      .select((eb) =>
        eb
          .exists(
            eb
              .selectFrom('app.pvp_registrations as mine')
              .select('mine.id')
              .whereRef('mine.tournament_id', '=', 't.id')
              .where('mine.profile_id', '=', options.profileId),
          )
          .as('current_user_registered'),
      )
      .where('t.format', '=', options.format)
    if (options.states.length > 0) {
      query = query.where('t.state', 'in', [...options.states])
    }
    if (options.after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple('t.created_at', 't.id'),
          '<',
          eb.tuple(options.after!.createdAt, options.after!.id),
        ),
      )
    }
    return query
      .orderBy('t.created_at', 'desc')
      .orderBy('t.id', 'desc')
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

  hasRegistration(tx: Executor, tournamentId: string, profileId: string) {
    return tx
      .selectFrom('app.pvp_registrations')
      .select('id')
      .where('tournament_id', '=', tournamentId)
      .where('profile_id', '=', profileId)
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
