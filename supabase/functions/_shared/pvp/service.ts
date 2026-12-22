import type { AppDeps } from '../app.ts'
import { z } from 'zod'
import {
  pvpTournamentCreateSchema,
  pvpTournamentUpdateSchema,
  pvpTournamentIdSchema,
  pvpTournamentListSchema,
  pvpHallOfFameSchema,
  pvpTournamentStateSchema,
  pvpRegistrationSchema,
  pvpScheduleSchema,
  pvpCursorPageSchema,
  type PvpTournamentState,
} from '../contracts/pvp.ts'
import { requireRole, type Actor } from '../auth/actor.ts'
import { ApiError } from '../http/errors.ts'
import { parseBody } from '../http/validation.ts'
import { INTERNAL_ROLES } from '../membership.ts'
import { requireOfficerPermission } from '../officer-permissions/service.ts'
import { decodeCursor, splitPage } from '../http/cursor.ts'
import { withTransaction, type Executor } from '../db/client.ts'
import {
  savePvpNotifications,
  deliverPvpNotifications,
} from './notifications.ts'
import { pvpRepository } from './repository.ts'
import { balanceEntries, type BalanceEntry } from './algorithms/balance.ts'
import {
  calculateMpi,
  MPI_FORMULA_VERSION,
  normalizeMpiStats,
  type ClassBaselines,
  type MpiWeights,
  type MpiStats,
} from './algorithms/mpi.ts'
import type { Json } from '../db/database.types.ts'
import { snakePickOrder } from './algorithms/draft.ts'
import { isValidCronSecret } from '../http/cron-secret.ts'
import {
  generateGroupsPlayoffs,
  generateRoundRobin,
  generateSingleElimination,
} from './algorithms/schedule.ts'
import { computeStandings } from './algorithms/standings.ts'

const tournamentCursorSchema = z.tuple([z.string().max(64), z.uuid()])
const teamNameSchema = pvpTournamentIdSchema.extend({
  name: z.string().trim().min(1).max(80),
})
const teamMemberRequestSchema = z.object({
  tournamentId: z.uuid(),
  teamId: z.uuid(),
  profileId: z.uuid(),
  position: z.enum(['player']).default('player'),
})
const pvpTeamPositionSchema = z.enum(['captain', 'player'])
const mpiSnapshotParticipantSchema = z.object({
  profileId: z.uuid(),
  characterName: z.string(),
  characterClass: z.string(),
  roles: z.array(z.string()),
  stats: z.object({
    pa: z.coerce.number().nullable(),
    pz: z.coerce.number().nullable(),
    bu: z.coerce.number().nullable(),
    bd: z.coerce.number().nullable(),
    hp: z.coerce.number().nullable(),
  }),
  mpi: z.coerce.number().nullable(),
  profileUpdatedAt: z.string(),
})
const draftStartSchema = pvpTournamentIdSchema.extend({
  captainOrder: z.array(z.uuid()).min(2).max(100),
  turnSeconds: z.number().int().min(15).max(600).default(60),
  autoPick: z.boolean().default(false),
})
const draftOrderSchema = z.array(z.uuid()).min(2).max(100)
const draftCorrectionSchema = pvpTournamentIdSchema.extend({
  turnNo: z.number().int().positive(),
  profileId: z.uuid(),
  reason: z.string().trim().min(5).max(500),
})

function currentDraftTeam(order: readonly string[], completedTurns: number) {
  const round = Math.floor(completedTurns / order.length) + 1
  const indexInRound = completedTurns % order.length
  const captainIndex = snakePickOrder(order.length, round)[indexInRound]
  return captainIndex === undefined ? null : (order[captainIndex] ?? null)
}

const matchIdSchema = z.object({ matchId: z.uuid() })

async function lockPvpMatch(tx: Executor, matchId: string) {
  const found = await pvpRepository.findMatch(tx, matchId)
  if (!found) {
    throw new ApiError('not_found')
  }
  const tournament = await pvpRepository.lockTournament(tx, found.tournament_id)
  const match = await pvpRepository.findMatch(tx, matchId, true)
  if (!tournament || !match || match.tournament_id !== tournament.id) {
    throw new ApiError('not_found')
  }
  return { tournament, match }
}

function validateJudgeMatch(actor: Actor, judgeId: string | null) {
  const judge = requireRole(actor, INTERNAL_ROLES)
  if (!judgeId || judge.userId !== judgeId) {
    throw new ApiError('forbidden')
  }
  return judge
}

function buildSchedule(
  teamIds: readonly string[],
  input: z.infer<typeof pvpScheduleSchema>,
) {
  try {
    if (input.thirdPlace && input.system !== 'single_elimination') {
      throw new ApiError('validation_failed', { thirdPlace: 'not_supported' })
    }
    if (
      input.system !== 'groups_playoffs' &&
      (input.groupCount !== undefined || input.qualifiersPerGroup !== undefined)
    ) {
      throw new ApiError('validation_failed', { groups: 'not_supported' })
    }
    if (input.system === 'round_robin') {
      return { groups: null, matches: generateRoundRobin(teamIds) }
    }
    if (input.system === 'single_elimination') {
      return {
        groups: null,
        matches: generateSingleElimination(teamIds, {
          thirdPlace: input.thirdPlace,
          ...(input.seed === undefined ? {} : { seed: input.seed }),
        }),
      }
    }
    if (
      input.groupCount === undefined ||
      input.qualifiersPerGroup === undefined
    ) {
      throw new ApiError('validation_failed', { groups: 'required' })
    }
    return generateGroupsPlayoffs(teamIds, {
      groupCount: input.groupCount,
      qualifiersPerGroup: input.qualifiersPerGroup,
    })
  } catch (error) {
    if (error instanceof ApiError) {
      throw error
    }
    throw new ApiError('validation_failed', { schedule: 'invalid' })
  }
}

async function lockOpenTeamTournament(
  deps: AppDeps,
  tx: Executor,
  tournamentId: string,
) {
  const tournament = await pvpRepository.lockTournament(tx, tournamentId)
  if (!tournament) {
    throw new ApiError('not_found')
  }
  if (
    tournament.state !== 'registration' ||
    deps.now() >= new Date(tournament.registration_closes_at)
  ) {
    throw new ApiError('state_conflict')
  }
  return tournament
}

async function requireOrganizer(deps: AppDeps, actor: Actor) {
  return requireOfficerPermission(deps, actor, 'pvp.manage')
}

function parseTournamentId(body: unknown) {
  return parseBody(pvpTournamentIdSchema, body).tournamentId
}

export async function listPvpTournaments(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(pvpTournamentListSchema, body)
  const after = input.cursor
    ? decodeCursor(tournamentCursorSchema, input.cursor)
    : null
  const rows = await pvpRepository.listTournaments(deps.db, {
    format: input.format,
    states: input.states,
    profileId: participant.userId,
    after: after ? { createdAt: after[0], id: after[1] } : null,
    limit: input.limit + 1,
  })
  const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
  return {
    items: page.rows.map((row) => {
      const registrationCount = Number(row.registration_count)
      const registrationOpen =
        row.state === 'registration' &&
        deps.now() < new Date(row.registration_closes_at)
      return {
        ...row,
        registration_count: registrationCount,
        registration_open: registrationOpen,
        registration_available:
          registrationOpen &&
          !row.current_user_registered &&
          registrationCount < row.participant_limit,
        current_user_can_cancel_registration:
          registrationOpen && row.current_user_registered,
      }
    }),
    nextCursor: page.nextCursor,
  }
}

export async function listPvpResponsibleManagers(deps: AppDeps, actor: Actor) {
  const organizer = await requireOrganizer(deps, actor)
  const rows = await pvpRepository.listPvpManagerProfiles(deps.db)
  if (rows.length > 50) {
    throw new ApiError('state_conflict', { managers: 'too_many' })
  }
  return {
    items: rows.map((row) => ({
      id: row.id,
      nickname: row.game_nickname,
      role: row.access_role,
    })),
    currentProfileId: organizer.userId,
  }
}

async function validateResponsibleProfile(deps: AppDeps, profileId: string) {
  const managerIds = await pvpRepository.listPvpManagerIds(deps.db)
  if (!managerIds.includes(profileId)) {
    throw new ApiError('validation_failed', {
      responsibleProfileId: 'not_manager',
    })
  }
}

export async function getPvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const tournamentId = parseTournamentId(body)
  const tournament = await pvpRepository.findTournament(deps.db, tournamentId)
  if (!tournament) {
    throw new ApiError('not_found')
  }
  const [registration, startedMatch, registrationCount] = await Promise.all([
    pvpRepository.hasRegistration(deps.db, tournamentId, participant.userId),
    pvpRepository.hasStartedMatch(deps.db, tournamentId),
    pvpRepository.countRegistrations(deps.db, tournamentId),
  ])
  const registrationOpen =
    tournament.state === 'registration' &&
    deps.now() < new Date(tournament.registration_closes_at)
  return {
    ...tournament,
    registration_count: Number(registrationCount.count),
    registration_open: registrationOpen,
    current_user_registered: Boolean(registration),
    current_user_can_cancel_registration:
      Boolean(registration) && registrationOpen,
    has_started_match: Boolean(startedMatch),
  }
}

export async function deletePvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const tournamentId = parseTournamentId(body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(tx, tournamentId)
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (await pvpRepository.hasStartedMatch(tx, tournamentId)) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId,
      actorId: organizer.userId,
      action: 'deleted',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: {
        title: tournament.title,
        format: tournament.format,
        state: tournament.state,
      },
    })
    await pvpRepository.deleteTournament(tx, tournamentId)
    await pvpRepository.syncDraftCron(tx)
    return { deleted: true }
  })
}

export async function createPvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(pvpTournamentCreateSchema, body)
  const now = deps.now()
  const startsAt = new Date(input.startsAt)
  const registrationClosesAt = new Date(input.registrationClosesAt)
  if (
    !Number.isFinite(startsAt.getTime()) ||
    !Number.isFinite(registrationClosesAt.getTime()) ||
    startsAt <= now ||
    registrationClosesAt <= now
  ) {
    throw new ApiError('validation_failed', { startsAt: 'must_be_future' })
  }
  const responsibleProfileId = input.responsibleProfileId ?? organizer.userId
  if (input.responsibleProfileId !== undefined) {
    await validateResponsibleProfile(deps, input.responsibleProfileId)
  }

  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.createTournament(tx, {
      format: input.format,
      title: input.title,
      teamLimit: input.teamLimit,
      participantLimit: input.participantLimit,
      reserveSlots: 0,
      startsAt: startsAt.toISOString(),
      registrationClosesAt: registrationClosesAt.toISOString(),
      requireCheckIn: false,
      settings: {
        description: input.description,
        location: input.location,
        teamFormation: input.teamFormation ?? 'mpi',
        responsibleProfileId,
        ...(input.rewards === undefined ? {} : { rewards: input.rewards }),
      } as NonNullable<Json>,
      checkInOpensAt: null,
      checkInClosesAt: null,
      createdBy: organizer.userId,
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'created',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: {
        format: input.format,
        title: input.title,
        teamFormation: input.teamFormation ?? 'mpi',
        responsibleProfileId,
        ...(input.rewards === undefined
          ? {}
          : { rewardPlacesCount: input.rewards.length }),
      },
    })
    return tournament
  })
}

export async function updatePvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(pvpTournamentUpdateSchema, body)
  const startsAt = new Date(input.startsAt)
  const registrationClosesAt = new Date(input.registrationClosesAt)
  if (input.responsibleProfileId !== undefined) {
    await validateResponsibleProfile(deps, input.responsibleProfileId)
  }

  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    const now = deps.now()
    if (
      (tournament.state !== 'draft' && tournament.state !== 'registration') ||
      tournament.version !== input.expectedVersion ||
      (tournament.state === 'registration' &&
        now >= new Date(tournament.registration_closes_at))
    ) {
      throw new ApiError('state_conflict')
    }
    if (
      !Number.isFinite(startsAt.getTime()) ||
      !Number.isFinite(registrationClosesAt.getTime()) ||
      startsAt <= now ||
      registrationClosesAt <= now
    ) {
      throw new ApiError('validation_failed', { startsAt: 'must_be_future' })
    }
    if (tournament.state === 'registration') {
      const registrationCount = Number(
        (await pvpRepository.countRegistrations(tx, tournament.id)).count,
      )
      const teamCount = Number(
        (await pvpRepository.countTournamentTeams(tx, tournament.id)).count,
      )
      const limitErrors: Record<string, string> = {}
      if (input.participantLimit < registrationCount) {
        limitErrors.participantLimit = `below_registrations:${registrationCount}`
      }
      if (input.teamLimit < teamCount) {
        limitErrors.teamLimit = `below_teams:${teamCount}`
      }
      if (Object.keys(limitErrors).length > 0) {
        throw new ApiError('validation_failed', limitErrors)
      }
    }
    const oldSettings =
      typeof tournament.settings === 'object' &&
      tournament.settings !== null &&
      !Array.isArray(tournament.settings)
        ? tournament.settings
        : {}
    const savedFormation =
      oldSettings.teamFormation === 'manual' ? 'manual' : 'mpi'
    const savedResponsibleProfileId =
      typeof oldSettings.responsibleProfileId === 'string'
        ? oldSettings.responsibleProfileId
        : tournament.created_by
    const updated = await pvpRepository.updateTournament(tx, {
      tournamentId: tournament.id,
      expectedVersion: input.expectedVersion,
      state: tournament.state,
      title: input.title,
      teamLimit: input.teamLimit,
      participantLimit: input.participantLimit,
      startsAt: startsAt.toISOString(),
      registrationClosesAt: registrationClosesAt.toISOString(),
      settings: {
        ...oldSettings,
        description: input.description,
        location: input.location,
        teamFormation: input.teamFormation ?? savedFormation,
        responsibleProfileId:
          input.responsibleProfileId ?? savedResponsibleProfileId,
        ...(input.rewards === undefined ? {} : { rewards: input.rewards }),
      },
      updatedAt: now.toISOString(),
    })
    if (!updated) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'updated',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: {
        fields:
          input.rewards === undefined
            ? 'title,description,location,dates,limits,teamFormation,responsibleProfileId'
            : 'title,description,location,dates,limits,teamFormation,responsibleProfileId,rewards',
      },
    })
    return updated
  })
}

