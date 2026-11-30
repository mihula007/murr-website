import { Outlet } from '@tanstack/react-router'
import { PwaProvider } from '@/app/pwa/pwa-context'
import { PullToRefresh } from '@/app/pwa/pull-to-refresh'
import { SplashGate } from '@/app/splash/splash'
import { AppShell } from './app-shell'

/** Корневой макет: заставка, оболочка и текущий маршрут. */
export function RootLayout() {
  return (
    <PwaProvider>
      <PullToRefresh />
      <SplashGate>
        <AppShell>
          <Outlet />
        </AppShell>
      </SplashGate>
    </PwaProvider>
  )
}
