import { useState } from 'react'
import { useForm, useStore } from '@tanstack/react-form'
import { z } from 'zod'
import { Send } from 'lucide-react'
import {
  BROADCAST_CHANNEL_LABELS,
  SENDABLE_CHANNELS,
  type SendableChannel,
} from '@contracts/broadcasts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormField, fieldError } from '@/components/form/form-field'
import { FormError } from '@/components/form/form-error'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { LoadingState } from '@/components/states/loading-state'
import { ErrorState } from '@/components/states/error-state'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { AppError, errorMessage } from '@/lib/errors'
import {
  useArenaBroadcastPreview,
  useArenaBroadcastSend,
  type ArenaBroadcastPreview,
} from './api'

const channelsSchema = z.object({
  channels: z.array(z.enum(SENDABLE_CHANNELS)).min(1, 'required'),
})

export function TournamentBroadcast({
  tournamentId,
}: {
  tournamentId: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        <Send size={16} aria-hidden="true" /> Сделать рассылку
      </Button>
      {open ? (
        <BroadcastDialog
          tournamentId={tournamentId}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function BroadcastDialog({
  tournamentId,
  onClose,
}: {
  tournamentId: string
  onClose: () => void
}) {
  const preview = useArenaBroadcastPreview(tournamentId)
  const send = useArenaBroadcastSend(tournamentId)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !send.isPending) {
          onClose()
        }
      }}
    >
      <DialogContent>
        <DialogTitle>Анонс регистрации</DialogTitle>
        <DialogDescription>
          Анонс получат участники с привязанным мессенджером, которые ещё не
          зарегистрированы на этот турнир.
        </DialogDescription>
        {preview.isPending ? (
          <LoadingState label="Считаем получателей…" />
        ) : null}
        {preview.isError ? (
          <ErrorState
            message={errorMessage((preview.error as AppError).code)}
            onRetry={() => void preview.refetch()}
          />
        ) : null}
        {preview.data ? (
          <BroadcastForm preview={preview.data} send={send} onClose={onClose} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function BroadcastForm({
  preview,
  send,
  onClose,
}: {
  preview: ArenaBroadcastPreview
  send: ReturnType<typeof useArenaBroadcastSend>
  onClose: () => void
}) {
  const form = useForm({
    defaultValues: {
      channels: SENDABLE_CHANNELS.filter(
        (channel) => preview.channels[channel].configured,
      ) as SendableChannel[],
    },
    validators: { onSubmit: channelsSchema },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      if (
        !value.channels.some(
          (channel) =>
            preview.channels[channel].configured &&
            preview.channels[channel].count > 0,
        )
      ) {
        return
      }
      try {
        await send.mutateAsync(value.channels)
        form.reset()
        onClose()
      } catch {
        /* Ошибка показана в открытом подтверждении. */
      }
    },
  })
  const channels = useStore(form.store, (state) => state.values.channels)
  const submitted = useStore(
    form.store,
    (state) => state.submissionAttempts > 0,
  )
  const dirty = useStore(form.store, (state) => state.isDirty)
  const guard = useUnsavedChangesGuard(dirty && !send.isSuccess)
  const recipientCount = channels.reduce(
    (sum, channel) => sum + preview.channels[channel].count,
    0,
  )
  const failure =
    send.error instanceof AppError &&
    send.error.fields.reason === 'no_recipients'
      ? 'Нет получателей: участники уже зарегистрированы или не привязали выбранные мессенджеры.'
      : send.error
        ? errorMessage((send.error as AppError).code)
        : null

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="channels">
        {(field) => (
          <FormField
            id="arena-broadcast-channels"
            label="Каналы и получатели"
            error={fieldError(field.state.meta, submitted)}
          >
            <fieldset
              id="arena-broadcast-channels"
              className="m-0 grid gap-3 border-0 p-0"
              disabled={send.isPending}
            >
              <legend className="sr-only">Каналы и получатели</legend>
              {SENDABLE_CHANNELS.map((channel) => (
                <label
                  key={channel}
                  className="flex items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    disabled={!preview.channels[channel].configured}
                    checked={field.state.value.includes(channel)}
                    onBlur={field.handleBlur}
                    onChange={(event) =>
                      field.handleChange(
                        event.target.checked
                          ? [...field.state.value, channel]
                          : field.state.value.filter(
                              (selected) => selected !== channel,
                            ),
                      )
                    }
                  />
                  {BROADCAST_CHANNEL_LABELS[channel]}:{' '}
                  {preview.channels[channel].count}
                  {!preview.channels[channel].configured
                    ? ' — не настроен'
                    : ''}
                </label>
              ))}
            </fieldset>
          </FormField>
        )}
      </form.Field>
      <p className="m-0 text-sm text-muted-foreground">
        {recipientCount > 0
          ? `Сообщений по выбранным каналам: ${recipientCount}. Один участник может получить анонс в нескольких мессенджерах.`
          : 'Нет получателей в выбранных каналах.'}
      </p>
      <FormError message={failure} />
      <DialogFooter>
        <Button
          type="button"
          variant="secondary"
          disabled={send.isPending}
          onClick={onClose}
        >
          Отмена
        </Button>
        <Button type="submit" disabled={send.isPending || recipientCount === 0}>
          {send.isPending ? 'Отправляем…' : 'Отправить анонс'}
        </Button>
      </DialogFooter>
      {guard.dialog}
    </form>
  )
}
