import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
import { pvpTournamentCreateSchema, type PvpFormat } from '@contracts/pvp'
import { moscowToUtc } from '@contracts/moscow-time'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { ConfirmActionDialog } from '@/components/confirm-action-dialog'
import { FormField, fieldError, fieldAria } from '@/components/form/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { usePvpAction } from './api'

const arenaCreateFormSchema = z
  .object({
    format: z.enum(['3x3', '6x6']),
    title: z.string().trim().min(1).max(120),
    description: z.string().max(2000),
    location: z.string().max(120),
    conditions: z.string().max(1000),
    allowReserves: z.boolean(),
    teamLimit: z.number().int().min(2).max(100),
    participantLimit: z.number().int().min(6).max(1000),
    reserveSlots: z.number().int().min(0).max(44),
    startsAt: z
      .string()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime())),
    registrationClosesAt: z
      .string()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime())),
    requireCheckIn: z.boolean(),
    checkInOpensAt: z.string(),
    checkInClosesAt: z.string(),
  })
  .superRefine((value, context) => {
    if (new Date(value.registrationClosesAt) >= new Date(value.startsAt)) {
      context.addIssue({
        code: 'custom',
        path: ['registrationClosesAt'],
        message: 'invalid',
      })
    }
    if (
      value.requireCheckIn &&
      (!value.checkInOpensAt || !value.checkInClosesAt)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['checkInOpensAt'],
        message: 'required',
      })
    }
    for (const [field, date] of [
      ['checkInOpensAt', value.checkInOpensAt],
      ['checkInClosesAt', value.checkInClosesAt],
    ] as const) {
      if (date && !Number.isFinite(new Date(date).getTime())) {
        context.addIssue({ code: 'custom', path: [field], message: 'invalid' })
      }
    }
  })

