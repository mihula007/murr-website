import { describe, expect, it } from 'vitest'
import {
  KH_QUEUE_IDS,
  KH_QUEUE_LABELS,
  khEligibleMembersRequestSchema,
  khEligibleMembersResponseSchema,
  khHistoryColumnsRequestSchema,
  khHistoryColumnsResponseSchema,
  khQueueAddSchema,
  khQueueEntryActionSchema,
  khQueueKeySchema,
  khQueuesRequestSchema,
  khQueuesResponseSchema,
  khSetMarkSchema,
} from '../supabase/functions/_shared/contracts/kh.ts'

describe('KH queue contracts', () => {
  it('exposes the queues in the approved display order', () => {
    expect(KH_QUEUE_IDS).toEqual([
      'summons',
      'kh_hands',
      'scale_buyout',
      'highest_buyout',
      'highest',
      'meteorites',
      'uf_passes',
      'essence',
      'scale',
      'dobi_stones',
      's_cards',
      'kh_passes',
      'disc',
      'pet',
      'fu_si',
    ])
    expect(KH_QUEUE_IDS.map((id) => KH_QUEUE_LABELS[id])).toEqual([
      'призывы',
      'руки кх:',
      'чешуя выкуп:',
      'высший выкуп',
      'высший',
      'метеориты',
      'проходки уф',
      'сущность',
      'чешуя',
      'камни доблы',
      'карты s',
      'проходки кх',
      'диск',
      'пет',
      'Фу Си',
    ])
  })

  it('rejects queue keys outside the fixed set', () => {
    expect(khQueueKeySchema.safeParse('pet').success).toBe(true)
    expect(khQueueKeySchema.safeParse('unknown').success).toBe(false)
  })

  it('accepts only positive PostgreSQL entry IDs for queue actions', () => {
    expect(
      khQueueEntryActionSchema.safeParse({
        queueKey: 'summons',
        entryId: '9223372036854775807',
      }).success,
    ).toBe(true)
    expect(
      khQueueEntryActionSchema.safeParse({
        queueKey: 'summons',
        entryId: '9223372036854775808',
      }).success,
    ).toBe(false)
  })

  it('accepts one independent cursor per queue and rejects unknown cursor keys', () => {
    expect(
      khQueuesRequestSchema.safeParse({
        cursors: { summons: 'eyJpZCI6IjIifQ', pet: 'eyJpZCI6IjMifQ' },
      }).success,
    ).toBe(true)
    expect(
      khQueuesRequestSchema.safeParse({ cursors: { summons: null } }).success,
    ).toBe(false)
    expect(
      khQueuesRequestSchema.safeParse({
        cursors: { unknown: 'eyJpZCI6IjIifQ' },
      }).success,
    ).toBe(false)
  })

  it('accepts fourteen independently paged queues with string IDs', () => {
    const emptyPage = { items: [], nextCursor: null }
    const queues = Object.fromEntries(KH_QUEUE_IDS.map((id) => [id, emptyPage]))
    const result = khQueuesResponseSchema.safeParse({ queues })
    expect(result.success).toBe(true)
    expect(
      khQueuesResponseSchema.safeParse({
        queues: {
          ...queues,
          summons: {
            items: [
              {
                id: '9007199254740993',
                userId: '00000000-0000-4000-8000-000000000001',
                gameNickname: 'СуперНик9',
                autoRejoin: false,
              },
            ],
            nextCursor: null,
          },
        },
      }).success,
    ).toBe(true)
    expect(
      khQueuesResponseSchema.safeParse({
        queues: { ...queues, summons: { items: [], nextCursor: '' } },
      }).success,
    ).toBe(false)
  })

  it('accepts eligible queue roles and rejects roles outside the clan roster', () => {
    const request = khEligibleMembersRequestSchema.safeParse({
      search: 'Ник',
      cursor: 'eyJpZCI6IjIifQ',
    })
    expect(request.success).toBe(true)
    expect(
      khEligibleMembersResponseSchema.safeParse({
        items: [
          {
            userId: '00000000-0000-4000-8000-000000000001',
            gameNickname: 'Ник',
            role: 'member',
          },
          {
            userId: '00000000-0000-4000-8000-000000000002',
            gameNickname: 'Офицер',
            role: 'officer',
          },
          {
            userId: '00000000-0000-4000-8000-000000000003',
            gameNickname: 'Админ',
            role: 'admin',
          },
        ],
        nextCursor: null,
      }).success,
    ).toBe(true)
    expect(
      khEligibleMembersResponseSchema.safeParse({
        items: [
          {
            userId: '00000000-0000-4000-8000-000000000004',
            gameNickname: 'Кандидат',
            role: 'candidate',
          },
        ],
        nextCursor: null,
      }).success,
    ).toBe(false)
  })

  it('validates manual addition and both mark target kinds', () => {
    expect(
      khQueueAddSchema.safeParse({
        queueKey: 'summons',
        userId: '00000000-0000-4000-8000-000000000001',
      }).success,
    ).toBe(true)
    expect(
      khQueueAddSchema.safeParse({
        queueKey: 'summons',
        userId: 'not-a-uuid',
      }).success,
    ).toBe(false)

    expect(
      khSetMarkSchema.safeParse({
        target: {
          kind: 'profile',
          userId: '00000000-0000-4000-8000-000000000001',
        },
        marked: true,
      }).success,
    ).toBe(true)
    expect(
      khSetMarkSchema.safeParse({
        target: { kind: 'entry', entryId: '42' },
        marked: false,
      }).success,
    ).toBe(true)
    expect(
      khSetMarkSchema.safeParse({
        target: { kind: 'entry', entryId: '0' },
        marked: true,
      }).success,
    ).toBe(false)
    expect(
      khSetMarkSchema.safeParse({
        target: {
          kind: 'profile',
          userId: '00000000-0000-4000-8000-000000000001',
        },
        marked: true,
        title: '  ',
        scope: 'queue',
      }).success,
    ).toBe(false)
    expect(
      khSetMarkSchema.safeParse({
        target: {
          kind: 'profile',
          userId: '00000000-0000-4000-8000-000000000001',
        },
        marked: true,
        title: 'Локальная',
        scope: 'queue',
        queueKey: 'summons',
      }).success,
    ).toBe(true)
  })

  it('accepts independent date-range cursors for all history columns', () => {
    expect(
      khHistoryColumnsRequestSchema.safeParse({
        dateFrom: '2026-12-01',
        dateTo: '2026-12-14',
        cursors: { summons: 'eyJpZCI6IjIifQ', pet: 'eyJpZCI6IjMifQ' },
      }).success,
    ).toBe(true)
    expect(
      khHistoryColumnsRequestSchema.safeParse({
        cursors: { unknown: 'eyJpZCI6IjIifQ' },
      }).success,
    ).toBe(false)
    expect(
      khHistoryColumnsRequestSchema.safeParse({
        dateFrom: '2026-12-15',
        dateTo: '2026-12-14',
      }).success,
    ).toBe(false)

    const emptyPage = { items: [], nextCursor: null }
    const queues = Object.fromEntries(KH_QUEUE_IDS.map((id) => [id, emptyPage]))
    expect(khHistoryColumnsResponseSchema.safeParse({ queues }).success).toBe(
      true,
    )
  })
})
