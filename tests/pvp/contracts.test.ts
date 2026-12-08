import { describe, expect, it } from 'vitest'
import {
  pvpFormatSchema,
  pvpTournamentCreateSchema,
  pvpTournamentStateSchema,
  pvpCursorPageSchema,
} from '../../supabase/functions/_shared/contracts/pvp.ts'

describe('Murr Arena contracts', () => {
  it('accepts only the two approved tournament formats', () => {
    expect(pvpFormatSchema.safeParse('3x3').success).toBe(true)
    expect(pvpFormatSchema.safeParse('6x6').success).toBe(true)
    expect(pvpFormatSchema.safeParse('1x1').success).toBe(false)
  })

  it('validates tournament deadlines and prevents unbounded payloads', () => {
    const valid = {
      format: '3x3',
      title: 'Вечерний турнир',
      startsAt: '2027-01-01T18:00:00+03:00',
      registrationClosesAt: '2027-01-01T17:00:00+03:00',
    }
    expect(pvpTournamentCreateSchema.safeParse(valid).success).toBe(true)
    expect(
      pvpTournamentCreateSchema.safeParse({
        ...valid,
        registrationClosesAt: '2027-01-01T19:00:00+03:00',
      }).success,
    ).toBe(false)
  })

  it('strips admission conditions, reserve settings, and check-in settings', () => {
    const parsed = pvpTournamentCreateSchema.parse({
      format: '3x3',
      title: 'Вечерний турнир',
      startsAt: '2027-01-01T18:00:00+03:00',
      registrationClosesAt: '2027-01-01T17:00:00+03:00',
      conditions: 'Условие',
      allowReserves: true,
      reserveSlots: 5,
      requireCheckIn: true,
      checkInOpensAt: '2027-01-01T16:00:00+03:00',
      checkInClosesAt: '2027-01-01T17:00:00+03:00',
    })

    expect(parsed).not.toHaveProperty('conditions')
    expect(parsed).not.toHaveProperty('allowReserves')
    expect(parsed).not.toHaveProperty('reserveSlots')
    expect(parsed).not.toHaveProperty('requireCheckIn')
    expect(parsed).not.toHaveProperty('checkInOpensAt')
    expect(parsed).not.toHaveProperty('checkInClosesAt')
  })

  it('does not expose a participant check-in tournament state', () => {
    expect(pvpTournamentStateSchema.safeParse('check_in').success).toBe(false)
    expect(pvpTournamentStateSchema.safeParse('team_formation').success).toBe(
      true,
    )
  })

  it('limits pages to the server maximum', () => {
    expect(pvpCursorPageSchema.safeParse({ limit: 50 }).success).toBe(true)
    expect(pvpCursorPageSchema.safeParse({ limit: 101 }).success).toBe(false)
  })
})
