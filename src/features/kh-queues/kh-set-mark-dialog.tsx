import { useState } from 'react'
import { useForm, useStore } from '@tanstack/react-form'
import {
  KH_QUEUE_LABELS,
  KH_QUEUE_MARK_TITLE_LIMIT,
  khQueueMarkFormSchema,
  type KhQueueEntry,
  type KhQueueId,
  type KhQueueMarkForm,
} from '@contracts/kh'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { FormError } from '@/components/form/form-error'
import { fieldAria, fieldError, FormField } from '@/components/form/form-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { formErrorMessage, type AppError } from '@/lib/errors'
import { useSetKhMark } from './api'

type KhSetMarkDialogProps = {
  queueKey: KhQueueId
  entry: KhQueueEntry
  open: boolean
  onOpenChange: (open: boolean) => void
}

function KhSetMarkForm({
  queueKey,
  entry,
  onDone,
}: Pick<KhSetMarkDialogProps, 'queueKey' | 'entry'> & {
  onDone: () => void
}) {
  const [serverError, setServerError] = useState<AppError | null>(null)
  const setMark = useSetKhMark()
  const existingScopes = new Set(entry.marks?.map((mark) => mark.scope) ?? [])
  const form = useForm({
    defaultValues: {
      title: '',
      scope: existingScopes.has('queue') ? 'all' : 'queue',
    } as KhQueueMarkForm,
    validators: { onChange: khQueueMarkFormSchema },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      setServerError(null)
      const mark = khQueueMarkFormSchema.parse(value)
      try {
        await setMark.mutateAsync({
          target: entry.userId
            ? { kind: 'profile', userId: entry.userId }
            : { kind: 'entry', entryId: entry.id },
          marked: true,
          title: mark.title,
          scope: entry.userId ? mark.scope : 'queue',
          ...(entry.userId && mark.scope === 'queue' ? { queueKey } : {}),
        })
        onDone()
      } catch (error) {
        setServerError(error as AppError)
        focusFirstInvalid()
      }
    },
  })
  const isDirty = useStore(form.store, (state) => state.isDirty)
  const { dialog } = useUnsavedChangesGuard(isDirty)

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Subscribe selector={(state) => state.submissionAttempts > 0}>
        {(submitted) => (
          <form.Field name="title">
            {(field) => {
              const error = fieldError(
                field.state.meta,
                submitted,
                serverError?.fields.title,
              )
              return (
                <FormField
                  id="kh-mark-title"
                  label="Название отметки"
                  error={error}
                >
                  <Input
                    {...fieldAria('kh-mark-title', error)}
                    maxLength={KH_QUEUE_MARK_TITLE_LIMIT}
                    placeholder="Например, уточнить награду"
                    value={field.state.value}
                    onChange={(change) =>
                      field.handleChange(change.target.value)
                    }
                    onBlur={field.handleBlur}
                  />
                </FormField>
              )
            }}
          </form.Field>
        )}
      </form.Subscribe>

      <form.Subscribe selector={(state) => state.submissionAttempts > 0}>
        {(submitted) => (
          <form.Field name="scope">
            {(field) => {
              const error = fieldError(field.state.meta, submitted)
              return (
                <FormField
                  id="kh-mark-scope"
                  label="Где показывать"
                  error={error}
                >
                  <select
                    {...fieldAria('kh-mark-scope', error)}
                    value={field.state.value}
                    disabled={!entry.userId}
                    onChange={(change) =>
                      field.handleChange(
                        change.target.value as KhQueueMarkForm['scope'],
                      )
                    }
                    className="min-h-11 rounded-lg border border-input bg-input-background px-3 text-sm disabled:opacity-70"
                  >
                    <option value="all" disabled={existingScopes.has('all')}>
                      Во всех очередях
                    </option>
                    <option
                      value="queue"
                      disabled={existingScopes.has('queue')}
                    >
                      Только очередь «{KH_QUEUE_LABELS[queueKey]}»
                    </option>
                  </select>
                </FormField>
              )
            }}
          </form.Field>
        )}
      </form.Subscribe>

      {!entry.userId ? (
        <p className="text-xs text-muted-foreground">
          Эта запись сохранена только по нику, поэтому отметка действует только
          в очереди «{KH_QUEUE_LABELS[queueKey]}».
        </p>
      ) : null}

      <FormError message={formErrorMessage(serverError)} />
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={onDone}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Сохраняем…' : 'Сохранить отметку'}
            </Button>
          </DialogFooter>
        )}
      </form.Subscribe>
      {dialog}
    </form>
  )
}

export function KhSetMarkDialog({
  queueKey,
  entry,
  open,
  onOpenChange,
}: KhSetMarkDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(calc(100vw-28px),480px)] gap-5 p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>Отметка для {entry.gameNickname}</DialogTitle>
          <DialogDescription>
            Отметку видят мастер и администратор. Можно оставить её только в
            текущей очереди или показывать во всех очередях.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <KhSetMarkForm
            key={`${queueKey}:${entry.id}`}
            queueKey={queueKey}
            entry={entry}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
