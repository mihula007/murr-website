import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PushPreferences } from '@contracts/push'
import { useSession } from '@/features/auth/session'
import {
  decodeApplicationServerKey,
  getPushPublicKey,
  getPushStatus,
  savePushPreferences,
  subscribePush,
  unsubscribePush,
} from './api'
import { pushStatusQueryKey } from './query-keys'

export function usePush() {
  const session = useSession()
  const userId = session.session?.user.id
  const queryClient = useQueryClient()
  const queryKey = pushStatusQueryKey(userId)
  const status = useQuery({
    queryKey,
    queryFn: getPushStatus,
    enabled: session.status === 'signedIn',
  })
  const preferenceMutation = useMutation({
    mutationFn: savePushPreferences,
    onSuccess: (preferences) => {
      queryClient.setQueryData(
        queryKey,
        (current: Awaited<ReturnType<typeof getPushStatus>> | undefined) =>
          current ? { ...current, preferences } : current,
      )
    },
  })
  const enableMutation = useMutation({
    mutationFn: async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        throw new Error('unsupported')
      }
      if (!('Notification' in window)) {
        throw new Error('unsupported')
      }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        throw new Error(permission)
      }
      const { publicKey } = await getPushPublicKey()
      if (!publicKey) {
        throw new Error('unavailable')
      }
      const registration = await navigator.serviceWorker.ready
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationServerKey(publicKey),
        }))
      await subscribePush(subscription)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
  const removeMutation = useMutation({
    mutationFn: async (device: { id: string; endpointFingerprint: string }) => {
      await unsubscribePush(device.endpointFingerprint)
      const registration = await navigator.serviceWorker?.getRegistration()
      const current = await registration?.pushManager.getSubscription()
      if (
        current &&
        (await hashEndpoint(current.endpoint)) === device.endpointFingerprint
      ) {
        await current.unsubscribe()
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
  return { status, preferenceMutation, enableMutation, removeMutation }
}

async function hashEndpoint(endpoint: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(endpoint),
  )
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function togglePushPreference(
  preferences: PushPreferences,
  category: keyof PushPreferences,
): PushPreferences {
  return { ...preferences, [category]: !preferences[category] }
}
