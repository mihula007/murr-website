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
  const cache = {
    addAll: vi.fn<(urls: string[]) => Promise<void>>(async () => undefined),
    match: vi.fn<(request?: unknown) => Promise<unknown>>(
      async () => undefined,
    ),
  }
  const client = {
    postMessage: vi.fn<
      (message: { type?: string }, ports?: FakePort[]) => void
    >((message, ports) => {
      if (message.type === 'PWA_CHECK_DIRTY') {
        ports?.[0]?.postMessage({ safe: clientSafe })
      }
    }),
  }
  const caches = {
    open: vi.fn<() => Promise<typeof cache>>(async () => cache),
    keys: vi.fn<() => Promise<string[]>>(async () => [
      'murr-static-old',
      'other-cache',
    ]),
    delete: vi.fn<(name: string) => Promise<boolean>>(async () => true),
    match: vi.fn<(request: unknown) => Promise<unknown>>(async () => ({
      offline: true,
    })),
  }
  const self = {
    registration: {
      scope: 'https://pwmurr.ru/',
      showNotification: vi.fn<
        (
          title: string,
          options: { body: string; data: { path: string } },
        ) => Promise<void>
      >(async () => undefined),
    },
    location: { origin: 'https://pwmurr.ru' },
    addEventListener: (type: string, listener: (event: never) => void) =>
      listeners.set(type, listener),
    skipWaiting: vi.fn<() => Promise<void>>(async () => undefined),
    clients: {
      matchAll: vi.fn<() => Promise<unknown[]>>(async () => [client]),
      claim: vi.fn<() => Promise<void>>(async () => undefined),
      openWindow: vi.fn<(url: string) => Promise<void>>(async () => undefined),
    },
  }
  const fetcher = vi.fn<() => Promise<{ online: boolean }>>(async () => ({
    online: true,
  }))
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
      respondWith: vi.fn<(response: Promise<unknown>) => void>(),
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
      respondWith: (promise: Promise<unknown>) => (response = promise),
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
    expect(worker.self.clients.claim).toHaveBeenCalledOnce()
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

  it('показывает нейтральный push и ведёт к hash-странице объекта', async () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
    )
    let pending: Promise<void> | undefined
    worker.listeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Murr',
          body: 'Новое событие.',
          target: { kind: 'event', id: 'event-1' },
        }),
      },
      waitUntil: (promise: Promise<void>) => (pending = promise),
    } as never)
    await pending
    const options = worker.self.registration.showNotification.mock.calls[0]?.[1]
    expect(options?.body).toBe('Новое событие.')
    expect(options?.data.path).toBe('https://pwmurr.ru/#/events/event-1')
  })

  it('не использует ссылку из данных уведомления, если она ведёт за пределы сайта', async () => {
    const worker = makeWorker(
      createServiceWorkerSource('abc123', ['./index.html']),
    )
    const navigate = vi.fn<(url: string) => Promise<unknown>>(
      async () => undefined,
    )
    const focus = vi.fn<() => Promise<void>>(async () => undefined)
    const client = { navigate, focus }
    worker.self.clients.matchAll.mockResolvedValueOnce([client] as never)
    let pending: Promise<void> | undefined
    worker.listeners.get('notificationclick')?.({
      notification: {
        close: vi.fn<() => void>(),
        data: { path: 'https://evil.example/' },
      },
      waitUntil: (promise: Promise<void>) => (pending = promise),
    } as never)
    await pending
    expect(navigate).toHaveBeenCalledWith('https://pwmurr.ru/#/')
    expect(focus).toHaveBeenCalledOnce()
  })
})
