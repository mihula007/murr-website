import { expect, test } from '@playwright/test'
import { hasHorizontalScroll, skipSplash } from './helpers'
import { createMember, expectSignedIn, signInUi } from './supabase'

test('Кузня занимает доступную ширину и подстраивается под экран', async ({
  page,
}) => {
  const member = await createMember('admin')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/forge/equipment')
  await expect(page.getByRole('heading', { name: 'Эквип' })).toBeVisible()
  await page.getByRole('button', { name: 'Добавить предмет' }).click()
  await expect(page.getByText('Предмет 2')).toBeVisible()

  for (const width of [375, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(page.getByRole('heading', { name: 'Эквип' })).toBeVisible()
    expect(await hasHorizontalScroll(page)).toBe(false)
  }
})

test('сброс отметок Жребиев можно отменить', async ({ page }) => {
  const member = await createMember('admin')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/forge/titles')
  await page.getByRole('button', { name: 'Сбросить титулы' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Отмена' }).click()
  await expect(dialog).toHaveCount(0)
})

test('первый грейд кольца показывает эталонный рецепт', async ({ page }) => {
  const member = await createMember('admin')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/forge/rings')
  await expect(page.getByText(/Кварц: 25/)).toBeVisible()
  await expect(page.getByText(/Полярные кольца: 1/)).toBeVisible()
})

test('Юани сразу пересчитываются и помещаются на узкий экран', async ({
  page,
}) => {
  const member = await createMember('admin')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/forge/yuan')
  await expect(page.getByRole('heading', { name: 'Юани' })).toBeVisible()
  await page.getByLabel('Курс голды').fill('1')
  await expect(page.getByText(/10\s+832\s+025,12 руб\./)).toBeVisible()
  await page.getByRole('radio', { name: '+40%' }).check()
  await expect(page.getByText(/10\s+058\s+309,04 руб\./)).toBeVisible()

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await hasHorizontalScroll(page)).toBe(false)
  }
})

test('участник видит заглушку Кузни, а не калькулятор', async ({ page }) => {
  const member = await createMember('member')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/forge/gods')
  await expect(
    page.getByRole('heading', { name: 'Раздел в разработке' }),
  ).toBeVisible()
  await expect(page.getByLabel('Уровень').first()).toHaveCount(0)
})