export async function publishPvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const tournamentId = parseTournamentId(body)
  const { updated, notices } = await withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(tx, tournamentId)
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (tournament.state !== 'draft') {
      throw new ApiError('state_conflict')
    }
    if (
      new Date(tournament.starts_at) <= deps.now() ||
      new Date(tournament.registration_closes_at) <= deps.now()
    ) {
      throw new ApiError('state_conflict')
    }
    const updated = await pvpRepository.setState(
      tx,
      tournament.id,
      'registration',
      tournament.version,
      deps.now().toISOString(),
    )
    await pvpRepository.writeAudit(tx, {
      tournamentId,
      actorId: organizer.userId,
      action: 'published',
      targetKind: 'tournament',
      targetId: tournamentId,
      details: {},
    })
    const recipients = await pvpRepository.listInternalUserIds(tx)
    const notices = await savePvpNotifications(tx, {
      recipientIds: recipients.map(({ id }) => id),
      actorId: organizer.userId,
      kind: 'pvp_registration_open',
      title: 'Открыта регистрация на PvP-турнир',
      body: tournament.title,
      source: { kind: 'pvp_tournament_registration', id: tournamentId },
      target: { kind: 'pvp_tournament', id: tournamentId },
    })
    return { updated, notices }
  })
  await deliverPvpNotifications(deps, notices)
  return updated
}

export async function transitionPvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    pvpTournamentIdSchema.extend({ state: pvpTournamentStateSchema }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    const allowed: Record<PvpTournamentState, readonly PvpTournamentState[]> = {
      draft: ['registration', 'cancelled'],
      registration: ['team_formation', 'cancelled'],
      team_formation: ['drafting', 'scheduled', 'cancelled'],
      drafting: ['team_formation', 'scheduled', 'cancelled'],
      scheduled: ['running', 'cancelled'],
      running: ['completed', 'cancelled'],
      completed: [],
      cancelled: [],
    }
    const currentState = pvpTournamentStateSchema.safeParse(tournament.state)
    if (
      !currentState.success ||
      !allowed[currentState.data].includes(input.state)
    ) {
      throw new ApiError('state_conflict')
    }
    if (input.state === 'completed') {
      throw new ApiError('state_conflict', { state: 'use_tournament_complete' })
    }
    if (
      currentState.data === 'drafting' &&
      input.state === 'scheduled' &&
      tournament.draft_status !== 'completed'
    ) {
      throw new ApiError('state_conflict')
    }
    if (
      currentState.data === 'registration' &&
      input.state === 'team_formation' &&
      deps.now() >= new Date(tournament.starts_at)
    ) {
      throw new ApiError('state_conflict')
    }
    if (
      currentState.data === 'drafting' &&
      tournament.draft_status === 'active' &&
      input.state !== 'cancelled'
    ) {
      throw new ApiError('state_conflict')
    }
    const updated = await pvpRepository.setState(
      tx,
      tournament.id,
      input.state,
      tournament.version,
      deps.now().toISOString(),
    )
    if (currentState.data === 'drafting' && input.state === 'cancelled') {
      await pvpRepository.setDraftState(tx, tournament.id, {
        status: 'completed',
        turnNo: tournament.draft_turn_no,
        turnEndsAt: null,
        at: deps.now().toISOString(),
      })
      await pvpRepository.syncDraftCron(tx)
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action:
        input.state === 'cancelled' ? 'cancelled' : 'registration_changed',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: { from: currentState.data, to: input.state },
    })
    return updated
  })
}

export async function registerPvpPlayer(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
  beforeChange?: (tx: Executor) => Promise<void>,
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(pvpRegistrationSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    await beforeChange?.(tx)
    if (
      tournament.state !== 'registration' ||
      deps.now() >= new Date(tournament.registration_closes_at)
    ) {
      throw new ApiError('state_conflict')
    }
    const existing = await pvpRepository.findRegistration(
      tx,
      tournament.id,
      participant.userId,
    )
    if (existing) {
      const character = await pvpRepository.findCharacterClass(
        tx,
        participant.userId,
      )
      if (
        character &&
        existing.character_name === character.characterName &&
        existing.character_class === character.characterClass
      ) {
        return { registrationId: existing.id, alreadyRegistered: true }
      }
      throw new ApiError('state_conflict')
    }
    const registrationCount = await pvpRepository.countRegistrations(
      tx,
      tournament.id,
    )
    if (Number(registrationCount.count) >= tournament.participant_limit) {
      throw new ApiError('validation_failed', { registration: 'full' })
    }
    const character = await pvpRepository.findCharacterClass(
      tx,
      participant.userId,
    )
    if (!character) {
      throw new ApiError('registration_incomplete')
    }
    const registration = await pvpRepository.createRegistration(tx, {
      tournamentId: tournament.id,
      profileId: participant.userId,
      characterName: character.characterName,
      characterClass: character.characterClass,
      rolePreference: input.rolePreference ?? null,
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: participant.userId,
      action: 'registration_changed',
      targetKind: 'registration',
      targetId: registration.id,
      details: { operation: 'registered' },
    })
    return { registrationId: registration.id, alreadyRegistered: false }
  })
}

export async function removePvpRegistration(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    pvpTournamentIdSchema.extend({ profileId: z.uuid() }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (!['registration', 'team_formation'].includes(tournament.state)) {
      throw new ApiError('state_conflict')
    }
    const registration = await pvpRepository.findRegistration(
      tx,
      tournament.id,
      input.profileId,
    )
    if (!registration) {
      throw new ApiError('not_found')
    }
    await pvpRepository.deleteRegistration(tx, registration.id)
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'registration_changed',
      targetKind: 'registration',
      targetId: registration.id,
      details: { operation: 'organizer_removed', profileId: input.profileId },
    })
    return { removed: true }
  })
}

export async function cancelPvpRegistration(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
  beforeChange?: (tx: Executor) => Promise<void>,
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const tournamentId = parseTournamentId(body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(tx, tournamentId)
    if (!tournament) {
      throw new ApiError('not_found')
    }
    await beforeChange?.(tx)
    if (
      tournament.state !== 'registration' ||
      deps.now() >= new Date(tournament.registration_closes_at)
    ) {
      throw new ApiError('state_conflict')
    }
    const registration = await pvpRepository.findRegistration(
      tx,
      tournamentId,
      participant.userId,
    )
    if (!registration) {
      throw new ApiError('not_found')
    }
    await pvpRepository.deleteRegistration(tx, registration.id)
    await pvpRepository.writeAudit(tx, {
      tournamentId,
      actorId: participant.userId,
      action: 'registration_changed',
      targetKind: 'registration',
      targetId: registration.id,
      details: { operation: 'cancelled' },
    })
    return { cancelled: true }
  })
}

export async function createPvpTeam(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const captain = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(teamNameSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await lockOpenTeamTournament(
      deps,
      tx,
      input.tournamentId,
    )
    if (await pvpRepository.findMembership(tx, tournament.id, captain.userId)) {
      throw new ApiError('state_conflict')
    }
    if (
      !(await pvpRepository.findRegistration(tx, tournament.id, captain.userId))
    ) {
      throw new ApiError('state_conflict')
    }
    const team = await pvpRepository.createTeam(tx, {
      tournamentId: tournament.id,
      name: input.name,
      createdBy: captain.userId,
    })
    await pvpRepository.addTeamMember(tx, {
      tournamentId: tournament.id,
      teamId: team.id,
      profileId: captain.userId,
      position: 'captain',
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: captain.userId,
      action: 'team_created',
      targetKind: 'team',
      targetId: team.id,
      details: { name: team.name },
    })
    return team
  })
}

export async function applyPvpTeam(deps: AppDeps, actor: Actor, body: unknown) {
  const applicant = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(
    pvpTournamentIdSchema.extend({
      teamId: z.uuid(),
      position: z.enum(['player']).default('player'),
    }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const tournament = await lockOpenTeamTournament(
      deps,
      tx,
      input.tournamentId,
    )
    const team = await pvpRepository.lockTeam(tx, input.teamId)
    if (
      !team ||
      team.tournament_id !== tournament.id ||
      team.status === 'locked'
    ) {
      throw new ApiError('not_found')
    }
    if (
      await pvpRepository.findMembership(tx, tournament.id, applicant.userId)
    ) {
      throw new ApiError('state_conflict')
    }
    if (
      !(await pvpRepository.findRegistration(
        tx,
        tournament.id,
        applicant.userId,
      ))
    ) {
      throw new ApiError('state_conflict')
    }
    const request = await pvpRepository.createTeamRequest(tx, {
      tournamentId: tournament.id,
      teamId: team.id,
      profileId: applicant.userId,
      kind: 'application',
      position: input.position,
      createdBy: applicant.userId,
    })
    return { id: request.id, state: request.state }
  })
}

export async function invitePvpTeamMember(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const captain = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(teamMemberRequestSchema, body)
  const { result, notices } = await withTransaction(deps.db, async (tx) => {
    const tournament = await lockOpenTeamTournament(
      deps,
      tx,
      input.tournamentId,
    )
    const team = await pvpRepository.lockTeam(tx, input.teamId)
    const membership = await pvpRepository.findMembership(
      tx,
      tournament.id,
      captain.userId,
    )
    if (
      !team ||
      team.tournament_id !== tournament.id ||
      team.status === 'locked' ||
      membership?.team_id !== team.id ||
      membership.position !== 'captain'
    ) {
      throw new ApiError('forbidden')
    }
    if (
      await pvpRepository.findMembership(tx, tournament.id, input.profileId)
    ) {
      throw new ApiError('state_conflict')
    }
    if (
      !(await pvpRepository.findRegistration(
        tx,
        tournament.id,
        input.profileId,
      ))
    ) {
      throw new ApiError('not_found')
    }
    const request = await pvpRepository.createTeamRequest(tx, {
      tournamentId: tournament.id,
      teamId: team.id,
      profileId: input.profileId,
      kind: 'invitation',
      position: input.position,
      createdBy: captain.userId,
    })
    const notices = await savePvpNotifications(tx, {
      recipientIds: [input.profileId],
      actorId: captain.userId,
      kind: 'pvp_team_invitation',
      title: 'Вас пригласили в команду PvP-турнира',
      source: { kind: 'pvp_team_invitation', id: request.id },
      target: { kind: 'pvp_tournament', id: tournament.id },
    })
    return { result: { id: request.id, state: request.state }, notices }
  })
  await deliverPvpNotifications(deps, notices)
  return result
}

export async function respondPvpTeamRequest(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const responder = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(
    z.object({ requestId: z.uuid(), accept: z.boolean() }),
    body,
  )
  const { result, notices } = await withTransaction(deps.db, async (tx) => {
    const request = await pvpRepository.findTeamRequest(tx, input.requestId)
    if (!request) {
      throw new ApiError('not_found')
    }
    const tournament = await lockOpenTeamTournament(
      deps,
      tx,
      request.tournament_id,
    )
    const team = await pvpRepository.lockTeam(tx, request.team_id)
    if (!team || team.status === 'locked') {
      throw new ApiError('state_conflict')
    }
    if (request.state !== 'pending') {
      throw new ApiError('state_conflict')
    }
    if (request.kind === 'invitation') {
      if (request.profile_id !== responder.userId) {
        throw new ApiError('forbidden')
      }
    } else {
      const membership = await pvpRepository.findMembership(
        tx,
        tournament.id,
        responder.userId,
      )
      if (
        membership?.team_id !== team.id ||
        membership.position !== 'captain'
      ) {
        throw new ApiError('forbidden')
      }
    }
    if (input.accept) {
      const requestedPosition = z
        .enum(['player'])
        .safeParse(request.requested_position)
      if (!requestedPosition.success) {
        throw new ApiError('state_conflict')
      }
      if (
        await pvpRepository.findMembership(
          tx,
          tournament.id,
          request.profile_id,
        )
      ) {
        throw new ApiError('state_conflict')
      }
      if (
        !(await pvpRepository.findRegistration(
          tx,
          tournament.id,
          request.profile_id,
        ))
      ) {
        throw new ApiError('state_conflict')
      }
      const counts = await pvpRepository.teamCounts(tx, team.id)
      const maxMainPlayers = tournament.format === '3x3' ? 3 : 6
      if (
        requestedPosition.data === 'player' &&
        counts.players >= maxMainPlayers
      ) {
        throw new ApiError('state_conflict')
      }
      await pvpRepository.addTeamMember(tx, {
        tournamentId: tournament.id,
        teamId: team.id,
        profileId: request.profile_id,
        position: requestedPosition.data,
      })
    }
    await pvpRepository.setTeamRequestState(
      tx,
      request.id,
      input.accept ? 'accepted' : 'declined',
    )
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: responder.userId,
      action: input.accept ? 'team_request_accepted' : 'team_request_declined',
      targetKind: 'team_request',
      targetId: request.id,
      details: { teamId: team.id, profileId: request.profile_id },
    })
    const notices = input.accept
      ? await savePvpNotifications(tx, {
          recipientIds: [request.created_by],
          actorId: responder.userId,
          kind: 'pvp_team_invitation',
          title: 'Ответ на запрос в команду PvP-турнира',
          body: 'Запрос принят.',
          source: { kind: 'pvp_team_request_response', id: request.id },
          target: { kind: 'pvp_tournament', id: tournament.id },
        })
      : []
    return { result: { accepted: input.accept }, notices }
  })
  await deliverPvpNotifications(deps, notices)
  return result
}

export async function leavePvpTeam(deps: AppDeps, actor: Actor, body: unknown) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const tournamentId = parseTournamentId(body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await lockOpenTeamTournament(deps, tx, tournamentId)
    const membership = await pvpRepository.findMembership(
      tx,
      tournament.id,
      participant.userId,
    )
    if (!membership) {
      throw new ApiError('not_found')
    }
    const team = await pvpRepository.lockTeam(tx, membership.team_id)
    if (!team || team.status === 'locked') {
      throw new ApiError('state_conflict')
    }
    const counts = await pvpRepository.teamCounts(tx, team.id)
    if (membership.position === 'captain' && counts.total > 1) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.removeTeamMember(tx, membership.id)
    await pvpRepository.writeAudit(tx, {
      tournamentId,
      actorId: participant.userId,
      action: 'team_member_left',
      targetKind: 'team_member',
      targetId: membership.id,
      details: { teamId: team.id },
    })
    return { left: true }
  })
}

