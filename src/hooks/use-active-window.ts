import { useEffect, useRef, useSyncExternalStore } from 'react'

function isActiveWindow() {
  return (
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible' &&
    document.hasFocus()
  )
}

function subscribe(onChange: () => void) {
  window.addEventListener('focus', onChange)
  window.addEventListener('blur', onChange)
  document.addEventListener('visibilitychange', onChange)

  return () => {
    window.removeEventListener('focus', onChange)
    window.removeEventListener('blur', onChange)
    document.removeEventListener('visibilitychange', onChange)
  }
}

export function useActiveWindow() {
  return useSyncExternalStore(subscribe, isActiveWindow, () => false)
}

export function useRefreshOnWindowActivation(
  active: boolean,
  enabled: boolean,
  refresh: () => unknown,
) {
  const previousActive = useRef(active)
  const firstEffect = useRef(true)

  useEffect(() => {
    if (firstEffect.current) {
      firstEffect.current = false
    } else if (!previousActive.current && active && enabled) {
      void refresh()
    }
    previousActive.current = active
  }, [active, enabled, refresh])

  return active
}
