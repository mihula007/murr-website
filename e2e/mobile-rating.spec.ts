import { expect, test } from '@playwright/test'
import { hasHorizontalScroll, skipSplash } from './helpers'
import { createMember, seedMembers, signInUi, expectSignedIn } from './supabase'

test.skip(
  ({ baseURL }) => Boolean(baseURL?.includes('/repository/')),
  'Сценарии мобильного рейтинга проверяются на корневом пути',
)

test('E2E-20: рейтинг на телефоне сохраняет таблицу и прокручивает длинный список внутри', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const member = await createMember('member')
  const prefix = `m${Date.now().toString().slice(-5)}`
  await seedMembers(60, prefix)

  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/rating')
  const table = page.getByRole('table', {
    name: 'Мобильный рейтинг посещения',
  })
  await expect(table).toBeVisible()
  const count = page.getByText(/^Найдено \d+ из \d+ участников$/)
  await expect(count).toBeVisible()
  const countText = (await count.textContent())!
  const total = Number(countText.match(/\d+/g)?.[0])
  expect(total).toBeGreaterThan(50)
  expect(countText).toMatch(
    new RegExp(`Найдено ${total} из ${total} участников`),
  )

  const list = page.getByRole('region', {
    name: 'Прокручиваемый список участников',
  })
  await expect(list).toBeVisible()
  const initialScroll = await list.evaluate((element) => ({
    top: element.scrollTop,
    height: element.clientHeight,
    content: element.scrollHeight,
  }))
  expect(initialScroll.content).toBeGreaterThan(initialScroll.height)
  expect(initialScroll.top).toBe(0)
  const visibleRows = await table
    .locator('tbody > tr[aria-expanded]')
    .evaluateAll(
      (rows) =>
        rows.filter((row) => {
          const bounds = row.getBoundingClientRect()
          const region = row
            .closest('[aria-label="Прокручиваемый список участников"]')!
            .getBoundingClientRect()
          return bounds.top >= region.top && bounds.bottom <= region.bottom
        }).length,
    )
  expect(visibleRows).toBeGreaterThanOrEqual(6)
  expect(visibleRows).toBeLessThanOrEqual(20)

  for (const width of [320, 360, 375, 390, 414, 430]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await hasHorizontalScroll(page)).toBe(false)
    await expect(table).toBeVisible()
    await expect(list).toBeVisible()
  }

  await page.setViewportSize({ width: 320, height: 844 })
  const classStrip = page.getByRole('group', { name: 'Фильтр по классам' })
  await classStrip.getByRole('button').first().click()
  await page
    .getByRole('searchbox', { name: 'Поиск по участнику' })
    .fill(member.nickname)
  await expect(page.getByText(`Найден 1 из ${total} участников`)).toBeVisible()
  await page.getByRole('button', { name: 'Сбросить фильтр классов' }).click()
  await expect(page.getByText(`Найден 1 из ${total} участников`)).toBeVisible()

  await page
    .getByRole('searchbox', { name: 'Поиск по участнику' })
    .fill('никого-с-такой-строкой')
  await expect(page.getByText('Никого не нашли')).toBeVisible()
  await expect(list).toBeVisible()

  await page.getByRole('searchbox', { name: 'Поиск по участнику' }).fill('')
  const firstRow = table.getByRole('row').filter({ hasText: member.nickname })
  await firstRow.click()
  await expect(
    table.getByRole('row', {
      name: `Подробности участника ${member.nickname}`,
    }),
  ).toBeVisible()
  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect(table.locator('thead')).toBeVisible()
})
