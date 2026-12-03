import type { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DISCUSSION_LIMITS } from '@contracts/discussions'
import { NOTIFICATION_LIMITS } from '@contracts/notifications'
import { useThreadPolling } from '@/features/discussions/api'
import { useNotificationSummary } from '@/features/notifications/api'

const callApi = vi.hoisted(() =>
  vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
)

vi.mock('@/lib/supabase/api', () => ({ callApi }))

const ref = { parent: 'event' as const, parentId: 'event-1' }

function setWindowActive(active: boolean) {
  vi.spyOn(document, 'hasFocus').mockReturnValue(active)
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'visible',
  })
}

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: PropsWithChildren) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

describe('периодическое обновление', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    callApi.mockReset()
    callApi.mockImplementation(async (route: string) => {
      if (route === 'notifications/summary') {
        return {
          unreadCount: 0,
          sections: { events: 0, votes: 0, publications: 0, market: 0 },
        }
      }
      return {
        items: [],
        reset: false,
        canWrite: true,
        othersReadUpTo: null,
        now: '2026-12-03T12:00:00.000Z',
      }
    })
  })

  it('обновляет сводку раз в 90 секунд и останавливается в неактивном окне', async () => {
    vi.useFakeTimers()
    setWindowActive(true)
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { result } = renderHook(() => useNotificationSummary(true), {
      wrapper: createWrapper(client),
    })

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(callApi).toHaveBeenCalledTimes(1)
    expect(NOTIFICATION_LIMITS.pollMs).toBe(90_000)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(89_999)
    })
    expect(callApi).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(callApi).toHaveBeenCalledTimes(2)

    act(() => {
      setWindowActive(false)
      window.dispatchEvent(new Event('blur'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180_000)
    })
    expect(callApi).toHaveBeenCalledTimes(2)

    act(() => {
      setWindowActive(true)
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(callApi).toHaveBeenCalledTimes(3)
    expect(result.current.isError).toBe(false)
    client.clear()
  })

  it('обновляет открытую ветку раз в 180 секунд и останавливается в неактивном окне', async () => {
    vi.useFakeTimers()
    setWindowActive(true)
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    renderHook(() => useThreadPolling(ref, '2026-12-03T12:00:00.000Z'), {
      wrapper: createWrapper(client),
    })
    expect(DISCUSSION_LIMITS.pollMs).toBe(180_000)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(179_999)
    })
    expect(callApi).toHaveBeenCalledTimes(0)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(callApi).toHaveBeenCalledTimes(1)

    act(() => {
      setWindowActive(false)
      window.dispatchEvent(new Event('blur'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(360_000)
    })
    expect(callApi).toHaveBeenCalledTimes(1)

    act(() => {
      setWindowActive(true)
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(callApi).toHaveBeenCalledTimes(2)
    expect(callApi).toHaveBeenLastCalledWith(
      'discussions/changes',
      expect.any(Object),
    )
    client.clear()
  })
})