export async function setPvpTeamReady(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(
    z.object({ teamId: z.uuid(), ready: z.boolean() }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const teamHint = await pvpRepository.findTeam(tx, input.teamId)
    if (!teamHint) {
      throw new ApiError('not_found')
    }
    await lockOpenTeamTournament(deps, tx, teamHint.tournament_id)
    const team = await pvpRepository.lockTeam(tx, input.teamId)
    if (!team || team.status === 'locked') {
      throw new ApiError('not_found')
    }
    const membership = await pvpRepository.findMembership(
      tx,
      team.tournament_id,
      participant.userId,
    )
    if (membership?.team_id !== team.id) {
      throw new ApiError('forbidden')
    }
    await pvpRepository.setMemberReady(tx, membership.id, input.ready)
    return { ready: input.ready }
  })
}

export async function transferPvpCaptain(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const captain = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(
    z.object({ teamId: z.uuid(), profileId: z.uuid() }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const teamHint = await pvpRepository.findTeam(tx, input.teamId)
    if (!teamHint) {
      throw new ApiError('state_conflict')
    }
    const tournament = await lockOpenTeamTournament(
      deps,
      tx,
      teamHint.tournament_id,
    )
    const team = await pvpRepository.lockTeam(tx, input.teamId)
    if (!team || team.status === 'locked') {
      throw new ApiError('state_conflict')
    }
    const currentCaptain = await pvpRepository.findMembership(
      tx,
      tournament.id,
      captain.userId,
    )
    const nextCaptain = await pvpRepository.findMembership(
      tx,
      tournament.id,
      input.profileId,
    )
    if (
      currentCaptain?.team_id !== team.id ||
      currentCaptain.position !== 'captain' ||
      nextCaptain?.team_id !== team.id ||
      !['captain', 'player'].includes(nextCaptain.position)
    ) {
      throw new ApiError('forbidden')
    }
    await pvpRepository.setCaptain(tx, team.id, input.profileId)
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: captain.userId,
      action: 'team_captain_transferred',
      targetKind: 'team',
      targetId: team.id,
      details: { profileId: input.profileId },
    })
    return { captainId: input.profileId }
  })
}

export async function lockPvpTeamRoster(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(z.object({ teamId: z.uuid() }), body)
  return withTransaction(deps.db, async (tx) => {
    const teamHint = await pvpRepository.findTeam(tx, input.teamId)
    if (!teamHint) {
      throw new ApiError('state_conflict')
    }
    const tournament = await pvpRepository.lockTournament(
      tx,
      teamHint.tournament_id,
    )
    if (
      !tournament ||
      !['team_formation', 'registration'].includes(tournament.state)
    ) {
      throw new ApiError('state_conflict')
    }
    const team = await pvpRepository.lockTeam(tx, input.teamId)
    if (!team || team.status === 'locked') {
      throw new ApiError('state_conflict')
    }
    const expectedSize = tournament.format === '3x3' ? 3 : 6
    const counts = await pvpRepository.teamCounts(tx, team.id)
    if (counts.players !== expectedSize) {
      throw new ApiError('validation_failed', { roster: 'wrong_size' })
    }
    await pvpRepository.setTeamStatus(tx, team.id, 'locked')
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'roster_locked',
      targetKind: 'team',
      targetId: team.id,
      details: { size: counts.players },
    })
    return { locked: true }
  })
}

export async function replaceLockedPvpMember(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    z.object({
      teamId: z.uuid(),
      oldProfileId: z.uuid(),
      newProfileId: z.uuid(),
      reason: z.string().trim().min(3).max(500),
    }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const teamHint = await pvpRepository.findTeam(tx, input.teamId)
    if (!teamHint) {
      throw new ApiError('state_conflict')
    }
    const tournament = await pvpRepository.lockTournament(
      tx,
      teamHint.tournament_id,
    )
    if (!tournament || ['completed', 'cancelled'].includes(tournament.state)) {
      throw new ApiError('state_conflict')
    }
    const team = await pvpRepository.lockTeam(tx, input.teamId)
    if (!team || team.status !== 'locked') {
      throw new ApiError('state_conflict')
    }
    const oldMember = await pvpRepository.findMembership(
      tx,
      tournament.id,
      input.oldProfileId,
    )
    const newMembership = await pvpRepository.findMembership(
      tx,
      tournament.id,
      input.newProfileId,
    )
    const registration = await pvpRepository.findRegistration(
      tx,
      tournament.id,
      input.newProfileId,
    )
    if (oldMember?.team_id !== team.id || newMembership || !registration) {
      throw new ApiError('state_conflict')
    }
    const oldPosition = pvpTeamPositionSchema.safeParse(oldMember.position)
    if (!oldPosition.success) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.removeTeamMember(tx, oldMember.id)
    const replacement = await pvpRepository.addTeamMember(tx, {
      tournamentId: tournament.id,
      teamId: team.id,
      profileId: input.newProfileId,
      position: oldPosition.data,
    })
    await pvpRepository.replaceOpenMatchLineup(tx, {
      teamId: team.id,
      oldProfileId: input.oldProfileId,
      newProfileId: input.newProfileId,
      recordedAt: deps.now().toISOString(),
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'locked_roster_replaced',
      targetKind: 'team_member',
      targetId: replacement.id,
      details: {
        teamId: team.id,
        oldProfileId: input.oldProfileId,
        newProfileId: input.newProfileId,
        reason: input.reason,
      },
    })
    return { replaced: true }
  })
}

export async function freezePvpMpiSnapshot(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(pvpTournamentIdSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (
      !['registration', 'team_formation'].includes(tournament.state) ||
      new Date(tournament.starts_at) <= deps.now()
    ) {
      throw new ApiError('state_conflict')
    }
    const source = await pvpRepository.listRegistrationStats(tx, tournament.id)
    const config = await pvpRepository.getMpiFormulaConfig(tx)
    if (!config) {
      throw new ApiError('internal')
    }
    if (source.length === 0) {
      throw new ApiError('state_conflict')
    }
    const statsOf = (row: (typeof source)[number]): MpiStats => ({
      pa: row.pa,
      pz: row.pz,
      bu: row.bu,
      bd: row.bd,
      hp: row.hp,
    })
    const baselines = config.class_baselines as ClassBaselines
    const rawWeights = config.weights as MpiWeights
    const first = source[0]!
    const normalizedWeights = calculateMpi(
      normalizeMpiStats(statsOf(first)),
      baselines[first.character_class] ?? {},
      rawWeights,
    ).normalizedWeights
    const participants = source.map((row) => {
      const stats = normalizeMpiStats(statsOf(row))
      const result = calculateMpi(
        stats,
        baselines[row.character_class] ?? {},
        normalizedWeights,
      )
      return {
        profileId: row.profile_id,
        characterName: row.character_name,
        characterClass: row.character_class,
        roles: row.role_preference ? [row.role_preference] : [],
        stats,
        mpi: result.score,
        formulaVersion: result.formulaVersion,
        missingFields: result.missingFields,
        invalidBaselines: result.invalidBaselines,
        profileUpdatedAt: row.profile_updated_at,
      }
    })
    const snapshot = {
      formulaVersion: MPI_FORMULA_VERSION,
      frozenAt: deps.now().toISOString(),
      weights: normalizedWeights,
      classBaselines: baselines,
      participants,
    }
    const toJson = (value: unknown) =>
      JSON.parse(JSON.stringify(value)) as NonNullable<Json>
    await pvpRepository.saveTournamentMpiSnapshot(
      tx,
      tournament.id,
      toJson(snapshot),
      deps.now().toISOString(),
    )
    await pvpRepository.saveRegistrationMpiSnapshots(
      tx,
      participants.map((participant, index) => ({
        registrationId: source[index]!.registration_id,
        snapshot: toJson(participant),
      })),
    )
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'mpi_snapshot_frozen',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: {
        formulaVersion: MPI_FORMULA_VERSION,
        participantCount: participants.length,
      },
    })
    return {
      participantCount: participants.length,
      incompleteCount: participants.filter(
        (participant) =>
          participant.missingFields.length > 0 ||
          participant.invalidBaselines.length > 0,
      ).length,
      formulaVersion: MPI_FORMULA_VERSION,
    }
  })
}

export async function previewPvpBalance(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    pvpTournamentIdSchema.extend({
      seed: z.number().int(),
      teamCount: z.number().int().min(2).max(100).optional(),
      requiredRoles: z
        .array(z.string().trim().min(1).max(80))
        .max(10)
        .default([]),
    }),
    body,
  )
  const tournament = await pvpRepository.findTournament(
    deps.db,
    input.tournamentId,
  )
  if (!tournament) {
    throw new ApiError('not_found')
  }
  if (!['registration', 'team_formation'].includes(tournament.state)) {
    throw new ApiError('state_conflict')
  }
  const registrations = await pvpRepository.listRegistrationSnapshots(
    deps.db,
    tournament.id,
  )
  const participants: Array<BalanceEntry> = registrations.map(
    (registration) => {
      const parsed = mpiSnapshotParticipantSchema.safeParse(
        registration.mpi_snapshot,
      )
      if (!parsed.success) {
        throw new ApiError('state_conflict')
      }
      return {
        id: registration.profile_id,
        mpi: parsed.data.mpi,
        characterClass: parsed.data.characterClass,
        roles: parsed.data.roles,
      }
    },
  )
  const teamSize = tournament.format === '3x3' ? 3 : 6
  const teamCount =
    input.teamCount ?? Math.max(2, Math.floor(participants.length / teamSize))
  if (teamCount > tournament.team_limit) {
    throw new ApiError('validation_failed', { teamCount: 'too_many' })
  }
  return {
    ...balanceEntries(
      participants,
      { teamCount, teamSize, requiredRoles: input.requiredRoles },
      input.seed,
    ),
    teamCount,
    teamSize,
    generatedAt: deps.now().toISOString(),
    generatedBy: organizer.userId,
  }
}

