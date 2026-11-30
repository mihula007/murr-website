import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PwaProvider } from '@/app/pwa/pwa-context'
import { PwaInstallControl } from '@/app/pwa/install-control'

const originalMatchMedia = window.matchMedia
const originalIsSecureContext = window.isSecureContext
const originalUserAgent = navigator.userAgent

function setBrowser({
  installed = false,
  userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120',
} = {}) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn<() => MediaQueryList>(
      () =>
        ({
          matches: installed,
          addEventListener:
            vi.fn<(type: string, listener: EventListener) => void>(),
          removeEventListener:
            vi.fn<(type: string, listener: EventListener) => void>(),
        }) as unknown as MediaQueryList,
    ),
  })
  Object.defineProperty(window, 'isSecureContext', {
    configurable: true,
    value: true,
  })
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: userAgent,
  })
}

function renderInstallControl() {
  return render(
    <PwaProvider>
      <PwaInstallControl />
    </PwaProvider>,
  )
}

function dispatchInstallPrompt(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', {
    cancelable: true,
  }) as Event & {
    prompt: () => Promise<void>
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
  }
  event.prompt = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  event.userChoice = Promise.resolve({ outcome })
  window.dispatchEvent(event)
  return event
}

describe('установка приложения Murr', () => {
  beforeEach(() => setBrowser())

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: originalMatchMedia,
    })
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: originalIsSecureContext,
    })
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent,
    })
  })

  it('вызывает штатную установку только после нажатия', async () => {
    renderInstallControl()
    const event = dispatchInstallPrompt('accepted')
    const button = await screen.findByRole('button', {
      name: 'Установить Murr',
    })

    expect(event.defaultPrevented).toBe(true)
    expect(event.prompt).not.toHaveBeenCalled()
    fireEvent.click(button)

    await waitFor(() => expect(event.prompt).toHaveBeenCalledOnce())
  })

  it('оставляет действие доступным после отказа браузерному предложению', async () => {
    renderInstallControl()
    const event = dispatchInstallPrompt('dismissed')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Установить Murr' }),
    )

    await waitFor(() => expect(event.prompt).toHaveBeenCalledOnce())
    expect(
      screen.getByRole('button', { name: 'Установить Murr' }),
    ).toBeVisible()
  })

  it('не показывает кнопку в уже установленном режиме', async () => {
    setBrowser({ installed: true })
    renderInstallControl()

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Установить Murr' }),
      ).not.toBeInTheDocument(),
    )
  })

  it('показывает инструкцию Safari на iPhone', async () => {
    setBrowser({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    })
    renderInstallControl()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Установить Murr' }),
    )

    expect(await screen.findByRole('dialog')).toHaveTextContent('Safari')
    expect(screen.getByRole('dialog')).toHaveTextContent('На экран Домой')
  })

  it('объясняет ручную установку в браузере без штатной кнопки', async () => {
    renderInstallControl()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Установить Murr' }),
    )

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'В меню браузера выберите установку приложения',
    )
  })
})
