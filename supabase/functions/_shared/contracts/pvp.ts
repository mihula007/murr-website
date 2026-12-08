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
    startsAt: isoDateTime,
    registrationClosesAt: isoDateTime,
  })
  .refine(
    (value) =>
      Date.parse(value.registrationClosesAt) <= Date.parse(value.startsAt),
    { path: ['registrationClosesAt'], message: 'invalid' },
  )

export const pvpTournamentUpdateSchema = z.object({
  tournamentId: z.uuid(),
  expectedVersion: z.number().int().positive(),
  title: z.string().trim().min(1).max(120).optional(),
  startsAt: isoDateTime.optional(),
  registrationClosesAt: isoDateTime.optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
})

export const pvpRegistrationSchema = z.object({
  tournamentId: z.uuid(),
  characterName: z.string().trim().min(1).max(15),
  characterClass: z.string().trim().min(1).max(80),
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
export type PvpTournamentState = z.infer<typeof pvpTournamentStateSchema>
export type PvpTournamentCreateRequest = z.infer<
  typeof pvpTournamentCreateSchema
>
export type PvpCursorPageRequest = z.infer<typeof pvpCursorPageSchema>
