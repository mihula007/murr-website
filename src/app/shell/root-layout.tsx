import { useState } from 'react'
import { Outlet } from '@tanstack/react-router'
import { PwaProvider } from '@/app/pwa/pwa-context'
import { PullToRefresh } from '@/app/pwa/pull-to-refresh'
import { SplashGate } from '@/app/splash/splash'
import { readLastActivity, shouldShowSplash } from '@/app/splash/splash-timing'
import { AppShell } from './app-shell'

/** Корневой макет: заставка, оболочка и текущий маршрут. */
export function RootLayout() {
  const [splashVisible, setSplashVisible] = useState(() =>
    shouldShowSplash(Date.now(), readLastActivity()),
  )
  return (
    <PwaProvider>
      <PullToRefresh />
      <AppShell splashVisible={splashVisible}>
        <SplashGate onVisibilityChange={setSplashVisible}>
          <Outlet />
        </SplashGate>
      </AppShell>
    </PwaProvider>
  )
}
