import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  cancelPvpRegistration,
  checkInPvpPlayer,
  createPvpTournament,
  publishPvpTournament,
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
    ).rejects.toMatchObject({ code: 'forbidden' })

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
    ).toEqual({ checkedIn: true })
    const saved = await db
      .selectFrom('app.pvp_registrations')
      .select(['character_name', 'character_class', 'checked_in_at'])
      .where('tournament_id', '=', draft.id)
      .executeTakeFirstOrThrow()
    expect(saved.character_name).toBe(member.nickname)
    expect(saved.character_class).toBe('Оборотень')
    expect(saved.checked_in_at).not.toBeNull()
  })
})
