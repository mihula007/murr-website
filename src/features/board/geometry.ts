import type { BoardElement, BoardPoint } from '@contracts/board'

export type BoardViewport = {
  left: number
  top: number
  width: number
  height: number
  scale: number
  panX: number
  panY: number
}

export type ScreenPoint = { x: number; y: number }
export type Bounds = { x: number; y: number; width: number; height: number }

export function toBoardPoint(
  point: ScreenPoint,
  viewport: BoardViewport,
): BoardPoint {
  const scale = Math.max(0.01, viewport.scale)
  return {
    x: (point.x - viewport.left - viewport.panX) / scale,
    y: (point.y - viewport.top - viewport.panY) / scale,
  }
}

export function arrowHead(
  from: BoardPoint,
  to: BoardPoint,
  width: number,
): [BoardPoint, BoardPoint, BoardPoint] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const length = Math.max(12, width * 3)
  const spread = Math.PI / 7
  return [
    to,
    {
      x: to.x - length * Math.cos(angle - spread),
      y: to.y - length * Math.sin(angle - spread),
    },
    {
      x: to.x - length * Math.cos(angle + spread),
      y: to.y - length * Math.sin(angle + spread),
    },
  ]
}

export function elementBounds(element: BoardElement): Bounds {
  const { action } = element
  if ('from' in action && 'to' in action) {
    return {
      x: Math.min(action.from.x, action.to.x),
      y: Math.min(action.from.y, action.to.y),
      width: Math.abs(action.to.x - action.from.x),
      height: Math.abs(action.to.y - action.from.y),
    }
  }
  if (action.type === 'text') {
    return {
      x: action.at.x,
      y: action.at.y - action.size,
      width: action.text.length * action.size * 0.65,
      height: action.size * 1.25,
    }
  }
  if (action.type === 'stroke') {
    const xs = action.points.map((point) => point.x)
    const ys = action.points.map((point) => point.y)
    return {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    }
  }
  return { x: 0, y: 0, width: 0, height: 0 }
}

export function simplifyPoints(
  points: readonly BoardPoint[],
  tolerance = 1.5,
): BoardPoint[] {
  if (points.length <= 2) {
    return [...points]
  }
  const first = points[0]!
  const last = points.at(-1)!
  const dx = last.x - first.x
  const dy = last.y - first.y
  const denominator = dx * dx + dy * dy
  let farthestDistance = 0
  let farthestIndex = 0
  for (let index = 1; index < points.length - 1; index += 1) {
    const point = points[index]!
    const t =
      denominator === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point.x - first.x) * dx + (point.y - first.y) * dy) /
                denominator,
            ),
          )
    const nearX = first.x + t * dx
    const nearY = first.y + t * dy
    const distance = Math.hypot(point.x - nearX, point.y - nearY)
    if (distance > farthestDistance) {
      farthestDistance = distance
      farthestIndex = index
    }
  }
  if (farthestDistance <= tolerance) {
    return [first, last]
  }
  const left = simplifyPoints(points.slice(0, farthestIndex + 1), tolerance)
  const right = simplifyPoints(points.slice(farthestIndex), tolerance)
  return [...left.slice(0, -1), ...right]
}

/** Enforces the wire limit while retaining the first and final pointer sample. */
export function limitPoints(
  points: readonly BoardPoint[],
  maximum: number,
): BoardPoint[] {
  if (points.length <= maximum) {
    return [...points]
  }
  if (maximum < 2) {
    return points.length ? [points[0]!] : []
  }
  return Array.from({ length: maximum }, (_, index) => {
    const sourceIndex = Math.round(
      (index * (points.length - 1)) / (maximum - 1),
    )
    return points[sourceIndex]!
  })
}
