import { useState } from 'react'
import type { RatingRow } from '@contracts/activity'
import { MEMBER_LIST_LIMIT } from '@contracts/paging'
import { EmptyState } from '@/components/states/empty-state'
import { ErrorState } from '@/components/states/error-state'
import { LoadingState } from '@/components/states/loading-state'
import { PageHeader } from '@/components/states/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/surfaces'
import { useSession } from '@/features/auth/session'
import { ClassIcon } from '@/features/catalog/class-icon'
import { ClassIconFilter } from '@/features/catalog/class-icon-filter'
import { useClasses } from '@/features/catalog/use-classes'
import { useAttendanceRating } from './api'
import { ActivityCorrectionDialog } from './correction-dialog'
import {
  MobileRatingTable,
  type MobileRatingSortKey,
} from './mobile-rating-table'
import {
  activityColumns,
  DataTable,
  sortByText,
  type ActivityColumns,
} from './data-table'

const column = activityColumns<RatingRow>()

/** Неизвестное значение — «—» (ACT-15). */
const orDash = (value: number | null, suffix = '') =>
  value === null ? '—' : `${value}${suffix}`

const columns: ActivityColumns<RatingRow> = column.columns([
  column.accessor('gameNickname', {
    header: 'Участник',
    sortFn: sortByText((row: RatingRow) => row.gameNickname),
    cell: (info) => (
      <strong className="break-words text-foreground">{info.getValue()}</strong>
    ),
  }),
  column.accessor('className', {
    header: 'Класс',
    sortFn: sortByText((row: RatingRow) => row.className),
    cell: (info) => (
      <span className="inline-flex items-center gap-1.5">
        <ClassIcon
          classId={info.row.original.classId}
          className={info.getValue()}
        />
        {info.getValue()}
      </span>
    ),
  }),
  column.accessor('visited', { header: 'Посетил', sortFn: 'basic' }),
  column.accessor('missed', { header: 'Не посетил', sortFn: 'basic' }),
  column.accessor('unmarked', { header: 'Не отметился', sortFn: 'basic' }),
  column.accessor((row) => row.percent ?? -1, {
    id: 'percent',
    header: 'Посещения',
    sortFn: 'basic',
    cell: (info) => (
      <strong className="text-primary tabular-nums">
        {orDash(info.row.original.percent, '%')}
      </strong>
    ),
  }),
  column.accessor('leaderCount', { header: 'Пати-лидер', sortFn: 'basic' }),
  column.accessor((row) => row.daysInGuild ?? -1, {
    id: 'daysInGuild',
    header: 'Дней в гильдии',
    sortFn: 'basic',
    cell: (info) => orDash(info.row.original.daysInGuild),
  }),
])

/**
 * Рейтинг посещения (ACT-14–16): текущий состав по закрытым событиям,
 * поиск по участнику и сортировка по каждому столбцу. Видят все внутренние
 * роли (01-roles).
 */
