import { useMemo, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import type { RatingRow } from '@contracts/activity'
import { Button } from '@/components/ui/button'
import { ClassIcon } from '@/features/catalog/class-icon'
import { cn } from '@/lib/utils'

export type MobileRatingSortKey =
  | 'gameNickname'
  | 'visited'
  | 'missed'
  | 'unmarked'
  | 'leaderCount'
  | 'daysInGuild'
  | 'percent'

type Column = {
  id: string
  label: string
  symbol: string
  sortKey?: MobileRatingSortKey
}

const columns: Column[] = [
  { id: 'number', label: 'Номер', symbol: '№' },
  {
    id: 'gameNickname',
    label: 'Игрок',
    symbol: 'Игрок',
    sortKey: 'gameNickname',
  },
  {
    id: 'visited',
    label: 'Посетил',
    symbol: '✓',
    sortKey: 'visited',
  },
  {
    id: 'missed',
    label: 'Не посетил',
    symbol: '×',
    sortKey: 'missed',
  },
  {
    id: 'unmarked',
    label: 'Не отметился',
    symbol: '?',
    sortKey: 'unmarked',
  },
  {
    id: 'leaderCount',
    label: 'Пати-лидер',
    symbol: '♛',
    sortKey: 'leaderCount',
  },
  {
    id: 'daysInGuild',
    label: 'Дней в гильдии',
    symbol: '▦',
    sortKey: 'daysInGuild',
  },
  {
    id: 'percent',
    label: 'Посещения',
    symbol: '%',
    sortKey: 'percent',
  },
]

const sortLabels: Record<MobileRatingSortKey, string> = {
  gameNickname: 'По нику',
  visited: 'По посещаемости',
  missed: 'По пропускам',
  unmarked: 'По отсутствию отметки',
  leaderCount: 'По пати-лидерству',
  daysInGuild: 'По дням в гильдии',
  percent: 'По посещаемости',
}

const orDash = (value: number | null, suffix = '') =>
  value === null ? '—' : `${value}${suffix}`

function valueForSort(row: RatingRow, key: MobileRatingSortKey) {
  switch (key) {
    case 'gameNickname':
      return row.gameNickname
    case 'visited':
      return row.visited
    case 'missed':
      return row.missed
    case 'unmarked':
      return row.unmarked
    case 'leaderCount':
      return row.leaderCount
    case 'daysInGuild':
      return row.daysInGuild ?? -1
    case 'percent':
      return row.percent ?? -1
  }
}

function getValueClass(row: RatingRow, key: MobileRatingSortKey) {
  const value = valueForSort(row, key)
  if (value === 0 || value === -1) {
    return 'text-muted-foreground'
  }
  if (key === 'percent') {
    if (row.percent === 100) {
      return 'text-primary'
    }
    if (row.percent !== null && row.percent >= 80) {
      return 'text-live'
    }
    if (row.percent !== null && row.percent >= 50) {
      return 'text-notice-foreground'
    }
    return 'text-destructive'
  }
  if (key === 'visited') {
    return 'text-live'
  }
  if (key === 'missed') {
    return 'text-destructive'
  }
  if (key === 'unmarked') {
    return 'text-notice-foreground'
  }
  return 'text-foreground'
}

type MobileRatingTableProps = {
  rows: RatingRow[]
  currentUserId?: string | undefined
  expandedUserId: string | null
  onExpandedUserIdChange: (userId: string | null) => void
  sortKey: MobileRatingSortKey
  descending: boolean
  onSortKeyChange: (key: MobileRatingSortKey) => void
  onDescendingChange: (descending: boolean) => void
  canCorrect: boolean
  empty: ReactNode
  onCorrect: (row: RatingRow) => void
}

/** Узкий рейтинг: компактная строка и раскрываемая панель на том же участнике. */
export function MobileRatingTable({
  rows,
  currentUserId,
  expandedUserId,
  onExpandedUserIdChange,
  sortKey,
  descending,
  onSortKeyChange,
  onDescendingChange,
  canCorrect,
  empty,
  onCorrect,
}: MobileRatingTableProps) {
  const sortedRows = useMemo(() => {
    const direction = descending ? -1 : 1
    return [...rows].sort((a, b) => {
      const leftMissing =
        (sortKey === 'daysInGuild' && a.daysInGuild === null) ||
        (sortKey === 'percent' && a.percent === null)
      const rightMissing =
        (sortKey === 'daysInGuild' && b.daysInGuild === null) ||
        (sortKey === 'percent' && b.percent === null)
      if (leftMissing !== rightMissing) {
        return leftMissing ? 1 : -1
      }
      const left = valueForSort(a, sortKey)
      const right = valueForSort(b, sortKey)
      const result =
        typeof left === 'string' && typeof right === 'string'
          ? left.localeCompare(right, 'ru-RU')
          : Number(left) - Number(right)
      return result * direction
    })
  }, [descending, rows, sortKey])

  function sortBy(key: MobileRatingSortKey) {
    if (sortKey === key) {
      onDescendingChange(!descending)
      return
    }
    onSortKeyChange(key)
    onDescendingChange(key !== 'gameNickname')
  }

  function toggleRow(userId: string) {
    onExpandedUserIdChange(expandedUserId === userId ? null : userId)
  }

  function onRowKeyDown(
    event: KeyboardEvent<HTMLTableRowElement>,
    userId: string,
  ) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggleRow(userId)
    }
  }

  if (rows.length === 0) {
    return <div className="min-h-0 flex-1">{empty}</div>
  }

  return (
    <section
      aria-label="Рейтинг посещения на телефоне"
      className="flex min-h-0 flex-1 flex-col"
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label="Сменить направление сортировки"
        title={`Сейчас ${descending ? 'по убыванию' : 'по возрастанию'}`}
        className="h-auto min-h-0 w-fit shrink-0 justify-start rounded-none px-1 py-1 text-xs text-muted-foreground hover:text-foreground"
        onClick={() => onDescendingChange(!descending)}
      >
        {sortLabels[sortKey]} {descending ? '↓' : '↑'}
      </Button>
      <section
        aria-label="Прокручиваемый список участников"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
      >
        <table
          aria-label="Мобильный рейтинг посещения"
          className="w-full table-fixed border-collapse text-left text-[10px]"
        >
          <colgroup>
            <col className="w-5" />
            <col />
            <col className="w-[1.7rem]" />
            <col className="w-[1.7rem]" />
            <col className="w-[1.7rem]" />
            <col className="w-[1.7rem]" />
            <col className="w-[1.7rem]" />
            <col className="w-[2.2rem]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-surface-to">
            <tr>
              {columns.map((column) => {
                const active = sortKey === column.sortKey
                const SortIcon = active
                  ? descending
                    ? ArrowDown
                    : ArrowUp
                  : ArrowUpDown
                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={
                      active
                        ? descending
                          ? 'descending'
                          : 'ascending'
                        : undefined
                    }
                    className={cn(
                      'border-b border-border px-0 py-1 text-center align-middle font-semibold',
                      active && 'text-primary',
                    )}
                  >
                    <div className="flex min-w-0 items-center justify-center gap-0">
                      {column.sortKey ? (
                        <button
                          type="button"
                          aria-label={`Сортировать по ${column.label}`}
                          title={column.label}
                          className={cn(
                            'flex min-h-7 min-w-0 items-center justify-center gap-0 border-0 bg-transparent p-0 text-muted-foreground',
                            active && 'text-primary',
                          )}
                          onClick={() => sortBy(column.sortKey!)}
                        >
                          <span className="text-[13px] leading-none">
                            {column.symbol}
                          </span>
                          {active ? (
                            <SortIcon size={9} aria-hidden="true" />
                          ) : null}
                          <span className="sr-only">{column.label}</span>
                        </button>
                      ) : (
                        <span
                          title={column.label}
                          className="grid min-h-7 place-items-center text-muted-foreground"
                        >
                          <span className="text-[13px] leading-none">
                            {column.symbol}
                          </span>
                          <span className="sr-only">{column.label}</span>
                        </span>
                      )}
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row, index) => {
              const expanded = expandedUserId === row.userId
              const highlighted = currentUserId === row.userId
              return (
                <MobileRatingRow
                  key={row.userId}
                  row={row}
                  index={index}
                  expanded={expanded}
                  highlighted={highlighted}
                  canCorrect={canCorrect}
                  onToggle={() => toggleRow(row.userId)}
                  onKeyDown={(event) => onRowKeyDown(event, row.userId)}
                  onCorrect={() => onCorrect(row)}
                />
              )
            })}
          </tbody>
        </table>
      </section>
      <section
        aria-label="Обозначения показателей"
        className="grid shrink-0 grid-cols-2 gap-x-2 gap-y-1 border-t border-border bg-surface-inset px-2 py-2 text-[10px] text-muted-foreground"
      >
        <LegendItem symbol="✓" label="Посетил" className="text-live" />
        <LegendItem
          symbol="×"
          label="Не посетил"
          className="text-destructive"
        />
        <LegendItem
          symbol="?"
          label="Не отметился"
          className="text-notice-foreground"
        />
        <LegendItem symbol="♛" label="Пати-лидер" className="text-primary" />
        <LegendItem symbol="▦" label="Дней в гильдии" />
        <LegendItem symbol="%" label="Посещаемость" className="text-primary" />
      </section>
      <p className="m-0 shrink-0 py-1 text-center text-[10px] text-muted-foreground">
        ↕ Листайте список игроков
      </p>
    </section>
  )
}

