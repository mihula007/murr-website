import type { BoardElement, BoardState } from '@contracts/board'
import { arrowHead } from './geometry.ts'
import type { BoardViewport } from './geometry.ts'

function pathFromPoints(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[],
) {
  const first = points[0]
  if (!first) {
    return
  }
  ctx.beginPath()
  ctx.moveTo(first.x, first.y)
  if (points.length === 2) {
    ctx.lineTo(points[1]!.x, points[1]!.y)
    return
  }
  for (let index = 1; index < points.length - 1; index += 1) {
    const current = points[index]!
    const next = points[index + 1]!
    ctx.quadraticCurveTo(
      current.x,
      current.y,
      (current.x + next.x) / 2,
      (current.y + next.y) / 2,
    )
  }
  const last = points.at(-1)!
  ctx.lineTo(last.x, last.y)
}

function drawElement(ctx: CanvasRenderingContext2D, element: BoardElement) {
  if (element.erasedBy.length > 0) {
    return
  }
  const action = element.action
  if (action.type === 'erase') {
    if (!action.points || action.width === undefined) {
      return
    }
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.strokeStyle = '#000000'
    ctx.fillStyle = '#000000'
    ctx.lineWidth = action.width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (action.points.length === 1) {
      const point = action.points[0]!
      ctx.beginPath()
      ctx.arc(point.x, point.y, action.width / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      pathFromPoints(ctx, action.points)
      ctx.stroke()
    }
    ctx.restore()
    return
  }
  ctx.strokeStyle = action.color
  ctx.fillStyle = action.color
  ctx.lineWidth = 'width' in action ? action.width : 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (action.type === 'stroke') {
    pathFromPoints(ctx, action.points)
    ctx.stroke()
  } else if (action.type === 'line' || action.type === 'arrow') {
    pathFromPoints(ctx, [action.from, action.to])
    ctx.stroke()
    if (action.type === 'arrow') {
      const head = arrowHead(action.from, action.to, action.width)
      ctx.beginPath()
      ctx.moveTo(head[1].x, head[1].y)
      ctx.lineTo(head[0].x, head[0].y)
      ctx.lineTo(head[2].x, head[2].y)
      ctx.stroke()
    }
  } else if (action.type === 'rectangle') {
    ctx.strokeRect(
      Math.min(action.from.x, action.to.x),
      Math.min(action.from.y, action.to.y),
      Math.abs(action.to.x - action.from.x),
      Math.abs(action.to.y - action.from.y),
    )
  } else if (action.type === 'ellipse') {
    const x = Math.min(action.from.x, action.to.x)
    const y = Math.min(action.from.y, action.to.y)
    ctx.beginPath()
    ctx.ellipse(
      x + Math.abs(action.to.x - action.from.x) / 2,
      y + Math.abs(action.to.y - action.from.y) / 2,
      Math.abs(action.to.x - action.from.x) / 2,
      Math.abs(action.to.y - action.from.y) / 2,
      0,
      0,
      Math.PI * 2,
    )
    ctx.stroke()
  } else if (action.type === 'text') {
    ctx.font = `${action.size}px system-ui, sans-serif`
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(action.text, action.at.x, action.at.y)
  }
}

export function drawEraserPreview(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[],
  width: number,
  color: string,
  viewport: Pick<BoardViewport, 'width' | 'height' | 'scale' | 'panX' | 'panY'>,
) {
  if (!points.length) {
    return
  }
  ctx.save()
  ctx.setTransform(
    viewport.scale,
    0,
    0,
    viewport.scale,
    viewport.panX,
    viewport.panY,
  )
  ctx.globalAlpha = 0.75
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(2, width)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.setLineDash([6, 5])
  if (points.length === 1) {
    const point = points[0]!
    ctx.beginPath()
    ctx.arc(point.x, point.y, width / 2, 0, Math.PI * 2)
    ctx.stroke()
  } else {
    pathFromPoints(ctx, points)
    ctx.stroke()
  }
  ctx.restore()
}

export function drawBoard(
  ctx: CanvasRenderingContext2D,
  state: BoardState,
  viewport: Pick<BoardViewport, 'width' | 'height' | 'scale' | 'panX' | 'panY'>,
) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, viewport.width, viewport.height)
  ctx.setTransform(
    viewport.scale,
    0,
    0,
    viewport.scale,
    viewport.panX,
    viewport.panY,
  )
  for (const element of state.elements) {
    drawElement(ctx, element)
  }
  ctx.restore()
}

/** Background is painted on its own canvas so erasing drawings cannot touch it. */
export function drawBoardBackground(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  viewport: Pick<BoardViewport, 'width' | 'height' | 'scale' | 'panX' | 'panY'>,
) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, viewport.width, viewport.height)
  if (image?.complete && image.naturalWidth > 0) {
    ctx.setTransform(
      viewport.scale,
      0,
      0,
      viewport.scale,
      viewport.panX,
      viewport.panY,
    )
    ctx.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight)
  }
  ctx.restore()
}
