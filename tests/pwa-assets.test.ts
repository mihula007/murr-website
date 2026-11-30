import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const iconFiles = [
  { path: 'public/icons/murr-192.png', size: 192 },
  { path: 'public/icons/murr-512.png', size: 512 },
  { path: 'public/icons/murr-maskable-512.png', size: 512 },
  { path: 'public/icons/apple-touch-icon.png', size: 180 },
]

describe('значки Murr', () => {
  it.each(iconFiles)(
    '$path — квадратный PNG $size × $size',
    ({ path, size }) => {
      const bytes = readFileSync(resolve(process.cwd(), path))

      expect(bytes.subarray(0, 8)).toEqual(pngSignature)
      expect(bytes.readUInt32BE(16)).toBe(size)
      expect(bytes.readUInt32BE(20)).toBe(size)
    },
  )

  it('HTML объявляет Apple Touch Icon', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')

    expect(html).toMatch(
      /<link\s+rel="apple-touch-icon"\s+href="\.\/icons\/apple-touch-icon\.png"\s*\/>/,
    )
  })
})
