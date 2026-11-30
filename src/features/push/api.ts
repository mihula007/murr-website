import type { PushStatusResponse, PushPreferences } from '@contracts/push'
import { callApi } from '@/lib/supabase/api'

export function getPushStatus() {
  return callApi<PushStatusResponse>('push/status')
}

export function getPushPublicKey() {
  return callApi<{ publicKey: string | null }>('push/public-key')
}

export function subscribePush(subscription: PushSubscription) {
  return callApi<{ id: string; createdAt: string }>('push/subscribe', {
    endpoint: subscription.endpoint,
    keys: subscription.toJSON().keys,
  })
}

export function savePushPreferences(preferences: PushPreferences) {
  return callApi<PushPreferences>('push/preferences', preferences)
}

export function unsubscribePush(endpointFingerprint: string) {
  return callApi<{ removed: boolean }>('push/unsubscribe', {
    endpointFingerprint,
  })
}

export function decodeApplicationServerKey(key: string) {
  const normalized = key.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0))
    .buffer
}

export async function removeCurrentBrowserPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) {
      return
    }
    const fingerprint = await endpointFingerprint(subscription.endpoint)
    await unsubscribePush(fingerprint).catch(() => undefined)
    await subscription.unsubscribe().catch(() => false)
  } catch {
    // Logout must remain possible if this browser cannot reach the push API.
  }
}

async function endpointFingerprint(endpoint: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(endpoint),
  )
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}
