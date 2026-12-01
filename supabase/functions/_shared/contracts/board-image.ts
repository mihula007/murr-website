export type BoardImageInfo = {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  width: number
  height: number
}

const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const isBytes = (
  bytes: Uint8Array,
  offset: number,
  expected: readonly number[],
) => expected.every((value, index) => bytes[offset + index] === value)

function jpegDimensions(bytes: Uint8Array) {
  if (!isBytes(bytes, 0, [0xff, 0xd8])) {
    return null
  }
  let offset = 2
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    while (bytes[offset] === 0xff) {
      offset += 1
    }
    const marker = bytes[offset++]!
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue
    }
    if (offset + 2 > bytes.length) {
      return null
    }
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!
    if (length < 2 || offset + length > bytes.length) {
      return null
    }
    if (
      [
        0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
        0xcf,
      ].includes(marker)
    ) {
      return {
        width: (bytes[offset + 5]! << 8) | bytes[offset + 6]!,
        height: (bytes[offset + 3]! << 8) | bytes[offset + 4]!,
      }
    }
    offset += length
  }
  return null
}

function webpDimensions(bytes: Uint8Array) {
  if (
    !isBytes(bytes, 0, [0x52, 0x49, 0x46, 0x46]) ||
    !isBytes(bytes, 8, [0x57, 0x45, 0x42, 0x50])
  ) {
    return null
  }
  if (isBytes(bytes, 12, [0x56, 0x50, 0x38, 0x58]) && bytes.length >= 30) {
    return {
      width: 1 + bytes[24]! + (bytes[25]! << 8) + (bytes[26]! << 16),
      height: 1 + bytes[27]! + (bytes[28]! << 8) + (bytes[29]! << 16),
    }
  }
  if (
    isBytes(bytes, 12, [0x56, 0x50, 0x38, 0x4c]) &&
    bytes.length >= 25 &&
    bytes[20] === 0x2f
  ) {
    return {
      width: 1 + bytes[21]! + ((bytes[22]! & 0x3f) << 8),
      height:
        1 +
        ((bytes[22]! & 0xc0) >> 6) +
        (bytes[23]! << 2) +
        ((bytes[24]! & 0x0f) << 10),
    }
  }
  if (
    isBytes(bytes, 12, [0x56, 0x50, 0x38, 0x20]) &&
    bytes.length >= 30 &&
    isBytes(bytes, 23, [0x9d, 0x01, 0x2a])
  ) {
    return {
      width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff,
      height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff,
    }
  }
  return null
}

/** Reads the actual container signature and intrinsic dimensions, not a filename or MIME claim. */
export function inspectBoardImage(bytes: Uint8Array): BoardImageInfo {
  if (isBytes(bytes, 0, png) && bytes.length >= 24) {
    return {
      mimeType: 'image/png',
      width: new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      ).getUint32(16),
      height: new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      ).getUint32(20),
    }
  }
  const jpeg = jpegDimensions(bytes)
  if (jpeg) {
    return { mimeType: 'image/jpeg', ...jpeg }
  }
  const webp = webpDimensions(bytes)
  if (webp) {
    return { mimeType: 'image/webp', ...webp }
  }
  throw new Error('board_image_invalid')
}

export function assertBoardImageDimensions({
  width,
  height,
}: Pick<BoardImageInfo, 'width' | 'height'>) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 8192 ||
    height > 8192
  ) {
    throw new Error('board_image_invalid')
  }
}