export async function commitPvpBalance(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    pvpTournamentIdSchema
      .extend({
        seed: z.number().int().optional(),
        reform: z.boolean().default(false),
        requiredRoles: z
          .array(z.string().trim().min(1).max(80))
          .max(10)
          .default([]),
        assignments: z
          .array(
            z.object({
              profileId: z.uuid(),
              teamNo: z.number().int().min(1).max(100),
              position: pvpTeamPositionSchema,
            }),
          )
          .min(1)
          .max(1000),
      })
      .partial({ assignments: true }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    const tournamentSettings =
      typeof tournament.settings === 'object' &&
      tournament.settings !== null &&
      !Array.isArray(tournament.settings)
        ? (tournament.settings as Record<string, unknown>)
        : {}
    const manual = tournamentSettings.teamFormation === 'manual'
    const automatic = !manual && input.assignments === undefined
    if (
      !['team_formation', 'scheduled'].includes(tournament.state) ||
      (tournament.state === 'scheduled' && !input.reform) ||
      (input.reform && (!automatic || tournament.state === 'drafting')) ||
      (!manual && !automatic && !tournament.mpi_snapshot) ||
      (automatic && new Date(tournament.starts_at) <= deps.now())
    ) {
      throw new ApiError('state_conflict')
    }
    const existingTeams = await pvpRepository.existingTeamCount(
      tx,
      tournament.id,
    )
    const hasTeams = Number(existingTeams.count) > 0
    if (hasTeams && !input.reform) {
      throw new ApiError('state_conflict')
    }
    if (input.reform) {
      if (
        !hasTeams ||
        (await pvpRepository.hasStartedMatch(tx, tournament.id))
      ) {
        throw new ApiError('state_conflict')
      }
      await pvpRepository.clearTournamentTeams(tx, tournament.id)
      const { schedule: _schedule, ...settingsWithoutSchedule } =
        tournamentSettings
      await pvpRepository.resetTournamentForTeamReformation(
        tx,
        tournament.id,
        tournament.version,
        JSON.parse(
          JSON.stringify(settingsWithoutSchedule),
        ) as NonNullable<Json>,
        deps.now().toISOString(),
      )
      await pvpRepository.writeAudit(tx, {
        tournamentId: tournament.id,
        actorId: organizer.userId,
        action: 'teams_reformed',
        targetKind: 'tournament',
        targetId: tournament.id,
        details: { mpiSnapshotPreserved: true },
      })
    }
    const registrations = await pvpRepository.listRegistrationSnapshots(
      tx,
      tournament.id,
    )
    if (automatic) {
      const teamSize = tournament.format === '3x3' ? 3 : 6
      const teamCount = Math.min(
        tournament.team_limit,
        Math.floor(registrations.length / teamSize),
      )
      if (teamCount < 2) {
        throw new ApiError('state_conflict', {
          minimumRegistrations: String(teamSize * 2),
        })
      }

      let frozenEntries = registrations
      const hasTournamentSnapshot =
        typeof tournament.mpi_snapshot === 'object' &&
        tournament.mpi_snapshot !== null &&
        !Array.isArray(tournament.mpi_snapshot) &&
        Object.keys(tournament.mpi_snapshot).length > 0
      let snapshotCreated = false
      if (!hasTournamentSnapshot) {
        if (registrations.some((registration) => registration.mpi_snapshot)) {
          throw new ApiError('state_conflict')
        }
        const source = await pvpRepository.listRegistrationStats(
          tx,
          tournament.id,
        )
        const config = await pvpRepository.getMpiFormulaConfig(tx)
        if (
          !config ||
          source.length !== registrations.length ||
          source.length === 0
        ) {
          throw new ApiError('state_conflict')
        }
        const baselines = config.class_baselines as ClassBaselines
        const rawWeights = config.weights as MpiWeights
        const first = source[0]!
        const normalizedWeights = calculateMpi(
          normalizeMpiStats({
            pa: first.pa,
            pz: first.pz,
            bu: first.bu,
            bd: first.bd,
            hp: first.hp,
          }),
          baselines[first.character_class] ?? {},
          rawWeights,
        ).normalizedWeights
        const participants = source.map((row) => {
          const stats = normalizeMpiStats({
            pa: row.pa,
            pz: row.pz,
            bu: row.bu,
            bd: row.bd,
            hp: row.hp,
          })
          const result = calculateMpi(
            stats,
            baselines[row.character_class] ?? {},
            normalizedWeights,
          )
          return {
            profileId: row.profile_id,
            characterName: row.character_name,
            characterClass: row.character_class,
            roles: row.role_preference ? [row.role_preference] : [],
            stats,
            mpi: result.score,
            formulaVersion: result.formulaVersion,
            missingFields: result.missingFields,
            invalidBaselines: result.invalidBaselines,
            profileUpdatedAt: row.profile_updated_at,
          }
        })
        const toJson = (value: unknown) =>
          JSON.parse(JSON.stringify(value)) as NonNullable<Json>
        const snapshot = {
          formulaVersion: MPI_FORMULA_VERSION,
          frozenAt: deps.now().toISOString(),
          weights: normalizedWeights,
          classBaselines: baselines,
          participants,
        }
        await pvpRepository.saveTournamentMpiSnapshot(
          tx,
          tournament.id,
          toJson(snapshot),
          deps.now().toISOString(),
        )
        await pvpRepository.saveRegistrationMpiSnapshots(
          tx,
          participants.map((participant, index) => ({
            registrationId: source[index]!.registration_id,
            snapshot: toJson(participant),
          })),
        )
        await pvpRepository.writeAudit(tx, {
          tournamentId: tournament.id,
          actorId: organizer.userId,
          action: 'mpi_snapshot_frozen',
          targetKind: 'tournament',
          targetId: tournament.id,
          details: {
            formulaVersion: MPI_FORMULA_VERSION,
            participantCount: participants.length,
          },
        })
        frozenEntries = await pvpRepository.listRegistrationSnapshots(
          tx,
          tournament.id,
        )
        snapshotCreated = true
      }

      const participants: BalanceEntry[] = frozenEntries.map((registration) => {
        const parsed = mpiSnapshotParticipantSchema.safeParse(
          registration.mpi_snapshot,
        )
        if (!parsed.success) {
          throw new ApiError('state_conflict')
        }
        return {
          id: registration.profile_id,
          mpi: parsed.data.mpi,
          characterClass: parsed.data.characterClass,
          roles: parsed.data.roles,
        }
      })
      const incompleteMpiCount = frozenEntries.filter((registration) => {
        const parsed = mpiSnapshotParticipantSchema.safeParse(
          registration.mpi_snapshot,
        )
        if (!parsed.success || parsed.data.mpi === null) {
          return true
        }
        const snapshot = registration.mpi_snapshot as Record<string, unknown>
        return (
          (Array.isArray(snapshot.missingFields) &&
            snapshot.missingFields.length > 0) ||
          (Array.isArray(snapshot.invalidBaselines) &&
            snapshot.invalidBaselines.length > 0)
        )
      }).length
      const balanced = balanceEntries(participants, { teamCount, teamSize }, 1)
      for (let index = 1; index <= teamCount; index += 1) {
        const profileIds = balanced.teams[`team-${index}`] ?? []
        if (profileIds.length !== teamSize) {
          throw new ApiError('state_conflict')
        }
        const team = await pvpRepository.createTeam(tx, {
          tournamentId: tournament.id,
          name: `Команда ${index}`,
          createdBy: organizer.userId,
        })
        for (const [memberIndex, profileId] of profileIds.entries()) {
          await pvpRepository.addTeamMember(tx, {
            tournamentId: tournament.id,
            teamId: team.id,
            profileId,
            position: memberIndex === 0 ? 'captain' : 'player',
          })
        }
      }
      await pvpRepository.setGenerationSeed(tx, tournament.id, 1)
      await pvpRepository.writeAudit(tx, {
        tournamentId: tournament.id,
        actorId: organizer.userId,
        action: 'balanced_teams_committed',
        targetKind: 'tournament',
        targetId: tournament.id,
        details: {
          teamsCreated: teamCount,
          freePlayerCount: registrations.length - teamCount * teamSize,
          seed: 1,
          snapshotCreated,
          incompleteMpiCount,
        },
      })
      return {
        teamsCreated: teamCount,
        freePlayerCount: registrations.length - teamCount * teamSize,
        incompleteMpiCount,
      }
    }
    if (!input.assignments) {
      throw new ApiError('validation_failed')
    }
    const participantSnapshots = new Map(
      registrations.map((registration) => {
        if (manual) {
          return [registration.profile_id, null] as const
        }
        const parsed = mpiSnapshotParticipantSchema.safeParse(
          registration.mpi_snapshot,
        )
        if (!parsed.success) {
          throw new ApiError('state_conflict')
        }
        return [registration.profile_id, parsed.data] as const
      }),
    )
    const profileIds = input.assignments.map((entry) => entry.profileId)
    if (
      new Set(profileIds).size !== profileIds.length ||
      profileIds.some(
        (profileId) =>
          !registrations.some(
            (registration) => registration.profile_id === profileId,
          ),
      )
    ) {
      throw new ApiError('validation_failed', { assignments: 'invalid' })
    }
    const teamNos = [
      ...new Set(input.assignments.map((entry) => entry.teamNo)),
    ].sort((a, b) => a - b)
    if (
      teamNos.length < 2 ||
      teamNos.length > tournament.team_limit ||
      teamNos.some((teamNo, index) => teamNo !== index + 1)
    ) {
      throw new ApiError('validation_failed', { teamCount: 'invalid' })
    }
    const teamSize = tournament.format === '3x3' ? 3 : 6
    for (const teamNo of teamNos) {
      const assignment = input.assignments.filter(
        (item) => item.teamNo === teamNo,
      )
      const starters = assignment
      const captains = assignment.filter((item) => item.position === 'captain')
      if (
        starters.length !== teamSize ||
        captains.length !== 1 ||
        assignment.length > 50
      ) {
        throw new ApiError('validation_failed', { assignments: 'invalid_team' })
      }
      for (const role of manual ? [] : input.requiredRoles) {
        const covered = starters.some((item) =>
          participantSnapshots.get(item.profileId)?.roles.includes(role),
        )
        if (!covered) {
          throw new ApiError('validation_failed', {
            assignments: 'role_coverage',
          })
        }
      }
    }
    for (const teamNo of teamNos) {
      const team = await pvpRepository.createTeam(tx, {
        tournamentId: tournament.id,
        name: `Команда ${teamNo}`,
        createdBy: organizer.userId,
      })
      for (const assignment of input.assignments.filter(
        (item) => item.teamNo === teamNo,
      )) {
        await pvpRepository.addTeamMember(tx, {
          tournamentId: tournament.id,
          teamId: team.id,
          profileId: assignment.profileId,
          position: assignment.position,
        })
      }
    }
    if (input.seed !== undefined) {
      await pvpRepository.setGenerationSeed(tx, tournament.id, input.seed)
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: manual ? 'manual_teams_committed' : 'balanced_teams_committed',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: {
        teamsCreated: teamNos.length,
        seed: input.seed ?? null,
      },
    })
    return { teamsCreated: teamNos.length }
  })
}

export async function startPvpDraft(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(draftStartSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (
      !tournament ||
      tournament.state !== 'team_formation' ||
      tournament.draft_status !== 'idle'
    ) {
      throw new ApiError(tournament ? 'state_conflict' : 'not_found')
    }
    const teams = await pvpRepository.listDraftTeams(tx, tournament.id)
    if (
      teams.length < 2 ||
      teams.length > tournament.team_limit ||
      input.captainOrder.length !== teams.length ||
      new Set(input.captainOrder).size !== teams.length ||
      teams.some((team) => !input.captainOrder.includes(team.teamId))
    ) {
      throw new ApiError('validation_failed', { captainOrder: 'invalid' })
    }
    const registrations = await pvpRepository.listRegistrationSnapshots(
      tx,
      tournament.id,
    )
    if (
      !tournament.mpi_snapshot ||
      registrations.some((registration) => !registration.mpi_snapshot)
    ) {
      throw new ApiError('state_conflict')
    }
    const registered = new Set(registrations.map((entry) => entry.profile_id))
    if (teams.some((team) => !registered.has(team.captainId))) {
      throw new ApiError('state_conflict')
    }
    for (const team of teams) {
      if (
        Number(
          (
            await pvpRepository.countMainTeamMembers(
              tx,
              tournament.id,
              team.teamId,
            )
          ).count,
        ) !== 1
      ) {
        throw new ApiError('state_conflict')
      }
    }
    const at = deps.now()
    await pvpRepository.setDraftState(tx, tournament.id, {
      state: 'drafting',
      status: 'active',
      captainOrder: input.captainOrder as unknown as NonNullable<Json>,
      turnNo: 0,
      turnEndsAt: new Date(
        at.getTime() + input.turnSeconds * 1000,
      ).toISOString(),
      turnSeconds: input.turnSeconds,
      autoPick: input.autoPick,
      startedAt: at.toISOString(),
      pausedAt: null,
      at: at.toISOString(),
    })
    await pvpRepository.syncDraftCron(tx)
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'draft_started',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: { captainCount: teams.length, autoPick: input.autoPick },
    })
    return { status: 'active', currentTeamId: input.captainOrder[0] }
  })
}

export async function pausePvpDraft(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const tournamentId = parseTournamentId(body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(tx, tournamentId)
    if (!tournament || tournament.draft_status !== 'active') {
      throw new ApiError(tournament ? 'state_conflict' : 'not_found')
    }
    const at = deps.now().toISOString()
    await pvpRepository.setDraftState(tx, tournament.id, {
      status: 'paused',
      turnNo: tournament.draft_turn_no,
      turnEndsAt: null,
      pausedAt: at,
      at,
    })
    await pvpRepository.syncDraftCron(tx)
    await pvpRepository.writeAudit(tx, {
      tournamentId,
      actorId: organizer.userId,
      action: 'draft_paused',
      targetKind: 'tournament',
      targetId: tournamentId,
      details: {},
    })
    return { status: 'paused' }
  })
}

export async function resumePvpDraft(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const tournamentId = parseTournamentId(body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(tx, tournamentId)
    if (!tournament || tournament.draft_status !== 'paused') {
      throw new ApiError(tournament ? 'state_conflict' : 'not_found')
    }
    const at = deps.now()
    await pvpRepository.setDraftState(tx, tournament.id, {
      status: 'active',
      turnNo: tournament.draft_turn_no,
      turnEndsAt: new Date(
        at.getTime() + tournament.draft_turn_seconds * 1000,
      ).toISOString(),
      pausedAt: null,
      at: at.toISOString(),
    })
    await pvpRepository.syncDraftCron(tx)
    await pvpRepository.writeAudit(tx, {
      tournamentId,
      actorId: organizer.userId,
      action: 'draft_resumed',
      targetKind: 'tournament',
      targetId: tournamentId,
      details: {},
    })
    return { status: 'active' }
  })
}

async function applyDraftPick(
  deps: AppDeps,
  tx: Executor,
  tournament: Awaited<ReturnType<typeof pvpRepository.lockTournament>> & {},
  teamId: string,
  profileId: string,
  pickedBy: string,
  action: 'draft_pick' | 'draft_auto_pick' | 'draft_pick_overridden',
  reason?: string,
) {
  if (!tournament) {
    throw new ApiError('not_found')
  }
  if (!(await pvpRepository.findRegistration(tx, tournament.id, profileId))) {
    throw new ApiError('not_found')
  }
  if (await pvpRepository.findMembership(tx, tournament.id, profileId)) {
    throw new ApiError('state_conflict')
  }
  await pvpRepository.addTeamMember(tx, {
    tournamentId: tournament.id,
    teamId,
    profileId,
    position: 'player',
  })
  const turnNo = tournament.draft_turn_no + 1
  await pvpRepository.insertDraftPick(tx, {
    tournamentId: tournament.id,
    teamId,
    profileId,
    turnNo,
    pickedBy,
  })
  const order = draftOrderSchema.parse(tournament.draft_captain_order)
  const size = tournament.format === '3x3' ? 3 : 6
  const full = await Promise.all(
    order.map(
      async (candidateTeamId) =>
        Number(
          (
            await pvpRepository.countMainTeamMembers(
              tx,
              tournament.id,
              candidateTeamId,
            )
          ).count,
        ) >= size,
    ),
  )
  const complete = full.every(Boolean)
  const at = deps.now()
  await pvpRepository.setDraftState(tx, tournament.id, {
    status: complete ? 'completed' : 'active',
    turnNo,
    turnEndsAt: complete
      ? null
      : new Date(
          at.getTime() + tournament.draft_turn_seconds * 1000,
        ).toISOString(),
    at: at.toISOString(),
  })
  await pvpRepository.syncDraftCron(tx)
  await pvpRepository.writeAudit(tx, {
    tournamentId: tournament.id,
    actorId: pickedBy,
    action,
    targetKind: 'draft_pick',
    targetId: profileId,
    details: { turnNo, teamId, reason: reason ?? null },
  })
  return {
    turnNo,
    teamId,
    profileId,
    status: complete ? 'completed' : 'active',
    currentTeamId: complete ? null : currentDraftTeam(order, turnNo),
  }
}

export async function pickPvpDraftPlayer(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(
    pvpTournamentIdSchema.extend({
      profileId: z.uuid(),
      overrideReason: z.string().trim().min(5).max(500).optional(),
    }),
    body,
  )
  const { result, notices } = await withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament || tournament.draft_status !== 'active') {
      throw new ApiError(tournament ? 'state_conflict' : 'not_found')
    }
    const order = draftOrderSchema.parse(tournament.draft_captain_order)
    const teamId = currentDraftTeam(order, tournament.draft_turn_no)
    if (!teamId) {
      throw new ApiError('state_conflict')
    }
    const teams = await pvpRepository.listDraftTeams(tx, tournament.id)
    const currentTeam = teams.find((team) => team.teamId === teamId)
    if (!currentTeam) {
      throw new ApiError('state_conflict')
    }
    let authorized = currentTeam.captainId === participant.userId
    if (!authorized && input.overrideReason) {
      await requireOrganizer(deps, actor)
      authorized = true
    }
    if (!authorized) {
      throw new ApiError('forbidden')
    }
    if (
      (!tournament.draft_turn_ends_at ||
        deps.now() >= new Date(tournament.draft_turn_ends_at)) &&
      !input.overrideReason
    ) {
      throw new ApiError('state_conflict')
    }
    const result = await applyDraftPick(
      deps,
      tx,
      tournament,
      teamId,
      input.profileId,
      participant.userId,
      input.overrideReason ? 'draft_pick_overridden' : 'draft_pick',
      input.overrideReason,
    )
    const nextTeam = result.currentTeamId
      ? teams.find((team) => team.teamId === result.currentTeamId)
      : null
    const notices = nextTeam
      ? await savePvpNotifications(tx, {
          recipientIds: [nextTeam.captainId],
          actorId: participant.userId,
          kind: 'pvp_draft_turn',
          title: 'Ваш ход в драфте PvP-турнира',
          source: {
            kind: 'pvp_draft_turn',
            id: `${tournament.id}:${result.turnNo}`,
          },
          target: { kind: 'pvp_tournament', id: tournament.id },
        })
      : []
    return { result, notices }
  })
  await deliverPvpNotifications(deps, notices)
  return result
}

