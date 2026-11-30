import { describe, expect, it, vi } from 'vitest'
import { sendWebPush } from '../../supabase/functions/_shared/push/client.ts'

const b64 = (data: Uint8Array) => Buffer.from(data).toString('base64url')
const fromB64 = (value: string) => Buffer.from(value, 'base64url')

async function vapidKeys() {
  const pair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const publicBytes = new Uint8Array(
    await crypto.subtle.exportKey('raw', pair.publicKey),
  )
  return {
    publicKey: b64(publicBytes),
    privateKey: jwk.d!,
    pair,
  }
}

const sub = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/example-token',
  p256dh:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
}

describe('sendWebPush', () => {
  it('uses an origin-scoped VAPID JWT and encrypts the payload', async () => {
    const keys = await vapidKeys()
    const fetcher = vi.fn<typeof fetch>(
      async (_input, _init) => new Response(null, { status: 201 }),
    )
    const result = await sendWebPush(
      sub,
      { title: 'Murr', body: 'Новое событие' },
      {
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
        subject: 'mailto:admin@pwmurr.ru',
      },
      fetcher,
    )
    expect(result).toBe('sent')
    const [url, init] = fetcher.mock.calls[0]!
    const headers = new Headers(init?.headers)
    expect(String(url)).toBe(sub.endpoint)
    expect(headers.get('Content-Encoding')).toBe('aes128gcm')
    expect(headers.get('TTL')).toBe('60')
    expect(new Uint8Array(init?.body as ArrayBuffer).length).toBeGreaterThan(86)
    const authorization = headers.get('Authorization')!
    const match = authorization.match(/^vapid t=([^,]+), k=(.+)$/)!
    const [headerPart, claimsPart, signaturePart] = match[1]!.split('.')
    expect(JSON.parse(fromB64(headerPart!).toString())).toEqual({
      typ: 'JWT',
      alg: 'ES256',
    })
    const claims = JSON.parse(fromB64(claimsPart!).toString()) as {
      aud: string
      exp: number
      sub: string
    }
    expect(claims.aud).toBe('https://fcm.googleapis.com')
    expect(claims.exp).toBeGreaterThan(Math.floor(Date.now() / 1000))
    expect(claims.exp).toBeLessThanOrEqual(
      Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    )
    expect(claims.sub).toBe('mailto:admin@pwmurr.ru')
    const publicKey = await crypto.subtle.importKey(
      'raw',
      fromB64(match[2]!),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    )
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        publicKey,
        fromB64(signaturePart!),
        new TextEncoder().encode(`${headerPart}.${claimsPart}`),
      ),
    ).toBe(true)
  })

  it.each([404, 410])(
    'marks HTTP %i as an expired subscription',
    async (status) => {
      const keys = await vapidKeys()
      const result = await sendWebPush(
        sub,
        { title: 'Murr' },
        {
          publicKey: keys.publicKey,
          privateKey: keys.privateKey,
          subject: 'mailto:admin@pwmurr.ru',
        },
        async () => new Response(null, { status }),
      )
      expect(result).toBe('expired')
    },
  )

  it.each([429, 500, 503])(
    'retries HTTP %i without exposing response text',
    async (status) => {
      const keys = await vapidKeys()
      const result = await sendWebPush(
        sub,
        { title: 'Murr' },
        {
          publicKey: keys.publicKey,
          privateKey: keys.privateKey,
          subject: 'mailto:admin@pwmurr.ru',
        },
        async () => new Response('private-provider-detail', { status }),
      )
      expect(result).toBe('retry')
      expect(JSON.stringify(result)).not.toContain('private-provider-detail')
    },
  )
})
