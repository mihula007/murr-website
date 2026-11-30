import { describe, expect, it } from 'vitest'
import { encryptPushPayload } from '../../supabase/functions/_shared/push/crypto.ts'
import { asBufferSource } from '../../supabase/functions/_shared/push/crypto.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const base64url = (data: Uint8Array) => Buffer.from(data).toString('base64url')

describe('RFC 8291 Web Push encryption', () => {
  it('encrypts a payload that only its subscription private key can decrypt', async () => {
    const receiver = (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    )) as CryptoKeyPair
    const auth = crypto.getRandomValues(new Uint8Array(16))
    const receiverPublic = new Uint8Array(
      await crypto.subtle.exportKey('raw', receiver.publicKey),
    )
    const encrypted = await encryptPushPayload(
      {
        p256dh: base64url(receiverPublic),
        auth: base64url(auth),
      },
      bytes('Murr: новое событие'),
      crypto,
    )

    const salt = encrypted.slice(0, 16)
    const recordSize = new DataView(
      encrypted.buffer,
      encrypted.byteOffset + 16,
      4,
    ).getUint32(0)
    const keyLength = encrypted[20]!
    const senderPublicBytes = encrypted.slice(21, 21 + keyLength)
    expect(recordSize).toBe(4096)
    expect(keyLength).toBe(65)

    const senderPublic = await crypto.subtle.importKey(
      'raw',
      asBufferSource(senderPublicBytes),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    )
    const shared = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'ECDH', public: senderPublic },
        receiver.privateKey,
        256,
      ),
    )
    const keyInfo = concat(
      bytes('WebPush: info\0'),
      receiverPublic,
      senderPublicBytes,
    )
    const prkKey = await hmac(auth, shared)
    const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])))
    const prk = await hmac(salt, ikm)
    const cek = (
      await hmac(
        prk,
        concat(bytes('Content-Encoding: aes128gcm\0'), new Uint8Array([1])),
      )
    ).slice(0, 16)
    const nonce = (
      await hmac(
        prk,
        concat(bytes('Content-Encoding: nonce\0'), new Uint8Array([1])),
      )
    ).slice(0, 12)
    const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, [
      'decrypt',
    ])
    const plaintext = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: asBufferSource(nonce) },
        key,
        asBufferSource(encrypted.slice(21 + keyLength)),
      ),
    )
    expect(plaintext.at(-1)).toBe(2)
    expect(new TextDecoder().decode(plaintext.slice(0, -1))).toBe(
      'Murr: новое событие',
    )
  })

  it('uses a fresh salt and ephemeral key for every payload', async () => {
    const receiver = (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    )) as CryptoKeyPair
    const auth = base64url(crypto.getRandomValues(new Uint8Array(16)))
    const p256dh = base64url(
      new Uint8Array(await crypto.subtle.exportKey('raw', receiver.publicKey)),
    )
    const subscription = { p256dh, auth }
    const one = await encryptPushPayload(subscription, bytes('same'), crypto)
    const two = await encryptPushPayload(subscription, bytes('same'), crypto)
    expect(Buffer.from(one).equals(Buffer.from(two))).toBe(false)
  })

  it('rejects malformed subscription keys', async () => {
    await expect(
      encryptPushPayload({ p256dh: 'bad', auth: 'bad' }, bytes('x'), crypto),
    ).rejects.toThrow('Invalid push subscription key')
  })
})

function concat(...parts: Uint8Array[]) {
  return parts.reduce((all, part) => {
    const output = new Uint8Array(all.length + part.length)
    output.set(all)
    output.set(part, all.length)
    return output
  }, new Uint8Array())
}

async function hmac(keyBytes: Uint8Array, data: Uint8Array) {
  const key = await crypto.subtle.importKey(
    'raw',
    asBufferSource(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(
    await crypto.subtle.sign('HMAC', key, asBufferSource(data)),
  )
}
