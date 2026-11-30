import { describe, expect, it, vi } from 'vitest'
import { createServiceWorkerSource } from '@/app/pwa/pwa-build'

function makeWorker(source: string) {
  const listeners = new Map<string, (event: never) => void>()
  const cache = { addAll: vi.fn(async () => undefined), match: vi.fn() }
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ['murr-static-old', 'other-cache']),
    delete: vi.fn(async () => true),
    match: vi.fn(async () => ({ offline: true })),
  }
  const self = {
    registration: { scope: 'https://pwmurr.ru/' },
    location: { origin: 'https://pwmurr.ru' },
    addEventListener: (type: string, listener: (event: never) => void) =>
      listeners.set(type, listener),
    skipWaiting: vi.fn(async () => undefined),
  }
  const fetcher = vi.fn(async () => ({ online: true }))
  new Function('self', 'caches', 'fetch', 'URL', source)(
    self,
    caches,
    fetcher,
    URL,
  )

  return { listeners, cache, caches, self, fetcher }
}

describe('Service Worker Murr', () => {
  it('кэширует только список файлов текущей сборки и офлайн-страницу', async () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html', './assets/app.js']),
    )
    let pending: Promise<void> | undefined

    worker.listeners.get('install')?.({
      waitUntil: (promise: Promise<void>) => (pending = promise),
    } as never)
    await pending

    expect(worker.cache.addAll).toHaveBeenCalledWith([
      'https://pwmurr.ru/index.html',
      'https://pwmurr.ru/assets/app.js',
      'https://pwmurr.ru/manifest.webmanifest',
      'https://pwmurr.ru/icons/murr-192.png',
      'https://pwmurr.ru/icons/murr-512.png',
      'https://pwmurr.ru/icons/murr-maskable-512.png',
      'https://pwmurr.ru/icons/apple-touch-icon.png',
      'https://pwmurr.ru/offline.html',
    ])
    expect(worker.fetcher).not.toHaveBeenCalled()
  })

  it('сетевой маршрут API не перехватывается и не читается из кэша', () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
    )
    const event = {
      request: {
        url: 'https://pwmurr.ru/functions/v1/api/account/me',
        method: 'GET',
        mode: 'cors',
      },
      respondWith: vi.fn(),
    }

    worker.listeners.get('fetch')?.(event as never)

    expect(event.respondWith).not.toHaveBeenCalled()
    expect(worker.caches.match).not.toHaveBeenCalled()
  })

  it('при недоступной сети показывает сохранённую страницу Murr', async () => {
    const offlinePage = { offline: true }
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
    )
    worker.fetcher.mockRejectedValueOnce(new Error('offline'))
    worker.caches.match.mockResolvedValueOnce(offlinePage)
    let response: unknown

    worker.listeners.get('fetch')?.({
      request: {
        url: 'https://pwmurr.ru/',
        method: 'GET',
        mode: 'navigate',
      },
      respondWith: (promise: Promise<unknown>) =>
        (response = promise),
    } as never)

    await expect(response).resolves.toBe(offlinePage)
    expect(worker.caches.match).toHaveBeenCalledWith(
      'https://pwmurr.ru/offline.html',
    )
  })

  it('удаляет старые версии своего кэша при активации', async () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
    )
    let pending: Promise<void> | undefined

    worker.listeners.get('activate')?.({
      waitUntil: (promise: Promise<void>) => (pending = promise),
    } as never)
    await pending

    expect(worker.caches.delete).toHaveBeenCalledWith('murr-static-old')
    expect(worker.caches.delete).not.toHaveBeenCalledWith('other-cache')
  })

  it('ожидает явной команды перед активацией новой версии', () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
    )
    const listener = worker.listeners.get('message')

    listener?.({ data: 'SKIP_WAITING' } as never)
    expect(worker.self.skipWaiting).toHaveBeenCalledOnce()

    worker.self.skipWaiting.mockClear()
    listener?.({ data: 'OTHER' } as never)
    expect(worker.self.skipWaiting).not.toHaveBeenCalled()
  })
})
