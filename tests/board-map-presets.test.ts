import { describe, expect, it } from 'vitest'
import { boardMapPresets } from '../src/features/board/map-presets.ts'

describe('board map presets', () => {
  it('provides the requested named maps in button order', () => {
    expect(
      boardMapPresets.map(({ id, label, fileName }) => ({
        id,
        label,
        fileName,
      })),
    ).toEqual([
      { id: 'mtv', label: 'МТВ', fileName: 'map-mtv.png' },
      { id: 'tv', label: 'ТВ', fileName: 'map-tv.png' },
    ])
  })

  it('points to bundled PNG image assets', () => {
    for (const preset of boardMapPresets) {
      expect(preset.url).toMatch(/\.(png)(\?.*)?$/)
    }
  })
})
