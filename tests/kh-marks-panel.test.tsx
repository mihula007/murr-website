import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KhMarksPanel } from '@/features/kh-queues/kh-marks-panel'

const mocks = vi.hoisted(() => ({
  callApi: vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
}))

vi.mock('@/lib/supabase/api', () => ({ callApi: mocks.callApi }))

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const result = render(
    <QueryClientProvider client={client}>
      <KhMarksPanel />
    </QueryClientProvider>,
  )
  return { ...result, client }
}

afterEach(() => mocks.callApi.mockReset())

describe('KhMarksPanel', () => {
  it('shows active queues and explains when a marked profile is in no queue', async () => {
    mocks.callApi.mockResolvedValue({
      items: [
        {
          kind: 'profile',
          markId: '1',
          userId: '00000000-0000-4000-8000-000000000001',
          gameNickname: 'Без очереди',
          title: 'Проверить позже',
          scope: 'all',
          queueKey: null,
          activeQueueKeys: [],
        },
        {
          kind: 'profile',
          markId: '2',
          userId: '00000000-0000-4000-8000-000000000002',
          gameNickname: 'В очереди',
          title: 'Проверить запись',
          scope: 'queue',
          queueKey: 'summons',
          activeQueueKeys: ['summons', 'pet'],
        },
        {
          kind: 'entry',
          markId: '3',
          entryId: '45',
          queueKey: 'summons',
          gameNickname: 'Только ник',
          title: 'Уточнить ник',
        },
      ],
    })
    renderPanel()

    expect(await screen.findByText('Без очереди')).toBeInTheDocument()
    expect(screen.getByText('Сейчас ни в одной очереди')).toBeInTheDocument()
    expect(screen.getByText('В очереди')).toBeInTheDocument()
    expect(screen.getByText('призывы, пет')).toBeInTheDocument()
    expect(screen.getByText('Только ник')).toBeInTheDocument()
  })

  it('removes a saved mark from the list even without an active queue', async () => {
    mocks.callApi.mockImplementation((route) => {
      if (route === 'kh/marks-v2') {
        return Promise.resolve({
          items: [
            {
              kind: 'profile',
              markId: '25',
              userId: '00000000-0000-4000-8000-000000000001',
              gameNickname: 'Без очереди',
              title: 'Проверить позже',
              scope: 'all',
              queueKey: null,
              activeQueueKeys: [],
            },
          ],
        })
      }
      return Promise.resolve({ ok: true })
    })
    renderPanel()

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Снять отметку «Проверить позже»: Без очереди',
      }),
    )

    await waitFor(() =>
      expect(mocks.callApi).toHaveBeenCalledWith('kh/set-mark', {
        target: {
          kind: 'profile',
          userId: '00000000-0000-4000-8000-000000000001',
        },
        marked: false,
        markId: '25',
      }),
    )
  })

  it('shows an empty state when no marks are saved', async () => {
    mocks.callApi.mockResolvedValue({ items: [] })
    renderPanel()

    expect(await screen.findByText('Отметок пока нет')).toBeInTheDocument()
  })
})
