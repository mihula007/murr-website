import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
import { pvpTournamentCreateSchema, type PvpFormat } from '@contracts/pvp'
import { moscowToUtc } from '@contracts/moscow-time'
import { CalendarDays, ClipboardList, Eye, MapPin, Users } from 'lucide-react'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { ConfirmActionDialog } from '@/components/confirm-action-dialog'
import { FormField, fieldError, fieldAria } from '@/components/form/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { formatDateTimeMsk } from '@/lib/format-date'
import { usePvpAction } from './api'
import arenaTrophy from '@/assets/arena/trophy.png'

const arenaCreateFormSchema = z
  .object({
    format: z.enum(['3x3', '6x6']),
    title: z.string().trim().min(1).max(120),
    description: z.string().max(2000),
    location: z.string().max(120),
    teamLimit: z.number().int().min(2).max(100),
    participantLimit: z.number().int().min(6).max(1000),
    startsAt: z
      .string()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime())),
    registrationClosesAt: z
      .string()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime())),
  })
  .superRefine((value, context) => {
    if (new Date(value.registrationClosesAt) >= new Date(value.startsAt)) {
      context.addIssue({
        code: 'custom',
        path: ['registrationClosesAt'],
        message: 'invalid',
      })
    }
  })

const steps = [
  { title: 'Основное', description: 'Название, описание и место' },
  { title: 'Участники', description: 'Лимиты команд и игроков' },
  { title: 'Проверка', description: 'Предпросмотр и создание' },
] as const

function displayDate(value: string) {
  if (!value) {
    return 'Не указано'
  }
  const [date, time] = value.split('T')
  if (!date || !time || !Number.isFinite(new Date(value).getTime())) {
    return 'Не указано'
  }
  return formatDateTimeMsk(moscowToUtc(date, time).toISOString())
}

