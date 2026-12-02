import { describe, expect, it } from 'vitest'
import { hitText, moveText, resizeText } from '@/features/board/text-editing'

const action = {
  type: 'text' as const,
  at: { x: 100, y: 120 },
  text: 'Тактика',
  color: '#e84b3c',
  size: 20,
}

describe('board text editing', () => {
  it('detects text body and resize handle', () => {
    expect(hitText(action, { x: 105, y: 115 }, 1)).toBe('move')
    expect(hitText(action, { x: 100 + 7 * 20 * 0.65, y: 120 + 5 }, 1)).toBe(
      'resize',
    )
    expect(hitText(action, { x: 500, y: 500 }, 1)).toBeNull()
  })

  it('moves text by the pointer delta', () => {
    expect(moveText(action, { x: 10, y: 20 }, { x: 30, y: 25 }).at).toEqual({
      x: 120,
      y: 125,
    })
  })

  it('resizes within supported bounds', () => {
    expect(resizeText(action, { x: 0, y: 0 }, { x: 20, y: 20 }).size).toBe(40)
    expect(
      resizeText({ ...action, size: 90 }, { x: 0, y: 0 }, { x: 20, y: 20 })
        .size,
    ).toBe(96)
  })
})