export function TournamentCreateForm({
  format,
  onCreated,
}: {
  format: PvpFormat
  onCreated: () => void
}) {
  const [serverError, setServerError] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const create = usePvpAction<Record<string, unknown>, { id: string }>(
    'pvp/tournament-create',
  )
  const defaults = {
    format,
    title: '',
    description: '',
    location: '',
    conditions: '',
    allowReserves: true,
    teamLimit: 16,
    participantLimit: format === '3x3' ? 50 : 100,
    reserveSlots: 0,
    startsAt: '',
    registrationClosesAt: '',
    requireCheckIn: false,
    checkInOpensAt: '',
    checkInClosesAt: '',
  }
  const form = useForm({
    defaultValues: defaults,
    validators: { onChange: arenaCreateFormSchema },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      setServerError(null)
      const { checkInOpensAt, checkInClosesAt, ...baseValue } = value
      const mskToIso = (dateTime: string) => {
        const [date, time] = dateTime.split('T')
        return moscowToUtc(date!, time!).toISOString()
      }
      const parsed = pvpTournamentCreateSchema.safeParse({
        ...baseValue,
        startsAt: mskToIso(value.startsAt),
        registrationClosesAt: mskToIso(value.registrationClosesAt),
        ...(value.requireCheckIn
          ? {
              checkInOpensAt: mskToIso(checkInOpensAt),
              checkInClosesAt: mskToIso(checkInClosesAt),
            }
          : {}),
      })
      if (!parsed.success) {
        setServerError('Проверьте даты и обязательные поля.')
        await form.validate('change')
        focusFirstInvalid()
        return
      }
      try {
        await create.mutateAsync(parsed.data)
        form.reset()
        onCreated()
      } catch {
        setServerError(
          'Не удалось создать турнир. Проверьте права и попробуйте ещё раз.',
        )
      }
    },
  })
  const { dialog } = useUnsavedChangesGuard(form.state.isDirty)
  return (
    <>
      {dialog}
      <ConfirmActionDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Закрыть создание турнира?"
        description="Введённые данные черновика будут потеряны."
        confirmLabel="Закрыть форму"
        pendingLabel="Закрываем…"
        onConfirm={async () => {
          form.reset()
          onCreated()
        }}
      />
      <form
        className="grid gap-3"
        aria-label="Новый PvP-турнир"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.Field name="title">
          {(field) => (
            <FormField
              id="arena-title"
              label="Название турнира"
              error={fieldError(
                field.state.meta,
                form.state.submissionAttempts > 0,
              )}
            >
              <Input
                {...fieldAria(
                  'arena-title',
                  fieldError(
                    field.state.meta,
                    form.state.submissionAttempts > 0,
                  ),
                )}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                maxLength={120}
                required
              />
            </FormField>
          )}
        </form.Field>
        <form.Field name="description">
          {(field) => (
            <FormField id="arena-description" label="Описание турнира">
              <Textarea
                id="arena-description"
                maxLength={2000}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                rows={3}
              />
            </FormField>
          )}
        </form.Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <form.Field name="location">
            {(field) => (
              <FormField id="arena-location" label="Место проведения">
                <Input
                  id="arena-location"
                  maxLength={120}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                />
              </FormField>
            )}
          </form.Field>
          <form.Field name="allowReserves">
            {(field) => (
              <FormField id="arena-reserves" label="Запасные участники">
                <Select
                  id="arena-reserves"
                  value={String(field.state.value)}
                  options={[
                    { value: 'true', label: 'Разрешены' },
                    { value: 'false', label: 'Не разрешены' },
                  ]}
                  onValueChange={(value) =>
                    field.handleChange(value === 'true')
                  }
                />
              </FormField>
            )}
          </form.Field>
        </div>
        <form.Field name="conditions">
          {(field) => (
            <FormField id="arena-conditions" label="Условия допуска">
              <Textarea
                id="arena-conditions"
                maxLength={1000}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                rows={2}
              />
            </FormField>
          )}
        </form.Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <form.Field name="startsAt">
            {(field) => (
              <FormField
                id="arena-start"
                label="Начало (МСК)"
                error={fieldError(
                  field.state.meta,
                  form.state.submissionAttempts > 0,
                )}
              >
                <Input
                  type="datetime-local"
                  {...fieldAria(
                    'arena-start',
                    fieldError(
                      field.state.meta,
                      form.state.submissionAttempts > 0,
                    ),
                  )}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  required
                />
              </FormField>
            )}
          </form.Field>
          <form.Field name="registrationClosesAt">
            {(field) => (
              <FormField
                id="arena-close"
                label="Регистрация до (МСК)"
                error={fieldError(
                  field.state.meta,
                  form.state.submissionAttempts > 0,
                )}
              >
                <Input
                  type="datetime-local"
                  {...fieldAria(
                    'arena-close',
                    fieldError(
                      field.state.meta,
                      form.state.submissionAttempts > 0,
                    ),
                  )}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  required
                />
              </FormField>
            )}
          </form.Field>
        </div>
        <form.Field name="teamLimit">
          {(field) => (
            <FormField id="arena-team-limit" label="Максимум команд">
              <Input
                id="arena-team-limit"
                type="number"
                min={2}
                max={100}
                value={field.state.value}
                onChange={(event) =>
                  field.handleChange(Number(event.target.value))
                }
              />
            </FormField>
          )}
        </form.Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <form.Field name="participantLimit">
            {(field) => (
              <FormField
                id="arena-participant-limit"
                label="Максимум участников"
              >
                <Input
                  id="arena-participant-limit"
                  type="number"
                  min={6}
                  max={1000}
                  value={field.state.value}
                  onChange={(event) =>
                    field.handleChange(Number(event.target.value))
                  }
                />
              </FormField>
            )}
          </form.Field>
          <form.Field name="reserveSlots">
            {(field) => (
              <FormField id="arena-reserve-slots" label="Запасные места">
                <Input
                  id="arena-reserve-slots"
                  type="number"
                  min={0}
                  max={44}
                  value={field.state.value}
                  onChange={(event) =>
                    field.handleChange(Number(event.target.value))
                  }
                />
              </FormField>
            )}
          </form.Field>
        </div>
        <form.Field name="requireCheckIn">
          {(field) => (
            <FormField id="arena-checkin-toggle" label="Подтверждение участия">
              <Select
                id="arena-checkin-toggle"
                value={String(field.state.value)}
                options={[
                  { value: 'false', label: 'Не требуется' },
                  { value: 'true', label: 'Нужно отметиться' },
                ]}
                onValueChange={(value) => field.handleChange(value === 'true')}
              />
            </FormField>
          )}
        </form.Field>
        {form.state.values.requireCheckIn ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <form.Field name="checkInOpensAt">
              {(field) => (
                <FormField id="arena-checkin-open" label="Отметка с">
                  <Input
                    id="arena-checkin-open"
                    type="datetime-local"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    required
                  />
                </FormField>
              )}
            </form.Field>
            <form.Field name="checkInClosesAt">
              {(field) => (
                <FormField id="arena-checkin-close" label="Отметка до">
                  <Input
                    id="arena-checkin-close"
                    type="datetime-local"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    required
                  />
                </FormField>
              )}
            </form.Field>
          </div>
        ) : null}
        {serverError ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {serverError}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Создаём…' : 'Создать черновик'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              form.state.isDirty ? setCancelOpen(true) : onCreated()
            }
          >
            Отмена
          </Button>
        </div>
      </form>
    </>
  )
}
