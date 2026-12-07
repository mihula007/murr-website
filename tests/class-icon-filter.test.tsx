import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RosterMember } from '@contracts/roster'
import { renderApp } from './support/render-app'

const callApi = vi.hoisted(() =>
  vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
)
vi.mock('@/lib/supabase/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callApi,
}))

const members: RosterMember[] = [
  {
    id: 'm1',
    gameNickname: 'Альфа',
    classId: 1,
    className: 'Оборотень',
    avatarUrl: null,
    role: 'member',
    pa: 1,
    pz: 1,
    bu: 1,
    hp: 1,
    bd: 1,
  },
]

const classNames = new Map([
  [1, ['tiger', 'Оборотень']],
  [7, ['mage', 'Маг']],
  [8, ['warrior', 'Воин']],
])
const classes = Array.from({ length: 18 }, (_, index) => {
  const id = index + 1
  const [slug, name] = classNames.get(id) ?? [`class-${id}`, `Класс ${id}`]
  return { id, slug, name }
})

beforeEach(() => {
  callApi.mockReset()
  callApi.mockImplementation((route) => {
    if (route === 'catalog/classes') {
      return Promise.resolve({ classes })
    }
    if (route === 'roster/list') {
      return Promise.resolve({ items: members, truncated: false })
    }
    if (route === 'roster/count') {
      return Promise.resolve({ count: members.length })
    }
    if (route === 'roster/stats') {
      return Promise.resolve({ total: members.length, classes: [] })
    }
    if (route === 'notifications/summary') {
      return Promise.resolve({ unreadCount: 0, sections: {} })
    }
    if (route === 'events/list') {
      return Promise.resolve({
        items: [],
        nextCursor: null,
        activeCount: 0,
        pastCount: 0,
        truncated: false,
      })
    }
    if (route === 'activity/month-top') {
      return Promise.resolve({ month: '2026-11', eventCount: 0, items: [] })
    }
    return new Promise(() => {})
  })
})

describe('фильтр классов значками', () => {
  it('shows all 18 classes in a responsive grid without inner scrolling', async () => {
    await renderApp({ role: 'member', path: '/' })

    const filter = await screen.findByRole('group', {
      name: 'Фильтр по классам',
    })
    const buttons = within(filter).getAllByRole('button')
    expect(buttons).toHaveLength(18)
    expect(
      within(filter).getByRole('button', { name: 'Фильтр по классу Класс 18' }),
    ).toHaveAttribute('aria-pressed', 'false')
    expect(filter).toHaveClass(
      'grid-cols-6',
      'min-[900px]:grid-cols-9',
      'min-[1200px]:grid-cols-[repeat(18,minmax(0,1fr))]',
    )
    expect(filter).not.toHaveClass(/overflow-y-auto|overflow-auto/)
  })
})
