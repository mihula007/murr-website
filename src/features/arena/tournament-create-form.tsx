import { useState } from 'react'
import { useForm, useStore } from '@tanstack/react-form'
import { z } from 'zod'
import {
  pvpTournamentCreateSchema,
  pvpTournamentUpdateSchema,
  type PvpFormat,
} from '@contracts/pvp'
import { moscowToUtc, utcToMoscow } from '@contracts/moscow-time'
import {
  CalendarDays,
  ClipboardList,
  Eye,
  LayoutGrid,
  MapPin,
  Minus,
  Plus,
  Shield,
  Swords,
  UserRoundPlus,
  Users,
} from 'lucide-react'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { ConfirmActionDialog } from '@/components/confirm-action-dialog'
import { FormField, fieldError, fieldAria } from '@/components/form/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { formatDateTimeMsk } from '@/lib/format-date'
import { usePvpAction, type PvpTournament } from './api'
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

function dateTimeInput(value: string) {
  const moscow = utcToMoscow(value)
  return `${moscow.date}T${moscow.time}`
}

function russianCount(count: number, one: string, few: string, many: string) {
  const lastTwo = Math.abs(count) % 100
  const last = lastTwo % 10
  if (lastTwo >= 11 && lastTwo <= 14) {
    return many
  }
  if (last === 1) {
    return one
  }
  return last >= 2 && last <= 4 ? few : many
}

