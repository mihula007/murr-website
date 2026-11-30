import { describe, expect, it, vi } from 'vitest'
import { createServiceWorkerSource } from '@/app/pwa/pwa-build'

class FakePort {
  peer: FakePort | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null

  postMessage(data: unknown) {
    queueMicrotask(() => this.peer?.onmessage?.({ data }))
  }

  close() {}
}

class FakeMessageChannel {
  port1 = new FakePort()
  port2 = new FakePort()

  constructor() {
    this.port1.peer = this.port2
    this.port2.peer = this.port1
  }
}

function makeWorker(source: string, clientSafe = true) {
  const listeners = new Map<string, (event: never) => void>()
  const cache = { addAll: vi.fn(async () => undefined), match: vi.fn() }
  const client = {
    postMessage: vi.fn((message: { type?: string }, ports?: FakePort[]) => {
      if (message.type === 'PWA_CHECK_DIRTY') {
        ports?.[0]?.postMessage({ safe: clientSafe })
      }
    }),
  }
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
    clients: { matchAll: vi.fn(async () => [client]) },
  }
  const fetcher = vi.fn(async () => ({ online: true }))
  new Function('self', 'caches', 'fetch', 'URL', 'MessageChannel', source)(
    self,
    caches,
    fetcher,
    URL,
    FakeMessageChannel,
  )

  return { listeners, cache, caches, self, fetcher, client }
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

  it('ожидает явную команду и проверку чистых вкладок перед активацией', async () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
    )
    const listener = worker.listeners.get('message')
    let pending: Promise<void> | undefined

    listener?.({
      data: 'CHECK_AND_SKIP_WAITING',
      waitUntil: (promise: Promise<void>) => (pending = promise),
    } as never)
    await pending

    expect(worker.client.postMessage).toHaveBeenCalledWith(
      { type: 'PWA_CHECK_DIRTY' },
      expect.any(Array),
    )
    expect(worker.self.skipWaiting).toHaveBeenCalledOnce()
  })

  it('не активирует обновление, пока хотя бы одна вкладка не ответила безопасно', async () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
      false,
    )
    let pending: Promise<void> | undefined

    worker.listeners.get('message')?.({
      data: 'CHECK_AND_SKIP_WAITING',
      waitUntil: (promise: Promise<void>) => (pending = promise),
    } as never)
    await pending

    expect(worker.self.skipWaiting).not.toHaveBeenCalled()
    expect(worker.client.postMessage).toHaveBeenCalledWith({
      type: 'PWA_UPDATE_BLOCKED',
    })
  })
})
