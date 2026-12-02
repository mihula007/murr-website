import type { BoardPoint, BoardDrawAction } from '@contracts/board'
import { elementBounds, type Bounds } from './geometry'

export type BoardTextAction = Extract<BoardDrawAction, { type: 'text' }>
export type TextHandle = 'move' | 'resize' | null

export function textBounds(action: BoardTextAction): Bounds {
  return elementBounds({
    id: '00000000-0000-4000-8000-000000000000',
    authorId: '00000000-0000-4000-8000-000000000000',
    action,
    erasedBy: [],
    version: 1,
  })
}

export function hitText(
  action: BoardTextAction,
  point: BoardPoint,
  scale: number,
): TextHandle {
  const bounds = textBounds(action)
  const tolerance = 12 / Math.max(scale, 0.01)
  const handleX = bounds.x + bounds.width
  const handleY = bounds.y + bounds.height
  if (Math.hypot(point.x - handleX, point.y - handleY) <= tolerance) {
    return 'resize'
  }
  if (
    point.x >= bounds.x - tolerance &&
    point.x <= handleX + tolerance &&
    point.y >= bounds.y - tolerance &&
    point.y <= handleY + tolerance
  ) {
    return 'move'
  }
  return null
}

export function moveText(
  action: BoardTextAction,
  start: BoardPoint,
  point: BoardPoint,
): BoardTextAction {
  return {
    ...action,
    at: {
      x: action.at.x + point.x - start.x,
      y: action.at.y + point.y - start.y,
    },
  }
}

export function resizeText(
  action: BoardTextAction,
  start: BoardPoint,
  point: BoardPoint,
): BoardTextAction {
  const delta = (point.x - start.x + (point.y - start.y)) / 2
  return {
    ...action,
    size: Math.max(10, Math.min(96, Math.round(action.size + delta))),
  }
}

export function drawTextSelection(
  ctx: CanvasRenderingContext2D,
  action: BoardTextAction,
  viewport: { scale: number; panX: number; panY: number },
) {
  const bounds = textBounds(action)
  const size = 8 / viewport.scale
  ctx.save()
  ctx.setTransform(
    viewport.scale,
    0,
    0,
    viewport.scale,
    viewport.panX,
    viewport.panY,
  )
  ctx.strokeStyle = '#f3d37a'
  ctx.fillStyle = '#f3d37a'
  ctx.lineWidth = 1.5 / viewport.scale
  ctx.setLineDash([5 / viewport.scale, 4 / viewport.scale])
  ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height)
  ctx.setLineDash([])
  ctx.fillRect(
    bounds.x + bounds.width - size / 2,
    bounds.y + bounds.height - size / 2,
    size,
    size,
  )
  ctx.restore()
}
