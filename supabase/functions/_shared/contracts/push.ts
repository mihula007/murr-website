import { z } from 'zod'

export const PUSH_CATEGORIES = ['news', 'events', 'votes', 'personal'] as const
export type PushCategory = (typeof PUSH_CATEGORIES)[number]

export const pushPreferencesSchema = z.object({
  news: z.boolean(),
  events: z.boolean(),
  votes: z.boolean(),
  personal: z.boolean(),
})
export type PushPreferences = z.infer<typeof pushPreferencesSchema>

const pushKey = z.string().regex(/^[A-Za-z0-9_-]{16,120}$/)
export const pushSubscriptionSchema = z.object({
  endpoint: z.url().refine((value) => value.startsWith('https://')),
  keys: z.object({ p256dh: pushKey, auth: pushKey }),
})
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>

export const pushSubscriptionIdSchema = z.object({ id: z.guid() })
export const pushPreferencesRequestSchema = pushPreferencesSchema

export const pushStatusResponseSchema = z.object({
  publicKey: z.string().nullable(),
  preferences: pushPreferencesSchema,
  devices: z.array(z.object({ id: z.guid(), createdAt: z.iso.datetime() })),
})
export type PushStatusResponse = z.infer<typeof pushStatusResponseSchema>
