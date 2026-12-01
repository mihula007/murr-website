import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AnchorHTMLAttributes } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NavCategory } from '@/app/navigation'
import { MobileNav } from './mobile-nav'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    children,
    onClick,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) => (
    <a
      href={to}
      onClick={(event) => {
        event.preventDefault()
        onClick?.(event)
      }}
      {...props}
    >
      {children}
    </a>
  ),
}))

vi.mock('./use-active-section', () => ({
  useActiveSection: () => ({ pathname: '/', section: undefined }),
}))

const categories: NavCategory[] = [
  {
    id: 'clan',
    label: 'Клан',
    sections: [
      {
        id: 'roster',
        path: '/roster',
        label: 'Состав',
        category: 'clan',
        roles: ['member'],
      },
    ],
  },
]

function pointer(
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  values: { x: number; y: number; pointerType?: string; time?: number },
  target: EventTarget = window,
) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: values.pointerType ?? 'touch' },
    clientX: { value: values.x },
    clientY: { value: values.y },
    timeStamp: { value: values.time ?? performance.now() },
  })
  act(() => target.dispatchEvent(event))
  return event
}

describe('MobileNav drawer gestures', () => {
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 300,
          bottom: 800,
          width: 300,
          height: 800,
          toJSON: () => undefined,
        }) as DOMRect,
    )
  })

  it('moves the drawer during pointer movement before release', () => {
    render(<MobileNav categories={categories} />)

    pointer('pointerdown', { x: 10, y: 100, time: 0 })
    pointer('pointermove', { x: 80, y: 101, time: 80 })

    const drawer = screen.getByRole('dialog')
    expect(drawer.style.getPropertyValue('--gesture-x')).toBe('-273.2px')
    expect(drawer.hasAttribute('data-dragging')).toBe(true)
    const overlay = drawer.previousElementSibling as HTMLElement | null
    expect(overlay?.style.getPropertyValue('--gesture-opacity')).toBe(
      String(70 / 343.2),
    )
    expect(overlay?.hasAttribute('data-dragging')).toBe(true)
  })

  it('keeps the enter animation disabled after a swipe settles open', async () => {
    render(<MobileNav categories={categories} />)

    const edge = document.querySelector('[data-drawer-edge]') as HTMLElement
    pointer('pointerdown', { x: 8, y: 120 }, edge)
    pointer('pointermove', { x: 220, y: 121 })
    pointer('pointerup', { x: 220, y: 121 })

    const drawer = screen.getByRole('dialog')
    const overlay = drawer.previousElementSibling as HTMLElement
    expect(drawer.hasAttribute('data-gesture-settling')).toBe(true)
    expect(overlay.hasAttribute('data-gesture-settling')).toBe(true)
    expect(
      drawer.classList.contains(
        'data-[gesture-settling]:data-[state=open]:animate-none',
      ),
    ).toBe(true)
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 320))
    })
    expect(drawer.hasAttribute('data-gesture-settling')).toBe(true)
  })

  it('reserves the opening edge for horizontal drawer gestures', () => {
    render(<MobileNav categories={categories} />)

    const edge = document.querySelector('[data-drawer-edge]')
    expect(edge).toBeTruthy()
    expect(edge?.parentElement).toBe(document.body)
    expect(edge?.classList.contains('touch-pan-y')).toBe(true)
    expect(edge?.classList.contains('touch-pinch-zoom')).toBe(true)

    pointer('pointerdown', { x: 8, y: 120 }, edge as HTMLElement)
    pointer('pointermove', { x: 80, y: 121 })
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('restores a closed drawer when the pointer gesture is cancelled', async () => {
    render(<MobileNav categories={categories} />)

    pointer('pointerdown', { x: 10, y: 100 })
    pointer('pointermove', { x: 80, y: 101 })
    pointer('pointercancel', { x: 80, y: 101 })

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('ignores a mouse pointer at the opening edge', () => {
    render(<MobileNav categories={categories} />)

    pointer('pointerdown', { x: 10, y: 100, pointerType: 'mouse' })
    pointer('pointermove', { x: 100, y: 101, pointerType: 'mouse' })

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the hamburger button and link navigation working', () => {
    render(<MobileNav categories={categories} />)

    fireEvent.click(screen.getByRole('button', { name: 'Открыть меню' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Состав' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not strand the drawer when a settling animation is only tapped', async () => {
    render(<MobileNav categories={categories} />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть меню' }))

    const drawer = screen.getByRole('dialog')
    pointer('pointerdown', { x: 200, y: 120 }, drawer)
    pointer('pointermove', { x: 20, y: 121 })
    pointer('pointerup', { x: 20, y: 121 })
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 40))
    })
    pointer('pointerdown', { x: 100, y: 120 }, drawer)
    pointer('pointerup', { x: 100, y: 120 }, drawer)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('rebases to the visible position after pausing during an opening animation', () => {
    render(<MobileNav categories={categories} />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть меню' }))

    const drawer = screen.getByRole('dialog')
    const overlay = drawer.previousElementSibling as HTMLElement
    pointer('pointerdown', { x: 100, y: 120 }, drawer)
    drawer.style.transform = 'matrix(1, 0, 0, 1, -150, 0)'
    overlay.style.opacity = '0.5'
    pointer('pointermove', { x: 120, y: 120 })

    expect(drawer.style.getPropertyValue('--gesture-x')).toBe('-150px')
    expect(overlay.style.getPropertyValue('--gesture-opacity')).toBe('0.5')
  })

  it('keeps a closing drawer available to a gesture begun during its animation', async () => {
    render(<MobileNav categories={categories} />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть меню' }))

    const drawer = screen.getByRole('dialog')
    pointer('pointerdown', { x: 220, y: 120 }, drawer)
    pointer('pointermove', { x: 180, y: 120 })
    pointer('pointerup', { x: 180, y: 120 })
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 40))
    })
    pointer('pointerdown', { x: 180, y: 120 }, drawer)
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 320))
    })

    expect(screen.getByRole('dialog')).toBeTruthy()
    pointer('pointermove', { x: 150, y: 120 })
    expect(drawer.style.getPropertyValue('--gesture-x')).not.toBe('-300px')
    pointer('pointercancel', { x: 150, y: 120 })
  })
})