export function TournamentCreateForm({
  format,
  onCreated,
}: {
  format: PvpFormat
  onCreated: () => void
}) {
  const [serverError, setServerError] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [step, setStep] = useState(0)
  const create = usePvpAction<Record<string, unknown>, { id: string }>(
    'pvp/tournament-create',
  )
  const defaults = {
    format,
    title: '',
    description: '',
    location: '',
    teamLimit: 16,
    participantLimit: format === '3x3' ? 50 : 100,
    startsAt: '',
    registrationClosesAt: '',
  }
  const form = useForm({
    defaultValues: defaults,
    validators: { onChange: arenaCreateFormSchema },
    onSubmitInvalid: () => {
      const result = arenaCreateFormSchema.safeParse(form.state.values)
      const invalidFields = result.success
        ? []
        : result.error.issues.map((issue) => issue.path[0])
      const basicFields = new Set(['title', 'startsAt', 'registrationClosesAt'])
      setStep(
        invalidFields.some((field) => basicFields.has(String(field)))
          ? 0
          : invalidFields.some(
                (field) =>
                  field === 'teamLimit' || field === 'participantLimit',
              )
            ? 1
            : 0,
      )
      focusFirstInvalid()
    },
    onSubmit: async ({ value }) => {
      setServerError(null)
      const mskToIso = (dateTime: string) => {
        const [date, time] = dateTime.split('T')
        return moscowToUtc(date!, time!).toISOString()
      }
      const parsed = pvpTournamentCreateSchema.safeParse({
        ...value,
        startsAt: mskToIso(value.startsAt),
        registrationClosesAt: mskToIso(value.registrationClosesAt),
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
  const values = form.state.values
  const currentStep = steps[step] ?? steps[0]
  const formatLabel = values.format.replace('x', '×')
  const next = () =>
    setStep((current) => Math.min(current + 1, steps.length - 1))
  const previous = () => setStep((current) => Math.max(current - 1, 0))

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
      <div className="grid min-w-0 gap-4 xl:grid-cols-[12rem_minmax(0,1fr)_18rem]">
        <nav
          className="grid content-start gap-2 sm:grid-cols-3 xl:grid-cols-1"
          aria-label="Шаги создания турнира"
        >
          {steps.map((item, index) => (
            <button
              key={item.title}
              type="button"
              aria-current={step === index ? 'step' : undefined}
              className={`flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${step === index ? 'border-primary bg-primary/10 text-foreground' : 'border-border/70 text-muted-foreground hover:bg-secondary/60'}`}
              onClick={() => setStep(index)}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border-accent text-sm font-semibold">
                {index + 1}
              </span>
              <span className="grid min-w-0 gap-0.5">
                <strong className="text-sm">{item.title}</strong>
                <span className="truncate text-xs">{item.description}</span>
              </span>
            </button>
          ))}
        </nav>
        <form
          className="grid min-w-0 gap-4"
          aria-label="Новый PvP-турнир"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void form.handleSubmit()
          }}
        >
          <section className="grid min-w-0 gap-4 rounded-xl border border-border/70 bg-surface-inset p-4 sm:p-5">
            <header className="flex items-center gap-3 border-b border-border/70 pb-3">
              <span className="grid size-12 shrink-0 place-items-center text-primary">
                <ClipboardList size={30} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="m-0 text-xs text-muted-foreground">
                  Шаг {step + 1} из {steps.length}
                </p>
                <h3 className="m-0 text-xl">{currentStep.title}</h3>
                <p className="m-0 text-sm text-muted-foreground">
                  {currentStep.description}
                </p>
              </div>
            </header>

            {step === 0 ? (
              <div className="grid min-w-0 gap-4">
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
                        onChange={(event) =>
                          field.handleChange(event.target.value)
                        }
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
                        onChange={(event) =>
                          field.handleChange(event.target.value)
                        }
                        rows={3}
                      />
                    </FormField>
                  )}
                </form.Field>
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <form.Field name="location">
                    {(field) => (
                      <FormField id="arena-location" label="Место проведения">
                        <Input
                          id="arena-location"
                          maxLength={120}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
                        />
                      </FormField>
                    )}
                  </form.Field>
                  <FormField id="arena-format" label="Формат турнира">
                    <Input id="arena-format" value={formatLabel} readOnly />
                  </FormField>
                </div>
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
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
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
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
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
                          required
                        />
                      </FormField>
                    )}
                  </form.Field>
                </div>
                <p className="m-0 text-xs text-muted-foreground">
                  Регистрация будет открыта организатором отдельно после
                  создания турнира.
                </p>
              </div>
            ) : null}

            {step === 1 ? (
              <div className="grid content-start gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border/70 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <Users size={18} aria-hidden="true" />
                    <strong>Команды</strong>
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
                  <p className="mb-0 mt-2 text-xs text-muted-foreground">
                    В команде будет{' '}
                    {values.format === '3x3' ? '3 игрока' : '6 игроков'}.
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <Users size={18} aria-hidden="true" />
                    <strong>Участники</strong>
                  </div>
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
                  <p className="mb-0 mt-2 text-xs text-muted-foreground">
                    Игроки сверх полного состава останутся свободными.
                  </p>
                </div>
              </div>
            ) : null}

            {step === 2 ? (
              <div className="grid gap-3">
                <h4 className="m-0">Проверьте данные перед созданием</h4>
                <dl className="m-0 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-secondary/60 p-3">
                    <dt className="text-xs text-muted-foreground">Формат</dt>
                    <dd className="m-0 font-semibold">{formatLabel}</dd>
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Место проведения
                    </dt>
                    <dd className="m-0 font-semibold">
                      {values.location || 'Не указано'}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Начало (МСК)
                    </dt>
                    <dd className="m-0 font-semibold">
                      {displayDate(values.startsAt)}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Регистрация до (МСК)
                    </dt>
                    <dd className="m-0 font-semibold">
                      {displayDate(values.registrationClosesAt)}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Максимум команд
                    </dt>
                    <dd className="m-0 font-semibold">{values.teamLimit}</dd>
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-3">
                    <dt className="text-xs text-muted-foreground">
                      Максимум участников
                    </dt>
                    <dd className="m-0 font-semibold">
                      {values.participantLimit}
                    </dd>
                  </div>
                </dl>
                <div className="rounded-lg border border-border/70 p-3 text-sm text-muted-foreground">
                  После создания организатор откроет регистрацию отдельной
                  кнопкой.
                </div>
              </div>
            ) : null}

            {serverError ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                {serverError}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-between gap-2 border-t border-border/70 pt-3">
              <div className="flex flex-wrap gap-2">
                {step > 0 ? (
                  <Button type="button" variant="secondary" onClick={previous}>
                    Назад
                  </Button>
                ) : null}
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
              {step < 2 ? (
                <Button type="button" onClick={next}>
                  Далее
                </Button>
              ) : (
                <Button type="submit" disabled={create.isPending}>
                  {create.isPending ? 'Создаём…' : 'Создать турнир'}
                </Button>
              )}
            </div>
          </section>
        </form>

        <aside
          className="grid content-start gap-3 rounded-xl border border-border/70 bg-surface-inset p-4"
          aria-label="Предпросмотр турнира"
        >
          <h3 className="m-0 flex items-center gap-2 text-base">
            <Eye size={18} aria-hidden="true" /> Предпросмотр турнира
          </h3>
          <div className="grid overflow-hidden rounded-lg border border-border/70">
            <div className="relative grid min-h-36 place-items-center overflow-hidden bg-background">
              <img
                src={arenaTrophy}
                alt=""
                className="absolute inset-0 size-full object-cover opacity-65"
              />
            </div>
            <div className="grid gap-1 p-3 text-center">
              <strong className="break-words text-lg">
                {values.title || 'Название турнира'}
              </strong>
              <span className="text-sm text-muted-foreground">
                Murr Arena · {formatLabel}
              </span>
              {values.description ? (
                <p className="m-0 line-clamp-3 text-sm text-muted-foreground">
                  {values.description}
                </p>
              ) : null}
            </div>
          </div>
          <dl className="m-0 grid gap-1 text-sm">
            <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <MapPin size={16} aria-hidden="true" />
                Место
              </dt>
              <dd className="m-0 text-right">
                {values.location || 'Не указано'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <CalendarDays size={16} aria-hidden="true" />
                Начало
              </dt>
              <dd className="m-0 text-right">{displayDate(values.startsAt)}</dd>
            </div>
            <div className="flex items-start justify-between gap-3 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <ClipboardList size={16} aria-hidden="true" />
                Максимум команд
              </dt>
              <dd className="m-0 text-right">{values.teamLimit}</dd>
            </div>
          </dl>
        </aside>
      </div>
    </>
  )
}
