import { useState } from 'react'
import {
  Bookmark,
  BookmarkPlus,
  ChevronDown,
  Plus,
  UserPlus,
  X,
  Check,
} from 'lucide-react'
import {
  KH_BUYOUT_IDS,
  KH_QUEUE_IDS,
  KH_QUEUE_LABELS,
  type KhQueueEntry,
  type KhQueueId,
} from '@contracts/kh'
import type { AccessRole } from '@/app/access'
import { Button } from '@/components/ui/button'
import { VirtualList, type Paging } from '@/components/virtual-list'

export type KhQueueBoardData = Record<
  KhQueueId,
  { items: KhQueueEntry[]; hasMore: boolean }
>

type QueueCell = {
  key: string
  queueKey: KhQueueId
  entry?: KhQueueEntry
}

type KhQueueBoardProps = {
  queueKeys?: readonly KhQueueId[]
  queues: KhQueueBoardData
  accessRole: AccessRole
  userId?: string
  paging: Paging
  onJoin: (queueKey: KhQueueId) => void
  onLeave: (queueKey: KhQueueId, entryId: string) => void
  onIssue: (queueKey: KhQueueId, entryId: string) => void
  onRemove?: (queueKey: KhQueueId, entryId: string) => void
  onAddMember?: (queueKey: KhQueueId) => void
  onToggleMark?: (
    queueKey: KhQueueId,
    entry: KhQueueEntry,
    markId?: string,
  ) => void
  onRepeat?: (
    queueKey: KhQueueId,
    entryId: string,
    autoRejoin: boolean,
  ) => void | Promise<unknown>
  maxActiveQueues?: number
  activeQueueCount?: number
  limitedQueueKeys?: readonly KhQueueId[]
  canManageLimit?: boolean
  settingsUpdating?: boolean
  onLimitQueueChange?: (queueKey: KhQueueId, enabled: boolean) => void
}

