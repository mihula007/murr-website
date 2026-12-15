import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KH_QUEUE_IDS } from '@contracts/kh'
import type { KhQueueId, KhRewardHistoryRow } from '@contracts/kh'
import { KhHistoryPanel } from '@/features/kh-queues/kh-history-panel'
import { useKhRewardHistoryColumns } from '@/features/kh-queues/api'

vi.mock('@/features/kh-queues/api', () => ({
  useKhRewardHistoryColumns:
    vi.fn<(dateFrom: string, dateTo: string) => unknown>(),
}))
vi.mock('@/components/virtual-list', () => ({
  ScrollableVirtualList: ({
    items,
    getKey,
    renderItem,
    label,
    viewportRows,
    paging,
  }: {
    items: KhRewardHistoryRow[]
    getKey: (item: KhRewardHistoryRow) => string
    renderItem: (item: KhRewardHistoryRow) => React.ReactNode
    label: string
    viewportRows: number
    paging: {
      hasMore: boolean
      onLoadMore: () => void
    }
  }) => (
    <section
      aria-label={`Прокручиваемый список: ${label}`}
      data-viewport-rows={viewportRows}
    >
      <ul aria-label={label}>
        {items.map((item) => (
          <li key={getKey(item)}>{renderItem(item)}</li>
        ))}
      </ul>
      {paging.hasMore ? (
        <button type="button" onClick={paging.onLoadMore}>
          Показать ещё
        </button>
      ) : null}
    </section>
  ),
  pagingOf: () => ({
    hasMore: false,
    loadingMore: false,
    loadError: false,
    onLoadMore: () => undefined,
  }),
}))

const mockHistory = vi.mocked(useKhRewardHistoryColumns)

type HistoryData = Record<
  KhQueueId,
  { items: KhRewardHistoryRow[]; hasMore: boolean }
>

function emptyHistory(): HistoryData {
  return Object.fromEntries(
    KH_QUEUE_IDS.map((queueKey) => [queueKey, { items: [], hasMore: false }]),
  ) as unknown as HistoryData
}

function row(
  id: string,
  queueKey: KhQueueId,
  gameNickname: string,
): KhRewardHistoryRow {
  return {
    id,
    queueKey,
    rewardName: queueKey,
    userId: null,
    gameNickname,
    issuedAt: '2026-11-26T12:00:00.000Z',
  }
}

function result(
  data?: HistoryData,
  options: { isError?: boolean; hasNextPage?: boolean } = {},
) {
  return {
    data,
    hasNextPage: options.hasNextPage ?? false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    fetchNextPage: vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    isPending: false,
    isError: options.isError ?? false,
    refetch: vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
  } as unknown as ReturnType<typeof useKhRewardHistoryColumns>
}

afterEach(() => {
  vi.useRealTimers()
  mockHistory.mockReset()
})

describe('KhHistoryPanel', () => {
  it('only shows history for the selected group of rewards', () => {
    const data = emptyHistory()
    data.summons.items = [row('1', 'summons', 'ОбычныйНик')]
    data.scale_buyout.items = [row('2', 'scale_buyout', 'ВыкупНик')]
    mockHistory.mockReturnValue(result(data))
    render(<KhHistoryPanel queueKeys={['scale_buyout', 'highest_buyout']} />)
    expect(screen.getByText('ВыкупНик')).toBeInTheDocument()
    expect(screen.queryByText('ОбычныйНик')).not.toBeInTheDocument()
  })
  it('starts with the previous complete Moscow week and allows date changes', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-26T12:00:00.000Z'))
    mockHistory.mockReturnValue(result(emptyHistory()))
    render(<KhHistoryPanel />)
    expect(screen.getByLabelText('С даты')).toHaveValue('2026-11-16')
    expect(screen.getByLabelText('По дату')).toHaveValue('2026-11-22')

    fireEvent.change(screen.getByLabelText('С даты'), {
      target: { value: '2026-11-01' },
    })
    expect(mockHistory).toHaveBeenLastCalledWith('2026-11-01', '2026-11-22')
  })

  it('sets the four quick ranges using Moscow calendar dates', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'))
    mockHistory.mockReturnValue(result(emptyHistory()))
    render(<KhHistoryPanel />)

    fireEvent.click(screen.getByRole('button', { name: 'Прошлая неделя' }))
    expect(mockHistory).toHaveBeenLastCalledWith('2026-12-07', '2026-12-13')

    fireEvent.click(screen.getByRole('button', { name: 'Позапрошлая неделя' }))
    expect(mockHistory).toHaveBeenLastCalledWith('2026-11-30', '2026-12-06')

    fireEvent.click(screen.getByRole('button', { name: 'Две недели назад' }))
    expect(mockHistory).toHaveBeenLastCalledWith('2026-12-01', '2026-12-14')

    fireEvent.click(screen.getByRole('button', { name: 'Месяц назад' }))
    expect(mockHistory).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30')
  })

  it('groups the selected period by reward and shows only nicknames', async () => {
    const data = emptyHistory()
    data.summons.items = [row('1', 'summons', 'ПризывыНик')]
    data.pet.items = [row('2', 'pet', 'ПетНик')]
    mockHistory.mockReturnValue(result(data))
    render(<KhHistoryPanel />)

    expect(
      screen.getByLabelText('Прокручиваемый список: История КХ: призывы'),
    ).toBeInTheDocument()
    expect(screen.getByText('ПризывыНик')).toBeInTheDocument()
    expect(screen.getByText('ПетНик')).toBeInTheDocument()
    expect(screen.queryByText(/выдана награда/)).not.toBeInTheDocument()
    expect(screen.queryByText('26.11.2026, 15:00 МСК')).not.toBeInTheDocument()
    expect(document.querySelector('time')).toBeNull()

    const mobileQueue = screen.getByRole('button', { name: 'пет' })
    expect(mobileQueue).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(mobileQueue)
    expect(mobileQueue).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps continuation inside each reward column after the first page', () => {
    const data = emptyHistory()
    data.summons.items = Array.from({ length: 20 }, (_, index) =>
      row(String(index + 1), 'summons', `Участник${index + 1}`),
    )
    data.summons.hasMore = true
    mockHistory.mockReturnValue(result(data, { hasNextPage: true }))
    render(<KhHistoryPanel />)

    const summons = screen.getByLabelText(
      'Прокручиваемый список: История КХ: призывы',
    )
    expect(summons).toHaveAttribute('data-viewport-rows', '20')
    expect(
      within(summons).getByRole('button', { name: 'Показать ещё' }),
    ).toBeInTheDocument()
  })

  it('shows an empty period and supports retry when loading fails', async () => {
    mockHistory.mockReturnValue(result(emptyHistory()))
    const { rerender } = render(<KhHistoryPanel />)
    expect(
      await screen.findByText('За этот период выдач нет.'),
    ).toBeInTheDocument()

    const retry = vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined)
    mockHistory.mockReturnValue({
      ...result(undefined, { isError: true }),
      refetch: retry,
    } as unknown as ReturnType<typeof useKhRewardHistoryColumns>)
    rerender(<KhHistoryPanel />)
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(retry).toHaveBeenCalled()
  })
})
