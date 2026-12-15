import { expect, test, type Browser, type Page } from '@playwright/test'
import { hasHorizontalScroll, skipSplash } from './helpers'
import {
  accessToken,
  callApi,
  createMember,
  expectSignedIn,
  seedMembers,
  signInUi,
  sql,
  uniqueNickname,
} from './supabase'

async function signedIn(browser: Browser, email: string, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  await skipSplash(page)
  await signInUi(page, email)
  await expectSignedIn(page)
  await page.goto('./#/kh')
  return page
}

async function addToQueue(page: Page, label: string, nickname: string) {
  await page
    .getByRole('button', { name: `Добавить участника в очередь «${label}»` })
    .click()
  await page.getByLabel('Поиск участника').fill(nickname)
  await page.getByRole('button', { name: `Добавить ${nickname}` }).click()
  if ((page.viewportSize()?.width ?? Number.POSITIVE_INFINITY) < 1024) {
    const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    await page
      .getByRole('button', { name: new RegExp(`^${escapedLabel}`) })
      .click()
  }
  await expect(
    page
      .getByRole('list', { name: `Очередь КХ: ${label}` })
      .getByText(nickname, { exact: true }),
  ).toBeVisible()
}

async function addMark(
  page: Page,
  label: string,
  nickname: string,
  title: string,
  scope: 'all' | 'queue',
  canSelectScope = true,
) {
  await page
    .getByRole('button', {
      name: `Поставить отметку: ${nickname} в очереди «${label}»`,
    })
    .click()
  await page.getByLabel('Название отметки').fill(title)
  const scopeSelect = page.getByLabel('Где показывать')
  if (canSelectScope) {
    await scopeSelect.selectOption(scope)
  } else {
    expect(scope).toBe('queue')
    await expect(scopeSelect).toBeDisabled()
  }
  await page.getByRole('button', { name: 'Сохранить отметку' }).click()
}

