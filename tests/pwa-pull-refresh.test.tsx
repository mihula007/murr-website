import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PullToRefresh } from '@/app/pwa/pull-to-refresh'

const originalMatchMedia = window.matchMedia
const originalScrollY = window.scrollY

function setMobile(isMobile: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn<() => MediaQueryList>(
      () => ({ matches: isMobile }) as MediaQueryList,
    ),
  })
}

function touchEvent(
  type: 'touchstart' | 'touchend',
  y: number,
  target = document.body,
) {
  const event = new Event(type, { bubbles: true })
  Object.defineProperty(
    event,
    type === 'touchstart' ? 'touches' : 'changedTouches',
    {
      value: [{ clientX: 10, clientY: y }],
    },
  )
  target.dispatchEvent(event)
}

describe('обновление страницы свайпом вниз', () => {
  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: originalMatchMedia,
    })
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: originalScrollY,
    })
    vi.restoreAllMocks()
  })

  it('обновляет страницу после длинного свайпа вниз на телефоне', () => {
    setMobile(true)
    const refresh = vi.fn<() => void>()
    render(<PullToRefresh onRefresh={refresh} />)

    act(() => {
      touchEvent('touchstart', 12)
      touchEvent('touchend', 110)
    })

    expect(refresh).toHaveBeenCalledOnce()
  })

  it('не реагирует на компьютере', () => {
    setMobile(false)
    const refresh = vi.fn<() => void>()
    render(<PullToRefresh onRefresh={refresh} />)

    act(() => {
      touchEvent('touchstart', 12)
      touchEvent('touchend', 130)
    })

    expect(refresh).not.toHaveBeenCalled()
  })

  it('не обновляет страницу, если жест начался не наверху', () => {
    setMobile(true)
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 10 })
    const refresh = vi.fn<() => void>()
    render(<PullToRefresh onRefresh={refresh} />)

    act(() => {
      touchEvent('touchstart', 12)
      touchEvent('touchend', 130)
    })

    expect(refresh).not.toHaveBeenCalled()
  })

  it('не обновляет страницу, если документ прокручен', () => {
    setMobile(true)
    Object.defineProperty(document.documentElement, 'scrollTop', {
      configurable: true,
      value: 10,
    })
    const refresh = vi.fn<() => void>()
    render(<PullToRefresh onRefresh={refresh} />)

    act(() => {
      touchEvent('touchstart', 12)
      touchEvent('touchend', 130)
    })

    expect(refresh).not.toHaveBeenCalled()
    Object.defineProperty(document.documentElement, 'scrollTop', {
      configurable: true,
      value: 0,
    })
  })

  it('не обновляет страницу из прокручиваемого списка', () => {
    setMobile(true)
    const list = document.createElement('div')
    list.style.overflowY = 'auto'
    Object.defineProperties(list, {
      clientHeight: { value: 50 },
      scrollHeight: { value: 100 },
      scrollTop: { value: 10, writable: true },
    })
    const child = document.createElement('span')
    list.append(child)
    document.body.append(list)
    const refresh = vi.fn<() => void>()
    render(<PullToRefresh onRefresh={refresh} />)

    act(() => {
      touchEvent('touchstart', 12, child)
      touchEvent('touchend', 130, child)
    })

    expect(refresh).not.toHaveBeenCalled()
    list.remove()
  })

  it('не реагирует на короткий жест', () => {
    setMobile(true)
    const refresh = vi.fn<() => void>()
    render(<PullToRefresh onRefresh={refresh} />)

    act(() => {
      touchEvent('touchstart', 12)
      touchEvent('touchend', 42)
    })

    expect(refresh).not.toHaveBeenCalled()
  })
})
