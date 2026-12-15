import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import {
  KH_QUEUE_IDS,
  type KhHistoryColumnsResponse,
  type KhQueueId,
  type KhQueuesResponse,
  type KhRewardHistoryRow,
} from '@contracts/kh'
import { AppError } from '@/lib/errors'
import {
  useJoinKhQueue,
  useLeaveKhQueue,
  useIssueKhReward,
  useKhEligibleMembers,
  useKhMarks,
  useAddKhQueueMember,
  useKhRewardHistoryColumns,
  useSetKhMark,
  useSetKhQueueRepeat,
} from '@/features/kh-queues/api'

const mocks = vi.hoisted(() => ({
  callApi: vi.fn<(route: string, body: unknown) => Promise<unknown>>(),
  toast: vi.fn<(message: string) => void>(),
}))

vi.mock('@/lib/supabase/api', () => ({ callApi: mocks.callApi }))
vi.mock('@/components/ui/toaster', () => ({ toast: mocks.toast }))

const settingsKey = ['kh', 'settings']

function Actions() {
  const join = useJoinKhQueue()
  const leave = useLeaveKhQueue()
  return (
    <>
      <button
        type="button"
        onClick={() => join.mutate({ queueKey: 'summons' })}
      >
        Встать
      </button>
      <button type="button" onClick={() => join.mutate({ queueKey: 'pet' })}>
        Встать в исключённую очередь
      </button>
      <button
        type="button"
        onClick={() => leave.mutate({ queueKey: 'summons', entryId: '1' })}
      >
        Уйти
      </button>
    </>
  )
}

function RepeatAction() {
  const repeat = useSetKhQueueRepeat()
  return (
    <button
      type="button"
      onClick={() =>
        repeat.mutate({ queueKey: 'summons', entryId: '1', autoRejoin: true })
      }
    >
      Повторять
    </button>
  )
}

function IssueAction() {
  const issue = useIssueKhReward()
  return (
    <button
      type="button"
      onClick={() => issue.mutate({ queueKey: 'summons', entryId: '1' })}
    >
      Выдать
    </button>
  )
}

function EligibleMembersAction() {
  const [search, setSearch] = useState('')
  const members = useKhEligibleMembers(search)
  return (
    <>
      <label>
        Поиск участника
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <output>
        {members.data?.pages.flatMap((page) => page.items).length ?? 0}
      </output>
      <button
        type="button"
        disabled={!members.hasNextPage}
        onClick={() => void members.fetchNextPage()}
      >
        Дальше
      </button>
    </>
  )
}

function MarkActions() {
  const marks = useKhMarks()
  const add = useAddKhQueueMember()
  const setMark = useSetKhMark()
  return (
    <>
      <output>{marks.data?.items.length ?? 0}</output>
      <button
        type="button"
        onClick={() => add.mutate({ queueKey: 'summons', userId: 'target' })}
      >
        Добавить
      </button>
      <button
        type="button"
        onClick={() =>
          setMark.mutate({
            target: { kind: 'entry', entryId: '15' },
            marked: true,
          })
        }
      >
        Отметить
      </button>
    </>
  )
}

function HistoryColumnsAction() {
  const history = useKhRewardHistoryColumns('2026-11-01', '2026-11-30')
  const data = history.data as
    | Record<KhQueueId, { items: KhRewardHistoryRow[]; hasMore: boolean }>
    | undefined
  return (
    <>
      <output aria-label="Выдачи по призывам">
        {data?.summons.items.map((row) => row.gameNickname).join(', ')}
      </output>
      <output aria-label="Выдачи по петам">
        {data?.pet.items.map((row) => row.gameNickname).join(', ')}
      </output>
      <button
        type="button"
        disabled={!history.hasNextPage}
        onClick={() => void history.fetchNextPage()}
      >
        Продолжить историю
      </button>
    </>
  )
}

function historyResponse(
  overrides: Partial<KhHistoryColumnsResponse['queues']> = {},
): KhHistoryColumnsResponse {
  const empty = { items: [], nextCursor: null }
  return {
    queues: {
      ...(Object.fromEntries(
        KH_QUEUE_IDS.map((queueKey) => [queueKey, empty]),
      ) as unknown as KhHistoryColumnsResponse['queues']),
      ...overrides,
    },
  }
}

function historyRow(id: string, queueKey: KhQueueId, gameNickname: string) {
  return {
    id,
    queueKey,
    rewardName: queueKey,
    userId: null,
    gameNickname,
    issuedAt: '2026-11-26T12:00:00.000Z',
  }
}