test('участник записывается в очередь, а мастер и администратор управляют ею', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const member = await createMember('member')
  const admin = await createMember('admin')
  const master = await createMember('master')
  const manuallyAdded = await createMember('officer')
  await seedMembers(26, 'khscroll')
  const [lastScrollableMember] = await sql<{ nickname: string }[]>(
    (db) => db`
      select game_nickname as nickname
      from app.profiles
      where game_nickname like 'khscroll%'
      order by game_nickname desc, id desc
      limit 1
    `,
  )
  const scrollTarget = lastScrollableMember!.nickname
  const nicknameOnly = `~${uniqueNickname()}~`
  await sql(
    (db) => db`
      with entries as (
        insert into app.kh_queue_entries (queue_key, user_id, game_nickname)
        values
          ('summons', null, ${nicknameOnly}),
          ('disc', null, ${nicknameOnly})
        returning id, queue_key
      )
      insert into app.kh_queue_marks (entry_id)
      select id from entries where queue_key = 'summons'
    `,
  )

  const memberPage = await signedIn(browser, member.email, 375)
  await expect(
    memberPage.getByRole('heading', { name: 'Очередь наград КХ' }),
  ).toBeVisible()
  await expect(
    memberPage.locator('[data-testid="kh-hero"] img'),
  ).toHaveAttribute('src', '/kh-rewards/kh-hall-background.png')
  await expect(
    memberPage.getByRole('tab', { name: 'История выдачи' }),
  ).toHaveCount(0)
  await expect(memberPage.getByRole('tab', { name: 'Отметки' })).toHaveCount(0)
  await memberPage.getByRole('tab', { name: 'Выкуп' }).click()
  await expect(
    memberPage.getByRole('button', { name: /^чешуя выкуп:/ }),
  ).toBeVisible()
  expect(await hasHorizontalScroll(memberPage)).toBe(false)
  await memberPage.getByRole('tab', { name: 'Очередь' }).click()
  await memberPage.getByRole('button', { name: /^призывы/ }).click()
  const summonsJoin = memberPage.getByRole('button', {
    name: 'Встать в очередь «призывы»',
  })
  await summonsJoin.click()
  await expect(
    memberPage
      .getByRole('list', { name: 'Очередь КХ: призывы' })
      .getByText(member.nickname, { exact: true }),
  ).toBeVisible()
  await expect(
    memberPage.getByRole('button', {
      name: `Убрать ${member.nickname} из очереди «призывы»`,
    }),
  ).toBeVisible()
  await expect(
    memberPage
      .locator('[data-own-entry]')
      .filter({ hasText: member.nickname })
      .first(),
  ).toBeVisible()

  await memberPage.getByRole('button', { name: /^пет/ }).click()
  await memberPage
    .getByRole('button', { name: 'Встать в очередь «пет»' })
    .click()
  await expect(
    memberPage
      .getByRole('list', { name: 'Очередь КХ: пет' })
      .getByText(member.nickname, { exact: true }),
  ).toBeVisible()
  expect(await hasHorizontalScroll(memberPage)).toBe(false)

  const adminPage = await signedIn(browser, admin.email, 1280)
  await expect(
    adminPage.locator('img[src="/kh-rewards/15.png"]:visible'),
  ).toBeVisible()
  await adminPage.getByRole('tab', { name: 'Выкуп' }).click()
  await expect(
    adminPage
      .getByRole('region', { name: 'История выкупа' })
      .getByLabel('С даты'),
  ).toBeVisible()
  await adminPage.getByRole('tab', { name: 'Очередь' }).click()
  await expect(
    adminPage.getByRole('tab', { name: 'История выдачи' }),
  ).toBeVisible()
  await adminPage.getByRole('tab', { name: 'История выдачи' }).click()
  await expect(adminPage.getByLabel('С даты')).toBeVisible()
  const adminToday = new Date(Date.now() + 3 * 3_600_000)
    .toISOString()
    .slice(0, 10)
  await adminPage.getByRole('tab', { name: 'Очередь' }).click()
  await adminPage
    .getByRole('button', { name: 'Добавить участника в очередь «призывы»' })
    .click()
  await adminPage.getByLabel('Поиск участника').fill('khscroll')
  const scrollableMembers = adminPage.getByLabel(
    'Прокручиваемый список: Участники для добавления',
  )
  await expect(scrollableMembers.getByRole('listitem').first()).toBeVisible()
  await scrollableMembers.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await adminPage
    .getByRole('button', {
      name: `Добавить ${scrollTarget}`,
    })
    .click()
  await expect(
    adminPage
      .getByRole('list', { name: 'Очередь КХ: призывы' })
      .getByText(scrollTarget, { exact: true }),
  ).toBeVisible()
  await memberPage.getByRole('button', { name: /^призывы/ }).click()
  await memberPage
    .getByRole('checkbox', { name: 'После выдачи снова встать в очередь' })
    .check()
  const adminIssue = adminPage.getByRole('button', {
    name: `Отметить выдачу: ${member.nickname} в очереди «призывы»`,
  })
  await expect(adminIssue).toBeVisible()
  await adminIssue.click()
  await expect(
    adminPage.getByRole('button', {
      name: `Отметить выдачу: ${member.nickname} в очереди «призывы»`,
    }),
  ).toBeVisible()

  const yesterday = new Date(
    Date.parse(`${adminToday}T12:00:00.000Z`) - 86_400_000,
  )
  const yesterdayIssuedAt = new Date(
    Date.UTC(
      yesterday.getUTCFullYear(),
      yesterday.getUTCMonth(),
      yesterday.getUTCDate(),
      12,
    ),
  ).toISOString()
  await sql(
    (db) => db`insert into app.kh_reward_history
      (queue_key, user_id, game_nickname, issued_by, issued_at)
      values ('kh_hands', ${member.id}, ${member.nickname}, ${admin.id}, ${yesterdayIssuedAt})`,
  )

  await adminPage.getByRole('tab', { name: 'История выдачи' }).click()
  await adminPage.getByLabel('По дату').fill(adminToday)
  await adminPage.getByLabel('С даты').fill(adminToday)
  await expect(
    adminPage.locator('section[aria-labelledby^="kh-history-column-"]'),
  ).toHaveCount(13)
  const todaySummons = adminPage
    .getByRole('list', { name: 'История КХ: призывы' })
    .getByRole('listitem')
    .filter({ hasText: member.nickname })
  await expect(todaySummons.first()).toBeVisible()
  await expect(todaySummons.first()).toHaveText(member.nickname)
  await expect(
    adminPage
      .getByRole('list', { name: 'История КХ: руки кх:' })
      .getByText(member.nickname, { exact: true }),
  ).toHaveCount(0)
  await adminPage
    .getByLabel('С даты')
    .fill(yesterday.toISOString().slice(0, 10))
  const yesterdayHands = adminPage
    .getByRole('list', { name: 'История КХ: руки кх:' })
    .getByRole('listitem')
    .filter({ hasText: member.nickname })
  await expect(yesterdayHands.first()).toBeVisible()
  await expect(yesterdayHands.first()).toHaveText(member.nickname)

  await adminPage.getByRole('tab', { name: 'Выкуп' }).click()
  await addToQueue(adminPage, 'высший выкуп', manuallyAdded.nickname)
  await adminPage.getByRole('tab', { name: 'Очередь' }).click()
  await addToQueue(adminPage, 'пет', manuallyAdded.nickname)
  await adminPage.getByRole('tab', { name: 'Выкуп' }).click()
  await addMark(
    adminPage,
    'высший выкуп',
    manuallyAdded.nickname,
    'Общая отметка',
    'all',
  )
  await adminPage.getByRole('tab', { name: 'Очередь' }).click()
  await expect(
    adminPage.getByRole('button', {
      name: `Снять отметку «Общая отметка»: ${manuallyAdded.nickname} в очереди «пет»`,
    }),
  ).toBeVisible()
  await addMark(
    adminPage,
    'пет',
    manuallyAdded.nickname,
    'Только питомец',
    'queue',
  )
  await expect(
    adminPage.getByRole('button', {
      name: `Снять отметку «Только питомец»: ${manuallyAdded.nickname} в очереди «пет»`,
    }),
  ).toBeVisible()
  await expect(
    adminPage.getByRole('button', {
      name: `Снять отметку «Отметка»: ${nicknameOnly} в очереди «призывы»`,
    }),
  ).toBeVisible()
  await expect(
    adminPage.getByRole('button', {
      name: `Поставить отметку: ${nicknameOnly} в очереди «диск»`,
    }),
  ).toBeVisible()
  await addMark(
    adminPage,
    'диск',
    nicknameOnly,
    'Никовая запись',
    'queue',
    false,
  )
  await adminPage.getByRole('tab', { name: 'Отметки' }).click()
  const markedProfile = adminPage
    .getByRole('listitem')
    .filter({ hasText: manuallyAdded.nickname })
  await expect(markedProfile).toHaveCount(2)
  await expect(
    markedProfile.filter({ hasText: 'Общая отметка' }),
  ).toContainText('Все очереди')
  await expect(
    markedProfile.filter({ hasText: 'Только питомец' }),
  ).toContainText('Только очередь «пет»')
  const nicknameMarks = adminPage
    .getByRole('listitem')
    .filter({ hasText: nicknameOnly })
  await expect(nicknameMarks).toHaveCount(2)
  await expect(nicknameMarks.filter({ hasText: 'призывы' })).toBeVisible()
  await expect(nicknameMarks.filter({ hasText: 'диск' })).toBeVisible()
  await nicknameMarks
    .filter({ hasText: 'диск' })
    .getByRole('button', {
      name: `Снять отметку «Никовая запись»: ${nicknameOnly}`,
    })
    .click()
  await expect(nicknameMarks.filter({ hasText: 'диск' })).toHaveCount(0)
  await expect(nicknameMarks.filter({ hasText: 'призывы' })).toHaveCount(1)

  await adminPage.getByRole('tab', { name: 'Выкуп' }).click()
  await adminPage
    .getByRole('button', {
      name: `Удалить ${manuallyAdded.nickname} из очереди «высший выкуп»`,
    })
    .click()
  await adminPage.getByRole('tab', { name: 'Очередь' }).click()
  await adminPage
    .getByRole('button', {
      name: `Удалить ${manuallyAdded.nickname} из очереди «пет»`,
    })
    .click()
  await expect(
    adminPage.getByRole('button', {
      name: `Удалить ${manuallyAdded.nickname} из очереди «пет»`,
    }),
  ).toHaveCount(0)
  await adminPage.getByRole('tab', { name: 'Отметки' }).click()
  await expect(markedProfile).toHaveCount(2)
  await expect(markedProfile.first()).toContainText('Сейчас ни в одной очереди')
  await adminPage.getByRole('tab', { name: 'Выкуп' }).click()
  await addToQueue(adminPage, 'высший выкуп', manuallyAdded.nickname)
  await expect(
    adminPage.getByRole('button', {
      name: `Снять отметку «Общая отметка»: ${manuallyAdded.nickname} в очереди «высший выкуп»`,
    }),
  ).toBeVisible()
  await adminPage
    .getByRole('button', {
      name: `Удалить ${manuallyAdded.nickname} из очереди «высший выкуп»`,
    })
    .click()
  await adminPage.getByRole('tab', { name: 'Очередь' }).click()
  expect(await hasHorizontalScroll(adminPage)).toBe(false)

  const adminRemovedMember = await createMember('member')
  const adminRemovedMemberPage = await signedIn(
    browser,
    adminRemovedMember.email,
    375,
  )
  await adminRemovedMemberPage.getByRole('tab', { name: 'Выкуп' }).click()
  await adminRemovedMemberPage
    .getByRole('button', { name: /^высший выкуп/ })
    .click()
  await adminRemovedMemberPage
    .getByRole('button', { name: 'Встать в очередь «высший выкуп»' })
    .click()
  await adminPage.reload()
  await adminPage.getByRole('tab', { name: 'Выкуп' }).click()
  const adminRemove = adminPage.getByRole('button', {
    name: `Удалить ${adminRemovedMember.nickname} из очереди «высший выкуп»`,
  })
  await expect(adminRemove).toBeVisible()
  await adminRemove.click()
  await expect(adminRemove).toHaveCount(0)

  const masterPage = await signedIn(browser, master.email, 375)
  await expect(
    masterPage.getByRole('tab', { name: 'История выдачи' }),
  ).toBeVisible()
  await expect(masterPage.getByRole('tab', { name: 'Отметки' })).toBeVisible()
  await masterPage.getByRole('tab', { name: 'Отметки' }).click()
  const persistedMark = masterPage
    .getByRole('listitem')
    .filter({ hasText: manuallyAdded.nickname })
  await expect(persistedMark).toHaveCount(2)
  await persistedMark
    .filter({ hasText: 'Общая отметка' })
    .getByRole('button', {
      name: `Снять отметку «Общая отметка»: ${manuallyAdded.nickname}`,
    })
    .click()
  await persistedMark
    .filter({ hasText: 'Только питомец' })
    .getByRole('button', {
      name: `Снять отметку «Только питомец»: ${manuallyAdded.nickname}`,
    })
    .click()
  await expect(persistedMark).toHaveCount(0)
  await masterPage.getByRole('tab', { name: 'Очередь' }).click()
  await addToQueue(masterPage, 'диск', manuallyAdded.nickname)
  const masterMark = masterPage.getByRole('button', {
    name: `Поставить отметку: ${manuallyAdded.nickname} в очереди «диск»`,
  })
  await masterMark.click()
  await masterPage.getByLabel('Название отметки').fill('Проверка диска')
  await masterPage.getByLabel('Где показывать').selectOption('queue')
  await masterPage.getByRole('button', { name: 'Сохранить отметку' }).click()
  await expect(
    masterPage.getByRole('button', {
      name: `Снять отметку «Проверка диска»: ${manuallyAdded.nickname} в очереди «диск»`,
    }),
  ).toBeVisible()
  await adminPage.reload()
  await expect(
    adminPage.getByRole('button', {
      name: `Снять отметку «Проверка диска»: ${manuallyAdded.nickname} в очереди «диск»`,
    }),
  ).toBeVisible()

  await masterPage.getByRole('tab', { name: 'Очередь' }).click()
  await masterPage.getByRole('button', { name: /^призывы/ }).click()
  const issue = masterPage.getByRole('button', {
    name: `Отметить выдачу: ${member.nickname} в очереди «призывы»`,
  })
  await expect(issue).toBeVisible()
  await issue.click()
  await expect(
    masterPage.getByRole('button', {
      name: `Отметить выдачу: ${member.nickname} в очереди «призывы»`,
    }),
  ).toBeVisible()
  await masterPage.getByRole('tab', { name: 'История выдачи' }).click()
  for (const period of [
    'Прошлая неделя',
    'Позапрошлая неделя',
    'Две недели назад',
    'Месяц назад',
  ]) {
    await expect(
      masterPage.getByRole('button', { name: period, exact: true }),
    ).toBeVisible()
  }
  const today = await masterPage.getByLabel('По дату').inputValue()
  const actualToday = new Date(Date.now() + 3 * 3_600_000)
    .toISOString()
    .slice(0, 10)
  await masterPage.getByLabel('По дату').fill(actualToday)
  await masterPage.getByLabel('С даты').fill(today)
  const mobileHistoryColumns = masterPage.locator(
    'button[aria-controls^="kh-history-mobile-"]',
  )
  await expect(
    masterPage.getByRole('button', { name: 'призывы' }),
  ).toBeVisible()
  await expect(mobileHistoryColumns).toHaveCount(13)
  await masterPage.getByRole('button', { name: 'призывы' }).click()
  const mobileSummonsHistory = masterPage.getByRole('list', {
    name: 'История КХ: призывы',
  })
  const mobileIssue = mobileSummonsHistory
    .getByRole('listitem')
    .filter({ hasText: member.nickname })
  await expect(mobileIssue.first()).toBeVisible()
  await expect(mobileIssue.first()).toHaveText(member.nickname)
  expect(await hasHorizontalScroll(masterPage)).toBe(false)

  const queuedMember = await createMember('member')
  const queuedMemberPage = await signedIn(browser, queuedMember.email, 375)
  await queuedMemberPage.getByRole('tab', { name: 'Выкуп' }).click()
  await queuedMemberPage.getByRole('button', { name: /^чешуя выкуп:/ }).click()
  await queuedMemberPage
    .getByRole('button', { name: 'Встать в очередь «чешуя выкуп:»' })
    .click()
  await masterPage.getByRole('tab', { name: 'Очередь' }).click()
  await masterPage.reload()
  await masterPage.getByRole('tab', { name: 'Выкуп' }).click()
  await masterPage.getByRole('button', { name: /^чешуя выкуп:/ }).click()
  await expect(
    masterPage.getByRole('button', {
      name: `Удалить ${queuedMember.nickname} из очереди «чешуя выкуп:»`,
    }),
  ).toBeVisible()
  await masterPage
    .getByRole('button', {
      name: `Удалить ${queuedMember.nickname} из очереди «чешуя выкуп:»`,
    })
    .click()
  await expect(
    masterPage.getByRole('button', {
      name: `Удалить ${queuedMember.nickname} из очереди «чешуя выкуп:»`,
    }),
  ).toHaveCount(0)

  await memberPage.reload()
  await expect(
    memberPage.getByRole('heading', { name: 'Очередь наград КХ' }),
  ).toBeVisible()
  await memberPage.getByRole('button', { name: /^призывы/ }).click()
  await expect(
    memberPage
      .getByRole('list', { name: 'Очередь КХ: призывы' })
      .getByText(member.nickname, { exact: true }),
  ).toBeVisible()
  await memberPage.getByRole('button', { name: /^пет/ }).click()
  await memberPage
    .getByRole('button', {
      name: `Убрать ${member.nickname} из очереди «пет»`,
    })
    .click()
  expect(await hasHorizontalScroll(masterPage)).toBe(false)

  await memberPage.close()
  await queuedMemberPage.close()
  await adminRemovedMemberPage.close()
  await adminPage.close()
  await masterPage.close()
})

