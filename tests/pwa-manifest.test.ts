import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createPwaManifest } from '@/app/pwa/pwa-build'

describe('manifest Murr', () => {
  it('описывает приложение и корневую hash-навигацию', () => {
    const manifest = createPwaManifest()

    expect(manifest).toMatchObject({
      id: './',
      name: 'Murr',
      short_name: 'Murr',
      start_url: './',
      scope: './',
      display: 'standalone',
      theme_color: '#090909',
      background_color: '#090909',
    })
  })

  it('ссылается на обычные, maskable и Apple Touch значки', () => {
    const manifest = createPwaManifest()

    expect(manifest.icons).toEqual([
      {
        src: './icons/murr-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: './icons/murr-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: './icons/murr-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ])
  })

  it('HTML подключает manifest и безопасные системные метатеги', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')

    expect(html).toContain(
      '<link rel="manifest" href="./manifest.webmanifest" />',
    )
    expect(html).toContain('name="apple-mobile-web-app-title" content="Murr"')
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"')
    expect(html).toContain('viewport-fit=cover')
  })

  it('шапка оставляет место для безопасной области телефона', () => {
    const styles = readFileSync(
      resolve(process.cwd(), 'src/styles.css'),
      'utf8',
    )
    const header = readFileSync(
      resolve(process.cwd(), 'src/app/shell/header.tsx'),
      'utf8',
    )

    expect(styles).toContain('--safe-area-top: env(safe-area-inset-top, 0px)')
    expect(header).toContain('pt-[var(--safe-area-top)]')
  })
})
