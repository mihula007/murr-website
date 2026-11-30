import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react'
import {
  isAnyUnsavedFormDirty,
  subscribeUnsavedFormChanges,
} from '@/hooks/unsaved-changes-state'
import { registerPwaServiceWorker } from './register-service-worker'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type InstallHelp = 'ios' | 'browser' | null

type PwaContextValue = {
  installed: boolean
  installHelp: InstallHelp
  closeInstallHelp: () => void
  requestInstall: () => Promise<void>
  updateAvailable: boolean
  updateBlocked: boolean
  hasUnsavedChanges: boolean
  activateUpdate: () => void
}

const PwaContext = createContext<PwaContextValue | null>(null)

function isAppleMobile() {
  const userAgent = navigator.userAgent
  return (
    /iPhone|iPad|iPod/i.test(userAgent) ||
    (userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  )
}

export function PwaProvider({ children }: PropsWithChildren) {
  const [installed, setInstalled] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(
    null,
  )
  const [installHelp, setInstallHelp] = useState<InstallHelp>(null)
  const [registration, setRegistration] =
    useState<ServiceWorkerRegistration | null>(null)
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [updateBlocked, setUpdateBlocked] = useState(false)
  const hasUnsavedChanges = useSyncExternalStore(
    subscribeUnsavedFormChanges,
    isAnyUnsavedFormDirty,
    () => false,
  )

  useEffect(() => {
    const displayMode = window.matchMedia?.('(display-mode: standalone)')
    const updateInstalledState = () => {
      const iOSStandalone =
        (navigator as Navigator & { standalone?: boolean }).standalone === true
      setInstalled(Boolean(displayMode?.matches || iOSStandalone))
    }
    const captureInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const markInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
      setInstallHelp(null)
    }

    updateInstalledState()
    displayMode?.addEventListener('change', updateInstalledState)
    window.addEventListener('beforeinstallprompt', captureInstallPrompt)
    window.addEventListener('appinstalled', markInstalled)

    let disposed = false
    let registered: ServiceWorkerRegistration | null = null
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'PWA_CHECK_DIRTY') {
        event.ports[0]?.postMessage({ safe: !isAnyUnsavedFormDirty() })
      }
      if (event.data?.type === 'PWA_UPDATE_BLOCKED') {
        setUpdateBlocked(true)
      }
    }
    const onControllerChange = () => {
      if (!registered?.active) {
        return
      }
      setUpdateAvailable(false)
      if (!isAnyUnsavedFormDirty()) {
        window.location.reload()
        return
      }
      setUpdateBlocked(true)
      const unsubscribe = subscribeUnsavedFormChanges(() => {
        if (isAnyUnsavedFormDirty()) {
          return
        }
        unsubscribe()
        window.location.reload()
      })
    }

    const serviceWorker =
      'serviceWorker' in navigator ? navigator.serviceWorker : null
    const hadController = Boolean(serviceWorker?.controller)
    serviceWorker?.addEventListener('message', onMessage)
    if (hadController) {
      serviceWorker?.addEventListener('controllerchange', onControllerChange)
    }

    void registerPwaServiceWorker()
      .then((nextRegistration) => {
        if (!nextRegistration || disposed) {
          return
        }
        registered = nextRegistration
        setRegistration(nextRegistration)
        setUpdateAvailable(Boolean(nextRegistration.waiting))
        nextRegistration.addEventListener('updatefound', () => {
          const installing = nextRegistration.installing
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed' && serviceWorker?.controller) {
              setUpdateAvailable(true)
            }
          })
        })
      })
      .catch(() => undefined)

    return () => {
      disposed = true
      displayMode?.removeEventListener('change', updateInstalledState)
      window.removeEventListener('beforeinstallprompt', captureInstallPrompt)
      window.removeEventListener('appinstalled', markInstalled)
      serviceWorker?.removeEventListener('message', onMessage)
      if (hadController) {
        serviceWorker?.removeEventListener(
          'controllerchange',
          onControllerChange,
        )
      }
    }
  }, [])

  const requestInstall = useCallback(async () => {
    if (installPrompt) {
      setInstallPrompt(null)
      try {
        await installPrompt.prompt()
        const choice = await installPrompt.userChoice
        if (choice.outcome === 'accepted') {
          setInstalled(true)
        }
      } catch {
        setInstallHelp(isAppleMobile() ? 'ios' : 'browser')
      }
      return
    }
    setInstallHelp(isAppleMobile() ? 'ios' : 'browser')
  }, [installPrompt])

  const activateUpdate = useCallback(() => {
    if (hasUnsavedChanges) {
      return
    }
    if (!registration?.waiting) {
      return
    }
    setUpdateBlocked(false)
    registration.waiting.postMessage('CHECK_AND_SKIP_WAITING')
  }, [hasUnsavedChanges, registration])

  const value = useMemo<PwaContextValue>(
    () => ({
      installed,
      installHelp,
      closeInstallHelp: () => setInstallHelp(null),
      requestInstall,
      updateAvailable,
      updateBlocked,
      hasUnsavedChanges,
      activateUpdate,
    }),
    [
      installed,
      installHelp,
      requestInstall,
      updateAvailable,
      updateBlocked,
      hasUnsavedChanges,
      activateUpdate,
    ],
  )

  return <PwaContext value={value}>{children}</PwaContext>
}

export function usePwa() {
  const value = useContext(PwaContext)
  if (!value) {
    throw new Error('usePwa должен использоваться внутри PwaProvider')
  }
  return value
}
