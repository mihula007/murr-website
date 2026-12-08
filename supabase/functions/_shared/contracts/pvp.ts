import { z } from 'zod'
import { MAX_PAGE_SIZE, PAGE_SIZE } from './paging.ts'

export const PVP_FORMATS = ['3x3', '6x6'] as const
export const PVP_TOURNAMENT_STATES = [
  'draft',
  'registration',
  'check_in',
  'team_formation',
  'drafting',
  'scheduled',
  'running',
  'completed',
  'cancelled',
] as const

export const pvpFormatSchema = z.enum(PVP_FORMATS)
export const pvpHallFormatSchema = z.union([pvpFormatSchema, z.literal('all')])
export const pvpTournamentStateSchema = z.enum(PVP_TOURNAMENT_STATES)

const isoDateTime = z.string().datetime({ offset: true })

export const pvpCursorPageSchema = z.object({
  cursor: z
    .string()
    .max(512)
    .nullish()
    .transform((value) => value || null),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(PAGE_SIZE),
})

export const pvpTournamentCreateSchema = z
  .object({
    format: pvpFormatSchema,
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).default(''),
    location: z.string().trim().max(120).default(''),
    conditions: z.string().trim().max(1000).default(''),
    allowReserves: z.boolean().default(true),
    teamLimit: z.number().int().min(2).max(100).default(32),
    participantLimit: z.number().int().min(6).max(1000).default(50),
    reserveSlots: z.number().int().min(0).max(44).default(0),
    startsAt: isoDateTime,
    registrationClosesAt: isoDateTime,
    requireCheckIn: z.boolean().default(false),
    checkInOpensAt: isoDateTime.optional(),
    checkInClosesAt: isoDateTime.optional(),
  })
  .superRefine((value, context) => {
    if (Date.parse(value.registrationClosesAt) > Date.parse(value.startsAt)) {
      context.addIssue({
        code: 'custom',
        path: ['registrationClosesAt'],
        message: 'invalid',
      })
    }
    if (
      value.requireCheckIn &&
      (!value.checkInOpensAt || !value.checkInClosesAt)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['checkInOpensAt'],
        message: 'required',
      })
    }
    if (
      value.checkInOpensAt &&
      value.checkInClosesAt &&
      Date.parse(value.checkInOpensAt) >= Date.parse(value.checkInClosesAt)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['checkInClosesAt'],
        message: 'invalid',
      })
    }
  })

export const pvpTournamentUpdateSchema = z.object({
  tournamentId: z.uuid(),
  expectedVersion: z.number().int().positive(),
  title: z.string().trim().min(1).max(120).optional(),
  startsAt: isoDateTime.optional(),
  registrationClosesAt: isoDateTime.optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
})

export const pvpTournamentIdSchema = z.object({ tournamentId: z.uuid() })

export const pvpScheduleSchema = pvpTournamentIdSchema.extend({
  system: z.enum(['round_robin', 'single_elimination', 'groups_playoffs']),
  thirdPlace: z.boolean().default(false),
  groupCount: z.number().int().min(2).max(100).optional(),
  qualifiersPerGroup: z.number().int().min(1).max(100).optional(),
  seed: z.number().int().optional(),
})

export const pvpTournamentListSchema = pvpCursorPageSchema.extend({
  format: pvpFormatSchema,
  states: z
    .array(pvpTournamentStateSchema)
    .max(PVP_TOURNAMENT_STATES.length)
    .default([]),
})

export const pvpHallOfFameSchema = pvpCursorPageSchema.extend({
  format: pvpHallFormatSchema,
})

export const pvpRegistrationSchema = z.object({
  tournamentId: z.uuid(),
  rolePreference: z.string().trim().max(80).nullable().optional(),
  consent: z.literal(true),
})

export const pvpIdempotentActionSchema = z.object({
  tournamentId: z.uuid(),
  requestId: z.uuid(),
})

export const pvpAuditActionSchema = z.enum([
  'created',
  'published',
  'cancelled',
  'registration_changed',
  'roster_locked',
  'draft_pick',
  'match_result_approved',
  'dispute_opened',
  'dispute_resolved',
  'result_corrected',
  'reward_recorded',
])

export type PvpFormat = z.infer<typeof pvpFormatSchema>
export type PvpHallFormat = z.infer<typeof pvpHallFormatSchema>
export type PvpTournamentState = z.infer<typeof pvpTournamentStateSchema>
export type PvpTournamentCreateRequest = z.infer<
  typeof pvpTournamentCreateSchema
>
export type PvpCursorPageRequest = z.infer<typeof pvpCursorPageSchema>
