import { requireSupabase } from './client'
import { toAppError } from './errors'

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
