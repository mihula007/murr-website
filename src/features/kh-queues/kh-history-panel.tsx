import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { KH_QUEUE_IDS, KH_QUEUE_LABELS, type KhQueueId } from '@contracts/kh'
import { utcToMoscow } from '@contracts/moscow-time'
import { ErrorState } from '@/components/states/error-state'
import { LoadingState } from '@/components/states/loading-state'
import { ScrollableVirtualList, pagingOf } from '@/components/virtual-list'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/surfaces'
import { useKhRewardHistoryColumns } from './api'

const HISTORY_PERIODS = [
  { key: 'last-week', label: 'Прошлая неделя' },
  { key: 'week-before-last', label: 'Позапрошлая неделя' },
  { key: 'last-14-days', label: 'Две недели назад' },
  { key: 'previous-month', label: 'Месяц назад' },
] as const

type HistoryPeriod = (typeof HISTORY_PERIODS)[number]['key']

function dateAtNoon(date: string) {
  return new Date(`${date}T12:00:00.000Z`)
}

function dateString(date: Date) {
  return date.toISOString().slice(0, 10)
}

function shiftDays(date: Date, days: number) {
  const result = new Date(date)
  result.setUTCDate(result.getUTCDate() + days)
  return result
}

function historyPeriodRange(period: HistoryPeriod, moscowToday: string) {
  const today = dateAtNoon(moscowToday)
  if (period === 'last-14-days') {
    return { dateFrom: dateString(shiftDays(today, -13)), dateTo: moscowToday }
  }
  if (period === 'previous-month') {
    const firstOfThisMonth = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1, 12),
    )
    const lastOfPreviousMonth = shiftDays(firstOfThisMonth, -1)
    const firstOfPreviousMonth = new Date(
      Date.UTC(
        lastOfPreviousMonth.getUTCFullYear(),
        lastOfPreviousMonth.getUTCMonth(),
        1,
        12,
      ),
    )
    return {
      dateFrom: dateString(firstOfPreviousMonth),
      dateTo: dateString(lastOfPreviousMonth),
    }
  }

  const mondayOffset = (today.getUTCDay() + 6) % 7
  const thisWeekMonday = shiftDays(today, -mondayOffset)
  const daysBack = period === 'last-week' ? 7 : 14
  const dateFrom = shiftDays(thisWeekMonday, -daysBack)
  return {
    dateFrom: dateString(dateFrom),
    dateTo: dateString(shiftDays(dateFrom, 6)),
  }
}

