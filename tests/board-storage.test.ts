import { describe, expect, it } from 'vitest'
import { resolveBoardBackgroundUrl } from '../src/lib/supabase/board-storage.ts'

describe('board background URL', () => {
  it('uses the browser-accessible local Supabase host for container links', () => {
    expect(
      resolveBoardBackgroundUrl(
        'http://kong:8000/storage/v1/object/sign/board-backgrounds/session/map.webp?token=secret',
        'http://127.0.0.1:54321',
      ),
    ).toBe(
      'http://127.0.0.1:54321/storage/v1/object/sign/board-backgrounds/session/map.webp?token=secret',
    )
  })

  it('leaves public Supabase signed URLs unchanged', () => {
    const url =
      'https://project.supabase.co/storage/v1/object/sign/board-backgrounds/session/map.webp?token=secret'
    expect(resolveBoardBackgroundUrl(url, 'https://project.supabase.co')).toBe(
      url,
    )
  })
})
