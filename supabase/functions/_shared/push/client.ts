import { asBufferSource, encryptPushPayload } from './crypto.ts'
import { isAllowedPushEndpoint } from '../contracts/push.ts'

export type VapidSettings = {
  publicKey: string
  privateKey: string
  subject: string
}

export type PushAttempt = 'sent' | 'expired' | 'retry'

const encoder = new TextEncoder()
const MAX_PAYLOAD_BYTES = 3993

/** RFC 8292 sender. Network details are reduced to stable delivery outcomes. */
export async function sendWebPush(
  subscription: { endpoint: string; p256dh: string; auth: string },
  payload: unknown,
  settings: VapidSettings,
  fetcher: typeof fetch = fetch,
): Promise<PushAttempt> {
  try {
    const endpoint = new URL(subscription.endpoint)
    if (!isAllowedPushEndpoint(endpoint.toString())) {
      return 'expired'
    }
    const body = encoder.encode(JSON.stringify(payload))
    if (body.byteLength > MAX_PAYLOAD_BYTES) {
      return 'retry'
    }
    const encrypted = await encryptPushPayload(subscription, body)
    const token = await createVapidToken(endpoint.origin, settings)
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${token}, k=${settings.publicKey}`,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '60',
      },
      body: asBufferSource(encrypted),
      signal: AbortSignal.timeout(10_000),
    })
    if (response.status >= 200 && response.status < 300) {
      return 'sent'
    }
    if (response.status === 404 || response.status === 410) {
      return 'expired'
    }
    return 'retry'
  } catch {
    // Do not propagate provider response bodies, endpoint details, or key material.
    return 'retry'
  }
}

async function createVapidToken(audience: string, settings: VapidSettings) {
  const publicBytes = decodeBase64Url(settings.publicKey)
  const privateBytes = decodeBase64Url(settings.privateKey)
  if (
    publicBytes.length !== 65 ||
    publicBytes[0] !== 4 ||
    privateBytes.length !== 32
  ) {
    throw new Error('Invalid VAPID key')
  }
  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: encodeBase64Url(publicBytes.slice(1, 33)),
      y: encodeBase64Url(publicBytes.slice(33, 65)),
      d: settings.privateKey,
      ext: true,
      key_ops: ['sign'],
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const header = encodeBase64Url(
    encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })),
  )
  const issuedAt = Math.floor(Date.now() / 1000)
  const claims = encodeBase64Url(
    encoder.encode(
      JSON.stringify({
        aud: audience,
        exp: issuedAt + 12 * 60 * 60,
        sub: settings.subject,
      }),
    ),
  )
  const input = `${header}.${claims}`
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      asBufferSource(encoder.encode(input)),
    ),
  )
  return `${input}.${encodeBase64Url(signature)}`
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Invalid base64url')
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(
    normalized + '='.repeat((4 - (normalized.length % 4)) % 4),
  )
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function encodeBase64Url(value: Uint8Array) {
  let binary = ''
  for (const byte of value) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
