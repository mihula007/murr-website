import { AppError } from '@/lib/errors'
import {
  assertBoardImageDimensions,
  inspectBoardImage,
} from '@contracts/board-image'

export const MAX_BOARD_IMAGE_INPUT_BYTES = 20 * 1024 * 1024
const MAX_SOURCE_DIMENSION = 8192
const MIN_OPTIMIZED_DIMENSION = 2048
const MAX_OUTPUT_BYTES = 1_048_576
const QUALITIES = [0.88, 0.78, 0.68, 0.58]

export type PreparedBoardImage = {
  blob: Blob
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  sizeBytes: number
  width: number
  height: number
  filename: string
}

function invalidImage(): AppError {
  return new AppError('validation_failed', { image: 'invalid_file' })
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new AppError('internal'))
        } else {
          resolve(blob)
        }
      },
      type,
      quality,
    )
  })
}

function suffix(mimeType: string) {
  return mimeType === 'image/png'
    ? 'png'
    : mimeType === 'image/jpeg'
      ? 'jpg'
      : 'webp'
}

/** Checks bytes and intrinsic size before decoding, then compresses on-device. */
export async function prepareBoardImage(
  file: File,
): Promise<PreparedBoardImage> {
  if (file.size < 1 || file.size > MAX_BOARD_IMAGE_INPUT_BYTES) {
    throw invalidImage()
  }
  let info: ReturnType<typeof inspectBoardImage>
  try {
    info = inspectBoardImage(new Uint8Array(await file.arrayBuffer()))
    assertBoardImageDimensions(info)
    if (file.type !== info.mimeType) {
      throw invalidImage()
    }
  } catch {
    throw invalidImage()
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw invalidImage()
  }
  try {
    if (
      bitmap.width !== info.width ||
      bitmap.height !== info.height ||
      bitmap.width > MAX_SOURCE_DIMENSION ||
      bitmap.height > MAX_SOURCE_DIMENSION
    ) {
      throw invalidImage()
    }
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) {
      throw new AppError('internal')
    }
    let scale = 1
    let best: Blob | null = null
    while (true) {
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.width = width
      canvas.height = height
      context.clearRect(0, 0, width, height)
      context.drawImage(bitmap, 0, 0, width, height)
      for (const type of ['image/webp', 'image/jpeg'] as const) {
        let supported = false
        for (const quality of QUALITIES) {
          const blob = await canvasBlob(canvas, type, quality)
          supported ||= blob.type === type
          if (blob.type !== type) {
            break
          }
          if (!best || blob.size < best.size) {
            best = blob
          }
          if (blob.size <= MAX_OUTPUT_BYTES) {
            return {
              blob,
              mimeType: type,
              sizeBytes: blob.size,
              width,
              height,
              filename: `map.${suffix(type)}`,
            }
          }
        }
        if (type === 'image/webp' && supported) {
          break
        }
      }
      if (Math.max(width, height) <= MIN_OPTIMIZED_DIMENSION) {
        break
      }
      scale *= 0.82
    }
    if (best && best.size <= MAX_OUTPUT_BYTES) {
      const mimeType = best.type as PreparedBoardImage['mimeType']
      return {
        blob: best,
        mimeType,
        sizeBytes: best.size,
        width: canvas.width,
        height: canvas.height,
        filename: `map.${suffix(mimeType)}`,
      }
    }
    throw invalidImage()
  } finally {
    bitmap.close()
  }
}
