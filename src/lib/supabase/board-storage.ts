import { requireSupabase } from './client'
import { readSupabaseConfig } from './config'
import { toAppError } from './errors'

export function resolveBoardBackgroundUrl(
  signedUrl: string,
  publicSupabaseUrl: string,
) {
  const signed = new URL(signedUrl)
  const publicSupabase = new URL(publicSupabaseUrl)
  const isLocalPublicUrl =
    publicSupabase.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(publicSupabase.hostname)
  if (!isLocalPublicUrl || signed.hostname !== 'kong') {
    return signedUrl
  }
  return `${publicSupabase.origin}${signed.pathname}${signed.search}${signed.hash}`
}

export function getBoardBackgroundUrl(signedUrl: string) {
  const config = readSupabaseConfig(import.meta.env)
  return config ? resolveBoardBackgroundUrl(signedUrl, config.url) : signedUrl
}

export async function uploadBoardBackground(input: {
  path: string
  blob: Blob
  mimeType: string
}) {
  const { error } = await requireSupabase()
    .storage.from('board-backgrounds')
    .upload(input.path, input.blob, {
      contentType: input.mimeType,
      upsert: false,
    })
  if (error) {
    throw toAppError(error)
  }
}