export async function correctPvpDraftPick(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(draftCorrectionSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament || tournament.draft_status !== 'active') {
      throw new ApiError(tournament ? 'state_conflict' : 'not_found')
    }
    const picks = await pvpRepository.listDraftPicks(tx, tournament.id)
    const latest = picks.at(-1)
    if (!latest || latest.turn_no !== input.turnNo) {
      throw new ApiError('state_conflict')
    }
    const oldMember = await pvpRepository.findMembership(
      tx,
      tournament.id,
      latest.profile_id,
    )
    if (!oldMember || oldMember.team_id !== latest.team_id) {
      throw new ApiError('state_conflict')
    }
    if (
      !(await pvpRepository.findRegistration(
        tx,
        tournament.id,
        input.profileId,
      ))
    ) {
      throw new ApiError('not_found')
    }
    if (
      await pvpRepository.findMembership(tx, tournament.id, input.profileId)
    ) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.removeTeamMember(tx, oldMember.id)
    await pvpRepository.addTeamMember(tx, {
      tournamentId: tournament.id,
      teamId: latest.team_id,
      profileId: input.profileId,
      position: 'player',
    })
    await pvpRepository.updateDraftPick(
      tx,
      latest.id,
      input.profileId,
      organizer.userId,
      deps.now().toISOString(),
    )
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'draft_pick_corrected',
      targetKind: 'draft_pick',
      targetId: latest.id,
      details: {
        turnNo: input.turnNo,
        fromProfileId: latest.profile_id,
        toProfileId: input.profileId,
        reason: input.reason,
      },
    })
    return { corrected: true }
  })
}

export async function autoPickPvpDrafts(deps: AppDeps, secret: string | null) {
  if (!isValidCronSecret(secret, deps.cronSecret)) {
    throw new ApiError('forbidden')
  }
  const due = await pvpRepository.listDueAutoDrafts(
    deps.db,
    deps.now().toISOString(),
  )
  let picked = 0
  for (const { id } of due) {
    const result = await withTransaction(deps.db, async (tx) => {
      const tournament = await pvpRepository.lockTournament(tx, id)
      if (
        !tournament ||
        tournament.draft_status !== 'active' ||
        !tournament.draft_auto_pick ||
        !tournament.draft_turn_ends_at ||
        deps.now() < new Date(tournament.draft_turn_ends_at)
      ) {
        return false
      }
      const order = draftOrderSchema.parse(tournament.draft_captain_order)
      const teamId = currentDraftTeam(order, tournament.draft_turn_no)
      if (!teamId) {
        return false
      }
      const teams = await pvpRepository.listDraftTeams(tx, tournament.id)
      const team = teams.find((candidate) => candidate.teamId === teamId)
      if (!team) {
        return false
      }
      const registrations = await pvpRepository.listRegistrationSnapshots(
        tx,
        tournament.id,
      )
      const assigned = new Set([
        ...(await pvpRepository.listDraftPicks(tx, tournament.id)).map(
          (pick) => pick.profile_id,
        ),
        ...teams.map((candidate) => candidate.captainId),
      ])
      const available = registrations
        .filter((entry) => !assigned.has(entry.profile_id))
        .map((entry, orderIndex) => ({
          profileId: entry.profile_id,
          orderIndex,
          mpi:
            mpiSnapshotParticipantSchema.safeParse(entry.mpi_snapshot).data
              ?.mpi ?? null,
        }))
        .sort((left, right) => {
          if (left.mpi === null || right.mpi === null) {
            return left.mpi === right.mpi
              ? left.orderIndex - right.orderIndex
              : left.mpi === null
                ? 1
                : -1
          }
          return right.mpi - left.mpi || left.orderIndex - right.orderIndex
        })
      const next = available[0]
      if (!next) {
        const at = deps.now().toISOString()
        await pvpRepository.setDraftState(tx, tournament.id, {
          status: 'paused',
          turnNo: tournament.draft_turn_no,
          turnEndsAt: null,
          pausedAt: at,
          at,
        })
        await pvpRepository.syncDraftCron(tx)
        await pvpRepository.writeAudit(tx, {
          tournamentId: tournament.id,
          actorId: tournament.created_by,
          action: 'draft_auto_pick_paused',
          targetKind: 'tournament',
          targetId: tournament.id,
          details: { reason: 'no_available_players' },
        })
        return false
      }
      await applyDraftPick(
        deps,
        tx,
        tournament,
        teamId,
        next.profileId,
        team.captainId,
        'draft_auto_pick',
      )
      return true
    })
    if (result) {
      picked += 1
    }
  }
  return { picked }
}

async function validateScheduleTeams(
  tx: Executor,
  tournament: NonNullable<
    Awaited<ReturnType<typeof pvpRepository.lockTournament>>
  >,
) {
  const teams = await pvpRepository.listTournamentTeams(tx, tournament.id)
  const expectedSize = tournament.format === '3x3' ? 3 : 6
  if (teams.length < 2 || teams.length > tournament.team_limit) {
    throw new ApiError('validation_failed', { teams: 'not_ready' })
  }
  for (const team of teams) {
    const count = await pvpRepository.countMainTeamMembers(
      tx,
      tournament.id,
      team.id,
    )
    if (Number(count.count) !== expectedSize) {
      throw new ApiError('validation_failed', { teams: 'not_ready' })
    }
  }
  return teams
}

export async function previewPvpSchedule(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  await requireOrganizer(deps, actor)
  const input = parseBody(pvpScheduleSchema, body)
  const tournament = await pvpRepository.findTournament(
    deps.db,
    input.tournamentId,
  )
  if (!tournament) {
    throw new ApiError('not_found')
  }
  if (
    !['team_formation', 'drafting'].includes(tournament.state) ||
    (tournament.state === 'drafting' && tournament.draft_status !== 'completed')
  ) {
    throw new ApiError('state_conflict')
  }
  const teams = await validateScheduleTeams(deps.db, tournament)
  const seed = input.seed ?? tournament.generation_seed ?? 0
  const generated = buildSchedule(
    teams.map((team) => team.id),
    { ...input, seed },
  )
  return {
    ...generated,
    seed,
    teamCount: teams.length,
    generatedAt: deps.now().toISOString(),
  }
}

export async function generatePvpSchedule(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(pvpScheduleSchema, body)
  const { result, notices } = await withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (
      !['team_formation', 'drafting'].includes(tournament.state) ||
      (tournament.state === 'drafting' &&
        tournament.draft_status !== 'completed') ||
      Number((await pvpRepository.countMatches(tx, tournament.id)).count) > 0
    ) {
      throw new ApiError('state_conflict')
    }
    const teams = await validateScheduleTeams(tx, tournament)
    const teamIds = teams.map((team) => team.id)
    const seed = input.seed ?? tournament.generation_seed ?? 0
    const generated = buildSchedule(teamIds, { ...input, seed })
    for (const team of teams) {
      if (team.status !== 'locked') {
        await pvpRepository.setTeamStatus(tx, team.id, 'locked')
      }
    }
    const matches = await pvpRepository.createMatches(
      tx,
      tournament.id,
      generated.matches,
    )
    for (const match of matches) {
      if (
        match.stage === 'elimination' &&
        (match.team_a_id === null) !== (match.team_b_id === null)
      ) {
        const winnerTeamId = match.team_a_id ?? match.team_b_id
        if (winnerTeamId) {
          await pvpRepository.setMatch(tx, match.id, {
            status: 'approved',
            winnerTeamId,
            approvedAt: deps.now().toISOString(),
          })
          await advanceKnockoutWinner(tx, {
            ...match,
            status: 'approved',
            winner_team_id: winnerTeamId,
          })
        }
      }
    }
    const at = deps.now().toISOString()
    const currentSettings =
      tournament.settings !== null &&
      typeof tournament.settings === 'object' &&
      !Array.isArray(tournament.settings)
        ? tournament.settings
        : {}
    const settings = JSON.parse(
      JSON.stringify({
        ...currentSettings,
        schedule: {
          system: input.system,
          groups: generated.groups,
          groupCount: input.groupCount ?? null,
          qualifiersPerGroup: input.qualifiersPerGroup ?? null,
          qualifiersSelected: false,
        },
      }),
    ) as NonNullable<Json>
    await pvpRepository.saveScheduleSettings(tx, tournament.id, settings, at)
    await pvpRepository.setGenerationSeed(tx, tournament.id, seed)
    await pvpRepository.setState(
      tx,
      tournament.id,
      'scheduled',
      tournament.version,
      at,
    )
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'schedule_generated',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: {
        system: input.system,
        teamCount: teamIds.length,
        matchCount: matches.length,
        seed,
      },
    })
    const recipients = await pvpRepository.listTournamentParticipantIds(
      tx,
      tournament.id,
    )
    const notices = await savePvpNotifications(tx, {
      recipientIds: recipients.map(({ id }) => id),
      actorId: organizer.userId,
      kind: 'pvp_match_update',
      title: 'Опубликовано расписание PvP-турнира',
      body: tournament.title,
      source: { kind: 'pvp_schedule_generated', id: tournament.id },
      target: { kind: 'pvp_tournament', id: tournament.id },
    })
    return {
      result: { scheduleGenerated: true, matchCount: matches.length },
      notices,
    }
  })
  await deliverPvpNotifications(deps, notices)
  return result
}

export async function selectPvpQualifiers(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    pvpTournamentIdSchema.extend({
      groups: z
        .record(
          z.string().regex(/^group[1-9]\d*$/),
          z.array(z.uuid()).min(1).max(100),
        )
        .refine((value) => Object.keys(value).length <= 100),
    }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (tournament.state !== 'scheduled') {
      throw new ApiError('state_conflict')
    }
    const settings =
      typeof tournament.settings === 'object' &&
      tournament.settings !== null &&
      !Array.isArray(tournament.settings)
        ? tournament.settings
        : {}
    const schedule = settings.schedule
    if (
      !schedule ||
      typeof schedule !== 'object' ||
      Array.isArray(schedule) ||
      schedule.system !== 'groups_playoffs' ||
      schedule.qualifiersSelected === true
    ) {
      throw new ApiError('state_conflict')
    }
    const sourceGroups = schedule.groups
    if (
      !sourceGroups ||
      typeof sourceGroups !== 'object' ||
      Array.isArray(sourceGroups)
    ) {
      throw new ApiError('state_conflict')
    }
    const groupEntries = Object.entries(sourceGroups).filter(
      (entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) &&
        entry[1].every((id) => typeof id === 'string'),
    )
    const expectedPerGroup = Number(schedule.qualifiersPerGroup)
    if (
      !Number.isInteger(expectedPerGroup) ||
      expectedPerGroup < 1 ||
      groupEntries.length < 2 ||
      Object.keys(input.groups).length !== groupEntries.length
    ) {
      throw new ApiError('validation_failed', { groups: 'invalid' })
    }
    const matches = await pvpRepository.listTournamentMatchesForResults(
      tx,
      tournament.id,
    )
    for (let index = 0; index < groupEntries.length; index += 1) {
      const key = `group${index + 1}`
      const teamsInGroup = groupEntries[index]?.[1] ?? []
      const selected = input.groups[key]
      if (
        !selected ||
        selected.length !== expectedPerGroup ||
        new Set(selected).size !== selected.length ||
        selected.some((teamId) => !teamsInGroup.includes(teamId))
      ) {
        throw new ApiError('validation_failed', { groups: 'invalid_selection' })
      }
      if (
        matches.some(
          (match) =>
            match.stage === `group-${index + 1}` &&
            (match.team_a_id !== null || match.team_b_id !== null) &&
            !['approved', 'cancelled'].includes(match.status),
        )
      ) {
        throw new ApiError('state_conflict')
      }
    }
    const selectedIds = groupEntries.flatMap(
      (_, index) => input.groups[`group${index + 1}`] ?? [],
    )
    if (new Set(selectedIds).size !== selectedIds.length) {
      throw new ApiError('validation_failed', { groups: 'duplicate_team' })
    }
    const playoffMatches = matches
      .filter((match) => match.stage === 'playoff' && match.round_no === 1)
      .sort((a, b) => a.match_no - b.match_no)
    if (
      playoffMatches.length === 0 ||
      selectedIds.length > playoffMatches.length * 2
    ) {
      throw new ApiError('state_conflict')
    }
    const byeCount = playoffMatches.length * 2 - selectedIds.length
    let teamIndex = 0
    const at = deps.now().toISOString()
    for (let index = 0; index < playoffMatches.length; index += 1) {
      const match = playoffMatches[index]!
      if (index < byeCount) {
        const winnerTeamId = selectedIds[teamIndex++]
        if (!winnerTeamId) {
          throw new ApiError('state_conflict')
        }
        await pvpRepository.setMatch(tx, match.id, {
          teamAId: winnerTeamId,
          teamBId: null,
          status: 'approved',
          winnerTeamId,
          approvedAt: at,
        })
        await advanceKnockoutWinner(tx, {
          ...match,
          status: 'approved',
          winner_team_id: winnerTeamId,
          stage: 'playoff',
        })
      } else {
        const teamAId = selectedIds[teamIndex++] ?? null
        const teamBId = selectedIds[teamIndex++] ?? null
        await pvpRepository.setMatch(tx, match.id, { teamAId, teamBId })
      }
    }
    await pvpRepository.saveScheduleSettings(
      tx,
      tournament.id,
      {
        ...settings,
        schedule: {
          ...schedule,
          qualifiersSelected: true,
          selectedTeams: selectedIds,
        },
      } as NonNullable<Json>,
      at,
    )
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'playoff_qualifiers_selected',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: { qualifierCount: selectedIds.length },
    })
    return { selected: selectedIds.length }
  })
}

export async function getPvpMatch(deps: AppDeps, actor: Actor, body: unknown) {
  requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(matchIdSchema, body)
  const match = await pvpRepository.findMatch(deps.db, input.matchId)
  if (!match) {
    throw new ApiError('not_found')
  }
  const [scores, lineups, disputes] = await Promise.all([
    pvpRepository.listRoundScores(deps.db, match.id),
    pvpRepository.listMatchLineups(deps.db, match.id),
    pvpRepository.listMatchDisputes(deps.db, match.id),
  ])
  return { match, scores, lineups, disputes }
}

