import { describe, expect, it, vi } from 'vitest'
import {
  getBoardBackgroundImage,
  resizeBoardCanvas,
} from '../src/features/board/background-render.ts'

describe('board background rendering', () => {
  it('does not reset a canvas when its dimensions are unchanged', () => {
    let width = 1280
    let height = 720
    const setWidth = vi.fn<(value: number) => void>((value) => {
      width = value
    })
    const setHeight = vi.fn<(value: number) => void>((value) => {
      height = value
    })
    const canvas = {
      get width() {
        return width
      },
      set width(value: number) {
        setWidth(value)
      },
      get height() {
        return height
      },
      set height(value: number) {
        setHeight(value)
      },
    }

    resizeBoardCanvas(canvas, 1280, 720)

    expect(setWidth).not.toHaveBeenCalled()
    expect(setHeight).not.toHaveBeenCalled()
  })

  it('reuses the decoded image when a refresh gives the same background path', () => {
    const image = {} as HTMLImageElement
    const cached = {
      path: 'session/map.webp',
      url: 'https://storage.test/map?token=old',
      image,
    }
    const createImage = vi.fn<() => HTMLImageElement>(
      () => ({}) as HTMLImageElement,
    )

    const result = getBoardBackgroundImage(
      'session/map.webp',
      'https://storage.test/map?token=renewed',
      cached,
      createImage,
    )

    expect(result).toMatchObject({
      path: cached.path,
      url: 'https://storage.test/map?token=renewed',
      image,
    })
    expect(createImage).not.toHaveBeenCalled()
  })
})
