import type { AppDeps } from '../app.ts'
import { z } from 'zod'
import {
  pvpTournamentCreateSchema,
  pvpTournamentIdSchema,
  pvpTournamentListSchema,
  pvpTournamentStateSchema,
  pvpRegistrationSchema,
  type PvpTournamentState,
} from '../contracts/pvp.ts'
import { requireRole, type Actor } from '../auth/actor.ts'
import { ApiError } from '../http/errors.ts'
import { parseBody } from '../http/validation.ts'
import { INTERNAL_ROLES } from '../membership.ts'
import { requireOfficerPermission } from '../officer-permissions/service.ts'
import { decodeCursor, splitPage } from '../http/cursor.ts'
import { withTransaction, type Executor } from '../db/client.ts'
import { pvpRepository } from './repository.ts'
import { balanceEntries, type BalanceEntry } from './algorithms/balance.ts'
import {
  calculateMpi,
  DEFAULT_MPI_WEIGHTS,
  computeClassBaselines,
  type MpiStats,
} from './algorithms/mpi.ts'
import type { Json } from '../db/database.types.ts'

const tournamentCursorSchema = z.tuple([z.string().max(64), z.uuid()])
const teamNameSchema = pvpTournamentIdSchema.extend({
  name: z.string().trim().min(1).max(80),
})
const teamMemberRequestSchema = z.object({
  tournamentId: z.uuid(),
  teamId: z.uuid(),
  profileId: z.uuid(),
  position: z.enum(['player', 'reserve']).default('player'),
})
const pvpTeamPositionSchema = z.enum(['captain', 'player', 'reserve'])
const mpiWeightsSchema = z.object({
  pa: z.number().min(0).max(1),
  pz: z.number().min(0).max(1),
  bu: z.number().min(0).max(1),
  bd: z.number().min(0).max(1),
  hp: z.number().min(0).max(1),
})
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
  requireRole(actor, INTERNAL_ROLES)
  const input = parseBody(pvpTournamentListSchema, body)
  const after = input.cursor
    ? decodeCursor(tournamentCursorSchema, input.cursor)
    : null
  const rows = await pvpRepository.listTournaments(deps.db, {
    format: input.format,
    states: input.states,
    after: after ? { createdAt: after[0], id: after[1] } : null,
    limit: input.limit + 1,
  })
  const page = splitPage(rows, input.limit, (row) => [row.created_at, row.id])
  return {
    items: page.rows,
    nextCursor: page.nextCursor,
  }
}

export async function getPvpTournament(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  requireRole(actor, INTERNAL_ROLES)
  const tournamentId = parseTournamentId(body)
  const tournament = await pvpRepository.findTournament(deps.db, tournamentId)
  if (!tournament) {
    throw new ApiError('not_found')
  }
  return tournament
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

  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.createTournament(tx, {
      format: input.format,
      title: input.title,
      teamLimit: input.teamLimit,
      participantLimit: input.participantLimit,
      reserveSlots: input.reserveSlots,
      startsAt: startsAt.toISOString(),
      registrationClosesAt: registrationClosesAt.toISOString(),
      requireCheckIn: input.requireCheckIn,
      checkInOpensAt: input.checkInOpensAt
        ? new Date(input.checkInOpensAt).toISOString()
        : null,
      checkInClosesAt: input.checkInClosesAt
        ? new Date(input.checkInClosesAt).toISOString()
        : null,
      createdBy: organizer.userId,
    })
    await pvpRepository.writeAudit(tx, {
      tournamentId: tournament.id,
      actorId: organizer.userId,
      action: 'created',
      targetKind: 'tournament',
      targetId: tournament.id,
      details: { format: input.format, title: input.title },
    })
    return tournament
  })
}

