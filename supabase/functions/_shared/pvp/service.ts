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
import { withTransaction } from '../db/client.ts'
import { pvpRepository } from './repository.ts'

const tournamentCursorSchema = z.tuple([z.string().max(64), z.uuid()])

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
