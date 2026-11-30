import { describe, expect, it } from 'vitest'
import { decodeApplicationServerKey } from './api'
import { togglePushPreference } from './use-push'

describe('push preferences', () => {
  it('changes one category and preserves the other category choices', () => {
    expect(
      togglePushPreference(
        {
          news: false,
          events: true,
          votes: false,
          personal: true,
        },
        'news',
      ),
    ).toEqual({
      news: true,
      events: true,
      votes: false,
      personal: true,
    })
  })

  it('decodes a base64url application server key to its original bytes', () => {
    expect([...new Uint8Array(decodeApplicationServerKey('AQIDBA'))]).toEqual([
      1, 2, 3, 4,
    ])
  })
})
