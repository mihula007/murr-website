import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { KhQueueEntry } from '@contracts/kh'
import { KhSetMarkDialog } from '@/features/kh-queues/kh-set-mark-dialog'

const mocks = vi.hoisted(() => ({
  callApi: vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
}))

vi.mock('@/lib/supabase/api', () => ({ callApi: mocks.callApi }))
vi.mock('@/hooks/use-unsaved-changes-guard', () => ({
  useUnsavedChangesGuard: () => ({ dialog: null }),
}))

const profileEntry = {
  id: '18',
  userId: '00000000-0000-4000-8000-000000000001',
  gameNickname: 'Участник',
  autoRejoin: false,
  isMarked: false,
}

function renderDialog(entry: KhQueueEntry = profileEntry) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const result = render(
    <QueryClientProvider client={client}>
      <KhSetMarkDialog
        queueKey="summons"
        entry={entry}
        open
        onOpenChange={() => undefined}
      />
    </QueryClientProvider>,
  )
  return { ...result, client }
}

afterEach(() => mocks.callApi.mockReset())

describe('KhSetMarkDialog', () => {
  it('requires a title and saves the chosen scope', async () => {
    mocks.callApi.mockResolvedValue({ ok: true })
    renderDialog()

    await userEvent.click(
      screen.getByRole('button', { name: 'Сохранить отметку' }),
    )
    expect(await screen.findByText('Заполните поле')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Название отметки'), ' Важно ')
    await userEvent.selectOptions(
      screen.getByLabelText('Где показывать'),
      'all',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Сохранить отметку' }),
    )

    expect(mocks.callApi).toHaveBeenCalledWith('kh/set-mark', {
      target: {
        kind: 'profile',
        userId: '00000000-0000-4000-8000-000000000001',
      },
      marked: true,
      title: 'Важно',
      scope: 'all',
    })
  })

  it('keeps an unlinked nickname mark limited to its queue', async () => {
    mocks.callApi.mockResolvedValue({ ok: true })
    renderDialog({
      id: '19',
      userId: null,
      gameNickname: 'НикБезАккаунта',
      autoRejoin: false,
      isMarked: false,
    })

    const scope = screen.getByLabelText('Где показывать')
    expect(scope).toBeDisabled()
    expect(scope).toHaveValue('queue')
    await userEvent.type(screen.getByLabelText('Название отметки'), 'По нику')
    await userEvent.click(
      screen.getByRole('button', { name: 'Сохранить отметку' }),
    )

    expect(mocks.callApi).toHaveBeenCalledWith('kh/set-mark', {
      target: { kind: 'entry', entryId: '19' },
      marked: true,
      title: 'По нику',
      scope: 'queue',
    })
  })
})