export async function assignPvpJudge(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    matchIdSchema.extend({
      judgeId: z.uuid(),
      bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]).default(1),
    }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    if (
      match.status !== 'scheduled' ||
      !match.team_a_id ||
      !match.team_b_id ||
      match.team_a_id === match.team_b_id
    ) {
      throw new ApiError('state_conflict')
    }
    const profile = await pvpRepository.findUserRole(tx, input.judgeId)
    if (
      !profile ||
      !INTERNAL_ROLES.includes(
        profile.access_role as (typeof INTERNAL_ROLES)[number],
      )
    ) {
      throw new ApiError('validation_failed', { judgeId: 'invalid_role' })
    }
    if (await pvpRepository.findMembership(tx, tournament.id, input.judgeId)) {
      throw new ApiError('validation_failed', { judgeId: 'participant' })
    }
    await pvpRepository.setMatch(tx, match.id, {
      judgeId: input.judgeId,
      bestOf: input.bestOf,
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'match_judge_assigned',
      targetKind: 'match',
      targetId: match.id,
      details: { judgeId: input.judgeId, bestOf: input.bestOf },
    })
    return { matchId: match.id, judgeId: input.judgeId, bestOf: input.bestOf }
  })
}

export async function setPvpMatchReady(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const captain = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(matchIdSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    if (
      !['scheduled', 'ready'].includes(match.status) ||
      !match.team_a_id ||
      !match.team_b_id
    ) {
      throw new ApiError('state_conflict')
    }
    const membership = await pvpRepository.findMembership(
      tx,
      tournament.id,
      captain.userId,
    )
    if (
      !membership ||
      membership.position !== 'captain' ||
      ![match.team_a_id, match.team_b_id].includes(membership.team_id)
    ) {
      throw new ApiError('forbidden')
    }
    const isTeamA = membership.team_id === match.team_a_id
    const ownReadyAt = isTeamA ? match.team_a_ready_at : match.team_b_ready_at
    if (ownReadyAt) {
      return {
        ready: true,
        matchReady: Boolean(match.team_a_ready_at && match.team_b_ready_at),
      }
    }
    const team = await pvpRepository.findTeam(tx, membership.team_id)
    const members = await pvpRepository.listTeamMembers(
      tx,
      tournament.id,
      membership.team_id,
    )
    const starters = members
    const expectedSize = tournament.format === '3x3' ? 3 : 6
    if (!team || team.status !== 'locked' || starters.length !== expectedSize) {
      throw new ApiError('validation_failed', { roster: 'not_ready' })
    }
    const at = deps.now().toISOString()
    await pvpRepository.saveMatchLineup(
      tx,
      match.id,
      team.id,
      starters.map((member) => member.profile_id),
      at,
    )
    const teamAReadyAt = isTeamA
      ? (match.team_a_ready_at ?? at)
      : match.team_a_ready_at
    const teamBReadyAt = isTeamA
      ? match.team_b_ready_at
      : (match.team_b_ready_at ?? at)
    const status = teamAReadyAt && teamBReadyAt ? 'ready' : 'scheduled'
    await pvpRepository.setMatch(tx, match.id, {
      status,
      teamAReadyAt,
      teamBReadyAt,
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: captain.userId,
      action: 'match_team_ready',
      targetKind: 'match',
      targetId: match.id,
      details: { teamId: team.id },
    })
    return { ready: true, matchReady: status === 'ready' }
  })
}

export async function startPvpMatch(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(matchIdSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    const judge = validateJudgeMatch(actor, match.judge_id)
    const lineups = await pvpRepository.listMatchLineups(tx, match.id)
    if (
      match.status !== 'ready' ||
      !match.team_a_id ||
      !match.team_b_id ||
      !match.team_a_ready_at ||
      !match.team_b_ready_at ||
      !lineups.some((lineup) => lineup.team_id === match.team_a_id) ||
      !lineups.some((lineup) => lineup.team_id === match.team_b_id) ||
      lineups.some((lineup) => lineup.profile_id === judge.userId)
    ) {
      throw new ApiError('state_conflict')
    }
    const at = deps.now().toISOString()
    if (tournament.state === 'scheduled') {
      await pvpRepository.setState(
        tx,
        tournament.id,
        'running',
        tournament.version,
        at,
      )
    } else if (tournament.state !== 'running') {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.setMatch(tx, match.id, {
      status: 'running',
      startedAt: at,
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: judge.userId,
      action: 'match_started',
      targetKind: 'match',
      targetId: match.id,
      details: {},
    })
    return { started: true, startedAt: at }
  })
}

export async function recordPvpRound(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    matchIdSchema.extend({
      roundNo: z.number().int().positive(),
      result: z.enum(['win', 'draw', 'replay', 'warning', 'technical']),
      winnerTeamId: z.uuid().nullable().default(null),
      comment: z.string().trim().max(1000).nullable().default(null),
    }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    const existing = await pvpRepository.findRoundScore(
      tx,
      match.id,
      input.roundNo,
    )
    if (existing) {
      if (
        existing.result === input.result &&
        existing.winner_team_id === input.winnerTeamId &&
        existing.comment === input.comment
      ) {
        return { id: existing.id, roundNo: existing.round_no, idempotent: true }
      }
      throw new ApiError('state_conflict')
    }
    if (['elimination', 'playoff'].includes(match.stage)) {
      const tournamentMatches =
        await pvpRepository.listTournamentMatchesForResults(tx, tournament.id)
      const finalRound = Math.max(
        0,
        ...tournamentMatches
          .filter((entry) => ['elimination', 'playoff'].includes(entry.stage))
          .map((entry) => entry.round_no),
      )
      const thirdPlace = tournamentMatches.find(
        (entry) => entry.stage === 'third_place',
      )
      if (
        match.round_no === finalRound &&
        thirdPlace &&
        !['approved', 'cancelled'].includes(thirdPlace.status)
      ) {
        throw new ApiError('state_conflict', {
          match: 'third_place_must_finish_before_final',
        })
      }
    }
    if (
      !['scheduled', 'running'].includes(match.status) ||
      !match.team_a_id ||
      !match.team_b_id
    ) {
      throw new ApiError('state_conflict')
    }
    if (tournament.state === 'scheduled') {
      await pvpRepository.setState(
        tx,
        tournament.id,
        'running',
        tournament.version,
        deps.now().toISOString(),
      )
    } else if (tournament.state !== 'running') {
      throw new ApiError('state_conflict')
    }
    if (
      (input.result === 'win' || input.result === 'technical') !==
        (input.winnerTeamId !== null) ||
      (input.winnerTeamId !== null &&
        ![match.team_a_id, match.team_b_id].includes(input.winnerTeamId))
    ) {
      throw new ApiError('validation_failed', { winnerTeamId: 'invalid' })
    }
    if (
      (input.result === 'warning' ||
        input.result === 'replay' ||
        input.result === 'technical') &&
      (!input.comment || input.comment.length < 5)
    ) {
      throw new ApiError('validation_failed', { comment: 'required' })
    }
    const scores = await pvpRepository.listRoundScores(tx, match.id)
    const lastRound = scores.at(-1)?.round_no ?? 0
    if (input.roundNo !== lastRound + 1) {
      throw new ApiError('state_conflict')
    }
    const score = await pvpRepository.createRoundScore(tx, {
      matchId: match.id,
      roundNo: input.roundNo,
      winnerTeamId: input.winnerTeamId,
      result: input.result,
      comment: input.comment,
      recordedBy: organizer.userId,
    })
    let winnerTeamId: string | null = null
    if (input.result === 'technical') {
      winnerTeamId = input.winnerTeamId
    } else if (input.result === 'win') {
      const lastReplayRound =
        scores.filter((entry) => entry.result === 'replay').at(-1)?.round_no ??
        0
      const winsA =
        scores.filter(
          (entry) =>
            entry.round_no > lastReplayRound &&
            entry.result === 'win' &&
            entry.winner_team_id === match.team_a_id,
        ).length + (input.winnerTeamId === match.team_a_id ? 1 : 0)
      const winsB =
        scores.filter(
          (entry) =>
            entry.round_no > lastReplayRound &&
            entry.result === 'win' &&
            entry.winner_team_id === match.team_b_id,
        ).length + (input.winnerTeamId === match.team_b_id ? 1 : 0)
      const requiredWins = Math.ceil(match.best_of / 2)
      if (winsA >= requiredWins) {
        winnerTeamId = match.team_a_id
      }
      if (winsB >= requiredWins) {
        winnerTeamId = match.team_b_id
      }
    }
    const matchComplete = winnerTeamId !== null
    await pvpRepository.setMatch(tx, match.id, {
      status: matchComplete ? 'approved' : 'running',
      winnerTeamId,
      ...(matchComplete ? { approvedAt: deps.now().toISOString() } : {}),
      ...(match.started_at ? {} : { startedAt: deps.now().toISOString() }),
      ...(input.result === 'technical'
        ? { technicalReason: input.comment }
        : {}),
    })
    if (matchComplete) {
      await advanceKnockoutWinner(tx, {
        ...match,
        status: 'approved',
        winner_team_id: winnerTeamId,
      })
      await updateThirdPlaceMatch(tx, tournament.id, match.stage)
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'match_round_recorded',
      targetKind: 'round_score',
      targetId: score.id,
      details: {
        roundNo: input.roundNo,
        result: input.result,
        winnerTeamId: input.winnerTeamId,
      },
    })
    if (matchComplete) {
      await pvpRepository.writeAudit(tx, {
        tournamentId: tournament.id,
        actorId: organizer.userId,
        action: 'match_result_approved',
        targetKind: 'match',
        targetId: match.id,
        details: { winnerTeamId },
      })
    }
    return {
      id: score.id,
      roundNo: score.round_no,
      idempotent: false,
      winnerTeamId,
      matchComplete,
    }
  })
}

export async function undoPvpMatchWin(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(matchIdSchema.extend({ teamId: z.uuid() }), body)
  return withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    if (tournament.state !== 'running') {
      throw new ApiError('state_conflict')
    }
    if (match.stage === 'third_place') {
      const tournamentMatches =
        await pvpRepository.listTournamentMatchesForResults(tx, tournament.id)
      const finalRound = Math.max(
        0,
        ...tournamentMatches
          .filter((entry) => ['elimination', 'playoff'].includes(entry.stage))
          .map((entry) => entry.round_no),
      )
      const finalMatch = tournamentMatches.find(
        (entry) =>
          ['elimination', 'playoff'].includes(entry.stage) &&
          entry.round_no === finalRound,
      )
      if (
        finalMatch &&
        (finalMatch.status !== 'scheduled' || finalMatch.started_at !== null)
      ) {
        throw new ApiError('state_conflict', {
          match: 'final_already_started',
        })
      }
    }
    if (
      !['running', 'approved'].includes(match.status) ||
      ![match.team_a_id, match.team_b_id].includes(input.teamId)
    ) {
      throw new ApiError('state_conflict')
    }
    const scores = await pvpRepository.listRoundScores(tx, match.id)
    const lastWin = [...scores]
      .reverse()
      .find(
        (score) =>
          score.result === 'win' && score.winner_team_id === input.teamId,
      )
    if (!lastWin) {
      throw new ApiError('state_conflict')
    }
    const requiredWins = Math.ceil(match.best_of / 2)
    const teamWins = scores.filter(
      (score) =>
        score.result === 'win' && score.winner_team_id === input.teamId,
    ).length
    const undoFinishesMatch =
      match.status === 'approved' && teamWins <= requiredWins
    const next = undoFinishesMatch
      ? await pvpRepository.findNextEliminationMatch(
          tx,
          tournament.id,
          match.stage,
          match.round_no,
          match.match_no,
        )
      : null
    if (next && (next.status !== 'scheduled' || next.started_at !== null)) {
      throw new ApiError('state_conflict', {
        match: 'next_match_already_started',
      })
    }
    if (undoFinishesMatch && ['elimination', 'playoff'].includes(match.stage)) {
      const thirdPlace = (
        await pvpRepository.listTournamentMatchesForResults(tx, tournament.id)
      ).find(
        (entry) =>
          entry.stage === 'third_place' &&
          entry.round_no === match.round_no + 1,
      )
      if (
        thirdPlace &&
        (thirdPlace.status !== 'scheduled' || thirdPlace.started_at !== null)
      ) {
        throw new ApiError('state_conflict', {
          match: 'next_match_already_started',
        })
      }
    }
    await pvpRepository.deleteRoundScore(tx, lastWin.id)
    const remaining = scores.filter((score) => score.id !== lastWin.id)
    await pvpRepository.renumberRoundScores(tx, match.id, remaining)
    if (undoFinishesMatch) {
      await pvpRepository.setMatch(tx, match.id, {
        status: 'running',
        winnerTeamId: null,
        approvedAt: null,
      })
      if (next) {
        await pvpRepository.setMatch(tx, next.id, {
          ...(match.match_no % 2 === 1 ? { teamAId: null } : { teamBId: null }),
        })
      }
      if (['elimination', 'playoff'].includes(match.stage)) {
        const thirdPlace = (
          await pvpRepository.listTournamentMatchesForResults(tx, tournament.id)
        ).find((entry) => entry.stage === 'third_place')
        if (thirdPlace?.status === 'scheduled') {
          await pvpRepository.setMatch(tx, thirdPlace.id, {
            teamAId: null,
            teamBId: null,
          })
        }
      }
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'match_win_undone',
      targetKind: 'match',
      targetId: match.id,
      details: { teamId: input.teamId, undoneRoundNo: lastWin.round_no },
    })
    return { undone: true, matchComplete: !undoFinishesMatch }
  })
}

async function advanceKnockoutWinner(
  tx: Executor,
  match: NonNullable<Awaited<ReturnType<typeof pvpRepository.findMatch>>>,
) {
  if (
    !['elimination', 'playoff'].includes(match.stage) ||
    !match.winner_team_id
  ) {
    return
  }
  const next = await pvpRepository.findNextEliminationMatch(
    tx,
    match.tournament_id,
    match.stage,
    match.round_no,
    match.match_no,
  )
  if (!next || next.status !== 'scheduled') {
    return
  }
  await pvpRepository.setMatch(tx, next.id, {
    ...(match.match_no % 2 === 1
      ? { teamAId: match.winner_team_id }
      : { teamBId: match.winner_team_id }),
  })
}

