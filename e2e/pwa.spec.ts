import { expect, test } from '@playwright/test'
import { hasHorizontalScroll, skipSplash } from './helpers'

test.skip(
  ({ baseURL }) => Boolean(baseURL?.includes('/repository/')),
  'PWA Service Worker проверяется на корневом пути pwmurr.ru',
)

test.use({ serviceWorkers: 'allow' })

test('устанавливаемая версия Murr содержит manifest и фирменные иконки', async ({
  page,
}) => {
  await skipSplash(page)
  await page.goto('./#/')
  const manifestResponse = await page.request.get('/manifest.webmanifest')
  expect(manifestResponse.ok()).toBe(true)
  const manifest = await manifestResponse.json()
  expect(manifest.name).toBe('Murr')
  expect(manifest.short_name).toBe('Murr')
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.map((icon: { src: string }) => icon.src)).toContain(
    './icons/murr-maskable-512.png',
  )
  await expect(
    page.getByRole('button', { name: 'Установить Murr' }),
  ).toBeVisible()
})

test('после установки оболочки без сети открывается отдельная страница Murr', async ({
  page,
  context,
}) => {
  await skipSplash(page)
  await page.goto('./#/')
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true)
  await context.setOffline(true)
  await page.goto('./')
  await expect(page.getByText('Нет подключения к интернету')).toBeVisible()
})

test('на узком экране шапка и личные действия не выходят за ширину', async ({
  page,
}) => {
  await skipSplash(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('./#/')
  await expect(page.getByRole('banner')).toBeVisible()
  expect(await hasHorizontalScroll(page)).toBe(false)
})
