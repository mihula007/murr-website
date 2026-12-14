import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { KH_QUEUE_IDS, KH_QUEUE_LABELS } from '@contracts/kh'
import type { KhQueueEntry, KhQueueId } from '@contracts/kh'
import {
  KhQueueBoard,
  type KhQueueBoardData,
} from '@/features/kh-queues/kh-queue-board'

const SELF = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'

function boardData(
  overrides: Partial<KhQueueBoardData> = {},
): KhQueueBoardData {
  return {
    ...Object.fromEntries(
      KH_QUEUE_IDS.map((queueKey) => [queueKey, { items: [], hasMore: false }]),
    ),
    ...overrides,
  } as KhQueueBoardData
}

function entry(id: string, userId: string, gameNickname: string): KhQueueEntry {
  return { id, userId, gameNickname, autoRejoin: false, isMarked: false }
}

function renderBoard(
  role: 'member' | 'officer' | 'master' | 'admin' = 'member',
  queues = boardData(),
  limits = { maxActiveQueues: 14, activeQueueCount: 0 },
) {
  return render(
    <KhQueueBoard
      queues={queues}
      accessRole={role}
      userId={SELF}
      paging={{
        hasMore: false,
        loadingMore: false,
        loadError: false,
        onLoadMore: () => undefined,
      }}
      onJoin={() => undefined}
      onLeave={() => undefined}
      onIssue={() => undefined}
      {...limits}
    />,
  )
}