export function TournamentCreateForm({
  format,
  onCreated,
  tournament,
}: {
  format: PvpFormat
  onCreated: () => void
  tournament?: PvpTournament
}) {
  const [serverError, setServerError] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [step, setStep] = useState(0)
  const create = usePvpAction<Record<string, unknown>, { id: string }>(
    'pvp/tournament-create',
  )
  const update = usePvpAction<Record<string, unknown>, PvpTournament>(
    'pvp/tournament-update',
    tournament?.id,
  )
  const existingSettings =
    typeof tournament?.settings === 'object' &&
    tournament.settings !== null &&
    !Array.isArray(tournament.settings)
      ? tournament.settings
      : {}
  const isEditing = tournament !== undefined
  const defaults = {
    format,
    title: tournament?.title ?? '',
    description:
      typeof existingSettings.description === 'string'
        ? existingSettings.description
        : '',
    location:
      typeof existingSettings.location === 'string'
        ? existingSettings.location
        : '',
    teamLimit: 16,
    participantLimit: format === '3x3' ? 50 : 100,
    startsAt: '',
    registrationClosesAt: '',
    ...(tournament
      ? {
          teamLimit: tournament.team_limit,
          participantLimit: tournament.participant_limit,
          startsAt: dateTimeInput(tournament.starts_at),
          registrationClosesAt: dateTimeInput(
            tournament.registration_closes_at,
          ),
        }
      : {}),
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
      const requestValues = {
        ...value,
        startsAt: mskToIso(value.startsAt),
        registrationClosesAt: mskToIso(value.registrationClosesAt),
      }
      const parsed = isEditing
        ? pvpTournamentUpdateSchema.safeParse({
            ...requestValues,
            tournamentId: tournament.id,
            expectedVersion: tournament.version,
          })
        : pvpTournamentCreateSchema.safeParse(requestValues)
      if (!parsed.success) {
        setServerError('Проверьте даты и обязательные поля.')
        await form.validate('change')
        focusFirstInvalid()
        return
      }
      try {
        if (isEditing) {
          await update.mutateAsync(parsed.data)
        } else {
          await create.mutateAsync(parsed.data)
        }
        form.reset()
        onCreated()
      } catch {
        setServerError(
          isEditing
            ? 'Не удалось сохранить изменения. Черновик мог быть уже опубликован; обновите карточку турнира.'
            : 'Не удалось создать турнир. Проверьте права и попробуйте ещё раз.',
        )
      }
    },
  })
  const { dialog } = useUnsavedChangesGuard(form.state.isDirty)
  const values = useStore(form.store, (state) => state.values)
  const currentStep = steps[step] ?? steps[0]
  const formatLabel = values.format.replace('x', '×')
  const playersPerTeam = values.format === '3x3' ? 3 : 6
  const safeTeamLimit = Math.max(0, Math.min(100, values.teamLimit))
  const safeParticipantLimit = Math.max(
    0,
    Math.min(1000, values.participantLimit),
  )
  const fullTeamCount = Math.min(
    safeTeamLimit,
    Math.floor(safeParticipantLimit / playersPerTeam),
  )
  const teamPlaces = fullTeamCount * playersPerTeam
  const freeParticipants = Math.max(0, safeParticipantLimit - teamPlaces)
  const next = () =>
    setStep((current) => Math.min(current + 1, steps.length - 1))
  const previous = () => setStep((current) => Math.max(current - 1, 0))

  return (
    <>
      {dialog}
      <ConfirmActionDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={
          isEditing ? 'Закрыть редактирование?' : 'Закрыть создание турнира?'
        }
        description={
          isEditing
            ? 'Несохранённые изменения будут потеряны.'
            : 'Введённые данные черновика будут потеряны.'
        }
        confirmLabel={isEditing ? 'Закрыть без сохранения' : 'Закрыть форму'}
        pendingLabel="Закрываем…"
        onConfirm={async () => {
          form.reset()
          onCreated()
        }}
      />
      <div className="grid min-w-0 gap-4 xl:grid-cols-[12rem_minmax(0,1fr)_24rem]">
        <nav
          className="grid content-start gap-2 sm:grid-cols-3 xl:grid-cols-1"
          aria-label={
            isEditing ? 'Шаги редактирования турнира' : 'Шаги создания турнира'
          }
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
        <div className="grid min-w-0 gap-4">
          <form
            id="arena-tournament-form"
            className="grid min-w-0 gap-4"
            aria-label={
              isEditing ? 'Редактирование турнира' : 'Новый PvP-турнир'
            }
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              void form.handleSubmit()
            }}
          >
            <section className="grid min-w-0 gap-4 rounded-xl border border-border/70 bg-surface-inset p-4 sm:p-5">
              <header className="flex items-center gap-3 border-b border-border/70 pb-3">
                <span className="grid size-12 shrink-0 place-items-center text-primary">
                  {step === 1 ? (
                    <Users size={30} aria-hidden="true" />
                  ) : (
                    <ClipboardList size={30} aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="m-0 text-xs uppercase tracking-wide text-muted-foreground">
                    ШАГ {String(step + 1).padStart(2, '0')} /{' '}
                    {String(steps.length).padStart(2, '0')}
                  </p>
                  <h3 className="m-0 text-xl">
                    {step === 1 ? 'Участники турнира' : currentStep.title}
                  </h3>
                  <p className="m-0 text-sm text-muted-foreground">
                    {step === 1
                      ? 'Настройте вместимость соревнования'
                      : currentStep.description}
                  </p>
                </div>
                <span className="ml-auto shrink-0 rounded-lg border border-border-accent px-3 py-2 text-sm font-semibold text-primary">
                  {formatLabel}
                </span>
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
                      <FormField
                        id="arena-description"
                        label="Описание турнира"
                      >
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
                    {isEditing
                      ? 'После публикации эти данные изменить будет нельзя.'
                      : 'Регистрация будет открыта организатором отдельно после создания турнира.'}
                  </p>
                </div>
              ) : null}

              {step === 1 ? (
                <div className="grid content-start gap-4">
                  <div className="grid gap-4 border-t border-border/70 pt-4 sm:grid-cols-2">
                    <form.Field name="teamLimit">
                      {(field) => (
                        <div className="grid content-start gap-2">
                          <label
                            className="text-sm font-semibold"
                            htmlFor="arena-team-limit"
                          >
                            Максимум команд
                          </label>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="icon"
                              className="size-9 shrink-0 rounded-full"
                              aria-label="Уменьшить максимум команд"
                              disabled={field.state.value <= 2}
                              onClick={() =>
                                field.handleChange(
                                  Math.max(2, field.state.value - 1),
                                )
                              }
                            >
                              <Minus size={16} aria-hidden="true" />
                            </Button>
                            <Input
                              id="arena-team-limit"
                              type="number"
                              min={2}
                              max={100}
                              className="text-center"
                              value={field.state.value}
                              onChange={(event) =>
                                field.handleChange(Number(event.target.value))
                              }
                            />
                            <Button
                              type="button"
                              variant="secondary"
                              size="icon"
                              className="size-9 shrink-0 rounded-full"
                              aria-label="Увеличить максимум команд"
                              disabled={field.state.value >= 100}
                              onClick={() =>
                                field.handleChange(
                                  Math.min(100, field.state.value + 1),
                                )
                              }
                            >
                              <Plus size={16} aria-hidden="true" />
                            </Button>
                          </div>
                          <p className="m-0 text-xs text-muted-foreground">
                            Лимит команд турнира
                          </p>
                        </div>
                      )}
                    </form.Field>
                    <form.Field name="participantLimit">
                      {(field) => (
                        <div className="grid content-start gap-2">
                          <label
                            className="text-sm font-semibold"
                            htmlFor="arena-participant-limit"
                          >
                            Максимум участников
                          </label>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="icon"
                              className="size-9 shrink-0 rounded-full"
                              aria-label="Уменьшить максимум участников"
                              disabled={field.state.value <= 6}
                              onClick={() =>
                                field.handleChange(
                                  Math.max(6, field.state.value - 1),
                                )
                              }
                            >
                              <Minus size={16} aria-hidden="true" />
                            </Button>
                            <Input
                              id="arena-participant-limit"
                              type="number"
                              min={6}
                              max={1000}
                              className="text-center"
                              value={field.state.value}
                              onChange={(event) =>
                                field.handleChange(Number(event.target.value))
                              }
                            />
                            <Button
                              type="button"
                              variant="secondary"
                              size="icon"
                              className="size-9 shrink-0 rounded-full"
                              aria-label="Увеличить максимум участников"
                              disabled={field.state.value >= 1000}
                              onClick={() =>
                                field.handleChange(
                                  Math.min(1000, field.state.value + 1),
                                )
                              }
                            >
                              <Plus size={16} aria-hidden="true" />
                            </Button>
                          </div>
                          <p className="m-0 text-xs text-muted-foreground">
                            Общий лимит регистрации
                          </p>
                        </div>
                      )}
                    </form.Field>
                  </div>
                  <section
                    className="grid gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4"
                    aria-label="Вместимость турнира"
                  >
                    <h4 className="m-0 flex items-center gap-2 text-base">
                      <LayoutGrid size={18} aria-hidden="true" />
                      Вместимость турнира
                    </h4>
                    <dl className="m-0 grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1">
                        <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Shield size={15} aria-hidden="true" /> Полных команд
                        </dt>
                        <dd className="m-0 text-xl font-semibold text-primary">
                          {fullTeamCount}
                        </dd>
                      </div>
                      <div className="grid gap-1">
                        <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Users size={15} aria-hidden="true" /> Игроков в
                          команде
                        </dt>
                        <dd className="m-0 text-xl font-semibold text-primary">
                          {playersPerTeam}
                        </dd>
                      </div>
                      <div className="grid gap-1">
                        <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Swords size={15} aria-hidden="true" /> Мест в
                          составах
                        </dt>
                        <dd className="m-0 text-xl font-semibold text-primary">
                          {teamPlaces}
                        </dd>
                      </div>
                      <div className="grid gap-1">
                        <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                          <UserRoundPlus size={15} aria-hidden="true" />{' '}
                          Свободных участников
                        </dt>
                        <dd className="m-0 text-xl font-semibold text-primary">
                          {freeParticipants}
                        </dd>
                      </div>
                    </dl>
                    <div className="grid gap-2 border-t border-border/70 pt-3">
                      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span>Распределение мест регистрации</span>
                        <span>
                          {teamPlaces} / {values.participantLimit}
                        </span>
                      </div>
                      <progress
                        className="h-2 w-full overflow-hidden rounded-full accent-primary"
                        aria-label="Места в основных составах"
                        value={teamPlaces}
                        max={Math.max(6, safeParticipantLimit)}
                      />
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-primary" />
                          Основной состав
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full bg-border-accent" />
                          Свободные участники
                        </span>
                      </div>
                    </div>
                  </section>
                  <p className="m-0 text-sm text-muted-foreground">
                    Можно сформировать {fullTeamCount}{' '}
                    {russianCount(
                      fullTeamCount,
                      'полную команду',
                      'полные команды',
                      'полных команд',
                    )}
                    .
                    {freeParticipants > 0
                      ? ` ${freeParticipants} ${russianCount(freeParticipants, 'участник останется', 'участника останутся', 'участников останутся')} вне основного состава.`
                      : ' Все места распределяются по основным составам.'}
                  </p>
                </div>
              ) : null}

              {step === 2 ? (
                <div className="grid gap-3">
                  <h4 className="m-0">
                    {isEditing
                      ? 'Проверьте изменения перед сохранением'
                      : 'Проверьте данные перед созданием'}
                  </h4>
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
                    {isEditing
                      ? 'Изменения вступят в силу после сохранения черновика.'
                      : 'После создания организатор откроет регистрацию отдельной кнопкой.'}
                  </div>
                </div>
              ) : null}

              {serverError ? (
                <p role="alert" className="m-0 text-sm text-destructive">
                  {serverError}
                </p>
              ) : null}
            </section>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-2">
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
              <Button
                key="next-step"
                type="button"
                onClick={(event) => {
                  event.preventDefault()
                  next()
                }}
              >
                Далее
              </Button>
            ) : (
              <Button
                key="submit-tournament"
                type="submit"
                form="arena-tournament-form"
                disabled={create.isPending || update.isPending}
              >
                {create.isPending || update.isPending
                  ? isEditing
                    ? 'Сохраняем…'
                    : 'Создаём…'
                  : isEditing
                    ? 'Сохранить изменения'
                    : 'Создать турнир'}
              </Button>
            )}
          </div>
        </div>

        <aside
          className="grid content-start gap-3 rounded-xl border border-border/70 bg-surface-inset p-4"
          aria-label="Предпросмотр турнира"
        >
          <h3 className="m-0 flex items-center gap-2 text-base">
            <Eye size={18} aria-hidden="true" /> Предпросмотр турнира
          </h3>
          <div className="grid overflow-hidden rounded-lg border border-border/70">
            <div className="relative grid aspect-square place-items-center overflow-hidden bg-background">
              <img
                src={arenaTrophy}
                alt=""
                className="absolute inset-0 size-full object-contain opacity-90"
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
