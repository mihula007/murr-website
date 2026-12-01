import { AppError } from '@/lib/errors'
import { requireSupabase } from './client'
import { toAppError } from './errors'

export async function uploadBoardBackground(input: {
  path: string
  token: string
  blob: Blob
  mimeType: string
}) {
  const { error } = await requireSupabase()
    .storage.from('board-backgrounds')
    .uploadToSignedUrl(input.path, input.token, input.blob, {
      contentType: input.mimeType,
      upsert: false,
    })
  if (error) {
    throw toAppError(error)
  }
}

export function boardUploadError() {
  return new AppError('unavailable')
}
