import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { hasHorizontalScroll, skipSplash } from './helpers'
import { createMember, expectSignedIn, signInUi, sql } from './supabase'

async function chooseNextMonthDate(
  page: import('@playwright/test').Page,
  field: 'Начало (МСК)' | 'Регистрация до (МСК)',
  title: string,
  day: number,
) {
  await page.getByLabel(field).click()
  const dialog = page.getByRole('dialog', { name: title })
  await dialog.getByRole('button', { name: 'Следующий месяц' }).click()
  await dialog.getByRole('button', { name: new RegExp(`^${day}\\s`) }).click()
  await dialog.getByRole('button', { name: 'Выбрать' }).click()
}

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
      page.getByRole('heading', { name: `Турниры ${label}` }),
    ).toBeVisible()
    await expect(
      page.getByRole('combobox', { name: 'Фильтр турниров' }),
    ).toHaveCount(0)
    await expect(page.getByText('Мои матчи')).toHaveCount(0)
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
  await chooseNextMonthDate(page, 'Начало (МСК)', 'Начало турнира', 15)
  await chooseNextMonthDate(
    page,
    'Регистрация до (МСК)',
    'Окончание регистрации',
    14,
  )
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.getByLabel('Описание награды 1 место').fill('Награда в плане')
  await page.getByLabel('Сумма награды 1 место').fill('125000')
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.locator('button[form="arena-tournament-form"]').click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.getByRole('button', { name: 'Открыть турнир' }).click()
  await page.getByRole('button', { name: 'Редактировать турнир' }).click()
  await page.getByRole('button', { name: /Участники и награды/ }).click()
  await expect(page.getByLabel('Описание награды 1 место')).toHaveValue(
    'Награда в плане',
  )
  await expect(page.getByLabel('Сумма награды 1 место')).toHaveValue('125 000')
  await page.getByRole('button', { name: 'Отмена' }).click()
  await page.getByRole('button', { name: 'Открыть регистрацию' }).click()
  await expect(page.getByText('Регистрация · формат 3×3')).toBeVisible()

  await page
    .getByLabel('Я согласен участвовать в турнире и соблюдать его правила.')
    .check()
  await page.getByRole('button', { name: 'Зарегистрироваться' }).click()
  await expect(
    page.getByRole('button', { name: 'Вы зарегистрированы' }),
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Отменить регистрацию' }).click()
  await expect(
    page.getByRole('button', { name: 'Зарегистрироваться' }),
  ).toBeVisible()

  await page.getByLabel('Описание награды 1 место').fill('Награда для проверки')
  await page.getByRole('button', { name: 'Сохранить план наград' }).click()
  await page.getByRole('button', { name: 'Закрыть' }).click()
  await page.getByRole('button', { name: 'Открыть турнир' }).click()
  await expect(page.getByLabel('Описание награды 1 место')).toHaveValue(
    'Награда для проверки',
  )

  const ordinaryEvents = await sql(
    (db) => db<{ id: string }[]>`
      select id from app.events where title = ${title}
    `,
  )
  expect(ordinaryEvents).toHaveLength(0)

  await page.getByRole('button', { name: 'Удалить турнир' }).click()
  const confirmation = page.getByRole('alertdialog')
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Удалить турнир' }).click()
  await expect(page.getByRole('heading', { name: title })).toHaveCount(0)
  const deletionAudit = await sql(
    (db) => db<{ id: number; tournament_id: string | null }[]>`
      select id, tournament_id from app.pvp_audit
      where action = 'deleted' and details->>'title' = ${title}
    `,
  )
  expect(deletionAudit).toHaveLength(1)
  expect(deletionAudit[0]?.tournament_id).toBeNull()

  const noRewardTitle = `Арена без наград ${randomUUID().slice(0, 8)}`
  await page.getByRole('button', { name: /создать турнир/i }).click()
  await page.getByLabel('Название турнира').fill(noRewardTitle)
  await chooseNextMonthDate(page, 'Начало (МСК)', 'Начало турнира', 15)
  await chooseNextMonthDate(
    page,
    'Регистрация до (МСК)',
    'Окончание регистрации',
    14,
  )
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.getByLabel('С наградами').uncheck()
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.locator('button[form="arena-tournament-form"]').click()
  await expect(page.getByRole('heading', { name: noRewardTitle })).toBeVisible()
})

test('AR: офицер вручную распределяет зарегистрированных игроков по командам', async ({
  page,
}) => {
  const admin = await createMember('officer', {
    officerPermissions: ['pvp.manage'],
  })
  const players = await Promise.all(
    Array.from({ length: 6 }, () => createMember('member')),
  )
  await skipSplash(page)
  await signInUi(page, admin.email)
  await expectSignedIn(page)
  await page.goto('./#/arena/3x3')
  await page.getByRole('button', { name: /создать турнир/i }).click()

  const title = `Ручная арена ${randomUUID().slice(0, 8)}`
  await page.getByLabel('Название турнира').fill(title)
  await chooseNextMonthDate(page, 'Начало (МСК)', 'Начало турнира', 15)
  await chooseNextMonthDate(
    page,
    'Регистрация до (МСК)',
    'Окончание регистрации',
    14,
  )
  await page.getByRole('combobox', { name: 'Формирование команд' }).click()
  await page.getByRole('option', { name: 'Вручную офицером' }).click()
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.getByLabel('С наградами').uncheck()
  await page.getByRole('button', { name: 'Далее' }).click()
  await page.locator('button[form="arena-tournament-form"]').click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.getByRole('button', { name: 'Открыть турнир' }).click()
  const tournament = await sql(
    (db) =>
      db<
        { id: string }[]
      >`select id from app.pvp_tournaments where title = ${title}`,
  )
  expect(tournament).toHaveLength(1)
  const tournamentId = tournament[0]!.id
  await page.getByRole('button', { name: 'Открыть регистрацию' }).click()
  await sql(
    (db) => db`
    insert into app.pvp_registrations (tournament_id, profile_id, character_name, character_class, consented_at)
    values ${db(players.map((player) => [tournamentId, player.id, player.nickname, 'mage', new Date().toISOString()]))}
  `,
  )
  await page.getByRole('button', { name: 'Закрыть регистрацию' }).click()
  await expect(page.getByText('Распределение игроков вручную')).toBeVisible()

  for (let index = 0; index < players.length; index += 1) {
    const team = index < 3 ? 'Команда 1' : 'Команда 2'
    const profileId = players[index]!.id
    await page
      .getByRole('combobox', { name: `Команда игрока ${profileId}` })
      .click()
    await page.getByRole('option', { name: team, exact: true }).click()
    if (index === 0 || index === 3) {
      await page
        .getByRole('combobox', { name: `Роль игрока ${profileId}` })
        .click()
      await page.getByRole('option', { name: 'Капитан', exact: true }).click()
    }
  }
  await page.getByRole('button', { name: 'Сохранить составы команд' }).click()
  await expect(page.getByText('Составы команд сформированы.')).toBeVisible()
  const members = await sql(
    (db) =>
      db<
        { count: number }[]
      >`select count(*)::int as count from app.pvp_team_members where tournament_id = ${tournamentId}`,
  )
  expect(members[0]?.count).toBe(6)
})
