import { describe, expect, it } from 'vitest'
import {
  pvpFormatSchema,
  pvpTournamentCreateSchema,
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

  it('limits pages to the server maximum', () => {
    expect(pvpCursorPageSchema.safeParse({ limit: 50 }).success).toBe(true)
    expect(pvpCursorPageSchema.safeParse({ limit: 101 }).success).toBe(false)
  })
})
