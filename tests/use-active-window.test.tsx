import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  useActiveWindow,
  useRefreshOnWindowActivation,
} from '@/hooks/use-active-window'

describe('useActiveWindow', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('is active only while the document is visible and the window has focus', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    })

    const { result } = renderHook(() => useActiveWindow())
    expect(result.current).toBe(true)

    act(() => {
      vi.mocked(document.hasFocus).mockReturnValue(false)
      window.dispatchEvent(new Event('blur'))
    })
    expect(result.current).toBe(false)

    act(() => {
      vi.mocked(document.hasFocus).mockReturnValue(true)
      window.dispatchEvent(new Event('focus'))
    })
    expect(result.current).toBe(true)

    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe(false)
  })

  it('refreshes once when returning to an active window', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    })
    const refresh = vi.fn<() => void>()

    renderHook(() =>
      useRefreshOnWindowActivation(useActiveWindow(), true, refresh),
    )
    expect(refresh).not.toHaveBeenCalled()

    act(() => {
      vi.mocked(document.hasFocus).mockReturnValue(false)
      window.dispatchEvent(new Event('blur'))
    })
    act(() => {
      vi.mocked(document.hasFocus).mockReturnValue(true)
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
