import { describe, expect, it } from 'vitest'
import { boardTextSize } from '../src/features/board/board-text-size.ts'

describe('board text size', () => {
  it('keeps the selected thickness within the supported text size range', () => {
    expect(boardTextSize(4)).toBe(24)
    expect(boardTextSize(24)).toBe(96)
  })
})
