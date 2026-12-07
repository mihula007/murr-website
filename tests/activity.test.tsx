import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ActivityHistoryResponse,
  ActivitySummaryResponse,
  RatingResponse,
} from '@contracts/activity'
import { AppError } from '@/lib/errors'
import type { Sheet } from '@/lib/xlsx'
import { RatingPage } from '@/features/activity/rating-page'
import { renderApp } from './support/render-app'

const callApi = vi.hoisted(() =>
  vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
)
const toast = vi.hoisted(() => vi.fn<(message: string) => void>())
const downloadXlsx = vi.hoisted(() =>
  vi.fn<(fileName: string, sheets: Sheet[]) => void>(),
)
const sessionUserId = vi.hoisted(() => ({ current: null as string | null }))

vi.mock('@/components/ui/toaster', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toast,
}))
vi.mock('@/lib/supabase/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callApi,
}))
vi.mock('@/lib/xlsx', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  downloadXlsx,
}))
vi.mock('@/features/auth/session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSession: () =>
    sessionUserId.current
      ? {
          status: 'signedIn',
          session: { user: { id: sessionUserId.current } },
        }
      : { status: 'unavailable', session: null },
}))

function respond(routes: Record<string, (body: unknown) => unknown>) {
  callApi.mockImplementation((route, body) => {
    const handler =
      routes[route] ?? (route === 'catalog/classes' ? () => CLASSES : undefined)
    if (!handler) {
      return Promise.reject(new AppError('not_found'))
    }
    return Promise.resolve(handler(body))
  })
}

/** Изолирует страницу рейтинга от сломанного общего RootLayout в renderApp. */
function renderRatingPage() {
  const history = createMemoryHistory({ initialEntries: ['/rating'] })
  const rootRoute = createRootRoute({ component: RatingPage })
  const router = createRouter({ routeTree: rootRoute, history })
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false } },
        })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

const classNames = new Map<number, [string, string]>([
  [7, ['mage', 'Маг']],
  [8, ['warrior', 'Воин']],
])
const CLASSES = {
  classes: Array.from({ length: 18 }, (_, index) => {
    const id = index + 1
    const [slug, name] = classNames.get(id) ?? [`class-${id}`, `Класс ${id}`]
    return { id, slug, name }
  }),
}

const rating: RatingResponse = {
  eventCount: 3,
  truncated: false,
  canCorrect: false,
  items: [
    {
      userId: 'u1',
      gameNickname: 'Борис',
      classId: 8,
      className: 'Воин',
      visited: 3,
      missed: 0,
      unmarked: 0,
      percent: 100,
      leaderCount: 2,
      daysInGuild: 40,
    },
    {
      userId: 'u2',
      gameNickname: 'Анна',
      classId: 7,
      className: 'Маг',
      visited: 1,
      missed: 1,
      unmarked: 1,
      percent: 33,
      leaderCount: 0,
      daysInGuild: null,
    },
    {
      userId: 'u3',
      gameNickname: 'Вера',
      classId: 7,
      className: 'Маг',
      visited: 0,
      missed: 0,
      unmarked: 0,
      percent: null,
      leaderCount: 0,
      daysInGuild: 1,
    },
  ],
}

const summary: ActivitySummaryResponse = {
  eventCount: 2,
  truncated: false,
  canCorrect: false,
  items: [
    {
      userId: 'u1',
      gameNickname: 'Борис',
      classId: 8,
      className: 'Воин',
      isReader: false,
      visited: 2,
      missed: 0,
      unmarked: 0,
      percent: 100,
    },
    {
      userId: 'u2',
      gameNickname: 'Анна',
      classId: 7,
      className: 'Маг',
      isReader: true,
      visited: 0,
      missed: 1,
      unmarked: 1,
      percent: 0,
    },
  ],
}

