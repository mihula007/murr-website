import mtvMapUrl from '@/assets/board-maps/mtv.png'
import tvMapUrl from '@/assets/board-maps/tv.png'

export const boardMapPresets = [
  { id: 'mtv', label: 'МТВ', url: mtvMapUrl, fileName: 'map-mtv.png' },
  { id: 'tv', label: 'ТВ', url: tvMapUrl, fileName: 'map-tv.png' },
] as const

export type BoardMapPreset = (typeof boardMapPresets)[number]

export async function loadBoardMapFile(preset: BoardMapPreset): Promise<File> {
  const response = await fetch(preset.url)
  if (!response.ok) {
    throw new Error('board_map_asset_unavailable')
  }
  const blob = await response.blob()
  return new File([blob], preset.fileName, { type: 'image/png' })
}