export function KhQueueBoard({
  queueKeys = KH_QUEUE_IDS,
  queues,
  accessRole,
  userId,
  paging,
  onJoin,
  onLeave,
  onIssue,
  onRemove = () => undefined,
  onAddMember = () => undefined,
  onToggleMark = () => undefined,
  onRepeat = () => undefined,
  maxActiveQueues = 15,
  activeQueueCount = 0,
  limitedQueueKeys = [...KH_QUEUE_IDS],
  canManageLimit = false,
  settingsUpdating = false,
  onLimitQueueChange = () => undefined,
}: KhQueueBoardProps) {
  const [expandedQueue, setExpandedQueue] = useState<KhQueueId | null>(null)
  const [repeatOverrides, setRepeatOverrides] = useState<
    Record<string, boolean>
  >({})
  const canJoin =
    accessRole === 'member' ||
    accessRole === 'officer' ||
    accessRole === 'admin'
  const canIssue = accessRole === 'master' || accessRole === 'admin'
  const canRemove = accessRole === 'master' || accessRole === 'admin'
  const canManageQueue = canIssue
  const canReserveCell = (queueKey: KhQueueId) =>
    canJoin &&
    (!limitedQueueKeys.includes(queueKey) ||
      activeQueueCount < maxActiveQueues) &&
    !queues[queueKey].hasMore &&
    !queues[queueKey].items.some((entry) => entry.userId === userId)
  const cellsInQueue = (queueKey: KhQueueId): QueueCell[] => [
    ...queues[queueKey].items.map((entry) => ({
      key: `${queueKey}:${entry.id}`,
      queueKey,
      entry,
    })),
    ...(canReserveCell(queueKey)
      ? [{ key: `${queueKey}:free`, queueKey }]
      : []),
  ]

  const renderCell = (cell: QueueCell) => {
    const { queueKey, entry } = cell
    const label = KH_QUEUE_LABELS[queueKey]
    if (!entry) {
      return (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-9 w-full justify-center gap-1 border-live-border bg-live-surface px-1 text-center text-xs leading-tight text-live shadow-sm transition-[filter,background,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:scale-[1.02] hover:border-live hover:brightness-125 hover:shadow-md active:translate-y-px motion-reduce:transition-none motion-reduce:hover:transform-none"
          aria-label={`Встать в очередь «${label}»`}
          onClick={() => onJoin(queueKey)}
        >
          <Plus aria-hidden="true" className="size-4 shrink-0" />
          Свободно
        </Button>
      )
    }
    const hasControls = canIssue || canRemove || entry.userId === userId
    const compactBuyout = KH_BUYOUT_IDS.includes(queueKey)
    const marks = entry.marks ?? []
    const hasAllQueuesMark = marks.some((mark) => mark.scope === 'all')
    const hasQueueMark = marks.some((mark) => mark.scope === 'queue')
    const canAddMark = entry.userId
      ? !hasAllQueuesMark || !hasQueueMark
      : marks.length === 0
    return (
      <div
        data-queue-entry
        {...(entry.userId === userId ? { 'data-own-entry': '' } : {})}
        className={`group/kh-entry grid min-h-9 min-w-0 items-center gap-y-1 rounded-lg border border-border-strong/80 bg-linear-145/srgb from-surface-inset/75 to-card/65 px-1 py-1 shadow-md backdrop-blur-[2px] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-primary/70 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:transform-none ${compactBuyout ? 'grid-cols-[minmax(0,1fr)_auto] gap-x-1' : 'grid-cols-1'} ${entry.userId === userId ? 'bg-item-highlight! border-2! border-highlight! ring-2 ring-highlight' : ''}`}
      >
        <span data-entry-primary className="min-w-0 text-left">
          <span
            data-entry-nickname
            className="min-w-0 break-all text-left text-xs leading-tight"
          >
            {entry.gameNickname}
          </span>
        </span>
        {canManageQueue && marks.length > 0 ? (
          <span
            data-entry-marks
            className={`flex min-w-0 flex-wrap items-center justify-start gap-1 ${compactBuyout ? 'col-span-2 row-start-2' : ''}`}
          >
            {marks.map((mark) => (
              <Button
                key={mark.markId}
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 min-w-0 max-w-full justify-start gap-1 rounded-md px-1 text-[10px] leading-tight text-highlight hover:bg-highlight/10"
                aria-label={`Снять отметку «${mark.title}»: ${entry.gameNickname} в очереди «${label}»`}
                title={`Снять отметку «${mark.title}»`}
                onClick={() => onToggleMark(queueKey, entry, mark.markId)}
              >
                <Bookmark
                  aria-hidden="true"
                  className="size-3 shrink-0 fill-current"
                />
                <span className="truncate">{mark.title}</span>
                <X aria-hidden="true" className="size-3 shrink-0" />
              </Button>
            ))}
          </span>
        ) : null}
        {hasControls ? (
          <span
            data-entry-controls
            className={`flex min-h-6 min-w-0 items-center justify-end gap-0.5 ${compactBuyout ? 'col-start-2 row-start-1' : 'w-full'}`}
          >
            <span
              className={`flex min-w-0 flex-wrap items-center justify-end gap-0.5 ${compactBuyout ? '' : 'flex-1'}`}
            >
              {canIssue ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5 shrink-0 text-live transition-[transform,background] duration-200 hover:scale-110 hover:bg-live-surface motion-reduce:transition-none motion-reduce:hover:transform-none"
                  aria-label={`Отметить выдачу: ${entry.gameNickname} в очереди «${label}»`}
                  onClick={() => onIssue(queueKey, entry.id)}
                >
                  <Check aria-hidden="true" size={15} />
                </Button>
              ) : null}
              {canManageQueue && canAddMark ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5 shrink-0 text-muted-foreground transition-[transform,background] duration-200 hover:scale-110 hover:bg-secondary motion-reduce:transition-none motion-reduce:hover:transform-none"
                  aria-label={`Поставить отметку: ${entry.gameNickname} в очереди «${label}»`}
                  title={
                    marks.length > 0
                      ? 'Добавить отметку с другой областью'
                      : 'Поставить отметку'
                  }
                  onClick={() => onToggleMark(queueKey, entry)}
                >
                  <BookmarkPlus aria-hidden="true" className="size-[14px]" />
                </Button>
              ) : null}
              {entry.userId === userId ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5 shrink-0 text-muted-foreground transition-[transform,background] duration-200 hover:scale-110 hover:bg-secondary motion-reduce:transition-none motion-reduce:hover:transform-none"
                  aria-label={`Убрать ${entry.gameNickname} из очереди «${label}»`}
                  onClick={() => onLeave(queueKey, entry.id)}
                >
                  <X aria-hidden="true" size={14} />
                </Button>
              ) : null}
              {canRemove && entry.userId !== userId ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5 shrink-0 text-destructive"
                  aria-label={`Удалить ${entry.gameNickname} из очереди «${label}»`}
                  onClick={() => onRemove(queueKey, entry.id)}
                >
                  <X aria-hidden="true" size={14} />
                </Button>
              ) : null}
              {entry.userId === userId ? (
                <label
                  data-entry-repeat
                  className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full border border-primary/60 bg-primary/10 text-xs shadow"
                  title="После выдачи снова встать в очередь"
                >
                  <input
                    type="checkbox"
                    className="size-3 accent-highlight"
                    aria-label="После выдачи снова встать в очередь"
                    checked={repeatOverrides[entry.id] ?? entry.autoRejoin}
                    onChange={(event) => {
                      const autoRejoin = event.currentTarget.checked
                      setRepeatOverrides((current) => ({
                        ...current,
                        [entry.id]: autoRejoin,
                      }))
                      void Promise.resolve(
                        onRepeat(queueKey, entry.id, autoRejoin),
                      )
                        .then(() => undefined)
                        .catch(() => {
                          setRepeatOverrides((current) => ({
                            ...current,
                            [entry.id]: entry.autoRejoin,
                          }))
                        })
                    }}
                  />
                </label>
              ) : null}
            </span>
          </span>
        ) : (
          <span aria-hidden="true" />
        )}
      </div>
    )
  }

  const renderColumn = (queueKey: KhQueueId) => {
    const imageNumber = KH_QUEUE_IDS.indexOf(queueKey) + 1
    const queue = queues[queueKey]
    return (
      <section
        key={queueKey}
        aria-labelledby={`kh-column-${queueKey}`}
        className="group/kh-column flex h-full min-w-0 flex-col rounded-xl border border-border-accent/70 bg-linear-145/srgb from-surface-from/80 to-surface-to/80 p-1.5 shadow-lg backdrop-blur-sm transition-[border-color,box-shadow] duration-300 hover:border-primary/80 hover:shadow-xl motion-reduce:transition-none"
      >
        {canManageLimit ? (
          <label className="flex min-h-7 items-center justify-center gap-1 text-xs leading-tight text-muted-foreground">
            <input
              type="checkbox"
              aria-label={`Учитывать очередь «${KH_QUEUE_LABELS[queueKey]}» в лимите`}
              className="size-3 accent-primary"
              checked={limitedQueueKeys.includes(queueKey)}
              aria-disabled={settingsUpdating}
              onClick={(event) => {
                if (settingsUpdating) {
                  event.preventDefault()
                }
              }}
              onChange={(event) =>
                onLimitQueueChange(queueKey, event.currentTarget.checked)
              }
            />
            {limitedQueueKeys.includes(queueKey) ? 'В лимите' : 'Нет лимита'}
          </label>
        ) : (
          <p className="flex min-h-7 items-center justify-center text-xs leading-tight text-muted-foreground">
            {limitedQueueKeys.includes(queueKey) ? 'В лимите' : 'Нет лимита'}
          </p>
        )}
        <h2
          id={`kh-column-${queueKey}`}
          className="relative isolate mb-2 flex min-h-[82px] min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-border-accent/70 bg-linear-145/srgb from-surface-inset/75 to-card/75 px-1 py-2 text-center text-xs leading-tight font-bold text-highlight shadow-md backdrop-blur-sm"
        >
          <span className="pointer-events-none absolute inset-x-2 top-0 h-px bg-primary/70 shadow-sm" />
          <img
            src={`/kh-rewards/${imageNumber}.png`}
            alt=""
            className="size-12 shrink-0 object-contain drop-shadow-md"
          />
          <span className="min-w-0 break-words drop-shadow-sm">
            {KH_QUEUE_LABELS[queueKey]}
          </span>
          {canManageQueue ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 shrink-0 text-muted-foreground hover:text-highlight"
              aria-label={`Добавить участника в очередь «${KH_QUEUE_LABELS[queueKey]}»`}
              title="Добавить участника"
              onClick={() => onAddMember(queueKey)}
            >
              <UserPlus aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
        </h2>
        <VirtualList
          items={cellsInQueue(queueKey)}
          getKey={(cell) => cell.key}
          renderItem={renderCell}
          label={`Очередь КХ: ${KH_QUEUE_LABELS[queueKey]}`}
          estimateSize={46}
          paging={{
            ...paging,
            hasMore: queue.hasMore,
          }}
          showLoadMore={false}
          preserveWindowPositionOnResize={false}
          gridClassName="[overflow-anchor:none]"
          gap="sm"
        />
      </section>
    )
  }

  return (
    <section aria-label="Очереди КХ" className="space-y-5">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Занято ячеек: {activeQueueCount} из {maxActiveQueues}
        {activeQueueCount >= maxActiveQueues && canJoin
          ? ' · лимит достигнут'
          : ''}
      </p>
      <div className="space-y-2 lg:hidden">
        {queueKeys.map((queueKey) => {
          const imageNumber = KH_QUEUE_IDS.indexOf(queueKey) + 1
          const isExpanded = expandedQueue === queueKey
          const queue = queues[queueKey]
          return (
            <section
              key={queueKey}
              className={`overflow-hidden rounded-xl border bg-surface-from/70 shadow-md backdrop-blur-sm transition-[border-color,box-shadow] duration-300 ${isExpanded ? 'border-primary/80 shadow-lg' : 'border-border-accent/70'}`}
            >
              {canManageLimit ? (
                <label className="flex min-h-10 items-center gap-2 border-b border-border-accent/50 px-3 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    aria-label={`Учитывать очередь «${KH_QUEUE_LABELS[queueKey]}» в лимите`}
                    className="size-4 accent-primary"
                    checked={limitedQueueKeys.includes(queueKey)}
                    aria-disabled={settingsUpdating}
                    onClick={(event) => {
                      if (settingsUpdating) {
                        event.preventDefault()
                      }
                    }}
                    onChange={(event) =>
                      onLimitQueueChange(queueKey, event.currentTarget.checked)
                    }
                  />
                  {limitedQueueKeys.includes(queueKey)
                    ? 'В лимите'
                    : 'Нет лимита'}
                </label>
              ) : (
                <p className="flex min-h-10 items-center border-b border-border-accent/50 px-3 text-sm text-muted-foreground">
                  {limitedQueueKeys.includes(queueKey)
                    ? 'В лимите'
                    : 'Нет лимита'}
                </p>
              )}
              <div className="group/kh-mobile relative isolate min-h-14 overflow-hidden bg-linear-145/srgb from-surface-inset/80 to-card/65 transition-[background,filter] duration-200 hover:brightness-110 motion-reduce:transition-none">
                <div className="pointer-events-none relative flex min-h-14 items-center gap-3 px-3 py-2">
                  <span className="pointer-events-none absolute inset-y-2 left-0 w-1 rounded-full bg-linear-180/srgb from-highlight to-primary shadow-sm" />
                  <span className="relative grid size-10 shrink-0 place-items-center rounded-xl border border-primary/55 bg-primary/10 text-highlight shadow-md transition-[transform,box-shadow] duration-300 group-hover/kh-mobile:rotate-3 group-hover/kh-mobile:scale-105 group-hover/kh-mobile:shadow-lg motion-reduce:transition-none">
                    <img
                      src={`/kh-rewards/${imageNumber}.png`}
                      alt=""
                      className="size-10 object-contain drop-shadow-sm"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2
                      id={`kh-mobile-title-${queueKey}`}
                      className="block text-sm font-bold text-highlight drop-shadow-sm"
                    >
                      {KH_QUEUE_LABELS[queueKey]}
                    </h2>
                    <span
                      id={`kh-mobile-count-${queueKey}`}
                      className="mt-0.5 block text-xs text-muted-foreground"
                    >
                      {queue.items.length}
                      {queue.hasMore ? '+' : ''} в очереди
                    </span>
                  </div>
                  <ChevronDown
                    aria-hidden="true"
                    className={`size-5 shrink-0 text-primary transition-transform duration-300 motion-reduce:transition-none ${isExpanded ? 'rotate-180' : ''}`}
                  />
                </div>
                <button
                  type="button"
                  aria-labelledby={`kh-mobile-title-${queueKey}`}
                  aria-describedby={`kh-mobile-count-${queueKey}`}
                  aria-expanded={isExpanded}
                  aria-controls={`kh-mobile-list-${queueKey}`}
                  className="absolute inset-0 z-10 size-full rounded-xl bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  onClick={() => setExpandedQueue(isExpanded ? null : queueKey)}
                />
                {canManageQueue ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute top-1/2 right-8 z-20 h-8 -translate-y-1/2 gap-1 px-2 text-[10px] text-highlight"
                    aria-label={`Добавить участника в очередь «${KH_QUEUE_LABELS[queueKey]}»`}
                    title="Добавить участника"
                    onClick={() => onAddMember(queueKey)}
                  >
                    <UserPlus aria-hidden="true" className="size-4" />
                    Добавить
                  </Button>
                ) : null}
              </div>
              {isExpanded ? (
                <div
                  id={`kh-mobile-list-${queueKey}`}
                  className="animate-in fade-in slide-in-from-top-1 border-t border-border-accent/60 bg-background/40 p-2 shadow-inner duration-200 motion-reduce:animate-none"
                >
                  <VirtualList
                    items={cellsInQueue(queueKey)}
                    getKey={(cell) => cell.key}
                    renderItem={renderCell}
                    label={`Очередь КХ: ${KH_QUEUE_LABELS[queueKey]}`}
                    estimateSize={46}
                    preserveWindowPositionOnResize={false}
                    gridClassName="[overflow-anchor:none]"
                    paging={{ ...paging, hasMore: queue.hasMore }}
                  />
                </div>
              ) : null}
            </section>
          )
        })}
      </div>

      <div
        className={`hidden items-stretch gap-2 lg:grid ${queueKeys.length === 2 ? 'grid-cols-[repeat(2,minmax(0,12rem))]' : queueKeys.length === 13 ? 'grid-cols-[repeat(13,minmax(0,1fr))]' : 'grid-cols-[repeat(15,minmax(0,1fr))]'}`}
      >
        {queueKeys.map(renderColumn)}
      </div>
    </section>
  )
}