test('общий лимит настраивает администратор и он считается отдельно для каждого участника', async ({
  browser,
}) => {
  const admin = await createMember('admin')
  const first = await createMember('member')
  const second = await createMember('officer')
  const adminPage = await signedIn(browser, admin.email, 1280)
  const adminToken = await accessToken(admin.email)
  let firstPage: Awaited<ReturnType<typeof signedIn>> | undefined
  let secondPage: Awaited<ReturnType<typeof signedIn>> | undefined
  try {
    await adminPage
      .getByRole('combobox', { name: 'Лимит очередей на участника' })
      .click()
    await adminPage.getByRole('option', { name: '1', exact: true }).click()
    await adminPage.getByRole('button', { name: 'Сохранить лимит' }).click()

    firstPage = await signedIn(browser, first.email, 375)
    await firstPage.getByRole('button', { name: /^призывы/ }).click()
    await firstPage
      .getByRole('button', { name: 'Встать в очередь «призывы»' })
      .click()
    await firstPage.getByRole('button', { name: /^пет/ }).click()
    await expect(
      firstPage.getByRole('button', { name: 'Встать в очередь «пет»' }),
    ).toHaveCount(0)
    await expect(firstPage.locator('[data-queue-reserved]')).toHaveCount(0)

    await adminPage
      .getByRole('button', {
        name: 'Добавить участника в очередь «пет»',
      })
      .click()
    await adminPage.getByLabel('Поиск участника').fill(first.nickname)
    await adminPage
      .getByRole('button', { name: `Добавить ${first.nickname}` })
      .click()
    await expect(adminPage.getByRole('alert')).toContainText(
      'Участник уже в очереди или достигнут лимит',
    )
    await adminPage.getByRole('button', { name: 'Отмена' }).click()
    const refusedRows = await sql(
      (db) => db<{ count: number }[]>`
        select count(*)::int as count from app.kh_queue_entries
        where queue_key = 'pet' and user_id = ${first.id}
      `,
    )
    expect(refusedRows[0]?.count).toBe(0)

    secondPage = await signedIn(browser, second.email, 1280)
    await expect(
      secondPage.getByRole('button', { name: 'Встать в очередь «пет»' }),
    ).toBeVisible()
    expect(await hasHorizontalScroll(firstPage)).toBe(false)
  } finally {
    expect(
      (await callApi('kh/set-limit', adminToken, { maxActiveQueues: 14 }))
        .status,
    ).toBe(200)
    await adminPage.close()
    await firstPage?.close()
    await secondPage?.close()
  }
})