function MobileRatingRow({
  row,
  index,
  expanded,
  highlighted,
  canCorrect,
  onToggle,
  onKeyDown,
  onCorrect,
}: {
  row: RatingRow
  index: number
  expanded: boolean
  highlighted: boolean
  canCorrect: boolean
  onToggle: () => void
  onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => void
  onCorrect: () => void
}) {
  return (
    <>
      <tr
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={`${index + 1}. ${row.gameNickname}, ${row.className}`}
        className={cn(
          'cursor-pointer border-b border-border/70 focus-visible:outline-2 focus-visible:outline-ring',
          highlighted && 'bg-item-highlight!',
        )}
        onClick={onToggle}
        onKeyDown={onKeyDown}
      >
        <td className="whitespace-nowrap px-0 py-1.5 text-center align-middle tabular-nums text-primary">
          {index + 1}
        </td>
        <td className="min-w-0 overflow-hidden px-0.5 py-1.5 align-middle">
          <div className="flex min-w-0 items-center gap-1">
            <ClassIcon
              classId={row.classId}
              className={row.className}
              wrapperClassName="size-6 shrink-0"
            />
            <strong
              className="block min-w-0 truncate text-[10px] text-foreground"
              title={row.gameNickname}
            >
              {row.gameNickname}
            </strong>
          </div>
        </td>
        <RatingNumberCell value={row.visited} sortKey="visited" row={row} />
        <RatingNumberCell value={row.missed} sortKey="missed" row={row} />
        <RatingNumberCell value={row.unmarked} sortKey="unmarked" row={row} />
        <RatingNumberCell
          value={row.leaderCount}
          sortKey="leaderCount"
          row={row}
        />
        <RatingNumberCell
          value={row.daysInGuild}
          sortKey="daysInGuild"
          row={row}
        />
        <RatingNumberCell
          value={row.percent}
          sortKey="percent"
          row={row}
          suffix="%"
        />
      </tr>
      {expanded ? (
        <tr aria-label={`Подробности участника ${row.gameNickname}`}>
          <td
            colSpan={8}
            className={cn(
              'border-b border-border px-2 py-2.5',
              highlighted && 'bg-item-highlight!',
            )}
          >
            <div className="grid gap-2 rounded-lg border border-border/70 bg-surface-inset p-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <ClassIcon
                  classId={row.classId}
                  className={row.className}
                  wrapperClassName="size-8 shrink-0"
                />
                <div className="min-w-0">
                  <strong className="block break-all text-sm text-foreground">
                    {row.gameNickname}
                  </strong>
                  <span className="text-xs text-muted-foreground">
                    Класс {row.className}
                  </span>
                </div>
                <strong
                  className={cn(
                    'ml-auto whitespace-nowrap text-sm tabular-nums',
                    getValueClass(row, 'percent'),
                  )}
                >
                  {orDash(row.percent, '%')}
                </strong>
              </div>
              <progress
                max={100}
                value={row.percent ?? 0}
                aria-label={
                  row.percent === null
                    ? 'Посещаемость не рассчитана'
                    : `Посещаемость ${row.percent}%`
                }
                className="h-1 w-full accent-primary"
              />
              <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <RatingDetail label="Посетил" value={row.visited} />
                <RatingDetail label="Не посетил" value={row.missed} />
                <RatingDetail label="Не отметился" value={row.unmarked} />
                <RatingDetail label="Пати-лидерство" value={row.leaderCount} />
                <RatingDetail label="Дней в гильдии" value={row.daysInGuild} />
              </dl>
              {canCorrect ? (
                <Button
                  type="button"
                  size="sm"
                  className="justify-self-start"
                  onClick={(event) => {
                    event.stopPropagation()
                    onCorrect()
                  }}
                >
                  Корректировка
                </Button>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

function LegendItem({
  symbol,
  label,
  className,
}: {
  symbol: string
  label: string
  className?: string | undefined
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <strong
        className={cn('inline-grid w-5 shrink-0 place-items-center', className)}
      >
        {symbol}
      </strong>
      <span className="truncate">{label}</span>
    </span>
  )
}

function RatingNumberCell({
  value,
  sortKey,
  row,
  suffix = '',
}: {
  value: number | null
  sortKey: MobileRatingSortKey
  row: RatingRow
  suffix?: string
}) {
  return (
    <td
      className={cn(
        'whitespace-nowrap px-0 py-1.5 text-center align-middle text-[9px] tabular-nums',
        getValueClass(row, sortKey),
      )}
    >
      {orDash(value, suffix)}
    </td>
  )
}

function RatingDetail({
  label,
  value,
}: {
  label: string
  value: number | null
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-1">
      <dt className="truncate text-muted-foreground">{label}:</dt>
      <dd className="m-0 whitespace-nowrap font-semibold tabular-nums text-foreground">
        {orDash(value)}
      </dd>
    </div>
  )
}