export function RatingPage() {
  const rating = useAttendanceRating()
  const classes = useClasses()
  const currentUserId = useSession().session?.user.id
  const [search, setSearch] = useState('')
  const [selectedClassIds, setSelectedClassIds] = useState<number[]>([])
  const [correction, setCorrection] = useState<RatingRow | null>(null)
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null)
  const [sortKey, setSortKey] = useState<MobileRatingSortKey>('percent')
  const [descending, setDescending] = useState(true)

  let content
  if (rating.isPending) {
    content = <LoadingState label="Загружаем рейтинг…" />
  } else if (rating.isError) {
    content = <ErrorState onRetry={() => void rating.refetch()} />
  } else {
    const query = search.trim().toLocaleLowerCase('ru-RU')
    const rows = rating.data.items.filter(
      (row) =>
        (selectedClassIds.length === 0 ||
          selectedClassIds.includes(row.classId)) &&
        (!query ||
          `${row.gameNickname} ${row.className}`
            .toLocaleLowerCase('ru-RU')
            .includes(query)),
    )
    content = (
      <Card className="grid gap-3 max-[900px]:flex max-[900px]:min-h-0 max-[900px]:flex-1 max-[900px]:flex-col">
        <div className="grid gap-3 max-[900px]:shrink-0">
          <div className="grid gap-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 whitespace-nowrap font-sans text-base font-bold text-foreground max-[360px]:text-sm">
                Посещение событий
              </h2>
              <span
                aria-live="polite"
                className="hidden shrink-0 whitespace-nowrap text-[11px] text-muted-foreground max-[360px]:text-[10px] max-[900px]:inline"
              >
                Игроков: {rows.length} из {rating.data.items.length}
              </span>
            </div>
            <div className="hidden justify-end max-[900px]:flex">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Сбросить выбранные классы"
                disabled={selectedClassIds.length === 0}
                onClick={() => setSelectedClassIds([])}
              >
                Сбросить
              </Button>
            </div>
            <p className="m-0 text-sm text-muted-foreground max-[900px]:hidden">
              Учитываются завершённые события: {rating.data.eventCount}. Процент
              — от событий, в которых участник был в составе.
            </p>
          </div>
          <div className="grid items-end gap-3 min-[1200px]:grid-cols-[minmax(0,1fr)_minmax(220px,320px)]">
            <div className="grid gap-1 text-xs text-muted-foreground">
              <div className="hidden items-center justify-between gap-2 max-[900px]:flex max-[900px]:px-1">
                <span>
                  {selectedClassIds.length > 0
                    ? `Классы · ${selectedClassIds.length} выбрано`
                    : 'Классы · Все'}
                </span>
              </div>
              <div className="max-[900px]:overflow-x-auto max-[900px]:[scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <ClassIconFilter
                  classes={classes.data ?? []}
                  selectedClassIds={selectedClassIds}
                  scrollableOnMobile
                  onToggle={(classId) =>
                    setSelectedClassIds((current) =>
                      current.includes(classId)
                        ? current.filter((value) => value !== classId)
                        : [...current, classId],
                    )
                  }
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span aria-live="polite" className="max-[900px]:hidden">
                  Игроков: {rows.length} из {rating.data.items.length}
                </span>
                {selectedClassIds.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Сбросить фильтр классов"
                    className="max-[900px]:hidden"
                    onClick={() => setSelectedClassIds([])}
                  >
                    Сбросить
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2 max-[900px]:hidden">
              <Input
                type="search"
                aria-label="Поиск по участнику"
                placeholder="Поиск по нику или классу"
                value={search}
                onChange={(change) => setSearch(change.target.value)}
              />
            </div>
          </div>
        </div>
        <div className="max-[900px]:hidden">
          <DataTable
            label="Рейтинг посещения"
            columns={columns}
            data={rows}
            getRowId={(row) => row.userId}
            highlightRowId={currentUserId}
            sortable
            initialSorting={[{ id: 'percent', desc: true }]}
            numbered
            scrollable
            rowAction={
              rating.data.canCorrect
                ? (row) => (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setCorrection(row)}
                    >
                      Корректировка
                    </Button>
                  )
                : undefined
            }
            empty={
              <EmptyState
                title={query ? 'Никого не нашли' : 'Участников пока нет'}
                description={
                  query
                    ? 'Измените поиск.'
                    : 'Рейтинг появится, когда в составе будут участники.'
                }
              />
            }
          />
        </div>
        <div className="hidden min-h-0 flex-1 max-[900px]:flex">
          <MobileRatingTable
            rows={rows}
            currentUserId={currentUserId}
            expandedUserId={expandedUserId}
            onExpandedUserIdChange={setExpandedUserId}
            sortKey={sortKey}
            descending={descending}
            onSortKeyChange={setSortKey}
            onDescendingChange={setDescending}
            canCorrect={rating.data.canCorrect}
            onCorrect={setCorrection}
            empty={
              <EmptyState
                title={query ? 'Никого не нашли' : 'Участников пока нет'}
                description={
                  query
                    ? 'Измените поиск.'
                    : 'Рейтинг появится, когда в составе будут участники.'
                }
              />
            }
          />
        </div>
        {rating.data.truncated ? (
          <output className="text-sm text-muted-foreground">
            Показаны первые {MEMBER_LIST_LIMIT} участников.
          </output>
        ) : null}
      </Card>
    )
  }

  return (
    <section className="flex min-h-0 flex-col max-[900px]:flex-1">
      <PageHeader
        title="Рейтинг посещения"
        description="Посещения, пропуски и пати-лидерство участников клана."
        className="-mt-6 mb-3 max-[900px]:mt-0 max-[900px]:mb-6"
      />
      {content}
      {correction ? (
        <ActivityCorrectionDialog
          key={`rating-${correction.userId}`}
          kind="rating"
          row={correction}
          onClose={() => setCorrection(null)}
          onSaved={() => setExpandedUserId(null)}
        />
      ) : null}
    </section>
  )
}
