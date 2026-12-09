import { useEffect, type PropsWithChildren } from 'react'
import { useRouterState } from '@tanstack/react-router'
import yuanMoonPalace from '@/assets/yuan-moon-palace.png'
import { cn } from '@/lib/utils'
import { Header } from './header'

/** Страницы с иллюстрацией в полную силу: главная, вход и регистрация. */
const SHOWCASE_PATHS = ['/', '/login', '/register', '/reset-password']

const isShowcase = (pathname: string) =>
  SHOWCASE_PATHS.includes(pathname) || pathname.startsWith('/register/')

export function AppShell({
  children,
  splashVisible = false,
}: PropsWithChildren<{ splashVisible?: boolean }>) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const showcase = isShowcase(pathname)
  const wideEventPage = /^\/events\/[^/]+$/.test(pathname)
  const wideBroadcastPage = pathname === '/broadcast'
  const wideForgePage = pathname.startsWith('/forge/')
  const wideKhPage = pathname === '/kh'
  const wideArenaPage = pathname.startsWith('/arena/')
  const fullScreenBoardPage = pathname.startsWith('/clan/board/')
  const fullScreenYuanPage = pathname === '/forge/yuan'
  const mobileRatingPage = pathname === '/rating'
  useEffect(() => {
    const root = document.documentElement
    if (fullScreenYuanPage) {
      root.dataset.yuanFullscreen = 'true'
      root.style.setProperty('--image-yuan-screen', `url("${yuanMoonPalace}")`)
    } else {
      delete root.dataset.yuanFullscreen
      root.style.removeProperty('--image-yuan-screen')
    }
    return () => {
      delete root.dataset.yuanFullscreen
      root.style.removeProperty('--image-yuan-screen')
    }
  }, [fullScreenYuanPage])
  return (
    <div
      className={cn(
        'relative isolate flex min-h-svh flex-col',
        (fullScreenYuanPage || fullScreenBoardPage) &&
          'h-dvh min-h-0 w-screen max-w-[100vw] overflow-hidden',
        mobileRatingPage &&
          'max-[900px]:h-dvh max-[900px]:min-h-0 max-[900px]:overflow-hidden',
      )}
    >
      {/* Фон под шапкой: высота картинки — 55vw (110% ширины, пропорции 2:1),
          низ плавно уходит в цвет страницы, без резкой границы. На рабочих
          страницах — приглушённая полоса: иллюстрация не спорит с текстом.
          Обёртка обрезает фон по высоте страницы: картинка выше короткой
          страницы не добавляет прокрутку. Не `overflow-hidden` у корня —
          он сломал бы `sticky` колонок страницы события. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div
          className={cn(
            'absolute inset-x-0 top-0 bg-(image:--image-site) bg-size-[110%_auto] bg-position-[calc(50%-2vw)_95px] bg-no-repeat',
            wideArenaPage && 'hidden',
            showcase
              ? 'h-[calc(95px+55vw)] mask-b-from-70%'
              : 'h-[calc(95px+min(26vw,320px))] opacity-35 mask-b-from-0%',
          )}
        />
      </div>
      <a
        inert={splashVisible}
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main-content')?.focus()
        }}
        className="sr-only rounded-md bg-background px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
      >
        Перейти к содержимому
      </a>
      <Header inert={splashVisible} />
      <main
        id="main-content"
        tabIndex={-1}
        className={cn(
          'mx-auto w-full min-w-0 flex-1 px-[22px] py-14 outline-none max-sm:px-[14px] max-sm:py-9',
          wideArenaPage && 'pt-6 max-sm:pt-4',
          fullScreenYuanPage && 'min-h-0 !p-0',
          fullScreenBoardPage && 'min-h-0 !p-0 max-w-none',
          mobileRatingPage &&
            'max-[900px]:min-h-0 max-[900px]:overflow-hidden max-[900px]:flex max-[900px]:flex-col max-[900px]:!py-3',
          fullScreenBoardPage ||
            wideEventPage ||
            wideBroadcastPage ||
            wideForgePage ||
            wideKhPage ||
            wideArenaPage
            ? 'max-w-none px-[clamp(14px,3vw,56px)]'
            : 'max-w-[1240px]',
        )}
      >
        {children}
      </main>
      <footer
        inert={splashVisible}
        className={cn(
          'border-t border-border py-[25px] text-xs text-muted-foreground',
          (fullScreenYuanPage || fullScreenBoardPage) && 'hidden',
        )}
      >
        <div className="mx-auto flex w-full max-w-[1240px] flex-wrap justify-between gap-x-6 gap-y-1 px-[22px] max-sm:px-[14px]">
          <span>Murr клан</span>
          <span>Место, где собирается гильдия.</span>
        </div>
      </footer>
    </div>
  )
}
