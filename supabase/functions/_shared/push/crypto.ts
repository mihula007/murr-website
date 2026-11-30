const encoder = new TextEncoder()

type BrowserSubscriptionKeys = { p256dh: string; auth: string }

export type EncryptedPushPayload = Uint8Array

/** RFC 8291 `aes128gcm`: a fresh P-256 ECDH key and salt per record. */
export async function encryptPushPayload(
  subscription: BrowserSubscriptionKeys,
  payload: Uint8Array,
  cryptoApi: Crypto = globalThis.crypto,
): Promise<EncryptedPushPayload> {
  if (payload.byteLength > 3993) {
    throw new Error('Push payload too large')
  }
  const userPublicBytes = decodeBase64Url(subscription.p256dh)
  const authSecret = decodeBase64Url(subscription.auth)
  if (userPublicBytes.byteLength !== 65 || userPublicBytes[0] !== 4) {
    throw new Error('Invalid push subscription key')
  }
  if (authSecret.byteLength !== 16) {
    throw new Error('Invalid push authentication secret')
  }

  const userPublicKey = await cryptoApi.subtle.importKey(
    'raw',
    asBufferSource(userPublicBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const senderPair = (await cryptoApi.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  )) as CryptoKeyPair
  const senderPublicBytes = new Uint8Array(
    await cryptoApi.subtle.exportKey('raw', senderPair.publicKey),
  )
  const sharedSecret = new Uint8Array(
    await cryptoApi.subtle.deriveBits(
      { name: 'ECDH', public: userPublicKey },
      senderPair.privateKey,
      256,
    ),
  )

  const keyInfo = concat(
    encoder.encode('WebPush: info\0'),
    userPublicBytes,
    senderPublicBytes,
  )
  const prkKey = await hmac(cryptoApi, authSecret, sharedSecret)
  const inputKeyMaterial = await hmac(
    cryptoApi,
    prkKey,
    concat(keyInfo, new Uint8Array([1])),
  )
  const salt = cryptoApi.getRandomValues(new Uint8Array(16))
  const prk = await hmac(cryptoApi, salt, inputKeyMaterial)
  const contentKey = (
    await hmac(
      cryptoApi,
      prk,
      concat(
        encoder.encode('Content-Encoding: aes128gcm\0'),
        new Uint8Array([1]),
      ),
    )
  ).slice(0, 16)
  const nonce = (
    await hmac(
      cryptoApi,
      prk,
      concat(encoder.encode('Content-Encoding: nonce\0'), new Uint8Array([1])),
    )
  ).slice(0, 12)
  const aesKey = await cryptoApi.subtle.importKey(
    'raw',
    contentKey,
    'AES-GCM',
    false,
    ['encrypt'],
  )
  const plaintext = concat(payload, new Uint8Array([2]))
  const ciphertext = new Uint8Array(
    await cryptoApi.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      aesKey,
      asBufferSource(plaintext),
    ),
  )

  const header = new Uint8Array(16 + 4 + 1 + senderPublicBytes.byteLength)
  header.set(salt)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = senderPublicBytes.byteLength
  header.set(senderPublicBytes, 21)
  return concat(header, ciphertext)
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Invalid push key encoding')
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(
    normalized + '='.repeat((4 - (normalized.length % 4)) % 4),
  )
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function hmac(cryptoApi: Crypto, keyBytes: Uint8Array, data: Uint8Array) {
  const key = await cryptoApi.subtle.importKey(
    'raw',
    asBufferSource(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(
    await cryptoApi.subtle.sign('HMAC', key, asBufferSource(data)),
  )
}

export function asBufferSource(bytes: Uint8Array): ArrayBuffer {
  return Uint8Array.from(bytes).buffer
}

function concat(...parts: Uint8Array[]) {
  const result = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  )
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}
