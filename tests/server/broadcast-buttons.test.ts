import { describe, expect, it } from 'vitest'
import {
  broadcastSiteUrl,
  copyTextFits,
  groupNicknames,
} from '../../supabase/functions/_shared/messenger/broadcast-buttons.ts'

describe('broadcast message button helpers (BRC-22, BRC-23)', () => {
  it('links a general broadcast to the site home', () => {
    expect(broadcastSiteUrl('https://murr.test/', null)).toBe(
      'https://murr.test/',
    )
  })

  it('links an event and its groups to the event page', () => {
    expect(
      broadcastSiteUrl('https://murr.test/', { kind: 'event', id: 'e1' }),
    ).toBe('https://murr.test/#/events/e1')
    expect(
      broadcastSiteUrl('https://murr.test/', {
        kind: 'group',
        eventId: 'e2',
        groupId: 'g1',
      }),
    ).toBe('https://murr.test/#/events/e2')
  })

  it('links a vote broadcast to its vote page', () => {
    expect(
      broadcastSiteUrl('https://murr.test/', { kind: 'vote', id: 'v1' }),
    ).toBe('https://murr.test/#/votes/v1')
  })

  it('joins group nicknames in order without blank entries', () => {
    expect(groupNicknames(['Луна', 'Кот', '', 'Мур'])).toBe('Луна, Кот, Мур')
  })

  it('respects the copy limits of Telegram and MAX', () => {
    expect(copyTextFits('x'.repeat(256), 256)).toBe(true)
    expect(copyTextFits('x'.repeat(257), 256)).toBe(false)
    expect(copyTextFits('x'.repeat(1024), 1024)).toBe(true)
    expect(copyTextFits('x'.repeat(1025), 1024)).toBe(false)
  })
})
