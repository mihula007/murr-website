import { Outlet } from '@tanstack/react-router'
import { PwaProvider } from '@/app/pwa/pwa-context'
import { SplashGate } from '@/app/splash/splash'
import { AppShell } from './app-shell'

/** Корневой макет: заставка, оболочка и текущий маршрут. */
export function RootLayout() {
  return (
    <PwaProvider>
      <SplashGate>
        <AppShell>
          <Outlet />
        </AppShell>
      </SplashGate>
    </PwaProvider>
  )
}
