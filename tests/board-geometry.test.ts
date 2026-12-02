import { describe, expect, it } from 'vitest'
import {
  arrowHead,
  elementBounds,
  limitPoints,
  simplifyPoints,
  toBoardPoint,
} from '../src/features/board/geometry.ts'

describe('board geometry', () => {
  it('maps client coordinates into board space regardless of zoom and pan', () => {
    expect(
      toBoardPoint(
        { x: 250, y: 180 },
        {
          left: 50,
          top: 30,
          width: 800,
          height: 600,
          scale: 2,
          panX: 10,
          panY: 20,
        },
      ),
    ).toEqual({ x: 95, y: 65 })
  })

  it('calculates an arrow head from its endpoint and direction', () => {
    const points = arrowHead({ x: 0, y: 0 }, { x: 20, y: 0 }, 10)
    expect(points).toHaveLength(3)
    expect(points[0]).toEqual({ x: 20, y: 0 })
    expect(
      Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y),
    ).toBeCloseTo(30)
    expect(points[1]?.x).toBeLessThan(20)
    expect(points[2]?.x).toBeLessThan(20)
    expect(points[1]?.y).toBeGreaterThan(0)
    expect(points[2]?.y).toBeLessThan(0)
  })

  it('normalizes bounds for reverse-dragged rectangles and ellipses', () => {
    const action = {
      type: 'rectangle' as const,
      from: { x: 80, y: 70 },
      to: { x: 20, y: 10 },
      color: '#ffffff',
      width: 4,
    }
    expect(
      elementBounds({
        id: 'a',
        authorId: 'b',
        action,
        erasedBy: [],
        version: 1,
      }),
    ).toEqual({
      x: 20,
      y: 10,
      width: 60,
      height: 60,
    })
  })

  it('simplifies nearby points while preserving both ends', () => {
    expect(
      simplifyPoints(
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
          { x: 2, y: 0 },
          { x: 20, y: 0 },
        ],
        3,
      ),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
    ])
  })

  it('caps a long stroke without dropping its last pointer position', () => {
    const points = Array.from({ length: 1_000 }, (_, x) => ({ x, y: x % 7 }))
    const limited = limitPoints(points, 256)
    expect(limited).toHaveLength(256)
    expect(limited[0]).toEqual(points[0])
    expect(limited.at(-1)).toEqual(points.at(-1))
  })
})