async function updateThirdPlaceMatch(
  tx: Executor,
  tournamentId: string,
  stage: string,
) {
  if (!['elimination', 'playoff'].includes(stage)) {
    return
  }
  const matches = await pvpRepository.listTournamentMatchesForResults(
    tx,
    tournamentId,
  )
  const thirdPlace = matches.find((match) => match.stage === 'third_place')
  if (!thirdPlace || thirdPlace.status !== 'scheduled') {
    return
  }
  const semifinals = matches.filter(
    (match) =>
      match.stage === stage && match.round_no === thirdPlace.round_no - 1,
  )
  if (
    semifinals.length !== 2 ||
    semifinals.some(
      (match) => !['approved', 'cancelled'].includes(match.status),
    )
  ) {
    return
  }
  const losers = semifinals.flatMap((match) =>
    match.status === 'approved' &&
    match.winner_team_id &&
    match.team_a_id &&
    match.team_b_id
      ? [
          match.team_a_id === match.winner_team_id
            ? match.team_b_id
            : match.team_a_id,
        ]
      : [],
  )
  if (losers.length !== 2) {
    await pvpRepository.setMatch(tx, thirdPlace.id, { status: 'cancelled' })
    return
  }
  await pvpRepository.setMatch(tx, thirdPlace.id, {
    teamAId: losers[0]!,
    teamBId: losers[1]!,
  })
}

export async function approvePvpMatch(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(matchIdSchema, body)
  const { result, notices } = await withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    const judge = validateJudgeMatch(actor, match.judge_id)
    if (match.status !== 'pending_approval' || !match.winner_team_id) {
      throw new ApiError('state_conflict')
    }
    const openDisputes = await pvpRepository.countOpenDisputes(tx, match.id)
    if (Number(openDisputes.count) > 0) {
      throw new ApiError('state_conflict')
    }
    const at = deps.now().toISOString()
    await pvpRepository.setMatch(tx, match.id, {
      status: 'approved',
      approvedAt: at,
    })
    await advanceKnockoutWinner(tx, match)
    await updateThirdPlaceMatch(tx, tournament.id, match.stage)
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: judge.userId,
      action: 'match_result_approved',
      targetKind: 'match',
      targetId: match.id,
      details: { winnerTeamId: match.winner_team_id },
    })
    const recipientIds = (
      await Promise.all(
        [match.team_a_id, match.team_b_id]
          .filter((teamId): teamId is string => teamId !== null)
          .map((teamId) =>
            pvpRepository.listTeamMembers(tx, tournament.id, teamId),
          ),
      )
    ).flatMap((members) => members.map(({ profile_id }) => profile_id))
    const notices = await savePvpNotifications(tx, {
      recipientIds,
      actorId: judge.userId,
      kind: 'pvp_match_update',
      title: 'Судья утвердил результат PvP-матча',
      source: { kind: 'pvp_match_approved', id: match.id },
      target: { kind: 'pvp_tournament', id: tournament.id },
    })
    return {
      result: { approved: true, winnerTeamId: match.winner_team_id },
      notices,
    }
  })
  await deliverPvpNotifications(deps, notices)
  return result
}

export async function openPvpDispute(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const captain = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(
    matchIdSchema.extend({ reason: z.string().trim().min(5).max(2000) }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    if (match.status !== 'pending_approval') {
      throw new ApiError('state_conflict')
    }
    const membership = await pvpRepository.findMembership(
      tx,
      tournament.id,
      captain.userId,
    )
    if (
      !membership ||
      membership.position !== 'captain' ||
      ![match.team_a_id, match.team_b_id].includes(membership.team_id)
    ) {
      throw new ApiError('forbidden')
    }
    const dispute = await pvpRepository.createDispute(tx, {
      tournamentId: tournament.id,
      matchId: match.id,
      openedBy: captain.userId,
      reason: input.reason,
    })
    await pvpRepository.setMatch(tx, match.id, { status: 'disputed' })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: captain.userId,
      action: 'match_disputed',
      targetKind: 'dispute',
      targetId: dispute.id,
      details: { matchId: match.id },
    })
    return { id: dispute.id, state: dispute.state }
  })
}

export async function resolvePvpDispute(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    z.object({
      disputeId: z.uuid(),
      decision: z.enum(['reject', 'replay']),
      resolution: z.string().trim().min(5).max(2000),
    }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const initial = await pvpRepository.findDispute(tx, input.disputeId)
    if (!initial) {
      throw new ApiError('not_found')
    }
    const { tournament, match } = await lockPvpMatch(tx, initial.match_id)
    const dispute = await pvpRepository.findDispute(tx, input.disputeId)
    if (!dispute || dispute.state !== 'open' || match.status !== 'disputed') {
      throw new ApiError('state_conflict')
    }
    const at = deps.now().toISOString()
    await pvpRepository.setDispute(tx, dispute.id, {
      state: input.decision === 'reject' ? 'rejected' : 'resolved',
      resolution: input.resolution,
      resolvedBy: organizer.userId,
      resolvedAt: at,
    })
    if (input.decision === 'replay') {
      const scores = await pvpRepository.listRoundScores(tx, match.id)
      await pvpRepository.createRoundScore(tx, {
        matchId: match.id,
        roundNo: (scores.at(-1)?.round_no ?? 0) + 1,
        winnerTeamId: null,
        result: 'replay',
        comment: input.resolution,
        recordedBy: organizer.userId,
      })
      await pvpRepository.setMatch(tx, match.id, {
        status: 'running',
        winnerTeamId: null,
      })
    } else {
      await pvpRepository.setMatch(tx, match.id, { status: 'pending_approval' })
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'match_dispute_resolved',
      targetKind: 'dispute',
      targetId: dispute.id,
      details: { decision: input.decision, resolution: input.resolution },
    })
    return { resolved: true, decision: input.decision }
  })
}

export async function correctPvpResult(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    matchIdSchema.extend({
      winnerTeamId: z.uuid(),
      reason: z.string().trim().min(5).max(1000),
    }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const { tournament, match } = await lockPvpMatch(tx, input.matchId)
    if (
      match.status !== 'approved' ||
      !match.team_a_id ||
      !match.team_b_id ||
      ![match.team_a_id, match.team_b_id].includes(input.winnerTeamId) ||
      input.winnerTeamId === match.winner_team_id
    ) {
      throw new ApiError('state_conflict')
    }
    const next = ['elimination', 'playoff'].includes(match.stage)
      ? await pvpRepository.findNextEliminationMatch(
          tx,
          tournament.id,
          match.stage,
          match.round_no,
          match.match_no,
        )
      : null
    if (next && (next.status !== 'scheduled' || next.started_at !== null)) {
      throw new ApiError('state_conflict')
    }
    const tournamentMatches =
      await pvpRepository.listTournamentMatchesForResults(tx, tournament.id)
    const thirdPlace = tournamentMatches.find(
      (item) => item.stage === 'third_place',
    )
    if (
      thirdPlace &&
      ['elimination', 'playoff'].includes(match.stage) &&
      match.round_no === thirdPlace.round_no - 1 &&
      thirdPlace.status !== 'scheduled'
    ) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.setMatch(tx, match.id, {
      winnerTeamId: input.winnerTeamId,
    })
    if (next) {
      await pvpRepository.setMatch(tx, next.id, {
        ...(match.match_no % 2 === 1
          ? { teamAId: input.winnerTeamId }
          : { teamBId: input.winnerTeamId }),
      })
    }
    if (
      thirdPlace &&
      match.round_no === thirdPlace.round_no - 1 &&
      ['elimination', 'playoff'].includes(match.stage)
    ) {
      await updateThirdPlaceMatch(tx, tournament.id, match.stage)
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'match_result_corrected',
      targetKind: 'match',
      targetId: match.id,
      details: {
        previousWinnerTeamId: match.winner_team_id,
        winnerTeamId: input.winnerTeamId,
        reason: input.reason,
      },
    })
    return { corrected: true }
  })
}

const hallCursorSchema = z.tuple([
  z.number().int().positive(),
  z.string().max(64),
  z.uuid(),
])
const rewardPlanSchema = z
  .array(
    z.object({
      place: z.number().int().positive().max(100),
      description: z.string().trim().max(500),
      kind: z.enum(['currency', 'item', 'resource', 'other']),
      quantity: z.number().positive().max(1_000_000_000_000),
      distribution: z.enum(['team', 'per_player']),
    }),
  )
  .max(100)

export async function configurePvpRewards(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(
    pvpTournamentIdSchema.extend({ rewards: rewardPlanSchema }),
    body,
  )
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(
      tx,
      input.tournamentId,
    )
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (tournament.state === 'completed' || tournament.state === 'cancelled') {
      throw new ApiError('state_conflict')
    }
    const settings = {
      ...(typeof tournament.settings === 'object' &&
      tournament.settings !== null &&
      !Array.isArray(tournament.settings)
        ? tournament.settings
        : {}),
      rewards: input.rewards,
    } as Json
    await pvpRepository.saveSettings(
      tx,
      tournament.id,
      settings as NonNullable<Json>,
      deps.now().toISOString(),
    )
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'reward_plan_changed',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: { rewardPlacesCount: input.rewards.length },
    })
    return { saved: true }
  })
}

export async function completePvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const tournamentId = parseTournamentId(body)
  const { result, notices } = await withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(tx, tournamentId)
    if (!tournament) {
      throw new ApiError('not_found')
    }
    if (tournament.state !== 'running' || tournament.completed_at) {
      throw new ApiError('state_conflict')
    }
    if (
      Number(
        (await pvpRepository.countOpenTournamentDisputes(tx, tournament.id))
          .count,
      ) > 0
    ) {
      throw new ApiError('state_conflict')
    }
    const teams = (
      await pvpRepository.listTournamentTeams(tx, tournament.id)
    ).filter((team) => team.status === 'locked')
    if (teams.length < 2) {
      throw new ApiError('state_conflict')
    }
    const matches = await pvpRepository.listTournamentMatchesForResults(
      tx,
      tournament.id,
    )
    if (
      !matches.length ||
      matches.some(
        (match) =>
          (match.team_a_id !== null || match.team_b_id !== null) &&
          !['approved', 'cancelled'].includes(match.status),
      )
    ) {
      throw new ApiError('state_conflict')
    }
    const scoreRows = await pvpRepository.listTournamentRoundScores(
      tx,
      tournament.id,
    )
    const scoresByMatch = new Map<string, typeof scoreRows>()
    for (const score of scoreRows) {
      const current = scoresByMatch.get(score.match_id) ?? []
      current.push(score)
      scoresByMatch.set(score.match_id, current)
    }
    const standingsMatches = matches.flatMap((match) => {
      if (
        match.status !== 'approved' ||
        !match.team_a_id ||
        !match.team_b_id ||
        !match.winner_team_id
      ) {
        return []
      }
      const scores = scoresByMatch.get(match.id) ?? []
      return [
        {
          teamAId: match.team_a_id,
          teamBId: match.team_b_id,
          winnerTeamId: match.winner_team_id,
          roundsA: scores.filter(
            (score) => score.winner_team_id === match.team_a_id,
          ).length,
          roundsB: scores.filter(
            (score) => score.winner_team_id === match.team_b_id,
          ).length,
          approved: true,
        },
      ]
    })
    const settings =
      typeof tournament.settings === 'object' &&
      tournament.settings !== null &&
      !Array.isArray(tournament.settings)
        ? tournament.settings
        : {}
    const savedSchedule = settings.schedule
    if (
      savedSchedule &&
      typeof savedSchedule === 'object' &&
      !Array.isArray(savedSchedule) &&
      savedSchedule.system === 'groups_playoffs' &&
      savedSchedule.qualifiersSelected !== true
    ) {
      throw new ApiError('state_conflict')
    }
    const tiebreakRules = Array.isArray(settings.tiebreakRules)
      ? settings.tiebreakRules.filter(
          (
            rule,
          ): rule is
            | 'points'
            | 'head_to_head'
            | 'round_difference'
            | 'rounds_won'
            | 'additional_match' =>
            [
              'points',
              'head_to_head',
              'round_difference',
              'rounds_won',
              'additional_match',
            ].includes(String(rule)),
        )
      : (['points', 'head_to_head', 'round_difference', 'rounds_won'] as const)
    const standings = computeStandings(
      teams.map((team) => team.id),
      standingsMatches,
      tiebreakRules,
    )
    const knockoutMatches = matches.filter(
      (match) =>
        ['elimination', 'playoff'].includes(match.stage) &&
        match.status === 'approved' &&
        match.team_a_id !== null &&
        match.team_b_id !== null,
    )
    if (!knockoutMatches.length && standings.additionalMatchTeams.length) {
      throw new ApiError('state_conflict', {
        standings: 'additional_match_required',
      })
    }
    let officialRows = standings.rows
    if (knockoutMatches.length) {
      const rankedByLeague = new Map(
        standings.rows.map((row) => [row.teamId, row.place]),
      )
      const deepestRound = Math.max(
        ...knockoutMatches.map((match) => match.round_no),
      )
      const final = knockoutMatches.find(
        (match) => match.round_no === deepestRound,
      )
      const podium = new Map<string, number>()
      if (final?.winner_team_id && final.team_a_id && final.team_b_id) {
        podium.set(final.winner_team_id, 1)
        podium.set(
          final.team_a_id === final.winner_team_id
            ? final.team_b_id
            : final.team_a_id,
          2,
        )
      }
      const thirdPlace = matches.find(
        (match) =>
          match.stage === 'third_place' &&
          match.status === 'approved' &&
          match.winner_team_id,
      )
      if (
        thirdPlace?.winner_team_id &&
        thirdPlace.team_a_id &&
        thirdPlace.team_b_id
      ) {
        podium.set(thirdPlace.winner_team_id, 3)
        podium.set(
          thirdPlace.team_a_id === thirdPlace.winner_team_id
            ? thirdPlace.team_b_id
            : thirdPlace.team_a_id,
          4,
        )
      }
      const furthestRound = new Map<string, number>()
      for (const match of knockoutMatches) {
        for (const teamId of [match.team_a_id, match.team_b_id]) {
          if (teamId) {
            furthestRound.set(
              teamId,
              Math.max(furthestRound.get(teamId) ?? 0, match.round_no),
            )
          }
        }
      }
      const orderedIds = [...teams.map((team) => team.id)].sort((a, b) => {
        const placeA = podium.get(a)
        const placeB = podium.get(b)
        if (placeA !== undefined || placeB !== undefined) {
          return (placeA ?? 999) - (placeB ?? 999)
        }
        return (
          (furthestRound.get(b) ?? 0) - (furthestRound.get(a) ?? 0) ||
          (rankedByLeague.get(a) ?? 999) - (rankedByLeague.get(b) ?? 999)
        )
      })
      officialRows = orderedIds.map((teamId, index) => ({
        ...(standings.rows.find((row) => row.teamId === teamId) ?? {
          teamId,
          played: 0,
          wins: 0,
          losses: 0,
          roundsWon: 0,
          roundsLost: 0,
          roundDifference: 0,
          points: 0,
        }),
        place: index + 1,
      }))
    }
    await pvpRepository.saveTeamResults(
      tx,
      officialRows.map((row) => ({
        tournamentId: tournament.id,
        teamId: row.teamId,
        place: row.place,
        played: row.played,
        wins: row.wins,
        losses: row.losses,
        roundsWon: row.roundsWon,
        roundsLost: row.roundsLost,
        points: row.points,
      })),
    )
    const playerResults: Array<{
      tournamentId: string
      teamId: string
      profileId: string
      place: number
    }> = []
    for (const row of officialRows) {
      for (const member of await pvpRepository.listTeamMembers(
        tx,
        tournament.id,
        row.teamId,
      )) {
        playerResults.push({
          tournamentId: tournament.id,
          teamId: row.teamId,
          profileId: member.profile_id,
          place: row.place,
        })
      }
    }
    await pvpRepository.savePlayerResults(tx, playerResults)
    const rewardPlan = rewardPlanSchema.safeParse(settings.rewards ?? [])
    if (!rewardPlan.success) {
      throw new ApiError('state_conflict', { rewards: 'invalid_plan' })
    }
    const rewards: Array<{
      tournamentId: string
      teamId: string
      profileId: string | null
      place: number
      description: string
      rewardKind: 'currency' | 'item' | 'resource' | 'other'
      quantity: number
      distribution: 'team' | 'per_player'
    }> = []
    for (const prize of rewardPlan.data) {
      for (const row of officialRows.filter(
        (item) => item.place === prize.place,
      )) {
        const base = {
          tournamentId: tournament.id,
          teamId: row.teamId,
          place: row.place,
          description: prize.description,
          rewardKind: prize.kind,
          quantity: prize.quantity,
          distribution: prize.distribution,
        }
        if (prize.distribution === 'team') {
          rewards.push({ ...base, profileId: null })
        } else {
          for (const member of playerResults.filter(
            (item) => item.teamId === row.teamId,
          )) {
            rewards.push({ ...base, profileId: member.profileId })
          }
        }
      }
    }
    await pvpRepository.createPvpRewards(tx, rewards)
    const at = deps.now().toISOString()
    await pvpRepository.setState(
      tx,
      tournament.id,
      'completed',
      tournament.version,
      at,
    )
    await pvpRepository.saveTournamentCompletedAt(tx, tournament.id, at)
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'tournament_completed',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: {
        teamCount: officialRows.length,
        rewardCount: rewards.length,
      },
    })
    const notices = await savePvpNotifications(tx, {
      recipientIds: playerResults.map(({ profileId }) => profileId),
      actorId: organizer.userId,
      kind: 'pvp_tournament_complete',
      title: 'PvP-турнир завершён, результаты утверждены',
      body: tournament.title,
      source: { kind: 'pvp_tournament_completed', id: tournament.id },
      target: { kind: 'pvp_tournament', id: tournament.id },
    })
    return { result: { completed: true, standings: officialRows }, notices }
  })
  await deliverPvpNotifications(deps, notices)
  return result
}

