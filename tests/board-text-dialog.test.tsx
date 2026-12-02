import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BoardTextDialog } from '../src/features/board/board-text-dialog.tsx'

vi.mock('../src/hooks/use-unsaved-changes-guard.tsx', () => ({
  useUnsavedChangesGuard: () => ({ dialog: null }),
}))

describe('board text dialog', () => {
  it('submits the entered label as a board text action', async () => {
    const onSubmit = vi
      .fn<(text: string) => Promise<boolean>>()
      .mockResolvedValue(true)
    const onOpenChange = vi.fn<(open: boolean) => void>()

    render(
      <BoardTextDialog open onOpenChange={onOpenChange} onSubmit={onSubmit} />,
    )

    fireEvent.change(screen.getByRole('textbox', { name: 'Текст надписи' }), {
      target: { value: 'Атака через мост' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Добавить надпись' }))

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith('Атака через мост'),
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
