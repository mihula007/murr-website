import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from '@tanstack/react-router'
import { Menu } from 'lucide-react'
import { sumCounts, type NavCategory } from '@/app/navigation'
import { NavBadge } from '@/components/ui/nav-badge'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useActiveSection } from './use-active-section'
import {
  classifyGestureAxis,
  resolveDrawerDuration,
  shouldOpenDrawer,
  type GestureAxis,
} from './mobile-nav-gesture'

const sheetLinkClass =
  'flex min-h-11 items-center justify-between gap-3 rounded-md px-3 py-2.5 text-[16px] text-foreground no-underline hover:bg-secondary hover:text-highlight aria-[current=page]:bg-secondary aria-[current=page]:text-highlight aria-[current=page]:shadow-[inset_2px_0_0_var(--highlight-line)]'

type MobileNavProps = {
  categories: NavCategory[]
  counts?: Partial<Record<string, number>>
}

type GestureSample = { x: number; time: number }
type DrawerGesture = {
  pointerId: number
  startX: number
  startY: number
  width: number
  originOpen: boolean
  startProgress: number
  startOpacity: number
  progress: number
  axis: GestureAxis
  dragging: boolean
  samples: GestureSample[]
}

const clampProgress = (progress: number) => Math.min(1, Math.max(0, progress))

function applyGestureStyles(
  panel: HTMLElement | null,
  overlay: HTMLElement | null,
  width: number,
  progress: number,
  opacity: number,
  duration: number,
) {
  panel?.style.setProperty('--gesture-x', `${-width * (1 - progress)}px`)
  panel?.style.setProperty('--gesture-duration', `${duration}ms`)
  overlay?.style.setProperty('--gesture-opacity', String(opacity))
  overlay?.style.setProperty('--gesture-duration', `${duration}ms`)
}

function readTranslateX(element: HTMLElement) {
  const transform = getComputedStyle(element).transform
  if (!transform || transform === 'none') {
    return 0
  }
  const matrix = transform.match(/^matrix\((.+)\)$/)
  if (matrix) {
    return Number(matrix[1]?.split(',')[4] ?? 0) || 0
  }
  const matrix3d = transform.match(/^matrix3d\((.+)\)$/)
  if (matrix3d) {
    return Number(matrix3d[1]?.split(',')[12] ?? 0) || 0
  }
  const translate = transform.match(/translateX\((-?[\d.]+)px\)/)
  return translate ? Number(translate[1]) : 0
}

function readOpacity(element: HTMLElement, fallback: number) {
  const opacity = Number.parseFloat(getComputedStyle(element).opacity)
  return Number.isFinite(opacity) ? opacity : fallback
}

/**
 * Мобильная навигация до `lg`: бургер открывает боковую панель. Если у роли
 * нет внутренних разделов, бургер не нужен — в шапке остаются логотип и вход.
 */
