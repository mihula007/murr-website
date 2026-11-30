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

export function isAllowedPushEndpoint(value: string) {
  try {
    const endpoint = new URL(value)
    return (
      endpoint.protocol === 'https:' &&
      !endpoint.port &&
      endpoint.username === '' &&
      endpoint.password === '' &&
      (endpoint.hostname === 'fcm.googleapis.com' ||
        endpoint.hostname === 'web.push.apple.com' ||
        endpoint.hostname.endsWith('.push.services.mozilla.com'))
    )
  } catch {
    return false
  }
}

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().refine(isAllowedPushEndpoint),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
})
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>

export const pushSubscriptionIdSchema = z.object({ id: z.guid() })
export const pushUnsubscribeSchema = z.union([
  pushSubscriptionIdSchema,
  z.object({ endpointFingerprint: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
])
export const pushPreferencesRequestSchema = pushPreferencesSchema

export const pushStatusResponseSchema = z.object({
  publicKey: z.string().nullable(),
  preferences: pushPreferencesSchema,
  devices: z.array(
    z.object({
      id: z.guid(),
      createdAt: z.iso.datetime(),
      endpointFingerprint: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    }),
  ),
})
export type PushStatusResponse = z.infer<typeof pushStatusResponseSchema>
