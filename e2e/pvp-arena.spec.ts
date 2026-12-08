import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { hasHorizontalScroll, skipSplash } from './helpers'
import {
  accessToken,
  callApi,
  createMember,
  expectSignedIn,
  signInUi,
  sql,
} from './supabase'

const DAY = 24 * 60 * 60 * 1000

function tournamentDates() {
  const startsAt = new Date(Date.now() + 5 * DAY)
  const closesAt = new Date(Date.now() + 4 * DAY)
  return {
    startsAt: startsAt.toISOString(),
    registrationClosesAt: closesAt.toISOString(),
  }
}

test('AR: участник клана видит оба формата, офицерские кнопки скрыты', async ({
  page,
}) => {
  const member = await createMember('member')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)

  for (const [format, label] of [
    ['3x3', '3×3'],
    ['6x6', '6×6'],
  ] as const) {
    await page.goto(`./#/arena/${format}`)
    await expect(
      page.getByRole('heading', { name: `Murr Arena · ${label}` }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: /создать турнир/i }),
    ).toHaveCount(0)
  }

  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('./#/arena/3x3')
  expect(await hasHorizontalScroll(page)).toBe(false)
})

test('AR: зал славы Murr Arena объединяет форматы и даёт выбрать фильтр', async ({
  page,
}) => {
  const member = await createMember('member')
  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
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

test('AR: только офицер с pvp.manage создаёт и открывает регистрацию', async ({
  page,
  browser,
}) => {
  const noPermission = await createMember('officer', {
    officerPermissions: [],
  })
  const manager = await createMember('officer', {
    officerPermissions: ['pvp.manage'],
  })

  await skipSplash(page)
  await signInUi(page, noPermission.email)
  await expectSignedIn(page)
  await page.goto('./#/arena/3x3')
  await expect(
    page.getByRole('button', { name: /создать турнир/i }),
  ).toHaveCount(0)

  const managerPage = await browser.newPage()
  await skipSplash(managerPage)
  await signInUi(managerPage, manager.email)
  await expectSignedIn(managerPage)
  await managerPage.goto('./#/arena/3x3')
  await managerPage.getByRole('button', { name: /создать турнир/i }).click()

  const title = `Арена ${randomUUID().slice(0, 8)}`
  await managerPage.getByLabel('Название турнира').fill(title)
  await managerPage
    .getByLabel('Начало (МСК)')
    .fill(new Date(Date.now() + 5 * DAY).toISOString().slice(0, 16))
  await managerPage
    .getByLabel('Регистрация до (МСК)')
    .fill(new Date(Date.now() + 4 * DAY).toISOString().slice(0, 16))
  await managerPage.getByRole('button', { name: 'Создать черновик' }).click()
  await expect(managerPage.getByRole('heading', { name: title })).toBeVisible()
  await managerPage.getByRole('button', { name: 'Открыть турнир' }).click()
  await managerPage.getByRole('button', { name: 'Открыть регистрацию' }).click()
  await expect(managerPage.getByText('Регистрация · формат 3×3')).toBeVisible()

  const ordinaryEvents = await sql(
    (db) => db<{ id: string }[]>`
      select id from app.events where title = ${title}
    `,
  )
  expect(ordinaryEvents).toHaveLength(0)
  await managerPage.close()
})

test('AR: регистрация требует согласия и сохраняет участника в заявках турнира', async ({
  page,
}) => {
  const manager = await createMember('master')
  const member = await createMember('member')
  const managerToken = await accessToken(manager.email)
  const tournamentTitle = `Регистрация ${randomUUID().slice(0, 8)}`
  const created = await callApi('pvp/tournament-create', managerToken, {
    format: '3x3',
    title: tournamentTitle,
    ...tournamentDates(),
  })
  expect(created.status).toBe(200)
  const tournamentId = created.body.id as string
  expect(
    (
      await callApi('pvp/tournament-publish', managerToken, {
        tournamentId,
      })
    ).status,
  ).toBe(200)

  await skipSplash(page)
  await signInUi(page, member.email)
  await expectSignedIn(page)
  await page.goto('./#/arena/3x3')
  await page.getByRole('button', { name: 'Открыть турнир' }).click()
  await expect(
    page.getByRole('heading', { name: 'Регистрация игрока' }),
  ).toBeVisible()
  const consent = page.getByRole('checkbox', {
    name: 'Я согласен участвовать в турнире и соблюдать его правила.',
  })
  const submit = page.getByRole('button', { name: 'Зарегистрироваться' })
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(page.getByRole('region', { name: 'Заявки' })).not.toContainText(
    member.nickname,
  )
  await consent.check()
  await submit.click()
  await expect(
    page.getByRole('region', { name: 'Заявки' }).getByText(member.nickname),
  ).toBeVisible()
  const ordinaryEvents = await sql(
    (db) => db<{ id: string }[]>`
      select id from app.events where title = ${tournamentTitle}
    `,
  )
  expect(ordinaryEvents).toHaveLength(0)
})
