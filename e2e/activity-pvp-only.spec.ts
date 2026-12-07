import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { skipSplash } from './helpers'
import {
  accessToken,
  callApi,
  createMember,
  expectSignedIn,
  signInUi,
} from './supabase'

test.skip(
  ({ baseURL }) => Boolean(baseURL?.includes('/repository/')),
  'Сценарии активности проверяются на корневом пути',
)

function moscowDate(days = 3) {
  return new Date(Date.now() + (3 + 24 * days) * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
}

async function closeEvent(
  officerToken: string,
  memberId: string,
  title: string,
  type: 'pvp' | 'pve' | 'clan',
) {
  const created = await callApi('events/create', officerToken, {
    title,
    type,
    date: moscowDate(),
    time: '20:00',
    description: 'Проверка учёта типов событий',
  })
  expect(created.status).toBe(200)
  const eventId = created.body.id as string
  const group = await callApi('groups/create', officerToken, {
    eventId,
    name: `Пати ${type}`,
  })
  expect(group.status).toBe(200)
  const groupId = (group.body.groups as { id: string }[])[0]!.id
  expect(
    (
      await callApi('groups/move', officerToken, {
        eventId,
        userId: memberId,
        groupId,
      })
    ).status,
  ).toBe(200)
  expect(
    (
      await callApi('groups/set-leader', officerToken, {
        groupId,
        userId: memberId,
      })
    ).status,
  ).toBe(200)
  expect(
    (await callApi('events/close', officerToken, { id: eventId })).status,
  ).toBe(200)
}

test('ACT-24: only PvP events appear in activity and export', async ({
  page,
}) => {
  test.setTimeout(150_000)
  const [officer, member] = await Promise.all([
    createMember('officer'),
    createMember('member'),
  ])
  const suffix = randomUUID().slice(0, 8)
  const titles = {
    pvp: `PvP учёт ${suffix}`,
    pve: `PvE учёт ${suffix}`,
    clan: `Клановый учёт ${suffix}`,
  }
  const token = await accessToken(officer.email)
  await closeEvent(token, member.id, titles.pvp, 'pvp')
  await closeEvent(token, member.id, titles.pve, 'pve')
  await closeEvent(token, member.id, titles.clan, 'clan')

  await skipSplash(page)
  await signInUi(page, officer.email)
  await expectSignedIn(page)

  await page.goto('./#/activity?view=history')
  await page.getByLabel('Поиск', { exact: true }).fill(suffix)
  const history = page.getByRole('table', { name: 'История событий' })
  await expect(history).toContainText(titles.pvp)
  await expect(history).not.toContainText(titles.pve)
  await expect(history).not.toContainText(titles.clan)

  await page.getByRole('tab', { name: 'По событию' }).click()
  await expect(
    page.getByRole('button', { name: new RegExp(titles.pvp) }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: new RegExp(titles.pve) }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: new RegExp(titles.clan) }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: new RegExp(titles.pvp) }).click()
  await expect(
    page.getByRole('heading', { name: new RegExp(titles.pvp) }),
  ).toBeVisible()

  await page.getByRole('tab', { name: 'История' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Выгрузить Excel/ }).click()
  const download = await downloadPromise
  const bytes = await readFile((await download.path())!)
  const workbook = bytes.toString('utf8')
  expect(workbook).toContain(titles.pvp)
  expect(workbook).not.toContain(titles.pve)
  expect(workbook).not.toContain(titles.clan)

  // Поиск остаётся в компьютерной версии; этот сценарий проверяет данные,
  // поэтому перед работой с полем переключаемся на широкий экран.
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('./#/rating')
  const rating = page.getByRole('table', { name: 'Рейтинг посещения' })
  await page.getByLabel('Поиск по участнику').fill(member.nickname)
  await expect(
    rating.getByRole('row').filter({ hasText: member.nickname }),
  ).toContainText('Посетил1')

  await page.goto('./#/events?tab=past')
  const past = page.getByRole('list', { name: 'Прошедшие события' })
  await expect(past).toContainText(titles.pvp)
  await expect(past).toContainText(titles.pve)
  await expect(past).toContainText(titles.clan)
})