function historyRow(eventTitle: string, gameNickname: string) {
  return {
    eventId: `e-${eventTitle}`,
    eventTitle,
    startsAt: '2026-11-14T17:00:00.000Z',
    dateMsk: '2026-11-14',
    userId: `u-${gameNickname}`,
    gameNickname,
    classId: 7,
    className: 'Маг',
    groupName: 'Пати 1',
    isLeader: false,
    status: 'visited' as const,
    isReader: false,
  }
}

/** Ники по строкам таблицы (ячейка «Участник», жирный текст). */
const rowNames = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map(
      (row) =>
        within(row).getAllByRole('cell')[1]!.querySelector('strong')
          ?.textContent,
    )

beforeEach(() => {
  callApi.mockReset()
  toast.mockReset()
  downloadXlsx.mockReset()
  sessionUserId.current = null
})

describe('attendance rating (ACT-14, ACT-15)', () => {
  it('shows an internally scrollable desktop rating with all rows available', async () => {
    const manyRows: RatingResponse = {
      ...rating,
      items: Array.from({ length: 20 }, (_, index) => ({
        ...rating.items[index % rating.items.length]!,
        userId: `u${index + 1}`,
        gameNickname: `Участник ${index + 1}`,
      })),
    }
    respond({ 'activity/rating': () => manyRows })
    await renderApp({ role: 'member', path: '/rating' })

    const region = await screen.findByRole('region', {
      name: 'Список рейтинга посещения',
    })
    expect(region).toHaveClass('max-h-[calc(100svh-28rem)]', 'overflow-y-auto')
    expect(region).toHaveClass(
      'max-[900px]:max-h-none',
      'max-[900px]:overflow-visible',
    )
    expect(within(region).getAllByRole('row')).toHaveLength(21)
  })

  it('highlights the current user after sorting and search', async () => {
    sessionUserId.current = 'u2'
    respond({ 'activity/rating': () => rating })
    await renderApp({ role: 'member', path: '/rating' })
    const table = await screen.findByRole('table', {
      name: 'Рейтинг посещения',
    })
    const anna = within(table).getByText('Анна').closest('tr')!
    const boris = within(table).getByText('Борис').closest('tr')!
    expect(anna).toHaveClass(/bg-item-highlight!?/)
    expect(boris).not.toHaveClass(/bg-item-highlight!?/)

    fireEvent.click(within(table).getByRole('button', { name: /Участник/ }))
    expect(within(table).getByText('Анна').closest('tr')).toHaveClass(
      /bg-item-highlight!?/,
    )
    fireEvent.change(screen.getByLabelText('Поиск по участнику'), {
      target: { value: 'маг' },
    })
    expect(within(table).getByText('Анна').closest('tr')).toHaveClass(
      /bg-item-highlight!?/,
    )
    expect(within(table).getByText('Вера').closest('tr')).not.toHaveClass(
      /bg-item-highlight!?/,
    )
    sessionUserId.current = null
  })

  it('shows the rating to a member with dashes, sorting and search', async () => {
    respond({ 'activity/rating': () => rating })
    await renderApp({ role: 'member', path: '/rating' })
    const table = await screen.findByRole('table', {
      name: 'Рейтинг посещения',
    })
    expect(rowNames(table)).toEqual(['Борис', 'Анна', 'Вера'])
    const vera = within(table).getAllByRole('row')[3]!
    expect(vera).toHaveTextContent('—')

    fireEvent.click(within(table).getByRole('button', { name: /Участник/ }))
    expect(rowNames(table)).toEqual(['Анна', 'Борис', 'Вера'])
    expect(
      within(table).getByRole('columnheader', { name: /Участник/ }),
    ).toHaveAttribute('aria-sort', 'ascending')

    fireEvent.change(screen.getByLabelText('Поиск по участнику'), {
      target: { value: 'маг' },
    })
    expect(rowNames(table)).toEqual(['Анна', 'Вера'])
  })

  it('starts sorting the desktop rating by attendance percentage descending', async () => {
    const unsorted: RatingResponse = {
      ...rating,
      items: [rating.items[1]!, rating.items[0]!, rating.items[2]!],
    }
    respond({ 'activity/rating': () => unsorted })
    renderRatingPage()

    const table = await screen.findByRole('table', {
      name: 'Рейтинг посещения',
    })
    expect(rowNames(table)).toEqual(['Борис', 'Анна', 'Вера'])
    expect(
      within(table).getByRole('columnheader', { name: /Посещения/ }),
    ).toHaveAttribute('aria-sort', 'descending')

    fireEvent.click(within(table).getByRole('button', { name: /Посещения/ }))
    expect(rowNames(table)).toEqual(['Вера', 'Анна', 'Борис'])
    expect(
      within(table).getByRole('columnheader', { name: /Посещения/ }),
    ).toHaveAttribute('aria-sort', 'ascending')
  })

  it('keeps unknown mobile values after known values in either sort direction', async () => {
    const unsorted: RatingResponse = {
      ...rating,
      items: [rating.items[2]!, rating.items[1]!, rating.items[0]!],
    }
    respond({ 'activity/rating': () => unsorted })
    renderRatingPage()
    const table = await screen.findByRole('table', {
      name: 'Мобильный рейтинг посещения',
    })
    expect(rowNames(table)).toEqual(['Борис', 'Анна', 'Вера'])
    fireEvent.click(
      within(table).getByRole('button', { name: 'Сортировать по Посещения' }),
    )
    expect(rowNames(table)).toEqual(['Анна', 'Борис', 'Вера'])
    fireEvent.click(
      within(table).getByRole('button', {
        name: 'Сортировать по Дней в гильдии',
      }),
    )
    expect(rowNames(table)).toEqual(['Борис', 'Вера', 'Анна'])
  })

  it('changes the mobile sort direction from the search row', async () => {
    respond({ 'activity/rating': () => rating })
    renderRatingPage()
    const table = await screen.findByRole('table', {
      name: 'Мобильный рейтинг посещения',
    })
    const percentHeader = within(table).getByRole('columnheader', {
      name: /Посещения/,
    })
    expect(percentHeader).toHaveAttribute('aria-sort', 'descending')
    fireEvent.click(
      screen.getByRole('button', { name: 'Сменить направление сортировки' }),
    )
    expect(percentHeader).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getByText('По посещаемости ↑')).toBeVisible()
  })

  it('shows every mobile rating value and expands aligned participant details', async () => {
    const nickname = 'ОченьДлинныйНикИгрокаДляМобильнойТаблицы'
    const largeRow: RatingResponse = {
      ...rating,
      items: [
        {
          ...rating.items[0]!,
          userId: 'large',
          gameNickname: nickname,
          visited: 1234,
          missed: 2345,
          unmarked: 3456,
          leaderCount: 4567,
          daysInGuild: 5678,
          percent: 100,
        },
      ],
    }
    respond({ 'activity/rating': () => largeRow })
    renderRatingPage()

    const table = await screen.findByRole('table', {
      name: 'Мобильный рейтинг посещения',
    })
    const row = within(table).getAllByRole('row')[1]!
    const cells = within(row).getAllByRole('cell')
    expect(cells).toHaveLength(8)
    expect(cells.map((cell) => cell.textContent?.trim())).toEqual([
      '1',
      expect.stringContaining(nickname),
      '1234',
      '2345',
      '3456',
      '4567',
      '5678',
      '100%',
    ])

    const legend = screen.getByRole('region', {
      name: 'Обозначения показателей',
    })
    expect(legend).toHaveTextContent('Посетил')
    expect(legend).toHaveTextContent('Не посетил')
    expect(legend).toHaveTextContent('Пати-лидер')
    expect(screen.getByText('Игроков: 1 из 1')).toBeVisible()
    expect(screen.getByText('По посещаемости ↓')).toBeVisible()

    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    const details = within(table).getByRole('row', {
      name: `Подробности участника ${nickname}`,
    })
    expect(details).toHaveTextContent(nickname)
    expect(details).toHaveTextContent('Класс Воин')
    expect(details).toHaveTextContent('100%')
    expect(within(details).getByRole('progressbar')).toHaveAttribute(
      'value',
      '100',
    )
    expect(details).toHaveTextContent(/Пати-лидерство:\s*4567/)
    expect(details).toHaveTextContent(/Дней в гильдии:\s*5678/)

    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(
      within(table).queryByRole('row', {
        name: `Подробности участника ${nickname}`,
      }),
    ).not.toBeInTheDocument()
  })

  it('counts filtered members and resets class selection alongside search', async () => {
    respond({ 'activity/rating': () => rating })
    renderRatingPage()
    const filter = await screen.findByRole('group', {
      name: 'Фильтр по классам',
    })

    expect(screen.getByText('Игроков: 3 из 3')).toBeVisible()
    fireEvent.click(
      within(filter).getByRole('button', { name: 'Фильтр по классу Маг' }),
    )
    expect(screen.getByText('Игроков: 2 из 3')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Поиск по участнику'), {
      target: { value: 'Анна' },
    })
    expect(screen.getByText('Игроков: 1 из 3')).toBeVisible()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Сбросить фильтр классов',
      }),
    )
    expect(screen.getByText('Игроков: 1 из 3')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Поиск по участнику'), {
      target: { value: '' },
    })
    expect(screen.getByText('Игроков: 3 из 3')).toBeVisible()
  })

  it('filters by multiple classes together with search and restarts numbering', async () => {
    respond({ 'activity/rating': () => rating })
    await renderApp({ role: 'member', path: '/rating' })

    const filter = await screen.findByRole('group', {
      name: 'Фильтр по классам',
    })
    expect(within(filter).getAllByRole('button')).toHaveLength(18)
    fireEvent.click(
      within(filter).getByRole('button', { name: 'Фильтр по классу Маг' }),
    )
    fireEvent.click(
      within(filter).getByRole('button', { name: 'Фильтр по классу Воин' }),
    )

    const table = await screen.findByRole('table', {
      name: 'Рейтинг посещения',
    })
    expect(rowNames(table)).toEqual(['Борис', 'Анна', 'Вера'])
    fireEvent.change(screen.getByLabelText('Поиск по участнику'), {
      target: { value: 'Анна' },
    })
    expect(rowNames(table)).toEqual(['Анна'])

    fireEvent.change(screen.getByLabelText('Поиск по участнику'), {
      target: { value: '' },
    })
    fireEvent.click(
      within(filter).getByRole('button', { name: 'Фильтр по классу Маг' }),
    )
    expect(rowNames(table)).toEqual(['Борис'])
    expect(
      within(within(table).getAllByRole('row')[1]!).getAllByRole('cell')[0],
    ).toHaveTextContent('1')

    fireEvent.click(
      within(filter).getByRole('button', { name: 'Фильтр по классу Воин' }),
    )
    expect(rowNames(table)).toEqual(['Борис', 'Анна', 'Вера'])
  })

  it('lets an authorized actor enter rating totals while keeping percent automatic', async () => {
    respond({
      'activity/rating': () => ({ ...rating, canCorrect: true }),
      'activity/correct-rating': (body) => body,
    })
    await renderApp({ role: 'member', path: '/rating' })
    const actions = await screen.findAllByRole('button', {
      name: 'Корректировка',
    })
    fireEvent.click(actions[0]!)

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Процент пересчитается автоматически.')
    expect(screen.queryByLabelText('Посещения')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Пати-лидерство')).toHaveValue(2)

    fireEvent.change(screen.getByLabelText('Посетил'), {
      target: { value: '5' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('activity/correct-rating', {
        userId: 'u1',
        visited: 5,
        missed: 0,
        unmarked: 0,
        leaderCount: 2,
        daysInGuild: 40,
      }),
    )
  })

  it('keeps mobile details open after cancelling a rating correction', async () => {
    respond({ 'activity/rating': () => ({ ...rating, canCorrect: true }) })
    renderRatingPage()
    const table = await screen.findByRole('table', {
      name: 'Мобильный рейтинг посещения',
    })
    const row = within(table).getAllByRole('row')[1]!
    fireEvent.click(row)
    fireEvent.click(
      within(table).getByRole('button', { name: 'Корректировка' }),
    )
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(
      within(table).getByRole('row', { name: 'Подробности участника Борис' }),
    ).toBeInTheDocument()
  })

  it('keeps mobile details open after a failed rating correction', async () => {
    respond({
      'activity/rating': () => ({ ...rating, canCorrect: true }),
      'activity/correct-rating': () => {
        throw new AppError('state_conflict')
      },
    })
    renderRatingPage()
    const table = await screen.findByRole('table', {
      name: 'Мобильный рейтинг посещения',
    })
    const row = within(table).getAllByRole('row')[1]!
    fireEvent.click(row)
    fireEvent.click(
      within(table).getByRole('button', { name: 'Корректировка' }),
    )
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith(
        'activity/correct-rating',
        expect.objectContaining({ userId: 'u1' }),
      ),
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(
      within(table).getByRole('row', {
        name: 'Подробности участника Борис',
        hidden: true,
      }),
    ).toBeInTheDocument()
  })

  it('collapses mobile details after a successful rating correction', async () => {
    respond({
      'activity/rating': () => ({ ...rating, canCorrect: true }),
      'activity/correct-rating': (body) => body,
    })
    renderRatingPage()
    const table = await screen.findByRole('table', {
      name: 'Мобильный рейтинг посещения',
    })
    const row = within(table).getAllByRole('row')[1]!
    fireEvent.click(row)
    fireEvent.click(
      within(table).getByRole('button', { name: 'Корректировка' }),
    )
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    )
    expect(row).toHaveAttribute('aria-expanded', 'false')
  })

  it('is closed to readers and applicants', async () => {
    for (const role of ['reader', 'applicant'] as const) {
      const { unmount } = await renderApp({ role, path: '/rating' })
      expect(await screen.findByText('Нет доступа')).toBeVisible()
      unmount()
    }
    expect(callApi).not.toHaveBeenCalledWith(
      'activity/rating',
      expect.anything(),
    )
  })
})

