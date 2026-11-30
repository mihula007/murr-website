import { useEffect } from 'react'

const MOBILE_TOUCH_QUERY = '(max-width: 40rem) and (pointer: coarse)'
const PULL_DISTANCE_PX = 80

type TouchPoint = { clientX: number; clientY: number }

type TouchEventLike = Event & {
  touches: TouchPoint[]
  changedTouches: TouchPoint[]
}

function isMobileTouchScreen() {
  return window.matchMedia(MOBILE_TOUCH_QUERY).matches
}

function isInputOrControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  return Boolean(
    target.closest(
      'input, textarea, select, button, a, [contenteditable="true"], [role="button"], [role="dialog"], [data-pull-refresh-ignore]',
    ),
  )
}

function isScrolledContainer(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  let element: Element | null = target
  while (element && element !== document.documentElement) {
    const style = window.getComputedStyle(element)
    const canScroll = /^(auto|scroll|overlay)$/.test(style.overflowY)
    if (
      canScroll &&
      element.scrollHeight > element.clientHeight &&
      element.scrollTop > 0
    ) {
      return true
    }
    element = element.parentElement
  }
  return false
}

const reloadPage = () => window.location.reload()

/** Обновляет текущую страницу жестом вниз только на сенсорном телефоне. */
export function PullToRefresh({
  onRefresh = reloadPage,
}: {
  onRefresh?: () => void
}) {
  useEffect(() => {
    let start: { x: number; y: number } | null = null

    const onTouchStart = (event: Event) => {
      const touchEvent = event as TouchEventLike
      const touch = touchEvent.touches[0]
      if (
        touchEvent.touches.length !== 1 ||
        !touch ||
        !isMobileTouchScreen() ||
        window.scrollY > 0 ||
        document.documentElement.scrollTop > 0 ||
        isInputOrControl(event.target) ||
        isScrolledContainer(event.target)
      ) {
        start = null
        return
      }
      start = { x: touch.clientX, y: touch.clientY }
    }

    const onTouchEnd = (event: Event) => {
      const touchEvent = event as TouchEventLike
      const touch = touchEvent.changedTouches[0]
      if (!start || !touch || touchEvent.changedTouches.length !== 1) {
        start = null
        return
      }
      const deltaY = touch.clientY - start.y
      const deltaX = Math.abs(touch.clientX - start.x)
      start = null
      if (deltaY >= PULL_DISTANCE_PX && deltaY > deltaX * 1.3) {
        onRefresh()
      }
    }

    document.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchend', onTouchEnd, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchend', onTouchEnd)
    }
  }, [onRefresh])

  return null
}
