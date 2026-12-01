import { beforeEach, describe, expect, it, vi } from 'vitest'
import { boardApi } from '../src/features/board/board-api.ts'
import {
  cursorIntervalMs,
  messageBytes,
  previewIntervalMs,
} from '../src/features/board/realtime-activity.ts'
import {
  buildInviteUrl,
  inviteFromHash,
  removeInviteFromHash,
  safeBoardReturn,
} from '../src/features/board/invite-link.ts'

const { callApi } = vi.hoisted(() => ({
  callApi: vi.fn<(route: string, body?: object) => Promise<unknown>>(),
}))
vi.mock('@/lib/supabase/api', () => ({ callApi }))

describe('board invite links', () => {
  it('creates a hash-history invitation URL without putting the secret in origin query', () => {
    const url = new URL(
      buildInviteUrl('11111111-1111-4111-8111-111111111111', 'secret-value'),
    )
    expect(url.hash).toContain(
      '/clan/board/11111111-1111-4111-8111-111111111111',
    )
    expect(url.hash).toContain('invite=secret-value')
    expect(url.search).toBe('')
  })

  it('reads an invite from hash routing and strips it after successful join', () => {
    const withInvite = 'https://murr.test/#/clan/board/id?invite=secret-value'
    expect(inviteFromHash(withInvite)).toBe('secret-value')
    expect(removeInviteFromHash(withInvite)).toBe(
      'https://murr.test/#/clan/board/id',
    )
  })

  it('keeps auth return destinations local to an invited board', () => {
    expect(
      safeBoardReturn(
        '/clan/board/11111111-1111-4111-8111-111111111111?invite=secret-value-0000000000000000000000000000',
      ),
    ).toBe(
      '/clan/board/11111111-1111-4111-8111-111111111111?invite=secret-value-0000000000000000000000000000',
    )
    expect(safeBoardReturn('https://evil.example/steal')).toBeNull()
    expect(safeBoardReturn('//evil.example/steal')).toBeNull()
  })
})

describe('board API wrapper', () => {
  beforeEach(() => callApi.mockReset())

  it('uses the existing api for listing, joining, leaving, and invite control', async () => {
    callApi.mockResolvedValue({ items: [] })
    await boardApi.sessions()
    await boardApi.join('session-id', 'a-valid-invite-token')
    await boardApi.leave('session-id')
    await boardApi.inviteRefresh('session-id')
    await boardApi.inviteRevoke('session-id')
    expect(callApi.mock.calls).toEqual([
      ['board/sessions'],
      [
        'board/join',
        { sessionId: 'session-id', inviteToken: 'a-valid-invite-token' },
      ],
      ['board/leave', { sessionId: 'session-id' }],
      ['board/invite-refresh', { sessionId: 'session-id' }],
      ['board/invite-revoke', { sessionId: 'session-id' }],
    ])
  })
})

describe('board realtime budget', () => {
  it('adapts previews and cursors to fanout size and tracks payload bytes', () => {
    expect(previewIntervalMs(2, 1)).toBe(250)
    expect(previewIntervalMs(30, 1)).toBeGreaterThan(200)
    expect(previewIntervalMs(30, 30)).toBeGreaterThan(previewIntervalMs(30, 1))
    for (const participants of [2, 5, 10, 20, 30]) {
      const interval = previewIntervalMs(participants, participants)
      expect(
        (participants * participants * 1000) / interval,
      ).toBeLessThanOrEqual(8)
      expect(cursorIntervalMs(participants)).toBeGreaterThanOrEqual(1000)
    }
    expect((30 * 30 * 1000) / cursorIntervalMs(30)).toBeLessThanOrEqual(2)
    expect(messageBytes({ x: 1 })).toBeGreaterThan(0)
  })
})
