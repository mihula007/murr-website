export async function registerPwaServiceWorker() {
  if (
    typeof window === 'undefined' ||
    !window.isSecureContext ||
    !('serviceWorker' in navigator)
  ) {
    return null
  }

  return navigator.serviceWorker.register(
    `${import.meta.env.BASE_URL}service-worker.js`,
    { scope: import.meta.env.BASE_URL },
  )
}
