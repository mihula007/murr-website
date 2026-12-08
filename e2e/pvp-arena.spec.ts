import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { hasHorizontalScroll, skipSplash } from './helpers'
import { createMember, expectSignedIn, signInUi, sql } from './supabase'

const DAY = 24 * 60 * 60 * 1000

test('AR: член клана видит заглушки во всех разделах Murr Arena', async ({
  page,
}) => {
  const member = await createMember('member')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)

  for (const path of ['/arena/3x3', '/arena/6x6', '/arena/hall']) {
    await page.goto(`./#${path}`)
    await expect(
      page.getByRole('heading', { name: 'Раздел в разработке' }),
    ).toBeVisible()
  }

  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('./#/arena/3x3')
  expect(await hasHorizontalScroll(page)).toBe(false)
})

test('AR: администратор видит рабочие страницы обоих форматов и зала славы', async ({
  page,
}) => {
  const admin = await createMember('admin')
  await skipSplash(page)
  await signInUi(page, admin.email)
  await expectSignedIn(page)

  for (const [format, label] of [
    ['3x3', '3×3'],
    ['6x6', '6×6'],
  ] as const) {
    await page.goto(`./#/arena/${format}`)
    await expect(
      page.getByRole('heading', { name: `Murr Arena · ${label}` }),
    ).toBeVisible()
  }

  await page.goto('./#/arena/hall')
  await expect(page.getByRole('heading', { name: 'Зал славы' })).toBeVisible()
  const formatFilter = page.getByRole('combobox', {
    name: 'Формат результатов',
  })
  await expect(formatFilter).toContainText('Все форматы')
  await formatFilter.click()
  await page.getByRole('option', { name: '6×6' }).click()
  await expect(formatFilter).toContainText('6×6')
})

test('AR: офицер даже с pvp.manage видит заглушку до открытия раздела', async ({
  page,
}) => {
  const officer = await createMember('officer', {
    officerPermissions: ['pvp.manage'],
  })
  await skipSplash(page)
  await signInUi(page, officer.email)
  await expectSignedIn(page)
  await page.goto('./#/arena/3x3')

  await expect(
    page.getByRole('heading', { name: 'Раздел в разработке' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /создать турнир/i }),
  ).toHaveCount(0)
})

test('AR: администратор создаёт турнир без обычного ивента клана', async ({
  page,
}) => {
  const admin = await createMember('admin')
  await skipSplash(page)
  await signInUi(page, admin.email)
  await expectSignedIn(page)
  await page.goto('./#/arena/3x3')
  await page.getByRole('button', { name: /создать турнир/i }).click()

  const title = `Арена ${randomUUID().slice(0, 8)}`
  await page.getByLabel('Название турнира').fill(title)
  await page
    .getByLabel('Начало (МСК)')
    .fill(new Date(Date.now() + 5 * DAY).toISOString().slice(0, 16))
  await page
    .getByLabel('Регистрация до (МСК)')
    .fill(new Date(Date.now() + 4 * DAY).toISOString().slice(0, 16))
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.getByRole('button', { name: 'Создать турнир' }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.getByRole('button', { name: 'Открыть турнир' }).click()
  await page.getByRole('button', { name: 'Открыть регистрацию' }).click()
  await expect(page.getByText('Регистрация · формат 3×3')).toBeVisible()

  const ordinaryEvents = await sql(
    (db) => db<{ id: string }[]>`
      select id from app.events where title = ${title}
    `,
  )
  expect(ordinaryEvents).toHaveLength(0)
})
