import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { accessToken, callApi } from './supabase'

test('приватная доска принимает только приглашённых и синхронизирует готовое действие', async () => {
  const owner = await accessToken('seed-officer-1@example.test')
  const member = await accessToken('seed-member-1@example.test')
  const otherMember = await accessToken('seed-member-2@example.test')
  const candidate = await accessToken('seed-applicant-1@example.test')
  const created = await callApi('board/create', owner, { title: 'E2E тактика' })
  expect(created.status).toBe(200)
  const session = created.body.session as { id: string }
  const token = created.body.inviteToken as string
  try {
    expect((await callApi('board/sessions', otherMember)).body.items).toEqual(
      [],
    )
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
