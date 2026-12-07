import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  CircleCheck,
  CircleHelp,
  CircleX,
  Crown,
  Hash,
  Percent,
  UserRound,
} from 'lucide-react'
import type { RatingRow } from '@contracts/activity'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { ClassIcon } from '@/features/catalog/class-icon'
import { cn } from '@/lib/utils'

type SortKey =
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
  explanation: string
  icon: typeof Hash
  sortKey?: SortKey
}

const columns: Column[] = [
  {
    id: 'number',
    label: 'Номер',
    explanation: 'Порядковый номер участника в текущем списке.',
    icon: Hash,
  },
  {
    id: 'gameNickname',
    label: 'Участник',
    explanation: 'Игровой ник и оригинальная иконка класса.',
    icon: UserRound,
    sortKey: 'gameNickname',
  },
  {
    id: 'visited',
    label: 'Посетил',
    explanation: 'Количество событий, в которых участник присутствовал.',
    icon: CircleCheck,
    sortKey: 'visited',
  },
  {
    id: 'missed',
    label: 'Не посетил',
    explanation: 'Количество завершённых событий, которые участник пропустил.',
    icon: CircleX,
    sortKey: 'missed',
  },
  {
    id: 'unmarked',
    label: 'Не отметился',
    explanation: 'Количество завершённых событий без отметки участника.',
    icon: CircleHelp,
    sortKey: 'unmarked',
  },
  {
    id: 'leaderCount',
    label: 'Пати-лидер',
    explanation: 'Количество событий, в которых участник был лидером группы.',
    icon: Crown,
    sortKey: 'leaderCount',
  },
  {
    id: 'daysInGuild',
    label: 'Дней в гильдии',
    explanation: 'Число полных дней в гильдии; неизвестная дата показана тире.',
    icon: CalendarDays,
    sortKey: 'daysInGuild',
  },
  {
    id: 'percent',
    label: 'Посещения',
    explanation: 'Процент посещаемости по учтённым событиям участника.',
    icon: Percent,
    sortKey: 'percent',
  },
]

const orDash = (value: number | null, suffix = '') =>
  value === null ? '—' : `${value}${suffix}`

function valueForSort(row: RatingRow, key: SortKey) {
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

function getValueClass(row: RatingRow, key: SortKey) {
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
  canCorrect,
  empty,
  onCorrect,
}: MobileRatingTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('percent')
  const [descending, setDescending] = useState(true)
  const [helpColumn, setHelpColumn] = useState<string | null>(null)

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

  function sortBy(key: SortKey) {
    if (sortKey === key) {
      setDescending((value) => !value)
      return
    }
    setSortKey(key)
    setDescending(false)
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
                const Icon = column.icon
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
                          className={cn(
                            'flex min-h-7 min-w-0 items-center justify-center gap-0 border-0 bg-transparent p-0 text-muted-foreground',
                            active && 'text-primary',
                          )}
                          onClick={() => sortBy(column.sortKey!)}
                        >
                          <Icon size={14} aria-hidden="true" />
                          {active ? (
                            <SortIcon size={9} aria-hidden="true" />
                          ) : null}
                          <span className="sr-only">{column.label}</span>
                        </button>
                      ) : (
                        <span className="grid min-h-7 place-items-center text-muted-foreground">
                          <Icon size={14} aria-hidden="true" />
                          <span className="sr-only">{column.label}</span>
                        </span>
                      )}
                      <Popover
                        open={helpColumn === column.id}
                        onOpenChange={(open) =>
                          setHelpColumn(open ? column.id : null)
                        }
                      >
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Пояснение: ${column.label}`}
                            className="grid size-5 flex-none place-items-center border-0 bg-transparent p-0 text-muted-foreground"
                          >
                            <CircleHelp size={11} aria-hidden="true" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent
                          side="bottom"
                          align="center"
                          className="p-3 text-xs"
                        >
                          {column.explanation}
                        </PopoverContent>
                      </Popover>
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

function RatingNumberCell({
  value,
  sortKey,
  row,
  suffix = '',
}: {
  value: number | null
  sortKey: SortKey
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
