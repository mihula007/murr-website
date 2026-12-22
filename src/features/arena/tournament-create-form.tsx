import { useEffect, useMemo, useState } from 'react'
import { useForm, useStore } from '@tanstack/react-form'
import { z } from 'zod'
import {
  pvpTournamentCreateSchema,
  pvpTournamentUpdateSchema,
  pvpTournamentRewardPlanSchema,
  type PvpFormat,
} from '@contracts/pvp'
import { moscowToUtc, utcToMoscow } from '@contracts/moscow-time'
import {
  CalendarDays,
  Award,
  ClipboardList,
  Coins,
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
import { useAccess } from '@/app/access'
import { FormField, fieldError, fieldAria } from '@/components/form/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { AppError, errorMessage } from '@/lib/errors'
import { formatDateTimeMsk } from '@/lib/format-date'
import {
  useArenaResponsibleManagers,
  usePvpAction,
  type PvpTournament,
} from './api'
import arenaTrophy from '@/assets/arena/trophy.png'
import { ArenaDateTimePicker } from './arena-date-time-picker'
import { RewardAmountInput } from './reward-amount-input'

type RewardCard = {
  kind: 'currency' | 'item' | 'resource' | 'other'
  quantity: string
  distribution: 'team' | 'per_player'
  description: string
}
const emptyRewardCards: RewardCard[] = [1, 2, 3].map(() => ({
  kind: 'currency',
  quantity: '',
  distribution: 'team',
  description: '',
}))

function isFutureMoscowDateTime(value: string) {
  const [date, time] = value.split('T')
  return Boolean(date && time && moscowToUtc(date, time).getTime() > Date.now())
}

export const arenaCreateFormSchema = z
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
      .refine((value) => Number.isFinite(new Date(value).getTime()))
      .refine(isFutureMoscowDateTime, 'must_be_future'),
    registrationClosesAt: z
      .string()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime()))
      .refine(isFutureMoscowDateTime, 'must_be_future'),
    teamFormation: z.enum(['mpi', 'manual']),
    responsibleProfileId: z.union([z.uuid(), z.literal('')]),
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
  { title: 'Участники и награды', description: 'Места и призы' },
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
  onDirtyChange,
  tournament,
}: {
  format: PvpFormat
  onCreated: () => void
  onDirtyChange?: (dirty: boolean) => void
  tournament?: PvpTournament
}) {
  const [serverError, setServerError] = useState<string | null>(null)
  const [serverFieldErrors, setServerFieldErrors] = useState<
    Record<string, string>
  >({})
  const { nickname } = useAccess()
  const responsibleManagers = useArenaResponsibleManagers()
  const [cancelOpen, setCancelOpen] = useState(false)
  const [step, setStep] = useState(0)
  const create = usePvpAction<Record<string, unknown>, { id: string }>(
    'pvp/tournament-create',
  )
  const update = usePvpAction<Record<string, unknown>, PvpTournament>(
    'pvp/tournament-update',
    tournament?.id,
    { waitForRefresh: false },
  )
  const clearServerFieldError = (name: string) => {
    setServerFieldErrors((current) => {
      if (!current[name]) {
        return current
      }
      const next = { ...current }
      delete next[name]
      return next
    })
  }
  const existingSettings =
    typeof tournament?.settings === 'object' &&
    tournament.settings !== null &&
    !Array.isArray(tournament.settings)
      ? tournament.settings
      : {}
  const isEditing = tournament !== undefined
  const savedRewards = Array.isArray(existingSettings.rewards)
    ? (existingSettings.rewards as Array<Record<string, unknown>>)
    : null
  const [rewardsEnabled, setRewardsEnabled] = useState(
    savedRewards === null || savedRewards.length > 0,
  )
  const [rewardDirty, setRewardDirty] = useState(false)
  const [rewardCards, setRewardCards] = useState<RewardCard[]>(() =>
    emptyRewardCards.map((empty, index) => {
      const saved = savedRewards?.find((reward) => reward.place === index + 1)
      if (!saved) {
        return empty
      }
      return {
        kind:
          saved.kind === 'item' ||
          saved.kind === 'resource' ||
          saved.kind === 'other'
            ? saved.kind
            : 'currency',
        quantity:
          typeof saved.quantity === 'number' ? String(saved.quantity) : '',
        distribution:
          saved.distribution === 'per_player' ? 'per_player' : 'team',
        description:
          typeof saved.description === 'string' ? saved.description : '',
      }
    }),
  )
  const [rewardError, setRewardError] = useState<string | null>(null)
  const rewardPlanResult = useMemo(() => {
    if (!rewardsEnabled) {
      return { success: true as const, data: [] }
    }
    const entered = rewardCards
      .map((card, index) => ({ card, place: index + 1 }))
      .filter(
        ({ card }) =>
          card.quantity.trim() ||
          card.description.trim() ||
          card.kind !== 'currency' ||
          card.distribution !== 'team',
      )
    if (!entered.length) {
      return { success: false as const }
    }
    const parsed = pvpTournamentRewardPlanSchema.safeParse(
      entered.map(({ card, place }) => ({
        place,
        kind: card.kind,
        quantity: Number(
          card.quantity.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'),
        ),
        distribution: card.distribution,
        description: card.description.trim(),
      })),
    )
    return parsed.success
      ? { success: true as const, data: parsed.data }
      : { success: false as const }
  }, [rewardCards, rewardsEnabled])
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
    teamFormation:
      existingSettings.teamFormation === 'manual' ? 'manual' : 'mpi',
    responsibleProfileId:
      typeof existingSettings.responsibleProfileId === 'string'
        ? existingSettings.responsibleProfileId
        : (tournament?.created_by ?? ''),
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
      setServerError(
        !result.success &&
          result.error.issues.some(
            (issue) => issue.message === 'must_be_future',
          )
          ? 'Дата и время начала и регистрации должны быть в будущем.'
          : null,
      )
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
      setServerFieldErrors({})
      if ((!isEditing || rewardDirty) && !rewardPlanResult.success) {
        setStep(1)
        setRewardError(
          'Заполните хотя бы одну награду полностью или отключите награды.',
        )
        return
      }
      const mskToIso = (dateTime: string) => {
        const [date, time] = dateTime.split('T')
        return moscowToUtc(date!, time!).toISOString()
      }
      const { responsibleProfileId, ...tournamentValues } = value
      const requestValues = {
        ...tournamentValues,
        ...(responsibleProfileId ? { responsibleProfileId } : {}),
        startsAt: mskToIso(value.startsAt),
        registrationClosesAt: mskToIso(value.registrationClosesAt),
        ...(!isEditing || rewardDirty
          ? { rewards: rewardPlanResult.success ? rewardPlanResult.data : [] }
          : {}),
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
        setRewardDirty(false)
        onCreated()
      } catch (error) {
        if (
          error instanceof AppError &&
          error.code === 'validation_failed' &&
          Object.entries(error.fields).some(
            ([field, code]) =>
              (field === 'participantLimit' || field === 'teamLimit') &&
              /^(below_registrations|below_teams):\d+$/.test(code),
          )
        ) {
          setServerFieldErrors(error.fields)
          setStep(1)
          return
        }
        if (
          error instanceof AppError &&
          error.code === 'validation_failed' &&
          ['startsAt', 'registrationClosesAt'].some(
            (field) => error.fields[field] === 'must_be_future',
          )
        ) {
          setStep(0)
          setServerError(
            'Дата и время начала и регистрации должны быть в будущем.',
          )
          return
        }
        setServerError(
          error instanceof AppError
            ? errorMessage(error.code)
            : isEditing
              ? 'Не удалось сохранить изменения. Обновите карточку турнира и попробуйте ещё раз.'
              : 'Не удалось создать турнир. Попробуйте ещё раз.',
        )
      }
    },
  })
  useEffect(() => {
    const currentProfileId = responsibleManagers.data?.currentProfileId
    if (
      !isEditing &&
      !form.state.values.responsibleProfileId &&
      currentProfileId
    ) {
      form.setFieldValue('responsibleProfileId', currentProfileId)
    }
  }, [form, isEditing, responsibleManagers.data?.currentProfileId])
  const { dialog } = useUnsavedChangesGuard(form.state.isDirty || rewardDirty)
  const hasUnsavedChanges = form.state.isDirty || rewardDirty
  useEffect(() => {
    onDirtyChange?.(hasUnsavedChanges)
  }, [hasUnsavedChanges, onDirtyChange])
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
  const rewardTotal = rewardCards.reduce((sum, reward) => {
    const quantity = Number(
      reward.quantity.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'),
    )
    return (
      sum +
      (reward.kind === 'currency' && Number.isFinite(quantity) ? quantity : 0)
    )
  }, 0)
  const formatCompactMoney = (value: number) =>
    new Intl.NumberFormat('ru-RU', {
      notation: 'compact',
      maximumFractionDigits: 2,
    }).format(value)
  const reviewRewards = rewardsEnabled
    ? rewardCards.flatMap((card, index) => {
        const quantity = Number(
          card.quantity.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'),
        )
        return quantity > 0 && Number.isFinite(quantity)
          ? [{ ...card, place: index + 1, quantity }]
          : []
      })
    : []
  const reviewPrizeFund = reviewRewards.reduce(
    (total, reward) =>
      total + (reward.kind === 'currency' ? reward.quantity : 0),
    0,
  )
  const preserveExistingRewardPlan =
    isEditing && !rewardDirty && savedRewards === null
  const responsibleManagerLabel =
    responsibleManagers.data?.items.find(
      (manager) => manager.id === values.responsibleProfileId,
    )?.nickname ?? (isEditing ? 'Ответственный не найден' : 'Организатор (вы)')
  const teamFormationLabel =
    values.teamFormation === 'manual' ? 'Вручную офицером' : 'Система MPI'
  const formatFullMoney = (value: number) =>
    new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value)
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
          setRewardDirty(false)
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
                  <h3 className="m-0 text-xl">{currentStep.title}</h3>
                  <p className="m-0 text-sm text-muted-foreground">
                    {step === 1
                      ? 'Настройте вместимость соревнования и призовой фонд'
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
                          <ArenaDateTimePicker
                            id="arena-start"
                            title="Начало турнира"
                            value={field.state.value}
                            onChange={field.handleChange}
                            onBlur={field.handleBlur}
                            ariaInvalid={Boolean(
                              fieldError(
                                field.state.meta,
                                form.state.submissionAttempts > 0,
                              ),
                            )}
                            ariaDescribedBy={
                              fieldError(
                                field.state.meta,
                                form.state.submissionAttempts > 0,
                              )
                                ? 'arena-start-error'
                                : undefined
                            }
                            defaultTime="20:00"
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
                          <ArenaDateTimePicker
                            id="arena-close"
                            title="Окончание регистрации"
                            value={field.state.value}
                            onChange={field.handleChange}
                            onBlur={field.handleBlur}
                            ariaInvalid={Boolean(
                              fieldError(
                                field.state.meta,
                                form.state.submissionAttempts > 0,
                              ),
                            )}
                            ariaDescribedBy={
                              fieldError(
                                field.state.meta,
                                form.state.submissionAttempts > 0,
                              )
                                ? 'arena-close-error'
                                : undefined
                            }
                            defaultTime="19:00"
                          />
                        </FormField>
                      )}
                    </form.Field>
                  </div>
                  <div className="grid min-w-0 gap-4 border-t border-border/70 pt-4 sm:grid-cols-2">
                    <form.Field name="teamFormation">
                      {(field) => (
                        <FormField
                          id="arena-team-formation"
                          label="Формирование команд"
                        >
                          <Select
                            id="arena-team-formation"
                            aria-label="Формирование команд"
                            value={field.state.value}
                            onValueChange={(value) =>
                              field.handleChange(value as 'mpi' | 'manual')
                            }
                            options={[
                              { value: 'mpi', label: 'Система MPI' },
                              {
                                value: 'manual',
                                label: 'Вручную офицером',
                              },
                            ]}
                          />
                        </FormField>
                      )}
                    </form.Field>
                    <form.Field name="responsibleProfileId">
                      {(field) => (
                        <FormField
                          id="arena-responsible-officer"
                          label="Ответственный офицер"
                        >
                          <Select
                            id="arena-responsible-officer"
                            aria-label="Ответственный офицер"
                            value={field.state.value}
                            disabled={responsibleManagers.isPending}
                            onValueChange={field.handleChange}
                            options={
                              responsibleManagers.data?.items.map(
                                (manager) => ({
                                  value: manager.id,
                                  label: `${manager.nickname} · ${manager.role === 'admin' ? 'администратор' : manager.role === 'master' ? 'мастер' : 'офицер'}`,
                                }),
                              ) ?? []
                            }
                          />
                        </FormField>
                      )}
                    </form.Field>
                    {responsibleManagers.isPending ? (
                      <output className="m-0 text-xs text-muted-foreground sm:col-span-2">
                        Загружаем список ответственных…
                      </output>
                    ) : null}
                    {responsibleManagers.isError ? (
                      <div
                        className="flex flex-wrap items-center gap-2 text-sm text-destructive sm:col-span-2"
                        role="alert"
                      >
                        Не удалось загрузить список ответственных.
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void responsibleManagers.refetch()}
                        >
                          Повторить
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  <p className="m-0 text-xs text-muted-foreground">
                    {isEditing
                      ? 'Эти настройки можно менять в черновике и пока регистрация открыта.'
                      : 'Регистрация будет открыта организатором отдельно после создания турнира.'}
                  </p>
                </div>
              ) : null}

              {step === 1 ? (
                <div className="grid content-start gap-4">
                  <div className="grid gap-4 border-t border-border/70 pt-4 sm:grid-cols-2">
                    <form.Field name="teamLimit">
                      {(field) => {
                        const error = fieldError(
                          field.state.meta,
                          form.state.submissionAttempts > 0,
                          serverFieldErrors.teamLimit,
                        )
                        return (
                          <FormField
                            id="arena-team-limit"
                            label="Максимум команд"
                            hint="Лимит команд турнира"
                            error={error}
                          >
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="icon"
                                className="size-9 shrink-0 rounded-full"
                                aria-label="Уменьшить максимум команд"
                                disabled={field.state.value <= 2}
                                onClick={() => {
                                  clearServerFieldError('teamLimit')
                                  field.handleChange(
                                    Math.max(2, field.state.value - 1),
                                  )
                                }}
                              >
                                <Minus size={16} aria-hidden="true" />
                              </Button>
                              <Input
                                {...fieldAria('arena-team-limit', error)}
                                type="number"
                                min={2}
                                max={100}
                                className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none text-center"
                                value={field.state.value}
                                onBlur={field.handleBlur}
                                onChange={(event) => {
                                  clearServerFieldError('teamLimit')
                                  field.handleChange(Number(event.target.value))
                                }}
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                size="icon"
                                className="size-9 shrink-0 rounded-full"
                                aria-label="Увеличить максимум команд"
                                disabled={field.state.value >= 100}
                                onClick={() => {
                                  clearServerFieldError('teamLimit')
                                  field.handleChange(
                                    Math.min(100, field.state.value + 1),
                                  )
                                }}
                              >
                                <Plus size={16} aria-hidden="true" />
                              </Button>
                            </div>
                          </FormField>
                        )
                      }}
                    </form.Field>
                    <form.Field name="participantLimit">
                      {(field) => {
                        const error = fieldError(
                          field.state.meta,
                          form.state.submissionAttempts > 0,
                          serverFieldErrors.participantLimit,
                        )
                        return (
                          <FormField
                            id="arena-participant-limit"
                            label="Максимум участников"
                            hint="Общий лимит регистрации"
                            error={error}
                          >
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="icon"
                                className="size-9 shrink-0 rounded-full"
                                aria-label="Уменьшить максимум участников"
                                disabled={field.state.value <= 6}
                                onClick={() => {
                                  clearServerFieldError('participantLimit')
                                  field.handleChange(
                                    Math.max(6, field.state.value - 1),
                                  )
                                }}
                              >
                                <Minus size={16} aria-hidden="true" />
                              </Button>
                              <Input
                                {...fieldAria('arena-participant-limit', error)}
                                type="number"
                                min={6}
                                max={1000}
                                className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none text-center"
                                value={field.state.value}
                                onBlur={field.handleBlur}
                                onChange={(event) => {
                                  clearServerFieldError('participantLimit')
                                  field.handleChange(Number(event.target.value))
                                }}
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                size="icon"
                                className="size-9 shrink-0 rounded-full"
                                aria-label="Увеличить максимум участников"
                                disabled={field.state.value >= 1000}
                                onClick={() => {
                                  clearServerFieldError('participantLimit')
                                  field.handleChange(
                                    Math.min(1000, field.state.value + 1),
                                  )
                                }}
                              >
                                <Plus size={16} aria-hidden="true" />
                              </Button>
                            </div>
                          </FormField>
                        )
                      }}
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
                  <section
                    className="grid gap-3 border-t border-border/70 pt-4"
                    aria-label="Призовой фонд"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="m-0 flex items-center gap-2 text-lg">
                        <Award size={20} aria-hidden="true" /> Призовой фонд
                      </h4>
                      <label className="inline-flex items-center gap-2 text-sm font-semibold">
                        <input
                          type="checkbox"
                          aria-label="С наградами"
                          checked={rewardsEnabled}
                          onChange={(event) => {
                            setRewardsEnabled(event.target.checked)
                            setRewardDirty(true)
                            setRewardError(null)
                          }}
                        />
                        С наградами
                      </label>
                    </div>
                    {rewardsEnabled ? (
                      <div className="grid gap-3 lg:grid-cols-3">
                        {rewardCards.map((card, index) => (
                          <article
                            key={index}
                            className="grid content-start gap-3 rounded-xl border border-border-accent/70 bg-background/40 p-3"
                            aria-label={`${index + 1} место`}
                          >
                            <h5 className="m-0 flex items-center gap-2 text-base text-primary">
                              <img
                                src={arenaTrophy}
                                alt=""
                                className={`size-12 object-contain ${index === 1 ? 'grayscale brightness-125' : index === 2 ? 'sepia saturate-150 brightness-90' : ''}`}
                              />{' '}
                              {index + 1} место
                            </h5>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <label className="grid gap-1 text-xs text-muted-foreground">
                                Тип награды
                                <select
                                  aria-label={`Тип награды ${index + 1} место`}
                                  className="h-10 rounded-lg border border-border-accent bg-background px-2 text-sm text-foreground"
                                  value={card.kind}
                                  onChange={(event) => {
                                    setRewardCards((current) =>
                                      current.map((item, itemIndex) =>
                                        itemIndex === index
                                          ? {
                                              ...item,
                                              kind: event.target
                                                .value as RewardCard['kind'],
                                            }
                                          : item,
                                      ),
                                    )
                                    setRewardDirty(true)
                                  }}
                                >
                                  <option value="currency">Юани</option>
                                  <option value="item">Предмет</option>
                                  <option value="resource">Ресурс</option>
                                  <option value="other">Другое</option>
                                </select>
                              </label>
                              <label
                                className="grid gap-1 text-xs text-muted-foreground"
                                htmlFor={`arena-reward-quantity-${index + 1}`}
                              >
                                {card.kind === 'currency'
                                  ? 'Сумма, юаней'
                                  : 'Количество'}
                                <RewardAmountInput
                                  id={`arena-reward-quantity-${index + 1}`}
                                  label={`Сумма награды ${index + 1} место`}
                                  value={
                                    Number(
                                      card.quantity
                                        .replace(/[\s\u00a0\u202f]/g, '')
                                        .replace(',', '.'),
                                    ) || 0
                                  }
                                  onValueChange={() => {}}
                                  onRawValueChange={(amount) => {
                                    setRewardCards((current) =>
                                      current.map((item, itemIndex) =>
                                        itemIndex === index
                                          ? {
                                              ...item,
                                              quantity: amount,
                                            }
                                          : item,
                                      ),
                                    )
                                    setRewardDirty(true)
                                  }}
                                />
                              </label>
                            </div>
                            <label className="grid gap-1 text-xs text-muted-foreground">
                              Получатель
                              <select
                                aria-label={`Получатель награды ${index + 1} место`}
                                className="h-10 rounded-lg border border-border-accent bg-background px-2 text-sm text-foreground"
                                value={card.distribution}
                                onChange={(event) => {
                                  setRewardCards((current) =>
                                    current.map((item, itemIndex) =>
                                      itemIndex === index
                                        ? {
                                            ...item,
                                            distribution: event.target
                                              .value as RewardCard['distribution'],
                                          }
                                        : item,
                                    ),
                                  )
                                  setRewardDirty(true)
                                }}
                              >
                                <option value="team">Команде</option>
                                <option value="per_player">
                                  Каждому игроку
                                </option>
                              </select>
                            </label>
                            <label
                              className="grid gap-1 text-xs text-muted-foreground"
                              htmlFor={`arena-reward-description-${index + 1}`}
                            >
                              Описание награды (необязательно)
                              <Input
                                id={`arena-reward-description-${index + 1}`}
                                aria-label={`Описание награды ${index + 1} место`}
                                maxLength={500}
                                placeholder="Описание приза"
                                value={card.description}
                                onChange={(event) => {
                                  setRewardCards((current) =>
                                    current.map((item, itemIndex) =>
                                      itemIndex === index
                                        ? {
                                            ...item,
                                            description: event.target.value,
                                          }
                                        : item,
                                    ),
                                  )
                                  setRewardDirty(true)
                                }}
                              />
                            </label>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <p className="m-0 text-sm text-muted-foreground">
                        Для этого турнира награды не предусмотрены.
                      </p>
                    )}
                    {rewardError ? (
                      <p role="alert" className="m-0 text-sm text-destructive">
                        {rewardError}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-sm">
                      <span>Общий денежный призовой фонд</span>
                      <strong className="text-lg text-primary">
                        {formatCompactMoney(rewardTotal)} юаней
                      </strong>
                    </div>
                  </section>
                </div>
              ) : null}

              {step === 2 ? (
                <div className="grid gap-4">
                  <h4 className="m-0">
                    {isEditing
                      ? 'Проверьте турнир перед сохранением'
                      : 'Проверьте настройки турнира перед созданием'}
                  </h4>
                  <p className="m-0 text-sm text-muted-foreground">
                    Проверьте настройки турнира перед сохранением.
                  </p>
                  <dl className="m-0 grid gap-2 sm:grid-cols-2">
                    {[
                      ['Название', values.title || 'Не указано'],
                      ['Формат', formatLabel],
                      ['Описание', values.description.trim() || '—'],
                      ['Место', values.location || 'Не указано'],
                      ['Начало', displayDate(values.startsAt)],
                      [
                        'Регистрация до',
                        displayDate(values.registrationClosesAt),
                      ],
                      ['Максимум команд', String(values.teamLimit)],
                      ['Максимум участников', String(values.participantLimit)],
                      ['Формирование команд', teamFormationLabel],
                      [
                        'Ответственный офицер',
                        responsibleManagerLabel === nickname
                          ? `${responsibleManagerLabel} (вы)`
                          : responsibleManagerLabel,
                      ],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-lg bg-secondary/60 p-3"
                      >
                        <dt className="text-xs text-muted-foreground">
                          {label}
                        </dt>
                        <dd className="m-0 break-words font-semibold">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <section
                    className="grid gap-2"
                    aria-label="План наград турнира"
                  >
                    <h5 className="m-0 text-base">План наград</h5>
                    {!rewardsEnabled ? (
                      <p className="m-0 text-sm text-muted-foreground">
                        Награды не предусмотрены.
                      </p>
                    ) : preserveExistingRewardPlan ? (
                      <p className="m-0 text-sm text-muted-foreground">
                        План наград остаётся без изменений.
                      </p>
                    ) : reviewRewards.length ? (
                      <ul className="m-0 grid list-none gap-1 p-0 text-sm">
                        {reviewRewards.map((reward) => (
                          <li key={reward.place}>
                            {reward.place} место —{' '}
                            {reward.kind === 'currency'
                              ? `${formatCompactMoney(reward.quantity)} юаней`
                              : `${formatFullMoney(reward.quantity)} ${reward.kind === 'item' ? 'предметов' : reward.kind === 'resource' ? 'ресурсов' : 'ед.'}`}
                            {' · '}
                            {reward.distribution === 'team'
                              ? 'Команде'
                              : 'Каждому игроку'}
                            {reward.description.trim()
                              ? ` · ${reward.description.trim()}`
                              : ''}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="m-0 text-sm text-muted-foreground">
                        План наград не заполнен.
                      </p>
                    )}
                    <p className="m-0 border-t border-border/70 pt-2 text-sm font-semibold">
                      {preserveExistingRewardPlan
                        ? 'Денежный фонд не меняется'
                        : `Денежный фонд: ${formatFullMoney(reviewPrizeFund)} юаней`}
                    </p>
                  </section>
                  <div className="rounded-lg border border-border/70 p-3 text-sm text-muted-foreground">
                    {isEditing
                      ? 'Изменения вступят в силу после сохранения.'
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
                  form.state.isDirty || rewardDirty
                    ? setCancelOpen(true)
                    : onCreated()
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
                  if (
                    step === 1 &&
                    (!isEditing || rewardDirty) &&
                    !rewardPlanResult.success
                  ) {
                    setRewardError(
                      rewardsEnabled
                        ? 'Заполните хотя бы одну награду полностью или отключите награды.'
                        : 'Проверьте данные наград.',
                    )
                    return
                  }
                  if (step === 1) {
                    setRewardError(null)
                  }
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
            <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <CalendarDays size={16} aria-hidden="true" />
                Регистрация до
              </dt>
              <dd className="m-0 text-right">
                {displayDate(values.registrationClosesAt)}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <ClipboardList size={16} aria-hidden="true" />
                Максимум команд
              </dt>
              <dd className="m-0 text-right">{values.teamLimit}</dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Users size={16} aria-hidden="true" />
                Максимум участников
              </dt>
              <dd className="m-0 text-right">{values.participantLimit}</dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Users size={16} aria-hidden="true" />
                Формирование
              </dt>
              <dd className="m-0 text-right">{teamFormationLabel}</dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Shield size={16} aria-hidden="true" />
                Офицер
              </dt>
              <dd className="m-0 text-right">
                {responsibleManagerLabel === nickname
                  ? `${responsibleManagerLabel} (вы)`
                  : responsibleManagerLabel}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 py-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Coins size={16} aria-hidden="true" />
                Призовой фонд
              </dt>
              <dd className="m-0 text-right font-semibold">
                {preserveExistingRewardPlan
                  ? 'Без изменений'
                  : `${formatFullMoney(rewardsEnabled ? rewardTotal : 0)} юаней`}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </>
  )
}
