import { useEffect, useRef, useState } from 'react'
import { useForm, useStore } from '@tanstack/react-form'
import { Send, Users } from 'lucide-react'
import { z } from 'zod'
import type { BoardChatMessage } from '@contracts/board'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { Badge } from '@/components/ui/surfaces'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LoadingState } from '@/components/states/loading-state'
import { ErrorState } from '@/components/states/error-state'
import { toast } from '@/components/ui/toaster'
import { fieldError } from '@/components/form/form-field'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { formatDateTimeMsk } from '@/lib/format-date'
import type { OnlineBoardMember } from './presence'

const messageSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Напишите сообщение')
    .max(500, 'Максимум 500 символов'),
})
const viewerDotClasses = [
  'bg-primary',
  'bg-destructive',
  'bg-highlight',
  'bg-secondary',
] as const

export function BoardChatPanel({
  messages,
  online,
  loading,
  failed,
  sending,
  onSend,
  onRetry,
}: {
  messages: BoardChatMessage[]
  online: OnlineBoardMember[]
  loading: boolean
  failed: boolean
  sending: boolean
  onSend: (message: string) => Promise<void>
  onRetry: () => void
}) {
  const [viewersOpen, setViewersOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const form = useForm({
    defaultValues: { message: '' },
    validators: { onSubmit: messageSchema },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      try {
        await onSend(messageSchema.parse(value).message)
        form.reset()
      } catch {
        toast.error('Не удалось отправить сообщение. Попробуйте ещё раз.')
      }
    },
  })
  const dirty = useStore(form.store, (state) => state.isDirty)
  const { dialog } = useUnsavedChangesGuard(dirty)

  useEffect(() => {
    const list = listRef.current
    if (list) {
      list.scrollTop = list.scrollHeight
    }
  }, [messages.length])

  return (
    <aside className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface-from">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <h2 className="m-0 truncate text-lg">Обсуждение</h2>
          <p className="m-0 text-xs text-muted-foreground">Чат комнаты</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => setViewersOpen(true)}
        >
          <Users size={16} aria-hidden="true" /> Зрители ({online.length})
        </Button>
      </header>
      <div
        ref={listRef}
        role="log"
        aria-label="Сообщения обсуждения"
        aria-live="polite"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-3"
      >
        {loading ? <LoadingState label="Загружаем сообщения…" /> : null}
        {failed ? (
          <ErrorState message="Не удалось загрузить чат." onRetry={onRetry} />
        ) : null}
        {!loading && !failed && messages.length === 0 ? (
          <p className="m-0 py-3 text-center text-sm text-muted-foreground">
            Сообщений пока нет. Начните обсуждение тактики.
          </p>
        ) : null}
        {messages.map((message) => (
          <article
            key={message.id}
            className="max-w-full rounded-lg bg-surface-inset px-3 py-2"
          >
            <header className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <span className="truncate text-sm font-semibold">
                {message.authorNickname}
              </span>
              <time className="text-[10px] text-muted-foreground">
                {formatDateTimeMsk(message.createdAt)}
              </time>
            </header>
            <p className="m-0 mt-1 whitespace-pre-wrap break-words text-sm">
              {message.message}
            </p>
          </article>
        ))}
      </div>
      <form
        noValidate
        className="grid shrink-0 gap-2 border-t border-border p-3"
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.Subscribe selector={(state) => state.submissionAttempts > 0}>
          {(submitted) => (
            <form.Field name="message">
              {(field) => {
                const error = fieldError(field.state.meta, submitted)
                return (
                  <div className="grid gap-1">
                    <Textarea
                      aria-label="Сообщение в чат"
                      aria-invalid={Boolean(error)}
                      aria-describedby={
                        error ? 'board-chat-message-error' : undefined
                      }
                      maxLength={500}
                      rows={2}
                      placeholder="Напишите сообщение…"
                      className="min-h-16 resize-y text-sm"
                      value={field.state.value}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      onBlur={field.handleBlur}
                      onKeyDown={(event) => {
                        if (
                          (event.ctrlKey || event.metaKey) &&
                          event.key === 'Enter'
                        ) {
                          event.preventDefault()
                          void form.handleSubmit()
                        }
                      }}
                    />
                    {error ? (
                      <p
                        id="board-chat-message-error"
                        className="m-0 text-xs text-destructive"
                      >
                        {error}
                      </p>
                    ) : null}
                  </div>
                )
              }}
            </form.Field>
          )}
        </form.Subscribe>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">До 500 символов</span>
          <form.Subscribe selector={(state) => state.values.message.length > 0}>
            {(hasMessage) => (
              <Button type="submit" size="sm" disabled={sending || !hasMessage}>
                <Send size={15} aria-hidden="true" /> Отправить
              </Button>
            )}
          </form.Subscribe>
        </div>
      </form>
      {dialog}
      <Dialog open={viewersOpen} onOpenChange={setViewersOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Зрители доски</DialogTitle>
            <DialogDescription>
              Участники, которые сейчас подключены к комнате.
            </DialogDescription>
          </DialogHeader>
          {online.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">
              Сейчас больше никого нет.
            </p>
          ) : (
            <ul className="m-0 grid max-h-[60svh] list-none gap-2 overflow-y-auto p-0">
              {online.map((viewer, index) => (
                <li key={viewer.userId} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`size-2.5 rounded-full ${viewerDotClasses[index % viewerDotClasses.length]}`}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {viewer.nickname}
                  </span>
                  <Badge>
                    {viewer.status === 'drawing'
                      ? 'Рисует'
                      : viewer.status === 'moving'
                        ? 'Двигает карту'
                        : 'В сети'}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </aside>
  )
}