function renderActions(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <Actions />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  mocks.callApi.mockReset()
  mocks.toast.mockReset()
})

describe('КХ queue actions', () => {
  it('refreshes previously loaded history after issuing a reward', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const historyKey = ['kh', 'history-columns', '2026-11-01', '2026-11-30']
    client.setQueryData(historyKey, { pages: [], pageParams: [] })
    mocks.callApi.mockResolvedValue({ ok: true })
    render(
      <QueryClientProvider client={client}>
        <IssueAction />
      </QueryClientProvider>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Выдать' }))

    await waitFor(() =>
      expect(client.getQueryState(historyKey)?.isInvalidated).toBe(true),
    )
    client.clear()
  })

  it('updates automatic rejoin immediately while saving', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const queues: KhQueuesResponse = {
      queues: Object.fromEntries(
        KH_QUEUE_IDS.map((queueKey) => [
          queueKey,
          { items: [], nextCursor: null },
        ]),
      ) as unknown as KhQueuesResponse['queues'],
    }
    queues.queues.summons.items.push({
      id: '1',
      userId: '00000000-0000-4000-8000-000000000001',
      gameNickname: 'Участник',
      autoRejoin: false,
      isMarked: false,
    })
    client.setQueryData(['kh', 'queues'], {
      pages: [queues],
      pageParams: [null],
    })
    mocks.callApi.mockImplementation(() => new Promise(() => undefined))
    render(
      <QueryClientProvider client={client}>
        <RepeatAction />
      </QueryClientProvider>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Повторять' }))

    expect(
      client.getQueryData<{
        pages: KhQueuesResponse[]
        pageParams: unknown[]
      }>(['kh', 'queues'])?.pages[0]?.queues.summons.items[0]?.autoRejoin,
    ).toBe(true)
    client.clear()
  })

  it('updates occupied cells immediately and restores the page scroll after joining', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(settingsKey, {
      maxActiveQueues: 1,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 0,
    })
    let resolveRequest: ((value: unknown) => void) | undefined
    mocks.callApi.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve
        }),
    )
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 })
    const scrollTo = vi
      .spyOn(window, 'scrollTo')
      .mockImplementation(() => undefined)
    renderActions(client)

    await userEvent.click(screen.getByRole('button', { name: 'Встать' }))

    expect(client.getQueryData(settingsKey)).toEqual({
      maxActiveQueues: 1,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 1,
    })
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    resolveRequest?.({ entryId: '1' })
    await waitFor(() =>
      expect(scrollTo).toHaveBeenCalledWith({
        left: 0,
        top: 640,
        behavior: 'auto',
      }),
    )
    client.clear()
    scrollTo.mockRestore()
  })

  it('makes a released cell available immediately', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(settingsKey, {
      maxActiveQueues: 1,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 1,
    })
    mocks.callApi.mockResolvedValue({ ok: true })
    renderActions(client)

    await userEvent.click(screen.getByRole('button', { name: 'Уйти' }))

    expect(client.getQueryData(settingsKey)).toEqual({
      maxActiveQueues: 1,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 0,
    })
    client.clear()
  })

  it('does not count an excluded queue in the immediate active-cell count', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(settingsKey, {
      maxActiveQueues: 1,
      limitedQueueKeys: ['summons'],
      activeQueueCount: 0,
    })
    mocks.callApi.mockResolvedValue({ entryId: '2' })
    renderActions(client)

    await userEvent.click(
      screen.getByRole('button', { name: 'Встать в исключённую очередь' }),
    )

    expect(client.getQueryData(settingsKey)).toEqual({
      maxActiveQueues: 1,
      limitedQueueKeys: ['summons'],
      activeQueueCount: 0,
    })
    client.clear()
  })

  it('refreshes the queue and settings after a join conflicts with the limit', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const queues: KhQueuesResponse = {
      queues: Object.fromEntries(
        KH_QUEUE_IDS.map((queueKey) => [
          queueKey,
          { items: [], nextCursor: null },
        ]),
      ) as unknown as KhQueuesResponse['queues'],
    }
    client.setQueryData(['kh', 'queues'], {
      pages: [queues],
      pageParams: [null],
    })
    client.setQueryData(settingsKey, {
      maxActiveQueues: 1,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 0,
    })
    mocks.callApi.mockRejectedValue(new AppError('state_conflict'))
    renderActions(client)

    await userEvent.click(screen.getByRole('button', { name: 'Встать' }))

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        'Лимит очередей достигнут. Список обновлён.',
      ),
    )
    expect(client.getQueryData(settingsKey)).toEqual({
      maxActiveQueues: 1,
      limitedQueueKeys: [...KH_QUEUE_IDS],
      activeQueueCount: 0,
    })
    expect(client.getQueryState(['kh', 'settings'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['kh', 'queues'])?.isInvalidated).toBe(true)
    client.clear()
  })

  it('searches and continues eligible members with independent cursor pages', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    mocks.callApi.mockImplementation((_route, body) => {
      const request = body as { search?: string; cursor?: string }
      return Promise.resolve(
        request.cursor
          ? {
              items: [{ userId: '2', gameNickname: 'Второй', role: 'member' }],
              nextCursor: null,
            }
          : {
              items: [{ userId: '1', gameNickname: 'Первый', role: 'member' }],
              nextCursor: 'page-1',
            },
      )
    })
    render(
      <QueryClientProvider client={client}>
        <EligibleMembersAction />
      </QueryClientProvider>,
    )

    const search = await screen.findByRole('textbox', {
      name: 'Поиск участника',
    })
    await userEvent.type(search, 'Панда')
    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenLastCalledWith(
        'kh/eligible-members',
        expect.objectContaining({ search: 'Панда' }),
      ),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Дальше' }))
    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenLastCalledWith(
        'kh/eligible-members',
        expect.objectContaining({ search: 'Панда', cursor: 'page-1' }),
      ),
    )
    expect(screen.getByText('2')).toBeInTheDocument()
    client.clear()
  })

  it('adds members and marks nick-only entries while refreshing related data', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    mocks.callApi.mockImplementation((route) =>
      Promise.resolve(route === 'kh/marks-v2' ? { items: [] } : { ok: true }),
    )
    client.setQueryData(['kh', 'queues'], { pages: [], pageParams: [] })
    client.setQueryData(settingsKey, { maxActiveQueues: 14 })
    client.setQueryData(['kh', 'marks'], { items: [] })
    render(
      <QueryClientProvider client={client}>
        <MarkActions />
      </QueryClientProvider>,
    )

    await screen.findByText('0')
    await userEvent.click(screen.getByRole('button', { name: 'Добавить' }))
    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenCalledWith('kh/add', {
        queueKey: 'summons',
        userId: 'target',
      }),
    )
    await waitFor(() =>
      expect(
        mocks.callApi.mock.calls.filter(([route]) => route === 'kh/marks-v2'),
      ).toHaveLength(2),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Отметить' }))
    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenCalledWith('kh/set-mark', {
        target: { kind: 'entry', entryId: '15' },
        marked: true,
      }),
    )
    expect(client.getQueryState(['kh', 'queues'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(settingsKey)?.isInvalidated).toBe(true)
    expect(
      mocks.callApi.mock.calls.filter(([route]) => route === 'kh/marks-v2'),
    ).toHaveLength(3)
    client.clear()
  })

  it('groups history by reward and requests only columns with another page', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    mocks.callApi.mockImplementation((_route, body) => {
      const request = body as { cursors?: Partial<Record<KhQueueId, string>> }
      return Promise.resolve(
        request.cursors
          ? historyResponse({
              summons: {
                items: [historyRow('2', 'summons', 'Второй')],
                nextCursor: null,
              },
            })
          : historyResponse({
              summons: {
                items: [historyRow('1', 'summons', 'Первый')],
                nextCursor: 'summons-next',
              },
              pet: {
                items: [historyRow('3', 'pet', 'Пет')],
                nextCursor: null,
              },
            }),
      )
    })
    render(
      <QueryClientProvider client={client}>
        <HistoryColumnsAction />
      </QueryClientProvider>,
    )

    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenCalledWith(
        'kh/history-columns',
        expect.objectContaining({
          dateFrom: '2026-11-01',
          dateTo: '2026-11-30',
        }),
      ),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Продолжить историю' }),
    )
    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenLastCalledWith(
        'kh/history-columns',
        expect.objectContaining({
          dateFrom: '2026-11-01',
          dateTo: '2026-11-30',
          cursors: { summons: 'summons-next' },
        }),
      ),
    )
    expect(screen.getByLabelText('Выдачи по призывам')).toHaveTextContent(
      'Первый, Второй',
    )
    expect(screen.getByLabelText('Выдачи по петам')).toHaveTextContent('Пет')
    client.clear()
  })
})
