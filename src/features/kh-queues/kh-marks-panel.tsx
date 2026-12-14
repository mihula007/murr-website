import { Bookmark, BookmarkX } from 'lucide-react'
import { KH_QUEUE_LABELS } from '@contracts/kh'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/states/error-state'
import { LoadingState } from '@/components/states/loading-state'
import { useKhMarks, useSetKhMark } from './api'

export function KhMarksPanel() {
  const marks = useKhMarks()
  const setMark = useSetKhMark()

  if (marks.isPending) {
    return <LoadingState label="Загружаем отметки…" />
  }
  if (marks.isError || !marks.data) {
    return (
      <ErrorState
        title="Не удалось загрузить отметки"
        onRetry={() => void marks.refetch()}
      />
    )
  }
  if (marks.data.items.length === 0) {
    return (
      <p className="rounded-xl border border-border-accent bg-surface-from/70 p-6 text-center text-sm text-muted-foreground">
        Отметок пока нет
      </p>
    )
  }

  return (
    <section aria-label="Сохранённые отметки" className="space-y-3">
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
        {marks.data.items.map((mark) => {
          const target =
            mark.kind === 'profile'
              ? { kind: 'profile' as const, userId: mark.userId }
              : { kind: 'entry' as const, entryId: mark.entryId }
          const place =
            mark.kind === 'profile'
              ? mark.activeQueueKeys.length
                ? mark.activeQueueKeys
                    .map((queueKey) => KH_QUEUE_LABELS[queueKey])
                    .join(', ')
                : 'Сейчас ни в одной очереди'
              : KH_QUEUE_LABELS[mark.queueKey]
          const scope =
            mark.kind === 'entry'
              ? `Только очередь «${KH_QUEUE_LABELS[mark.queueKey]}»`
              : mark.scope === 'all'
                ? 'Все очереди'
                : mark.queueKey
                  ? `Только очередь «${KH_QUEUE_LABELS[mark.queueKey]}»`
                  : 'Очередь не указана'

          return (
            <li
              key={mark.markId}
              className="flex min-w-0 items-start gap-3 rounded-xl border border-border-accent/70 bg-surface-from/70 p-4 shadow-sm"
            >
              <Bookmark
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 fill-current text-highlight"
              />
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{mark.title}</p>
                <p className="mt-1 break-words text-sm">{mark.gameNickname}</p>
                <p className="mt-1 text-xs text-muted-foreground">{scope}</p>
                <p className="mt-1 break-words text-xs text-muted-foreground">
                  {place}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Снять отметку «${mark.title}»: ${mark.gameNickname}`}
                disabled={setMark.isPending}
                onClick={() =>
                  setMark.mutate({ target, marked: false, markId: mark.markId })
                }
              >
                <BookmarkX aria-hidden="true" className="size-4" />
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
