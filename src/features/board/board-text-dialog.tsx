import { useForm, useStore } from '@tanstack/react-form'
import { z } from 'zod'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { FormField, fieldAria, fieldError } from '@/components/form/form-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'

const boardTextSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Обязательное поле')
    .max(240, 'Не более 240 символов'),
})

function BoardTextForm({
  onCancel,
  onSubmit,
}: {
  onCancel: () => void
  onSubmit: (text: string) => Promise<boolean>
}) {
  const form = useForm({
    defaultValues: { text: '' },
    validators: { onChange: boardTextSchema },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      if (await onSubmit(boardTextSchema.parse(value).text)) {
        onCancel()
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
          <form.Field name="text">
            {(field) => {
              const error = fieldError(field.state.meta, submitted)
              return (
                <FormField id="board-text" label="Текст надписи" error={error}>
                  <Input
                    {...fieldAria('board-text', error)}
                    autoComplete="off"
                    maxLength={240}
                    placeholder="Например, Атака через мост"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                  />
                </FormField>
              )
            }}
          </form.Field>
        )}
      </form.Subscribe>
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onCancel}>
              Отмена
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              Добавить надпись
            </Button>
          </DialogFooter>
        )}
      </form.Subscribe>
      {dialog}
    </form>
  )
}

export function BoardTextDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (text: string) => Promise<boolean>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent>
          <DialogTitle>Надпись на доске</DialogTitle>
          <DialogDescription>
            После добавления её можно перемещать и менять размер. Надпись
            сохранится после следующего действия на доске.
          </DialogDescription>
          <BoardTextForm
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
