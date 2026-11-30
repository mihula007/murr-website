import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PwaProvider } from '@/app/pwa/pwa-context'
import { PwaUpdateControl } from '@/app/pwa/update-control'
import { registerUnsavedForm } from '@/hooks/unsaved-changes-state'

function setupWaitingWorker() {
  const waiting = { postMessage: vi.fn() }
  const registration = {
    waiting,
    installing: null,
    addEventListener: vi.fn(),
  }
  const serviceWorker = {
    controller: null,
    register: vi.fn().mockResolvedValue(registration),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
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
