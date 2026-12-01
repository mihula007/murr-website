import type { BoardSessionState } from '@contracts/board'
import { elementBounds } from './geometry'
import { drawBoard, drawBoardBackground } from './render'

const MAX_EXPORT_SIDE = 8192
const EXPORT_PADDING = 24

function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error('Не удалось подготовить изображение доски'))
      }
    }, 'image/png')
  })
}

/** Local-only PNG export. The background and drawings are rendered separately, then composited. */
export async function exportBoardPng(
  snapshot: BoardSessionState,
  background: HTMLImageElement | null,
): Promise<Blob> {
  const visible = snapshot.state.elements.filter(
    (element) => element.erasedBy.length === 0,
  )
  const bounds = visible.map(elementBounds)
  const minX = Math.min(0, ...bounds.map((item) => item.x)) - EXPORT_PADDING
  const minY = Math.min(0, ...bounds.map((item) => item.y)) - EXPORT_PADDING
  const maxX =
    Math.max(
      background?.naturalWidth ?? 1920,
      ...bounds.map((item) => item.x + item.width),
    ) + EXPORT_PADDING
  const maxY =
    Math.max(
      background?.naturalHeight ?? 1080,
      ...bounds.map((item) => item.y + item.height),
    ) + EXPORT_PADDING
  const scale = Math.min(
    1,
    MAX_EXPORT_SIDE / Math.max(maxX - minX, maxY - minY),
  )
  const width = Math.max(1, Math.ceil((maxX - minX) * scale))
  const height = Math.max(1, Math.ceil((maxY - minY) * scale))
  const viewport = {
    width,
    height,
    scale,
    panX: -minX * scale,
    panY: -minY * scale,
  }
  const backgroundLayer = document.createElement('canvas')
  const drawingLayer = document.createElement('canvas')
  backgroundLayer.width = drawingLayer.width = width
  backgroundLayer.height = drawingLayer.height = height
  const backgroundContext = backgroundLayer.getContext('2d')
  const drawingContext = drawingLayer.getContext('2d')
  if (!backgroundContext || !drawingContext) {
    throw new Error('Экспорт недоступен в этом браузере')
  }
  drawBoardBackground(backgroundContext, background, viewport)
  drawBoard(drawingContext, snapshot.state, viewport)
  const composite = document.createElement('canvas')
  composite.width = width
  composite.height = height
  const context = composite.getContext('2d')
  if (!context) {
    throw new Error('Экспорт недоступен в этом браузере')
  }
  context.drawImage(backgroundLayer, 0, 0)
  context.drawImage(drawingLayer, 0, 0)
  return canvasBlob(composite)
}

export async function toggleBoardFullscreen(element: HTMLElement) {
  if (document.fullscreenElement === element) {
    await document.exitFullscreen()
  } else {
    await element.requestFullscreen()
  }
}