export function MobileNav({ categories, counts }: MobileNavProps) {
  // Меню помнит адрес, на котором его открыли: переход назад/вперёд или по
  // ссылке со страницы закрывает его, не оставляя панель поверх новой страницы.
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const { pathname, section: active } = useActiveSection()
  const [dragging, setDragging] = useState(false)
  const [gestureSettling, setGestureSettling] = useState(false)
  const drawerRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const gestureRef = useRef<DrawerGesture | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const settleTimerRef = useRef<number | null>(null)
  const clickResetTimerRef = useRef<number | null>(null)
  const suppressClickRef = useRef(false)
  const openRef = useRef(false)
  const draggingRef = useRef(false)
  const open = openedAt === pathname

  const setDrawerElement = useCallback((element: HTMLDivElement | null) => {
    drawerRef.current = element
    const gesture = gestureRef.current
    if (!element || !gesture?.dragging) {
      return
    }
    applyGestureStyles(
      element,
      overlayRef.current,
      gesture.width,
      gesture.progress,
      clampProgress(
        gesture.startOpacity + gesture.progress - gesture.startProgress,
      ),
      220,
    )
  }, [])

  const setOverlayElement = useCallback((element: HTMLDivElement | null) => {
    overlayRef.current = element
    const gesture = gestureRef.current
    if (!element || !gesture?.dragging) {
      return
    }
    element.style.setProperty(
      '--gesture-opacity',
      String(
        clampProgress(
          gesture.startOpacity + gesture.progress - gesture.startProgress,
        ),
      ),
    )
    element.style.setProperty('--gesture-duration', '220ms')
  }, [])

  const setOpen = useCallback(
    (next: boolean) => {
      openRef.current = next
      setOpenedAt(next ? pathname : null)
    },
    [pathname],
  )

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = null
      }
      gestureRef.current = null
      setDragging(false)
      setGestureSettling(false)
      draggingRef.current = false
      setOpen(next)
    },
    [setOpen],
  )

  useEffect(() => {
    if (categories.length === 0) {
      return
    }

    const panelWidth = () =>
      drawerRef.current?.getBoundingClientRect().width ||
      Math.min(window.innerWidth * 0.88, 360)

    const clearCloseTimer = () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }

    const beginGesture = (event: PointerEvent) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false
      }
      if (
        event.pointerType !== 'touch' ||
        event.isPrimary === false ||
        (event.button !== undefined && event.button !== 0) ||
        window.innerWidth >= 1024 ||
        gestureRef.current
      ) {
        return
      }

      const panel = drawerRef.current
      const target = event.target
      const insidePanel =
        openRef.current &&
        panel !== null &&
        target instanceof Node &&
        panel.contains(target)
      if (
        openRef.current ? !insidePanel : event.clientX > 25 || event.clientX < 0
      ) {
        return
      }

      const width = panelWidth()
      const initialTranslate = panel ? readTranslateX(panel) : -width
      const startProgress = panel
        ? clampProgress((width + initialTranslate) / width)
        : 0
      const startOpacity = overlayRef.current
        ? readOpacity(overlayRef.current, startProgress)
        : startProgress
      const initialTime = event.timeStamp
      gestureRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        width,
        originOpen: openRef.current,
        startProgress,
        startOpacity,
        progress: startProgress,
        axis: 'pending',
        dragging: false,
        samples: [{ x: event.clientX, time: initialTime }],
      }
      suppressClickRef.current = false
      if (clickResetTimerRef.current !== null) {
        window.clearTimeout(clickResetTimerRef.current)
        clickResetTimerRef.current = null
      }
    }

    const moveGesture = (event: PointerEvent) => {
      const gesture = gestureRef.current
      if (!gesture || event.pointerId !== gesture.pointerId) {
        return
      }

      let deltaX = event.clientX - gesture.startX
      const deltaY = event.clientY - gesture.startY
      if (gesture.axis === 'pending') {
        gesture.axis = classifyGestureAxis(deltaX, deltaY)
        if (gesture.axis === 'pending') {
          return
        }
        if (gesture.axis === 'vertical') {
          gestureRef.current = null
          return
        }
        if (!gesture.originOpen && deltaX <= 0) {
          gestureRef.current = null
          return
        }
        if (drawerRef.current) {
          const currentProgress = clampProgress(
            (gesture.width + readTranslateX(drawerRef.current)) / gesture.width,
          )
          const currentOpacity = overlayRef.current
            ? readOpacity(overlayRef.current, currentProgress)
            : currentProgress
          gesture.startX = event.clientX
          gesture.startProgress = currentProgress
          gesture.startOpacity = currentOpacity
          gesture.progress = currentProgress
          deltaX = 0
        }
      }
      if (gesture.axis !== 'horizontal') {
        return
      }

      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = null
      }
      setGestureSettling(false)
      clearCloseTimer()
      if (event.cancelable) {
        event.preventDefault()
      }
      gesture.dragging = true
      drawerRef.current?.setAttribute('data-dragging', '')
      overlayRef.current?.setAttribute('data-dragging', '')
      const progress = clampProgress(
        gesture.startProgress + deltaX / gesture.width,
      )
      const opacity = clampProgress(
        gesture.startOpacity + deltaX / gesture.width,
      )
      gesture.progress = progress
      const time = event.timeStamp
      gesture.samples.push({ x: event.clientX, time })
      gesture.samples = gesture.samples.filter(
        (sample) => time - sample.time <= 120,
      )

      if (!openRef.current) {
        setOpen(true)
      }
      if (!draggingRef.current) {
        draggingRef.current = true
        setDragging(true)
      }
      applyGestureStyles(
        drawerRef.current,
        overlayRef.current,
        gesture.width,
        progress,
        opacity,
        220,
      )
    }

    const settleGesture = (
      gesture: DrawerGesture,
      targetOpen: boolean,
      velocityX: number,
    ) => {
      const remaining =
        Math.abs((targetOpen ? 1 : 0) - gesture.progress) * gesture.width
      const duration = resolveDrawerDuration(remaining, velocityX)
      setDragging(false)
      setGestureSettling(true)
      draggingRef.current = false
      if (drawerRef.current) {
        drawerRef.current.removeAttribute('data-dragging')
      }
      overlayRef.current?.removeAttribute('data-dragging')

      const closeWhenIdle = () => {
        closeTimerRef.current = null
        if (gestureRef.current) {
          closeTimerRef.current = window.setTimeout(closeWhenIdle, 50)
          return
        }
        setGestureSettling(false)
        setOpen(false)
      }

      window.requestAnimationFrame(() => {
        applyGestureStyles(
          drawerRef.current,
          overlayRef.current,
          gesture.width,
          targetOpen ? 1 : 0,
          targetOpen ? 1 : 0,
          duration,
        )

        if (targetOpen) {
          setOpen(true)
          settleTimerRef.current = window.setTimeout(() => {
            settleTimerRef.current = null
            setGestureSettling(false)
          }, duration)
        } else {
          clearCloseTimer()
          closeTimerRef.current = window.setTimeout(closeWhenIdle, duration)
        }
      })
    }

    const endGesture = (event: PointerEvent) => {
      const gesture = gestureRef.current
      if (!gesture || event.pointerId !== gesture.pointerId) {
        return
      }
      if (event.type === 'pointerup' && gesture.axis === 'horizontal') {
        const time = event.timeStamp
        gesture.samples.push({ x: event.clientX, time })
        gesture.samples = gesture.samples.filter(
          (sample) => time - sample.time <= 120,
        )
      }
      gestureRef.current = null
      if (!gesture.dragging) {
        return
      }

      const firstSample = gesture.samples[0]
      const lastSample = gesture.samples.at(-1)
      const elapsed =
        firstSample && lastSample ? lastSample.time - firstSample.time : 0
      const velocityX =
        firstSample && lastSample && elapsed > 0
          ? (lastSample.x - firstSample.x) / elapsed
          : 0
      const targetOpen =
        event.type === 'pointercancel'
          ? gesture.originOpen
          : shouldOpenDrawer(gesture.progress, velocityX)
      settleGesture(gesture, targetOpen, velocityX)
      suppressClickRef.current = true
      clickResetTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false
        clickResetTimerRef.current = null
      }, 500)
    }

    const handleClick = (event: MouseEvent) => {
      if (!suppressClickRef.current) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      suppressClickRef.current = false
      if (clickResetTimerRef.current !== null) {
        window.clearTimeout(clickResetTimerRef.current)
        clickResetTimerRef.current = null
      }
    }

    const clearClickSuppression = () => {
      suppressClickRef.current = false
    }

    const onUp = (event: PointerEvent) => endGesture(event)
    window.addEventListener('pointerdown', beginGesture, { passive: true })
    window.addEventListener('pointermove', moveGesture, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('click', handleClick, true)
    window.addEventListener('keydown', clearClickSuppression)
    return () => {
      window.removeEventListener('pointerdown', beginGesture)
      window.removeEventListener('pointermove', moveGesture)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('click', handleClick, true)
      window.removeEventListener('keydown', clearClickSuppression)
      clearCloseTimer()
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = null
      }
      if (clickResetTimerRef.current !== null) {
        window.clearTimeout(clickResetTimerRef.current)
      }
    }
  }, [categories.length, setOpen])

  useEffect(() => {
    openRef.current = open
    if (!open) {
      gestureRef.current = null
      draggingRef.current = false
    }
  }, [open])

  if (categories.length === 0) {
    return null
  }
  const close = () => handleOpenChange(false)

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger
        className="relative -ml-2 grid size-[42px] flex-none cursor-pointer place-items-center rounded-lg border border-transparent bg-transparent text-foreground hover:border-border-strong hover:bg-secondary hover:text-highlight data-[state=open]:border-border-strong data-[state=open]:bg-secondary data-[state=open]:text-highlight lg:hidden"
        aria-label="Открыть меню"
      >
        <Menu aria-hidden="true" size={22} />
        <NavBadge
          dot
          count={sumCounts(
            categories.flatMap((category) => category.sections),
            counts,
          )}
          className="pointer-events-none absolute top-1.5 right-1.5 ring-2 ring-surface-header"
        />
      </SheetTrigger>
      {createPortal(
        <div
          aria-hidden="true"
          className="fixed inset-y-0 left-0 z-50 w-[25px] touch-pan-y touch-pinch-zoom lg:hidden"
          data-drawer-edge
        />,
        document.body,
      )}
      <SheetContent
        contentRef={setDrawerElement}
        overlayRef={setOverlayElement}
        gestureEnabled
        isDragging={dragging}
        isGestureSettling={gestureSettling}
        closeLabel="Закрыть меню"
      >
        <SheetTitle className="uppercase">Murr клан</SheetTitle>
        <SheetDescription className="sr-only">Разделы сайта</SheetDescription>
        <nav aria-label="Мобильная навигация" className="grid gap-5">
          <Link
            to="/"
            className={sheetLinkClass}
            aria-current={pathname === '/' ? 'page' : undefined}
            onClick={close}
          >
            Главная
          </Link>
          {categories.map((category) => (
            <section
              key={category.id}
              aria-labelledby={`mobile-nav-${category.id}`}
              className="grid gap-1"
            >
              <h2
                id={`mobile-nav-${category.id}`}
                className="relative m-0 px-3 py-1 font-sans text-xs font-semibold text-muted-foreground data-active:text-primary"
                data-active={active?.category === category.id ? '' : undefined}
              >
                {category.label}
              </h2>
              {category.sections.map((section) => (
                <Link
                  key={section.id}
                  to={section.path}
                  className={sheetLinkClass}
                  aria-current={active?.id === section.id ? 'page' : undefined}
                  onClick={close}
                >
                  {section.label}
                  <NavBadge count={counts?.[section.id]} />
                </Link>
              ))}
            </section>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  )
}
