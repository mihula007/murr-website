import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '@/lib/errors'
import { KhAddMemberDialog } from '@/features/kh-queues/kh-add-member-dialog'

const mocks = vi.hoisted(() => ({
  callApi: vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
  toast: vi.fn<(message: string) => void>(),
}))

vi.mock('@/lib/supabase/api', () => ({ callApi: mocks.callApi }))
vi.mock('@/components/ui/toaster', () => ({ toast: mocks.toast }))

function member(index: number) {
  return {
    userId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    gameNickname: `Участник ${index}`,
    role: 'member',
  }
}

function renderDialog(onOpenChange = vi.fn<(open: boolean) => void>()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const result = render(
    <QueryClientProvider client={client}>
      <KhAddMemberDialog queueKey="summons" open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  )
  return { ...result, client, onOpenChange }
}

afterEach(() => {
  mocks.callApi.mockReset()
  mocks.toast.mockReset()
})

describe('KhAddMemberDialog', () => {
  it('can be cancelled without adding anyone', async () => {
    mocks.callApi.mockResolvedValue({ items: [member(1)], nextCursor: null })
    const { onOpenChange } = renderDialog()

    await userEvent.click(await screen.findByRole('button', { name: 'Отмена' }))

    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(mocks.callApi).not.toHaveBeenCalledWith('kh/add', expect.anything())
  })

  it('searches by nickname and adds the selected person immediately', async () => {
    mocks.callApi.mockImplementation((route, body) => {
      if (route === 'kh/eligible-members') {
        const search = (body as { search?: string }).search ?? ''
        return Promise.resolve({
          items: search ? [member(7)] : [member(1)],
          nextCursor: null,
        })
      }
      return Promise.resolve({ entryId: '81' })
    })
    const { onOpenChange } = renderDialog()
    const search = await screen.findByRole('textbox', {
      name: 'Поиск участника',
    })

    await userEvent.clear(search)
    await userEvent.type(search, 'Участник 7')
    await userEvent.click(
      await screen.findByRole('button', { name: 'Добавить Участник 7' }),
    )

    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenCalledWith('kh/add', {
        queueKey: 'summons',
        userId: member(7).userId,
      }),
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows an empty state when the search has no matches', async () => {
    mocks.callApi.mockResolvedValue({ items: [], nextCursor: null })
    renderDialog()

    expect(await screen.findByText('Участники не найдены')).toBeInTheDocument()
  })

  it('continues through all pages when the roster has more than fifty members', async () => {
    mocks.callApi.mockImplementation((route, body) => {
      if (route !== 'kh/eligible-members') {
        return Promise.resolve({ entryId: '1' })
      }
      const cursor = (body as { cursor?: string }).cursor
      if (!cursor) {
        return Promise.resolve({
          items: Array.from({ length: 24 }, (_, index) => member(index + 1)),
          nextCursor: 'page-1',
        })
      }
      if (cursor === 'page-1') {
        return Promise.resolve({
          items: Array.from({ length: 24 }, (_, index) => member(index + 25)),
          nextCursor: 'page-2',
        })
      }
      return Promise.resolve({
        items: [member(49), member(50), member(51)],
        nextCursor: null,
      })
    })
    const { client } = renderDialog()

    const scrollableMembers = await screen.findByLabelText(
      'Прокручиваемый список: Участники для добавления',
    )
    expect(scrollableMembers).toHaveAttribute('data-viewport-rows', '7')
    await screen.findByRole('button', { name: 'Добавить Участник 1' })
    await userEvent.click(
      await screen.findByRole('button', { name: 'Показать ещё' }),
    )
    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenCalledWith(
        'kh/eligible-members',
        expect.objectContaining({ cursor: 'page-1' }),
      ),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Показать ещё' }),
    )
    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenCalledWith(
        'kh/eligible-members',
        expect.objectContaining({ cursor: 'page-2' }),
      ),
    )
    expect(
      client
        .getQueryData<{
          pages: { items: unknown[] }[]
        }>(['kh', 'eligible-members', ''])
        ?.pages.flatMap((page) => page.items),
    ).toHaveLength(51)
    client.clear()
  })

  it('reports a full queue limit and leaves the dialog open after failure', async () => {
    mocks.callApi.mockImplementation((route) => {
      if (route === 'kh/eligible-members') {
        return Promise.resolve({ items: [member(1)], nextCursor: null })
      }
      return Promise.reject(new AppError('state_conflict'))
    })
    const { onOpenChange } = renderDialog()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Добавить Участник 1' }),
    )

    expect(
      await screen.findByText(
        'Участник уже в очереди или достигнут лимит. Обновите список.',
      ),
    ).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(mocks.toast).toHaveBeenCalled()
  })
})
