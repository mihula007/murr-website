import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BoardChatPanel } from '@/features/board/board-chat-panel'
import { renderWithRouter } from './support/render-with-router'

describe('BoardChatPanel', () => {
  it('keeps message history in a bounded internal scrolling region', async () => {
    await renderWithRouter(
      <BoardChatPanel
        messages={[]}
        online={[]}
        loading={false}
        failed={false}
        sending={false}
        onSend={vi.fn<() => Promise<void>>()}
        onRetry={vi.fn<() => void>()}
      />,
      { path: '/clan/board/session' },
    )

    expect(screen.getByRole('complementary')).toHaveClass('h-full', 'min-h-0')
    expect(
      screen.getByRole('log', { name: 'Сообщения обсуждения' }),
    ).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto')
  })
})
