import { afterEach, describe, expect, it, vi } from 'vitest'
import { inspectBoardImage } from '../supabase/functions/_shared/contracts/board-image.ts'
import { prepareBoardImage } from '../src/features/board/images.ts'

const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x07, 0x80, 0, 0, 0x04, 0x38,
])

afterEach(() => vi.unstubAllGlobals())

describe('board image validation', () => {
  it('detects supported MIME from file bytes and validates dimensions', () => {
    expect(inspectBoardImage(png)).toEqual({
      mimeType: 'image/png',
      width: 1920,
      height: 1080,
    })
    const spoofed = Uint8Array.from([0x3c, 0x73, 0x76, 0x67, 0x3e])
    expect(() => inspectBoardImage(spoofed)).toThrow('board_image_invalid')
  })

  it('rejects MIME type spoofing and too-large source files before decoding', async () => {
    const wrongType = new File([png], 'map.jpg', { type: 'image/jpeg' })
    await expect(prepareBoardImage(wrongType)).rejects.toMatchObject({
      code: 'validation_failed',
    })
    const tooLarge = new File([new Uint8Array(20 * 1024 * 1024)], 'huge.png', {
      type: 'image/png',
    })
    await expect(prepareBoardImage(tooLarge)).rejects.toMatchObject({
      code: 'validation_failed',
    })
  })

  it('rejects decoded images above the allowed resolution', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn<() => Promise<ImageBitmap>>().mockResolvedValue({
        width: 9000,
        height: 1000,
        close: vi.fn<() => void>(),
      } as ImageBitmap),
    )
    const file = new File([png], 'map.png', { type: 'image/png' })
    await expect(prepareBoardImage(file)).rejects.toMatchObject({
      code: 'validation_failed',
    })
  })
})
