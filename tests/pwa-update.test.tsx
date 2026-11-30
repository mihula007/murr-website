import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PwaProvider } from '@/app/pwa/pwa-context'
import { PwaUpdateControl } from '@/app/pwa/update-control'
import { registerUnsavedForm } from '@/hooks/unsaved-changes-state'

function setupWaitingWorker() {
  const waiting = { postMessage: vi.fn<(message: string) => void>() }
  const registration = {
    waiting,
    installing: null,
    addEventListener: vi.fn<(type: string, listener: EventListener) => void>(),
  }
  const serviceWorker = {
    controller: null,
    register: vi
      .fn<() => Promise<typeof registration>>()
      .mockResolvedValue(registration),
    addEventListener: vi.fn<(type: string, listener: EventListener) => void>(),
    removeEventListener:
      vi.fn<(type: string, listener: EventListener) => void>(),
  }
  Object.defineProperty(window, 'isSecureContext', {
    configurable: true,
    value: true,
  })
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: serviceWorker,
  })
  return { waiting, serviceWorker }
}

describe('безопасное обновление Murr', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.restoreAllMocks()
  })

  it('не активирует ожидающее обновление, пока форма не сохранена', async () => {
    const { waiting } = setupWaitingWorker()
    const removeDirty = registerUnsavedForm(Symbol('form'))
    render(
      <PwaProvider>
        <PwaUpdateControl />
      </PwaProvider>,
    )
    const button = await screen.findByRole('button', { name: 'Обновить Murr' })

    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(waiting.postMessage).not.toHaveBeenCalled()

    removeDirty()
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    expect(waiting.postMessage).toHaveBeenCalledWith('CHECK_AND_SKIP_WAITING')
  })
})