describe('activity tracking (ACT-04–11, Q-25)', () => {
  it('is available only to officers and admins', async () => {
    const { unmount } = await renderApp({ role: 'member', path: '/activity' })
    expect(await screen.findByText('Нет доступа')).toBeVisible()
    unmount()
    expect(callApi).not.toHaveBeenCalledWith(
      'activity/summary',
      expect.anything(),
    )
  })

  it('applies period and class filters on the server and marks readers', async () => {
    respond({
      'catalog/classes': () => CLASSES,
      'activity/summary': () => summary,
    })
    await renderApp({
      role: 'officer',
      path: '/activity?from=2026-11-01&to=2026-11-30&classId=7',
    })
    const table = await screen.findByRole('table', {
      name: 'Сводка участников',
    })
    expect(
      screen.getByRole('region', { name: 'Прокрутка таблицы' }),
    ).toHaveClass('max-h-[48rem]')
    expect(
      screen.getByRole('button', { name: 'Фильтр по классу Маг' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(callApi).toHaveBeenCalledWith('activity/summary', {
      from: '2026-11-01',
      to: '2026-11-30',
      classIds: [7],
    })
    expect(within(table).getByText('Чтец')).toBeVisible()
    expect(
      screen.getByText('Участников: 2 · событий в периоде: 2'),
    ).toBeVisible()
    const filter = screen.getByRole('group', { name: 'Фильтр по классам' })
    fireEvent.click(
      within(filter).getByRole('button', { name: 'Фильтр по классу Воин' }),
    )
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('activity/summary', {
        from: '2026-11-01',
        to: '2026-11-30',
        classIds: [7, 8],
      }),
    )
  })

  it('shows but disables correction when a date period is selected', async () => {
    respond({
      'catalog/classes': () => CLASSES,
      'activity/summary': () => ({ ...summary, canCorrect: true }),
    })
    await renderApp({
      role: 'officer',
      path: '/activity?from=2026-11-01&to=2026-11-30',
    })

    const actions = await screen.findAllByRole('button', {
      name: 'Корректировка',
    })
    expect(actions).toHaveLength(2)
    expect(
      actions.every((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true)
    expect(actions[0]).toHaveAttribute(
      'title',
      'Сбросьте период, чтобы изменить общий итог.',
    )
  })

  it('saves exact summary counts through the separate operation', async () => {
    respond({
      'catalog/classes': () => CLASSES,
      'activity/summary': () => ({ ...summary, canCorrect: true }),
      'activity/correct-summary': (body) => body,
    })
    await renderApp({ role: 'officer', path: '/activity' })
    const actions = await screen.findAllByRole('button', {
      name: 'Корректировка',
    })
    fireEvent.click(actions[0]!)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Участник: Борис')
    fireEvent.change(screen.getByLabelText('Посетил'), {
      target: { value: '4' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('activity/correct-summary', {
        userId: 'u1',
        visited: 4,
        missed: 0,
        unmarked: 0,
      }),
    )
  })

  it('does not query a period that ends before it starts', async () => {
    respond({ 'catalog/classes': () => CLASSES })
    await renderApp({
      role: 'officer',
      path: '/activity?from=2026-11-30&to=2026-11-01',
    })
    expect(
      (await screen.findAllByText('Дата «по» раньше даты «с»')).length,
    ).toBeGreaterThan(0)
    expect(callApi).not.toHaveBeenCalledWith(
      'activity/summary',
      expect.anything(),
    )
    expect(
      screen.getByRole('button', { name: /Выгрузить Excel/ }),
    ).toBeDisabled()
  })

  it('exports both sheets with the active filters (ACT-11, Q-18)', async () => {
    const pages: Record<string, ActivityHistoryResponse> = {
      first: {
        items: [historyRow('Осада', 'Борис')],
        nextCursor: 'page-2',
      },
      second: {
        items: [historyRow('Рейд', 'Анна')],
        nextCursor: null,
      },
    }
    respond({
      'catalog/classes': () => CLASSES,
      'activity/summary': () => summary,
      'activity/history': (body) =>
        (body as { cursor: string | null }).cursor === 'page-2'
          ? pages.second
          : pages.first,
    })
    await renderApp({
      role: 'officer',
      path: '/activity?from=2026-11-01&classId=7&q=%D0%B1%D0%BE%D1%80',
    })
    await screen.findByRole('table', { name: 'Сводка участников' })
    fireEvent.click(screen.getByRole('button', { name: /Выгрузить Excel/ }))
    await waitFor(() => expect(downloadXlsx).toHaveBeenCalledTimes(1))

    const [fileName, sheets] = downloadXlsx.mock.calls[0]!
    expect(fileName).toMatch(/^MurrClan_activity_\d{4}-\d{2}-\d{2}\.xlsx$/)
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      'Рейтинг',
      'История событий',
    ])
    // Поиск «бор» — как на экране: в сводке остаётся только Борис.
    expect(sheets[0]!.rows).toEqual([
      [
        'Участник',
        'Класс',
        'Посетил',
        'Не посетил',
        'Не отметился',
        'Посещения (%)',
      ],
      ['Борис', 'Воин', 2, 0, 0, 100],
    ])
    expect(sheets[1]!.rows.slice(1)).toEqual([
      ['14.11.2026', 'Осада', 'Борис', 'Маг', 'Пати 1', 'Посетил'],
      ['14.11.2026', 'Рейд', 'Анна', 'Маг', 'Пати 1', 'Посетил'],
    ])
    expect(callApi).toHaveBeenCalledWith('activity/history', {
      from: '2026-11-01',
      to: null,
      classIds: [7],
      search: 'бор',
      cursor: 'page-2',
      limit: 100,
    })
  })
})