describe('KhQueueBoard', () => {
  it('shows the mark title and removes only the selected mark', async () => {
    const onToggleMark =
      vi.fn<
        (queueKey: KhQueueId, entry: KhQueueEntry, markId?: string) => void
      >()
    const markedEntry = {
      ...entry('13', OTHER, 'Тест2'),
      isMarked: true,
      marks: [
        { markId: '44', title: 'Проверить позже', scope: 'all' as const },
        { markId: '45', title: 'Только по пет', scope: 'queue' as const },
      ],
    }
    render(
      <KhQueueBoard
        queues={boardData({
          summons: { items: [markedEntry], hasMore: false },
        })}
        accessRole="admin"
        paging={{
          hasMore: false,
          loadingMore: false,
          loadError: false,
          onLoadMore: () => undefined,
        }}
        onJoin={() => undefined}
        onLeave={() => undefined}
        onIssue={() => undefined}
        onToggleMark={onToggleMark}
      />,
    )

    expect(screen.getByText('Проверить позже')).toBeInTheDocument()
    expect(screen.getByText('Только по пет')).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Снять отметку «Проверить позже»: Тест2 в очереди «призывы»',
      }),
    )
    expect(onToggleMark).toHaveBeenCalledWith('summons', markedEntry, '44')
  })

  it('shows all fourteen approved queue titles and a free cell for each empty queue', () => {
    renderBoard()

    for (const queueKey of KH_QUEUE_IDS) {
      const queueList = within(
        screen.getByRole('list', {
          name: `Очередь КХ: ${KH_QUEUE_LABELS[queueKey]}`,
        }),
      )
      expect(
        screen.getAllByRole('heading', { name: KH_QUEUE_LABELS[queueKey] }),
      ).toHaveLength(2)
      expect(
        queueList.getByRole('button', {
          name: `Встать в очередь «${KH_QUEUE_LABELS[queueKey]}»`,
        }),
      ).toBeInTheDocument()
      for (const list of screen.getAllByRole('list', {
        name: `Очередь КХ: ${KH_QUEUE_LABELS[queueKey]}`,
      })) {
        expect(list).toHaveClass('[overflow-anchor:none]')
      }
    }
  })

  it('lets a participant remove only their own active row', async () => {
    const onLeave = vi.fn<(queueKey: KhQueueId, entryId: string) => void>()
    const queues = boardData({
      summons: {
        items: [entry('1', SELF, 'Тест1'), entry('2', OTHER, 'Тест2')],
        hasMore: false,
      },
    })
    render(
      <KhQueueBoard
        queues={queues}
        accessRole="member"
        userId={SELF}
        paging={{
          hasMore: false,
          loadingMore: false,
          loadError: false,
          onLoadMore: () => undefined,
        }}
        onJoin={() => undefined}
        onLeave={onLeave}
        onIssue={() => undefined}
      />,
    )

    await userEvent.click(
      screen.getAllByRole('button', {
        name: 'Убрать Тест1 из очереди «призывы»',
      })[0]!,
    )
    expect(onLeave).toHaveBeenCalledWith('summons', '1')
    expect(
      screen.queryByRole('button', {
        name: 'Убрать Тест2 из очереди «призывы»',
      }),
    ).not.toBeInTheDocument()
  })

  it('shows selected limit queues and leaves excluded queues available when the cap is full', () => {
    render(
      <KhQueueBoard
        queues={boardData({
          summons: { items: [entry('1', OTHER, 'Тест2')], hasMore: false },
        })}
        accessRole="member"
        userId={SELF}
        paging={{
          hasMore: false,
          loadingMore: false,
          loadError: false,
          onLoadMore: () => undefined,
        }}
        maxActiveQueues={1}
        activeQueueCount={1}
        limitedQueueKeys={['summons']}
        canManageLimit={false}
        onLimitQueueChange={() => undefined}
        onJoin={() => undefined}
        onLeave={() => undefined}
        onIssue={() => undefined}
      />,
    )

    expect(
      screen.queryByRole('checkbox', {
        name: 'Учитывать очередь «призывы» в лимите',
      }),
    ).toBeNull()
    expect(screen.getAllByText('В лимите').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Нет лимита').length).toBeGreaterThan(0)
    expect(
      screen.getAllByRole('button', { name: 'Встать в очередь «пет»' })[0],
    ).toBeInTheDocument()
    expect(
      screen.queryAllByRole('button', { name: 'Встать в очередь «призывы»' }),
    ).toHaveLength(0)
  })

  it('places a participant at the end by selecting the free cell', async () => {
    const onJoin = vi.fn<(queueKey: KhQueueId) => void>()
    render(
      <KhQueueBoard
        queues={boardData()}
        accessRole="member"
        userId={SELF}
        paging={{
          hasMore: false,
          loadingMore: false,
          loadError: false,
          onLoadMore: () => undefined,
        }}
        onJoin={onJoin}
        onLeave={() => undefined}
        onIssue={() => undefined}
      />,
    )

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Встать в очередь «пет»',
      }),
    )
    expect(onJoin).toHaveBeenCalledWith('pet')
  })

  it('shows issue checks only to the master and removes the checked entry', async () => {
    const onIssue = vi.fn<(queueKey: KhQueueId, entryId: string) => void>()
    const queues = boardData({
      summons: {
        items: [entry('9', OTHER, 'Тест2')],
        hasMore: false,
      },
    })
    render(
      <KhQueueBoard
        queues={queues}
        accessRole="master"
        userId={OTHER}
        paging={{
          hasMore: false,
          loadingMore: false,
          loadError: false,
          onLoadMore: () => undefined,
        }}
        onJoin={() => undefined}
        onLeave={() => undefined}
        onIssue={onIssue}
      />,
    )

    await userEvent.click(
      screen.getAllByRole('button', {
        name: 'Отметить выдачу: Тест2 в очереди «призывы»',
      })[0]!,
    )
    expect(onIssue).toHaveBeenCalledWith('summons', '9')
    expect(
      screen.queryByRole('button', {
        name: 'Встать в очередь «призывы»',
      }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Свободно')).not.toBeInTheDocument()
  })

  it('lets an administrator issue and remove someone else’s entry', () => {
    const queues = boardData({
      summons: {
        items: [entry('9', OTHER, 'Тест2')],
        hasMore: false,
      },
    })
    renderBoard('admin', queues)
    expect(
      screen.getAllByRole('button', {
        name: 'Отметить выдачу: Тест2 в очереди «призывы»',
      }),
    ).toHaveLength(1)
    expect(
      screen.getByRole('button', {
        name: 'Удалить Тест2 из очереди «призывы»',
      }),
    ).toBeInTheDocument()
  })

  it('hides the personal join cell without numbering occupied positions', async () => {
    const queues = boardData({
      summons: {
        items: [entry('1', OTHER, 'Тест2'), entry('2', SELF, 'Тест1')],
        hasMore: false,
      },
    })
    renderBoard('member', queues)
    await userEvent.click(screen.getByRole('button', { name: 'призывы' }))
    const phoneSection = screen
      .getByRole('button', { name: 'призывы' })
      .closest('section')
    expect(phoneSection).not.toBeNull()
    const phoneList = within(phoneSection!).getByRole('list', {
      name: 'Очередь КХ: призывы',
    })
    expect(
      within(phoneList).queryByRole('button', {
        name: 'Встать в очередь «призывы»',
      }),
    ).not.toBeInTheDocument()
    expect(within(phoneList).queryByLabelText(/Место/)).not.toBeInTheDocument()
    expect(
      phoneList.querySelector('.lucide-user-round'),
    ).not.toBeInTheDocument()
  })

  it('opens one queue at a time in the phone view', async () => {
    Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', {
      configurable: true,
      value: () => false,
    })
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: () => undefined,
    })
    Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
      configurable: true,
      value: () => undefined,
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: () => undefined,
    })
    const queues = boardData({
      summons: {
        items: [entry('1', SELF, 'Тест1')],
        hasMore: false,
      },
    })
    renderBoard('member', queues)

    await userEvent.click(screen.getByRole('button', { name: 'призывы' }))
    const summonsSection = screen
      .getByRole('button', { name: 'призывы' })
      .closest('section')
    expect(summonsSection).not.toBeNull()
    const summonsCard = within(summonsSection!)
    expect(
      within(
        summonsCard.getByRole('list', {
          name: 'Очередь КХ: призывы',
        }),
      ).getByText('Тест1'),
    ).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'пет' }))
    expect(
      summonsCard.queryByRole('list', { name: 'Очередь КХ: призывы' }),
    ).not.toBeInTheDocument()
    const petSection = screen
      .getByRole('button', { name: 'пет' })
      .closest('section')
    expect(petSection).not.toBeNull()
    expect(
      within(petSection!).getByRole('button', {
        name: 'Встать в очередь «пет»',
      }),
    ).toBeInTheDocument()
  })

  it('uses the fourteen numbered reward images in queue order', () => {
    const { container } = renderBoard()
    const images = Array.from(container.querySelectorAll('img'))
    for (let index = 1; index <= 14; index += 1) {
      expect(
        images.some(
          (image) => image.getAttribute('src') === `/kh-rewards/${index}.png`,
        ),
      ).toBe(true)
    }
  })

  it.each(['member', 'officer'] as const)(
    'keeps the repeat checkbox below the nickname for a %s',
    async (role) => {
      const onRepeat =
        vi.fn<
          (queueKey: KhQueueId, entryId: string, autoRejoin: boolean) => void
        >()
      const queues = boardData({
        summons: { items: [entry('7', SELF, 'Тест1')], hasMore: false },
      })
      render(
        <KhQueueBoard
          queues={queues}
          accessRole={role}
          userId={SELF}
          maxActiveQueues={1}
          activeQueueCount={1}
          paging={{
            hasMore: false,
            loadingMore: false,
            loadError: false,
            onLoadMore: () => undefined,
          }}
          onJoin={() => undefined}
          onLeave={() => undefined}
          onIssue={() => undefined}
          onRepeat={onRepeat}
        />,
      )
      const checkbox = screen.getAllByRole('checkbox', {
        name: 'После выдачи снова встать в очередь',
      })[0]!
      const cell = checkbox.closest('[data-queue-entry]')
      expect(cell).toHaveClass('grid')
      expect(cell).toHaveClass('grid-cols-1')
      const primary = cell?.querySelector<HTMLElement>('[data-entry-primary]')
      const nickname = cell?.querySelector<HTMLElement>('[data-entry-nickname]')
      const controls = cell?.querySelector('[data-entry-controls]')
      expect(cell?.children).toHaveLength(2)
      expect(cell?.children[0]).toBe(primary)
      expect(cell?.children[1]).toBe(controls)
      expect(primary).toHaveClass('text-left')
      expect(controls).toContainElement(checkbox)
      expect(primary).toContainElement(nickname ?? null)
      await userEvent.click(checkbox)
      expect(onRepeat).toHaveBeenCalledWith('summons', '7', true)
      expect(checkbox).toBeChecked()
      expect(
        screen.getByText('Занято ячеек: 1 из 1 · лимит достигнут'),
      ).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Встать в очередь «пет»' }),
      ).not.toBeInTheDocument()
    },
  )

  it('lets the master remove another participant from the queue', async () => {
    const onRemove = vi.fn<(queueKey: KhQueueId, entryId: string) => void>()
    const queues = boardData({
      summons: { items: [entry('8', OTHER, 'Тест2')], hasMore: false },
    })
    render(
      <KhQueueBoard
        queues={queues}
        accessRole="master"
        onRemove={onRemove}
        paging={{
          hasMore: false,
          loadingMore: false,
          loadError: false,
          onLoadMore: () => undefined,
        }}
        onJoin={() => undefined}
        onLeave={() => undefined}
        onIssue={() => undefined}
      />,
    )
    const cell = screen
      .getByRole('button', { name: 'Удалить Тест2 из очереди «призывы»' })
      .closest('[data-queue-entry]')
    expect(cell).toHaveClass('grid-cols-1')
    expect(cell?.querySelector('[data-entry-nickname]')).toHaveClass(
      'text-left',
    )
    expect(cell?.querySelector('[data-entry-controls]')).toHaveClass(
      'justify-end',
    )
    await userEvent.click(
      screen.getAllByRole('button', {
        name: 'Удалить Тест2 из очереди «призывы»',
      })[0]!,
    )
    expect(onRemove).toHaveBeenCalledWith('summons', '8')
  })

  it('wraps all controls below a long nickname in narrow reward columns', () => {
    const queues = boardData({
      summons: {
        items: [entry('81', SELF, 'ОченьДлинныйИгровойНикБезПробелов')],
        hasMore: false,
      },
    })
    renderBoard('admin', queues)

    const issue = screen.getAllByRole('button', {
      name: 'Отметить выдачу: ОченьДлинныйИгровойНикБезПробелов в очереди «призывы»',
    })[0]!
    const cell = issue.closest('[data-queue-entry]')
    const primary = cell?.querySelector('[data-entry-primary]')
    const nickname = cell?.querySelector('[data-entry-nickname]')
    const controls = cell?.querySelector('[data-entry-controls]')

    expect(cell).toHaveClass('grid-cols-1')
    expect(primary).toHaveClass('min-w-0')
    expect(nickname).toHaveClass('break-all')
    expect(controls).toHaveClass('w-full')
    expect(controls?.querySelector('.flex')).toHaveClass('flex-wrap')
    expect(
      within(cell as HTMLElement).getByRole('button', {
        name: 'Поставить отметку: ОченьДлинныйИгровойНикБезПробелов в очереди «призывы»',
      }),
    ).toBeInTheDocument()
    expect(
      within(cell as HTMLElement).getByRole('button', {
        name: 'Убрать ОченьДлинныйИгровойНикБезПробелов из очереди «призывы»',
      }),
    ).toBeInTheDocument()
    expect(
      within(cell as HTMLElement).getByRole('checkbox', {
        name: 'После выдачи снова встать в очередь',
      }),
    ).toBeInTheDocument()
  })

  it('removes free cells and their space when the participant limit is full', () => {
    const queues = boardData({
      summons: {
        items: [entry('9', SELF, 'Тест1')],
        hasMore: false,
      },
    })
    renderBoard('member', queues, { maxActiveQueues: 1, activeQueueCount: 1 })

    const list = screen.getByRole('list', { name: 'Очередь КХ: пет' })
    expect(
      within(list).queryByRole('button', { name: 'Встать в очередь «пет»' }),
    ).not.toBeInTheDocument()
    expect(list.querySelector('[data-queue-reserved]')).not.toBeInTheDocument()
  })

  it('highlights the current user row like a roster card', async () => {
    const queues = boardData({
      summons: { items: [entry('9', SELF, 'Тест1')], hasMore: false },
    })
    renderBoard('member', queues)
    await userEvent.click(screen.getByRole('button', { name: 'призывы' }))
    const row = screen
      .getByRole('button', { name: 'призывы' })
      .closest('section')
      ?.querySelector('[data-queue-entry]')
    expect(row).toHaveAttribute('data-own-entry')
    expect(row).toHaveClass('bg-item-highlight!')
    expect(row).toHaveClass('border-2!')
    expect(row).toHaveClass('border-highlight!')
    expect(row).toHaveClass('ring-2', 'ring-highlight')
  })

  it('makes the repeat checkbox easy to spot on the current user row', async () => {
    const queues = boardData({
      summons: {
        items: [entry('9', SELF, 'Тест1'), entry('10', OTHER, 'Тест2')],
        hasMore: false,
      },
    })
    renderBoard('member', queues)
    const checkboxes = screen.getAllByRole('checkbox', {
      name: 'После выдачи снова встать в очередь',
    })
    expect(checkboxes).toHaveLength(1)
    expect(checkboxes[0]).toHaveClass('size-3')
    expect(checkboxes[0]?.closest('[data-entry-repeat]')).toHaveClass(
      'border-primary/60',
    )
    const cell = checkboxes[0]?.closest('[data-queue-entry]')
    expect(cell?.querySelector('[data-entry-nickname]')).toHaveClass(
      'text-left',
    )
    expect(cell?.querySelector('[data-entry-controls]')).toContainElement(
      checkboxes[0] ?? null,
    )
    expect(cell?.querySelector('[data-entry-controls]')).toHaveClass(
      'justify-end',
    )
  })

  it('lets an administrator turn on repeat for their own queue entry', async () => {
    const onRepeat =
      vi.fn<(queueKey: KhQueueId, entryId: string, value: boolean) => void>()
    const queues = boardData({
      summons: { items: [entry('11', SELF, 'Тест1')], hasMore: false },
    })
    render(
      <KhQueueBoard
        queues={queues}
        accessRole="admin"
        userId={SELF}
        paging={{
          hasMore: false,
          loadingMore: false,
          loadError: false,
          onLoadMore: () => undefined,
        }}
        onJoin={() => undefined}
        onLeave={() => undefined}
        onIssue={() => undefined}
        onRepeat={onRepeat}
      />,
    )

    const checkbox = screen.getByRole('checkbox', {
      name: 'После выдачи снова встать в очередь',
    })
    expect(checkbox.closest('[data-queue-entry]')).toHaveClass('grid-cols-1')
    await userEvent.click(checkbox)
    expect(onRepeat).toHaveBeenCalledWith('summons', '11', true)
  })

  it.each(['master', 'admin'] as const)(
    'lets a %s add people and change a visible marker',
    async (role) => {
      const onAddMember = vi.fn<(queueKey: KhQueueId) => void>()
      const onToggleMark =
        vi.fn<
          (queueKey: KhQueueId, entry: KhQueueEntry, markId?: string) => void
        >()
      const markedEntry = {
        ...entry('22', OTHER, 'С пометкой'),
        isMarked: true,
        marks: [{ markId: '23', title: 'Проверить', scope: 'all' as const }],
      }
      render(
        <KhQueueBoard
          queues={boardData({
            summons: { items: [markedEntry], hasMore: false },
          })}
          accessRole={role}
          paging={{
            hasMore: false,
            loadingMore: false,
            loadError: false,
            onLoadMore: () => undefined,
          }}
          onJoin={() => undefined}
          onLeave={() => undefined}
          onIssue={() => undefined}
          onAddMember={onAddMember}
          onToggleMark={onToggleMark}
        />,
      )

      await userEvent.click(
        screen.getAllByRole('button', {
          name: 'Добавить участника в очередь «призывы»',
        })[0]!,
      )
      await userEvent.click(
        screen.getAllByRole('button', {
          name: 'Снять отметку «Проверить»: С пометкой в очереди «призывы»',
        })[0]!,
      )

      expect(onAddMember).toHaveBeenCalledWith('summons')
      expect(onToggleMark).toHaveBeenCalledWith('summons', markedEntry, '23')
    },
  )

  it('hides add and marker actions from participants', () => {
    renderBoard(
      'member',
      boardData({
        summons: {
          items: [
            {
              ...entry('22', OTHER, 'С пометкой'),
              isMarked: true,
              marks: [
                { markId: '23', title: 'Проверить', scope: 'all' as const },
              ],
            },
          ],
          hasMore: false,
        },
      }),
    )
    expect(
      screen.queryByRole('button', {
        name: 'Добавить участника в очередь «призывы»',
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', {
        name: 'Снять отметку «Проверить»: С пометкой в очереди «призывы»',
      }),
    ).not.toBeInTheDocument()
  })

  it('keeps queue columns still when hovered', () => {
    const { container } = renderBoard()
    const column = container.querySelector(
      '[aria-labelledby="kh-column-summons"]',
    )
    expect(column).not.toHaveClass('hover:-translate-y-0.5')
  })
})
