export type BoardBackgroundImage = {
  path: string
  url: string
  image: HTMLImageElement
}

export function resizeBoardCanvas(
  canvas: Pick<HTMLCanvasElement, 'width' | 'height'>,
  width: number,
  height: number,
) {
  if (canvas.width !== width) {
    canvas.width = width
  }
  if (canvas.height !== height) {
    canvas.height = height
  }
}

export function getBoardBackgroundImage(
  path: string | null,
  url: string | null,
  cached: BoardBackgroundImage | null,
  createImage: () => HTMLImageElement = () => new Image(),
): BoardBackgroundImage | null {
  if (!path || !url) {
    return null
  }
  if (cached?.path === path) {
    return cached.url === url ? cached : { ...cached, url }
  }
  return { path, url, image: createImage() }
}