export async function issuePvpReward(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const organizer = await requireOrganizer(deps, actor)
  const input = parseBody(z.object({ rewardId: z.uuid() }), body)
  const { result, notices } = await withTransaction(deps.db, async (tx) => {
    const reward = await pvpRepository.findReward(tx, input.rewardId)
    if (!reward) {
      throw new ApiError('not_found')
    }
    const tournament = await pvpRepository.lockTournament(
      tx,
      reward.tournament_id,
    )
    if (!tournament || tournament.state !== 'completed') {
      throw new ApiError('state_conflict')
    }
    if (reward.awarded_at) {
      throw new ApiError('state_conflict')
    }
    const issued = await pvpRepository.markRewardIssued(
      tx,
      reward.id,
      organizer.userId,
      deps.now().toISOString(),
    )
    if (Number(issued.numUpdatedRows) !== 1) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'reward_recorded',
      targetKind: 'reward',
      targetId: reward.id,
      details: { profileId: reward.profile_id, place: reward.place },
    })
    const rewardRecipients = reward.profile_id
      ? [reward.profile_id]
      : reward.team_id
        ? (
            await pvpRepository.listTeamMembers(
              tx,
              tournament.id,
              reward.team_id,
            )
          ).map(({ profile_id }) => profile_id)
        : []
    const notices = await savePvpNotifications(tx, {
      recipientIds: rewardRecipients,
      actorId: organizer.userId,
      kind: 'pvp_reward',
      title: 'Отмечена выдача награды за PvP-турнир',
      body: reward.description || `Награда за ${reward.place} место турнира`,
      source: { kind: 'pvp_reward_issued', id: reward.id },
      target: { kind: 'pvp_tournament', id: tournament.id },
    })
    return { result: { issued: true }, notices }
  })
  await deliverPvpNotifications(deps, notices)
  return result
}

export async function confirmPvpRewardReceived(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const member = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(z.object({ rewardId: z.uuid() }), body)
  return withTransaction(deps.db, async (tx) => {
    const reward = await pvpRepository.findReward(tx, input.rewardId)
    if (!reward || reward.profile_id !== member.userId) {
      throw new ApiError('not_found')
    }
    const tournament = await pvpRepository.lockTournament(
      tx,
      reward.tournament_id,
    )
    if (
      !tournament ||
      tournament.state !== 'completed' ||
      !reward.awarded_at ||
      reward.received_at
    ) {
      throw new ApiError('state_conflict')
    }
    const received = await pvpRepository.markRewardReceived(
      tx,
      reward.id,
      member.userId,
      deps.now().toISOString(),
    )
    if (Number(received.numUpdatedRows) !== 1) {
      throw new ApiError('state_conflict')
    }
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: member.userId,
      action: 'reward_received',
      targetKind: 'reward',
      targetId: reward.id,
      details: { place: reward.place },
    })
    return { received: true }
  })
}

export async function getPvpHallOfFame(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(pvpHallOfFameSchema, body)
  const after = input.cursor
    ? decodeCursor(hallCursorSchema, input.cursor)
    : null
  const rows = await pvpRepository.listHallOfFame(
    deps.db,
    input.format,
    after ? { place: after[0], createdAt: after[1], id: after[2] } : null,
    input.limit + 1,
  )
  const page = splitPage(rows, input.limit, (row) => [
    row.place,
    row.created_at,
    row.id,
  ])
  const details = await pvpRepository.getHallDetails(
    deps.db,
    page.rows.map((row) => row.id),
  )
  const detailById = new Map(details.map((row) => [row.id, row]))
  return {
    items: page.rows.map((row) => ({ ...row, ...detailById.get(row.id) })),
    nextCursor: page.nextCursor,
  }
}

export async function getPvpPersonalHistory(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const member = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(pvpCursorPageSchema, body)
  const cursorSchema = z.tuple([z.string().max(64), z.uuid()])
  const after = input.cursor ? decodeCursor(cursorSchema, input.cursor) : null
  const rows = await pvpRepository.listPlayerHistory(
    deps.db,
    member.userId,
    after ? { createdAt: after[0], id: after[1] } : null,
    input.limit + 1,
  )
  const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
  return { items: page.rows, nextCursor: page.nextCursor }
}

const tournamentCursorPageSchema = pvpTournamentIdSchema.extend({
  cursor: z.string().max(512).nullish(),
  limit: pvpCursorPageSchema.shape.limit,
})
const standardHistoryCursorSchema = z.tuple([z.string().max(64), z.uuid()])

async function getTournamentPage<T extends { created_at: string; id: string }>(
  actor: Actor,
  body: unknown,
  list: (
    tournamentId: string,
    after: { createdAt: string; id: string } | null,
    limit: number,
  ) => Promise<T[]>,
) {
  requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(tournamentCursorPageSchema, body)
  const after = input.cursor
    ? decodeCursor(standardHistoryCursorSchema, input.cursor)
    : null
  const rows = await list(
    input.tournamentId,
    after ? { createdAt: after[0], id: after[1] } : null,
    input.limit + 1,
  )
  const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
  return { items: page.rows, nextCursor: page.nextCursor }
}

export function listPvpTournamentEntries(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  return (async () => {
    requireRole(actor, INTERNAL_ROLES)
    const input = parseBody(tournamentCursorPageSchema, body)
    const after = input.cursor
      ? decodeCursor(standardHistoryCursorSchema, input.cursor)
      : null
    const rows = await pvpRepository.listTournamentEntries(
      deps.db,
      input.tournamentId,
      after ? { createdAt: after[0], id: after[1] } : null,
      input.limit + 1,
    )
    const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
    const tournamentSnapshotRow = await pvpRepository.getTournamentMpiSnapshot(
      deps.db,
      input.tournamentId,
    )
    const tournamentSnapshot = tournamentSnapshotRow?.mpi_snapshot as Record<
      string,
      unknown
    > | null
    const tournamentIsFrozen =
      tournamentSnapshot !== null &&
      tournamentSnapshot !== undefined &&
      Object.keys(tournamentSnapshot).length > 0
    const frozenFormulaVersion =
      typeof tournamentSnapshot?.formulaVersion === 'string'
        ? tournamentSnapshot.formulaVersion
        : 'mpi-v1'
    const config = await pvpRepository.getMpiFormulaConfig(deps.db)
    if (!config) {
      throw new ApiError('internal')
    }
    const weights = config.weights as MpiWeights
    const classBaselines = config.class_baselines as ClassBaselines
    return {
      items: page.rows.map((row) => {
        const stats = normalizeMpiStats({
          pa: row.pa,
          pz: row.pz,
          bu: row.bu,
          bd: row.bd,
          hp: row.hp,
        })
        if (tournamentIsFrozen) {
          const saved = row.mpi_snapshot as Record<string, unknown> | null
          const savedStats = normalizeMpiStats((saved?.stats ?? {}) as MpiStats)
          const frozenStats = {
            pa: savedStats.pa ?? null,
            pz: savedStats.pz ?? null,
            bu: savedStats.bu ?? null,
            hp: savedStats.hp ?? null,
            bd: savedStats.bd ?? null,
          }
          return {
            ...row,
            character_name:
              typeof saved?.characterName === 'string'
                ? saved.characterName
                : row.registered_character_name,
            character_class:
              typeof saved?.characterClass === 'string'
                ? saved.characterClass
                : row.registered_character_class,
            ...frozenStats,
            stats: frozenStats,
            mpi: typeof saved?.mpi === 'number' ? saved.mpi : null,
            mpi_formula_version:
              typeof saved?.formulaVersion === 'string'
                ? saved.formulaVersion
                : frozenFormulaVersion,
          }
        }
        const result = calculateMpi(
          stats,
          classBaselines,
          weights,
          row.character_class,
        )
        return {
          ...row,
          ...stats,
          stats,
          mpi: result.score,
          mpi_formula_version: result.formulaVersion,
        }
      }),
      nextCursor: page.nextCursor,
    }
  })()
}

export async function listPvpTournamentTeams(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(tournamentCursorPageSchema, body)
  const after = input.cursor
    ? decodeCursor(standardHistoryCursorSchema, input.cursor)
    : null
  const rows = await pvpRepository.listTournamentTeamsPage(
    deps.db,
    input.tournamentId,
    after ? { createdAt: after[0], id: after[1] } : null,
    input.limit + 1,
  )
  const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
  const members = await pvpRepository.listTournamentTeamMembers(
    deps.db,
    input.tournamentId,
    page.rows.map((row) => row.id),
  )
  const membersByTeam = new Map<string, Array<Record<string, unknown>>>()
  for (const member of members) {
    const snapshot = mpiSnapshotParticipantSchema.safeParse(member.mpi_snapshot)
    const participant = snapshot.success ? snapshot.data : null
    const list = membersByTeam.get(member.team_id) ?? []
    list.push({
      profile_id: member.profile_id,
      position: member.position,
      character_name: participant?.characterName ?? member.character_name,
      character_class: participant?.characterClass ?? member.character_class,
      mpi: participant?.mpi ?? null,
    })
    membersByTeam.set(member.team_id, list)
  }
  return {
    items: page.rows.map((team) => {
      const teamMembers = membersByTeam.get(team.id) ?? []
      const mpiValues = teamMembers
        .map((member) => member.mpi)
        .filter((value): value is number => typeof value === 'number')
      return {
        ...team,
        members: teamMembers,
        mpi_total:
          mpiValues.length > 0
            ? mpiValues.reduce((total, value) => total + value, 0)
            : null,
        incomplete_mpi_count: teamMembers.length - mpiValues.length,
      }
    }),
    nextCursor: page.nextCursor,
  }
}

export function listPvpTournamentMatches(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  return getTournamentPage(actor, body, (tournamentId, after, limit) =>
    pvpRepository.listTournamentMatchesPage(
      deps.db,
      tournamentId,
      after,
      limit,
    ),
  )
}

export function listPvpTournamentRewards(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  return getTournamentPage(actor, body, (tournamentId, after, limit) =>
    pvpRepository.listTournamentRewardsPage(
      deps.db,
      tournamentId,
      after,
      limit,
    ),
  )
}

export function listPvpDraftPool(deps: AppDeps, actor: Actor, body: unknown) {
  return getTournamentPage(actor, body, (tournamentId, after, limit) =>
    pvpRepository.listTournamentDraftPool(deps.db, tournamentId, after, limit),
  )
}

export async function getPvpPersonalMatches(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const member = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(pvpCursorPageSchema, body)
  const after = input.cursor
    ? decodeCursor(standardHistoryCursorSchema, input.cursor)
    : null
  const rows = await pvpRepository.listPersonalMatches(
    deps.db,
    member.userId,
    after ? { createdAt: after[0], id: after[1] } : null,
    input.limit + 1,
  )
  const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
  return { items: page.rows, nextCursor: page.nextCursor }
}

export async function getPvpJudgeMatches(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const judge = requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(pvpCursorPageSchema, body)
  const after = input.cursor
    ? decodeCursor(standardHistoryCursorSchema, input.cursor)
    : null
  const rows = await pvpRepository.listJudgeMatches(
    deps.db,
    judge.userId,
    after ? { createdAt: after[0], id: after[1] } : null,
    input.limit + 1,
  )
  const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
  return { items: page.rows, nextCursor: page.nextCursor }
}
