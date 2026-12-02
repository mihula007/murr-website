import { randomUUID } from 'node:crypto'
import { expect, test, type Browser } from '@playwright/test'
import { skipSplash } from './helpers'
import {
  accessToken,
  callApi,
  createMember,
  expectSignedIn,
  signInUi,
} from './supabase'

async function signedBoardPage(
  browser: Browser,
  email: string,
  sessionId: string,
  inviteToken?: string,
) {
  const context = await browser.newContext({ ...test.info().project.use })
  const page = await context.newPage()
  await skipSplash(page)
  await signInUi(page, email)
  await expectSignedIn(page)
  const invite = inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : ''
  await page.goto(`/#/clan/board/${sessionId}${invite}`)
  await expect(page.getByRole('heading', { name: 'Обсуждение' })).toBeVisible()
  return { context, page }
}

test('приватная доска принимает только приглашённых и синхронизирует готовое действие', async () => {
  const [ownerUser, memberUser, otherMemberUser, candidateUser] =
    await Promise.all([
      createMember('admin'),
      createMember('member'),
      createMember('member'),
      createMember('applicant'),
    ])
  const [owner, member, otherMember, candidate] = await Promise.all([
    accessToken(ownerUser.email),
    accessToken(memberUser.email),
    accessToken(otherMemberUser.email),
    accessToken(candidateUser.email),
  ])
  const created = await callApi('board/create', owner, {
    title: 'E2E тактика',
    allowMemberDrawing: true,
  })
  expect(created.status).toBe(200)
  const session = created.body.session as { id: string }
  const token = created.body.inviteToken as string
  try {
    expect((await callApi('board/sessions', otherMember)).status).toBe(403)
    expect(
      (await callApi('board/state', otherMember, { sessionId: session.id }))
        .status,
    ).toBe(404)
    expect(
      (
        await callApi('board/join', candidate, {
          sessionId: session.id,
          inviteToken: token,
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await callApi('board/join', member, {
          sessionId: session.id,
          inviteToken: token,
        })
      ).status,
    ).toBe(200)

    const operationId = randomUUID()
    const operation = await callApi('board/operation', member, {
      sessionId: session.id,
      operationId,
      action: {
        type: 'arrow',
        from: { x: 80, y: 120 },
        to: { x: 500, y: 420 },
        color: '#e84b3c',
        width: 5,
      },
    })
    expect(operation.status).toBe(200)
    expect(
      (
        await callApi('board/operation', member, {
          sessionId: session.id,
          operationId,
          action: {
            type: 'arrow',
            from: { x: 80, y: 120 },
            to: { x: 500, y: 420 },
            color: '#e84b3c',
            width: 5,
          },
        })
      ).body,
    ).toMatchObject({ operationId })
    const refreshed = await callApi('board/invite-refresh', owner, {
      sessionId: session.id,
    })
    expect(
      (
        await callApi('board/join', otherMember, {
          sessionId: session.id,
          inviteToken: token,
        })
      ).status,
    ).toBe(404)
    expect(
      (await callApi('board/state', member, { sessionId: session.id })).status,
    ).toBe(200)
    const currentToken = refreshed.body.inviteToken as string
    await callApi('board/invite-revoke', owner, { sessionId: session.id })
    expect(
      (
        await callApi('board/join', otherMember, {
          sessionId: session.id,
          inviteToken: currentToken,
        })
      ).status,
    ).toBe(404)
    const ownerState = await callApi('board/state', owner, {
      sessionId: session.id,
    })
    expect(ownerState.body.state).toMatchObject({
      elements: [{ id: operationId, action: { type: 'arrow' } }],
    })
  } finally {
    await callApi('board/finish', owner, { sessionId: session.id })
  }
})

test('новая доска закрывает участникам инструменты до разрешения владельца', async () => {
  const [ownerUser, memberUser] = await Promise.all([
    createMember('admin'),
    createMember('member'),
  ])
  const [owner, member] = await Promise.all([
    accessToken(ownerUser.email),
    accessToken(memberUser.email),
  ])
  const created = await callApi('board/create', owner, {
    title: 'E2E просмотр',
  })
  expect(created.status).toBe(200)
  const session = created.body.session as { id: string }
  const token = created.body.inviteToken as string
  const action = () => ({
    sessionId: session.id,
    operationId: randomUUID(),
    action: {
      type: 'line',
      from: { x: 10, y: 10 },
      to: { x: 100, y: 100 },
      color: '#e84b3c',
      width: 4,
    },
  })
  try {
    await callApi('board/join', member, {
      sessionId: session.id,
      inviteToken: token,
    })
    expect(
      (await callApi('board/state', member, { sessionId: session.id })).body,
    ).toMatchObject({ allowMemberDrawing: false })
    expect((await callApi('board/operation', member, action())).status).toBe(
      403,
    )
    expect(
      (
        await callApi('board/drawing-permission', member, {
          sessionId: session.id,
          allowMemberDrawing: true,
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await callApi('board/drawing-permission', owner, {
          sessionId: session.id,
          allowMemberDrawing: true,
        })
      ).status,
    ).toBe(200)
    expect((await callApi('board/operation', member, action())).status).toBe(
      200,
    )
    await callApi('board/drawing-permission', owner, {
      sessionId: session.id,
      allowMemberDrawing: false,
    })
    expect((await callApi('board/operation', member, action())).status).toBe(
      403,
    )
  } finally {
    await callApi('board/finish', owner, { sessionId: session.id })
  }
})

test('чат открыт для участников только для просмотра, зрители видны, а камера общая', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const [ownerUser, memberUser] = await Promise.all([
    createMember('admin'),
    createMember('member'),
  ])
  const ownerEmail = ownerUser.email
  const memberEmail = memberUser.email
  const ownerToken = await accessToken(ownerEmail)
  const memberToken = await accessToken(memberEmail)
  const created = await callApi('board/create', ownerToken, {
    title: 'E2E чат и общая камера',
  })
  expect(created.status).toBe(200)
  const sessionId = (created.body.session as { id: string }).id
  const inviteToken = created.body.inviteToken as string
  const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = []
  try {
    const owner = await signedBoardPage(browser, ownerEmail, sessionId)
    contexts.push(owner.context)
    const member = await signedBoardPage(
      browser,
      memberEmail,
      sessionId,
      inviteToken,
    )
    contexts.push(member.context)
    await expect(
      member.page.getByRole('button', { name: 'Управление' }),
    ).toHaveCount(0)
    await expect(
      member.page.getByText('Автор разрешил только просмотр доски.'),
    ).toBeVisible()
    await owner.page
      .getByLabel('Сообщение в чат')
      .fill('Собираемся у южного прохода')
    await owner.page.getByRole('button', { name: 'Отправить' }).click()
    await expect(
      member.page.getByText('Собираемся у южного прохода'),
    ).toBeVisible()
    await owner.page.getByRole('button', { name: 'Зрители (2)' }).click()
    await expect(
      owner.page.getByRole('dialog', { name: 'Зрители доски' }),
    ).toBeVisible()
    await owner.page.keyboard.press('Escape')

    await owner.page.getByRole('button', { name: '+', exact: true }).click()
    await expect
      .poll(async () => {
        const state = await callApi('board/state', memberToken, { sessionId })
        return (state.body.camera as { zoom: number }).zoom
      })
      .toBeGreaterThan(1)
  } finally {
    await Promise.allSettled(contexts.map((context) => context.close()))
    await callApi('board/finish', ownerToken, { sessionId })
  }
})
