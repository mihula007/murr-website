import { fireEvent, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { callApi } from '@/lib/supabase/api'
import { AccessProvider, type AccessRole } from '@/app/access'
import { HallOfFamePage } from '@/features/arena/hall-of-fame-page'
import { renderWithRouter } from './support/render-with-router'

vi.mock('@/lib/supabase/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callApi: vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
}))
vi.mock('@/components/virtual-list', () => ({
  pagingOf: (query: {
    hasNextPage: boolean
    isFetchingNextPage: boolean
    isFetchNextPageError: boolean
    fetchNextPage: () => Promise<unknown>
  }) => ({
    hasMore: query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadError: query.isFetchNextPageError,
    onLoadMore: () => void query.fetchNextPage(),
  }),
  VirtualList: ({
    items,
    getKey,
    renderItem,
    paging,
  }: {
    items: Array<{ id: string }>
    getKey: (item: { id: string }) => string
    renderItem: (item: { id: string }) => ReactNode
    paging: { hasMore: boolean; onLoadMore: () => void }
  }) =>
    createElement(
      'div',
      null,
      createElement(
        'ul',
        { 'aria-label': 'Prizes' },
        ...items.map((item) =>
          createElement('li', { key: getKey(item) }, renderItem(item)),
        ),
      ),
      paging.hasMore
        ? createElement(
            'button',
            { onClick: paging.onLoadMore },
            'Показать ещё',
          )
        : null,
    ),
}))

const api = vi.mocked(callApi)

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn<() => void>(),
  })
})

function renderHall(role: AccessRole = 'admin') {
  return renderWithRouter(
    <QueryClientProvider client={new QueryClient()}>
      <AccessProvider role={role} officerPermissions={[]}>
        <HallOfFamePage />
      </AccessProvider>
    </QueryClientProvider>,
    { path: '/arena/hall', extraPaths: ['/arena/3x3', '/arena/6x6'] },
  )
}

beforeEach(() => {
  api.mockReset()
  api.mockResolvedValue({ items: [], nextCursor: null })
})

describe('Murr Arena Hall of Fame', () => {
  it.each(['member', 'officer', 'master'] as const)(
    'loads results for %s without organizer access',
    async (role) => {
      await renderHall(role)

      expect(
        await screen.findByRole('heading', { name: 'Зал славы' }),
      ).toBeVisible()
      expect(api).toHaveBeenCalledWith(
        'pvp/hall-of-fame',
        expect.objectContaining({ format: 'all' }),
      )
    },
  )

  it('loads combined results by default and continues using the same filter', async () => {
    api.mockImplementation(async (_route, body) => {
      const cursor = (body as { cursor: string | null }).cursor
      return cursor
        ? { items: [], nextCursor: null }
        : {
            items: [
              {
                id: 'result-1',
                place: 1,
                team_name: 'Лунный дозор',
                tournament_title: 'Кубок клана',
                format: '3x3',
              },
            ],
            nextCursor: 'next-page',
          }
    })

    await renderHall()

    expect(await screen.findByText(/Лунный дозор/)).toBeVisible()
    expect(api).toHaveBeenCalledWith(
      'pvp/hall-of-fame',
      expect.objectContaining({ format: 'all', cursor: null }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }))
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/hall-of-fame',
        expect.objectContaining({ format: 'all', cursor: 'next-page' }),
      ),
    )
  })

  it.each([
    ['3×3', '3x3'],
    ['6×6', '6x6'],
  ])('filters by %s', async (label, format) => {
    await renderHall()

    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Формат результатов' }),
    )
    fireEvent.click(await screen.findByRole('option', { name: label }))

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/hall-of-fame',
        expect.objectContaining({ format, cursor: null }),
      ),
    )
  })
})