test('роль чтеца не открывает КХ и показывается во всю ширину на компьютере', async ({
  browser,
}) => {
  const reader = await createMember('reader')
  const page = await signedIn(browser, reader.email, 1280)
  await expect(page.getByRole('heading', { name: 'Нет доступа' })).toBeVisible()
  expect(await hasHorizontalScroll(page)).toBe(false)
  await page.close()
})

test('кандидат не открывает КХ, а потерявший доступ участник удаляется из очереди', async ({
  browser,
}) => {
  const member = await createMember('member')
  const master = await createMember('master')
  const applicant = await createMember('applicant')
  const memberPage = await signedIn(browser, member.email, 375)
  await memberPage.getByRole('button', { name: /^призывы/ }).click()
  await memberPage
    .getByRole('button', { name: 'Встать в очередь «призывы»' })
    .click()
  await expect(
    memberPage
      .getByRole('list', { name: 'Очередь КХ: призывы' })
      .getByText(member.nickname, { exact: true }),
  ).toBeVisible()

  const masterToken = await accessToken(master.email)
  expect(
    (
      await callApi('accounts/set-role', masterToken, {
        userId: member.id,
        role: 'reader',
      })
    ).status,
  ).toBe(200)
  const rows = await sql(
    (db) => db<{ count: number }[]>`
      select count(*)::int as count from app.kh_queue_entries
      where user_id = ${member.id}
    `,
  )
  expect(rows[0]?.count).toBe(0)

  await memberPage.reload()
  await expect(
    memberPage.getByRole('heading', { name: 'Нет доступа' }),
  ).toBeVisible()
  const applicantPage = await signedIn(browser, applicant.email, 1280)
  await expect(
    applicantPage.getByRole('heading', { name: 'Нет доступа' }),
  ).toBeVisible()
  expect(await hasHorizontalScroll(applicantPage)).toBe(false)
  await memberPage.close()
  await applicantPage.close()
})