export async function publishPvpTournament(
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
    return updated
  })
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
      registration: ['check_in', 'cancelled'],
      check_in: ['team_formation', 'cancelled'],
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
    if (
      currentState.data === 'registration' &&
      input.state === 'check_in' &&
      deps.now() < new Date(tournament.registration_closes_at)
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

export async function checkInPvpPlayer(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const tournamentId = parseTournamentId(body)
  return withTransaction(deps.db, async (tx) => {
    const tournament = await pvpRepository.lockTournament(tx, tournamentId)
    if (!tournament) {
      throw new ApiError('not_found')
    }
    const now = deps.now()
    if (
      tournament.state !== 'check_in' ||
      !tournament.require_check_in ||
      !tournament.check_in_opens_at ||
      !tournament.check_in_closes_at ||
      now < new Date(tournament.check_in_opens_at) ||
      now > new Date(tournament.check_in_closes_at)
    ) {
      throw new ApiError('state_conflict')
    }
    const registration = await pvpRepository.markCheckedIn(
      tx,
      tournamentId,
      participant.userId,
      now.toISOString(),
    )
    if (!registration) {
      throw new ApiError('not_found')
    }
    return { checkedIn: true }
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
    if (
      !['registration', 'check_in', 'team_formation'].includes(tournament.state)
    ) {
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
) {
  const participant = requireRole(actor, INTERNAL_ROLES)
  const tournamentId = parseTournamentId(body)
  return withTransaction(deps.db, async (tx) => {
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
      position: z.enum(['player', 'reserve']).default('player'),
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
  return withTransaction(deps.db, async (tx) => {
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
    return { id: request.id, state: request.state }
  })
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
  return withTransaction(deps.db, async (tx) => {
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
        .enum(['player', 'reserve'])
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
    return { accepted: input.accept }
  })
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
      nextCaptain.position === 'reserve'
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
  const input = parseBody(
    pvpTournamentIdSchema.extend({ weights: mpiWeightsSchema.optional() }),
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
    if (
      !['registration', 'check_in', 'team_formation'].includes(
        tournament.state,
      ) ||
      new Date(tournament.starts_at) <= deps.now()
    ) {
      throw new ApiError('state_conflict')
    }
    const source = await pvpRepository.listRegistrationStats(tx, tournament.id)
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
    const baselines = computeClassBaselines(
      source.map((row) => ({
        characterClass: row.character_class,
        stats: statsOf(row),
      })),
    )
    const rawWeights = input.weights ?? DEFAULT_MPI_WEIGHTS
    const first = source[0]!
    const normalizedWeights = calculateMpi(
      statsOf(first),
      baselines[first.character_class] ?? {},
      rawWeights,
    ).normalizedWeights
    const participants = source.map((row) => {
      const stats = statsOf(row)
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
      formulaVersion: 'mpi-v1',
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
        formulaVersion: 'mpi-v1',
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
      formulaVersion: 'mpi-v1',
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
  if (
    !['registration', 'check_in', 'team_formation'].includes(tournament.state)
  ) {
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
    input.teamCount ?? Math.max(2, Math.ceil(participants.length / teamSize))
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
    pvpTournamentIdSchema.extend({
      seed: z.number().int().optional(),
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
    if (tournament.state !== 'team_formation' || !tournament.mpi_snapshot) {
      throw new ApiError('state_conflict')
    }
    const existingTeams = await pvpRepository.existingTeamCount(
      tx,
      tournament.id,
    )
    if (Number(existingTeams.count) > 0) {
      throw new ApiError('state_conflict')
    }
    const registrations = await pvpRepository.listRegistrationSnapshots(
      tx,
      tournament.id,
    )
    const participantSnapshots = new Map(
      registrations.map((registration) => {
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
      profileIds.length !== registrations.length ||
      registrations.some(
        (registration) => !profileIds.includes(registration.profile_id),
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
      const starters = assignment.filter((item) => item.position !== 'reserve')
      const captains = assignment.filter((item) => item.position === 'captain')
      const reserves = assignment.filter((item) => item.position === 'reserve')
      if (
        starters.length !== teamSize ||
        captains.length !== 1 ||
        reserves.length > tournament.reserve_slots ||
        assignment.length > 50
      ) {
        throw new ApiError('validation_failed', { assignments: 'invalid_team' })
      }
      for (const role of input.requiredRoles) {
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
      action: 'balanced_teams_committed',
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