export function KhHistoryPanel({
  queueKeys = KH_QUEUE_IDS,
  compact = false,
}: {
  queueKeys?: readonly KhQueueId[]
  compact?: boolean
}) {
  const [defaultPeriod] = useState(() => {
    const moscowToday = utcToMoscow(new Date()).date
    return historyPeriodRange('last-week', moscowToday)
  })
  const [dateFrom, setDateFrom] = useState(defaultPeriod.dateFrom)
  const [dateTo, setDateTo] = useState(defaultPeriod.dateTo)
  const [expandedQueue, setExpandedQueue] = useState<KhQueueId | null>(null)
  const history = useKhRewardHistoryColumns(dateFrom, dateTo)
  const paging = pagingOf(history)
  const historyByQueue = history.data
  const hasItems = historyByQueue
    ? queueKeys.some((queueKey) => historyByQueue[queueKey].items.length > 0)
    : false
  const invalidDateRange = dateFrom > dateTo

  const renderQueueList = (queueKey: KhQueueId) => {
    const queue = historyByQueue?.[queueKey]
    if (!queue || queue.items.length === 0) {
      return (
        <p className="rounded-lg border border-border/60 bg-surface-inset/50 px-2 py-3 text-center text-xs text-muted-foreground">
          За этот период выдач нет.
        </p>
      )
    }
    return (
      <ScrollableVirtualList
        items={queue.items}
        getKey={(item) => item.id}
        renderItem={(item) => (
          <article className="min-w-0 break-words rounded-lg border border-border/70 bg-surface-inset px-2 py-2 text-center text-sm">
            {item.gameNickname}
          </article>
        )}
        label={`История КХ: ${KH_QUEUE_LABELS[queueKey]}`}
        estimateSize={42}
        viewportRows={20}
        viewportHeight="min(70dvh, 760px)"
        paging={{ ...paging, hasMore: queue.hasMore }}
        gap="sm"
      />
    )
  }

  const Container = compact ? 'div' : Card
  return (
    <Container
      className={
        compact
          ? 'mt-5 grid min-w-0 items-start justify-start gap-3 lg:grid-cols-[minmax(0,25rem)_minmax(8rem,11rem)]'
          : 'my-4 space-y-4'
      }
    >
      <div
        className={
          compact
            ? 'min-w-0 space-y-4 lg:col-start-2 lg:row-start-1'
            : 'space-y-4'
        }
      >
        <fieldset className="space-y-2 border-0 p-0">
          <legend className="text-sm font-medium">Быстрый выбор периода</legend>
          <div
            className={compact ? 'grid min-w-0 gap-2' : 'flex flex-wrap gap-2'}
          >
            {HISTORY_PERIODS.map((period) => (
              <Button
                key={period.key}
                type="button"
                variant="outline"
                size="sm"
                className={
                  compact ? 'h-11 w-full min-w-0 whitespace-normal' : undefined
                }
                onClick={() => {
                  const range = historyPeriodRange(
                    period.key,
                    utcToMoscow(new Date()).date,
                  )
                  setDateFrom(range.dateFrom)
                  setDateTo(range.dateTo)
                }}
              >
                {period.label}
              </Button>
            ))}
          </div>
        </fieldset>

        <div
          className={
            compact ? 'flex min-w-0 flex-col gap-3' : 'flex flex-wrap gap-3'
          }
        >
          <label className="flex flex-col gap-1 text-sm">
            С даты
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.currentTarget.value)}
              className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-input-background px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            По дату
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.currentTarget.value)}
              className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-input-background px-3"
            />
          </label>
        </div>
      </div>

      <div
        className={
          compact ? 'min-w-0 lg:col-start-1 lg:row-start-1' : 'min-w-0'
        }
      >
        {invalidDateRange ? (
          <p role="alert" className="text-sm text-destructive">
            Начало периода должно быть раньше конца.
          </p>
        ) : null}
        {history.isPending && !invalidDateRange ? (
          <LoadingState label="Загружаем историю выдачи…" />
        ) : null}
        {history.isError ? (
          <ErrorState
            title="Не удалось загрузить историю выдачи"
            onRetry={() => void history.refetch()}
          />
        ) : null}
        {!history.isPending &&
        !history.isError &&
        !invalidDateRange &&
        !hasItems &&
        !compact ? (
          <p className="text-sm text-muted-foreground">
            За этот период выдач нет.
          </p>
        ) : null}

        {historyByQueue && (hasItems || compact) ? (
          <>
            <div className="space-y-2 lg:hidden">
              {queueKeys.map((queueKey) => {
                const index = KH_QUEUE_IDS.indexOf(queueKey)
                const label = KH_QUEUE_LABELS[queueKey]
                const queue = historyByQueue[queueKey]
                const isExpanded = expandedQueue === queueKey
                return (
                  <section
                    key={queueKey}
                    className={`overflow-hidden rounded-xl border bg-surface-from/70 shadow-md backdrop-blur-sm transition-[border-color,box-shadow] duration-300 ${isExpanded ? 'border-primary/80 shadow-lg' : 'border-border-accent/70'}`}
                  >
                    <div className="group/kh-mobile relative isolate min-h-14 overflow-hidden bg-linear-145/srgb from-surface-inset/80 to-card/65 transition-[background,filter] duration-200 hover:brightness-110 motion-reduce:transition-none">
                      <button
                        type="button"
                        aria-label={label}
                        aria-expanded={isExpanded}
                        aria-controls={`kh-history-mobile-${queueKey}`}
                        className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() =>
                          setExpandedQueue(isExpanded ? null : queueKey)
                        }
                      >
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/55 bg-primary/10 text-highlight shadow-md">
                          <img
                            src={`/kh-rewards/${index + 1}.png`}
                            alt=""
                            className="size-10 object-contain drop-shadow-sm"
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-bold text-highlight">
                            {label}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {queue.items.length}
                            {queue.hasMore ? '+' : ''} выдач
                          </span>
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`size-5 shrink-0 text-primary transition-transform duration-300 motion-reduce:transition-none ${isExpanded ? 'rotate-180' : ''}`}
                        />
                      </button>
                    </div>
                    {isExpanded ? (
                      <div
                        id={`kh-history-mobile-${queueKey}`}
                        className="animate-in fade-in slide-in-from-top-1 border-t border-border-accent/60 bg-background/40 p-2 shadow-inner duration-200 motion-reduce:animate-none"
                      >
                        {renderQueueList(queueKey)}
                      </div>
                    ) : null}
                  </section>
                )
              })}
            </div>

            <div
              className={`hidden items-stretch gap-2 lg:grid ${queueKeys.length === 2 ? 'lg:grid-cols-[repeat(2,minmax(0,12rem))]' : queueKeys.length === 13 ? 'lg:grid-cols-[repeat(13,minmax(0,1fr))]' : 'lg:grid-cols-[repeat(15,minmax(0,1fr))]'}`}
            >
              {queueKeys.map((queueKey) => (
                <section
                  key={queueKey}
                  aria-labelledby={`kh-history-column-${queueKey}`}
                  className="group/kh-column flex h-full min-w-0 flex-col rounded-xl border border-border-accent/70 bg-linear-145/srgb from-surface-from/80 to-surface-to/80 p-1.5 shadow-lg backdrop-blur-sm transition-[border-color,box-shadow] duration-300 hover:border-primary/80 hover:shadow-xl motion-reduce:transition-none"
                >
                  {compact ? (
                    <div aria-hidden="true" className="min-h-7" />
                  ) : null}
                  <h2
                    id={`kh-history-column-${queueKey}`}
                    className="relative isolate mb-2 flex min-h-[82px] min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-border-accent/70 bg-linear-145/srgb from-surface-inset/75 to-card/75 px-1 py-2 text-center text-xs leading-tight font-bold text-highlight shadow-md backdrop-blur-sm"
                  >
                    <span className="pointer-events-none absolute inset-x-2 top-0 h-px bg-primary/70 shadow-sm" />
                    <img
                      src={`/kh-rewards/${KH_QUEUE_IDS.indexOf(queueKey) + 1}.png`}
                      alt=""
                      className="size-12 shrink-0 object-contain drop-shadow-md"
                    />
                    <span className="min-w-0 break-words drop-shadow-sm">
                      {KH_QUEUE_LABELS[queueKey]}
                    </span>
                  </h2>
                  {renderQueueList(queueKey)}
                </section>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </Container>
  )
}
