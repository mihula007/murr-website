import { useLayoutEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Coins,
  FilePenLine,
  Gift,
  Users,
} from 'lucide-react'
import { hasRole, MANAGER_ROLES, useAccess } from '@/app/access'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { EmptyState } from '@/components/states/empty-state'
import { ErrorState } from '@/components/states/error-state'
import { LoadingState } from '@/components/states/loading-state'
import { PageHeader } from '@/components/states/page-header'
import { Panel } from '@/components/ui/surfaces'
import { formatDate, formatDateTimeMsk } from '@/lib/format-date'
import { errorMessage, type AppError } from '@/lib/errors'
import { callApi } from '@/lib/supabase/api'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { useSession } from '@/features/auth/session'
import { ArenaAdminAccess } from './arena-admin-access'
import arenaEmblem from '@/assets/arena/emblem.png'
import arenaTrophy from '@/assets/arena/trophy.png'
import {
  useArenaEntries,
  useArenaMatches,
  useArenaMatch,
  useArenaRewards,
  useArenaRoster,
  useArenaTeams,
  useArenaTournament,
  useArenaTournaments,
  usePvpAction,
  type PvpTournament,
} from './api'
import { TournamentCreateForm } from './tournament-create-form'
import { ConfirmActionDialog } from '@/components/confirm-action-dialog'

const stateLabels: Record<string, string> = {
  draft: 'Черновик',
  registration: 'Регистрация',
  team_formation: 'Формирование команд',
  drafting: 'Драфт',
  scheduled: 'Расписание готово',
  running: 'Идёт турнир',
  completed: 'Завершён',
  cancelled: 'Отменён',
}

const rewardGroupSeparators = /[\s\u00a0\u202f]/g

function formatRewardAmount(value: number) {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(
    value,
  )
}

function formatRewardAmountInput(value: string) {
  const normalized = value
    .replace(rewardGroupSeparators, '')
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
  if (!normalized) {
    return ''
  }
  const decimalIndex = normalized.indexOf('.')
  const integerPart =
    decimalIndex < 0 ? normalized : normalized.slice(0, decimalIndex)
  const fractionPart =
    decimalIndex < 0
      ? null
      : normalized.slice(decimalIndex + 1).replace(/\./g, '')
  const integer = Number(integerPart || '0')
  const groupedInteger = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 0,
  }).format(integer)
  return fractionPart === null
    ? groupedInteger
    : `${groupedInteger},${fractionPart.slice(0, 2)}`
}

function RewardAmountInput({
  id,
  label,
  value,
  onValueChange,
}: {
  id: string
  label: string
  value: number
  onValueChange: (value: number) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingCaret = useRef<number | null>(null)
  const [displayValue, setDisplayValue] = useState(() =>
    formatRewardAmount(value),
  )

  useLayoutEffect(() => {
    if (pendingCaret.current === null) {
      return
    }
    inputRef.current?.setSelectionRange(
      pendingCaret.current,
      pendingCaret.current,
    )
    pendingCaret.current = null
  }, [displayValue])

  return (
    <Input
      ref={inputRef}
      id={id}
      aria-label={label}
      type="text"
      inputMode="decimal"
      value={displayValue}
      onChange={(event) => {
        const input = event.currentTarget.value
        const caret = event.currentTarget.selectionStart ?? input.length
        const charactersBeforeCaret = input
          .slice(0, caret)
          .replace(rewardGroupSeparators, '').length
        const nextDisplay = formatRewardAmountInput(input)
        let nextCaret = 0
        let countedCharacters = 0
        for (let index = 0; index < nextDisplay.length; index += 1) {
          if (!/[\s\u00a0\u202f]/.test(nextDisplay[index]!)) {
            countedCharacters += 1
          }
          if (countedCharacters >= charactersBeforeCaret) {
            nextCaret = index + 1
            break
          }
        }
        pendingCaret.current = nextCaret
        setDisplayValue(nextDisplay)
        const normalized = input
          .replace(rewardGroupSeparators, '')
          .replace(',', '.')
          .replace(/[^\d.]/g, '')
        const parsed = Number(normalized)
        if (!normalized) {
          onValueChange(0)
        } else if (Number.isFinite(parsed)) {
          onValueChange(parsed)
        }
      }}
    />
  )
}

function TournamentCard({
  tournament,
  onOpen,
}: {
  tournament: PvpTournament
  onOpen: (id: string) => void
}) {
  return (
    <Panel className="grid gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 className="m-0 text-xl">{tournament.title}</h2>
          <span className="text-sm text-muted-foreground">
            {stateLabels[tournament.state] ?? tournament.state}
          </span>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm">
          {tournament.format.replace('x', '×')}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <CalendarDays size={16} aria-hidden="true" />
          Начало: {formatDate(tournament.starts_at)}
        </span>
        <span>
          Регистрация до: {formatDate(tournament.registration_closes_at)}
        </span>
        <span>Команд: до {tournament.team_limit}</span>
      </div>
      <Button
        type="button"
        variant="secondary"
        onClick={() => onOpen(tournament.id)}
      >
        Открыть турнир
      </Button>
    </Panel>
  )
}

function TournamentDetails({
  id,
  onClose,
}: {
  id: string
  onClose: () => void
}) {
  const query = useArenaTournament(id)
  const [editing, setEditing] = useState(false)
  const entries = useArenaEntries(id)
  const teams = useArenaTeams(id)
  const matches = useArenaMatches(id)
  const { role, hasOfficerPermission } = useAccess()
  const publish = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/tournament-publish',
    id,
  )
  const transition = usePvpAction<
    { tournamentId: string; state: string },
    unknown
  >('pvp/tournament-transition', id)
  const remove = usePvpAction<{ tournamentId: string }, { deleted: boolean }>(
    'pvp/tournament-delete',
    id,
  )
  const [deleteOpen, setDeleteOpen] = useState(false)
  if (query.isPending) {
    return (
      <Panel>
        <LoadingState label="Загружаем карточку турнира…" />
      </Panel>
    )
  }
  if (query.isError || !query.data) {
    return (
      <Panel>
        <ErrorState
          message={errorMessage((query.error as AppError).code)}
          onRetry={() => void query.refetch()}
        />
      </Panel>
    )
  }
  const tournament = query.data
  const settings =
    typeof tournament.settings === 'object' &&
    tournament.settings !== null &&
    !Array.isArray(tournament.settings)
      ? (tournament.settings as Record<string, unknown>)
      : {}
  const canManage =
    role === 'admin' ||
    role === 'master' ||
    (role === 'officer' && hasOfficerPermission('pvp.manage'))
  if (editing) {
    return (
      <Panel className="grid gap-4 p-4" aria-label="Карточка турнира">
        <h2 className="m-0 text-2xl">Редактирование турнира</h2>
        <TournamentCreateForm
          format={tournament.format as '3x3' | '6x6'}
          tournament={tournament}
          onCreated={() => setEditing(false)}
        />
      </Panel>
    )
  }
  return (
    <Panel className="grid gap-4 p-4" aria-label="Карточка турнира">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-2xl">{tournament.title}</h2>
        <div className="flex flex-wrap gap-2">
          {tournament.state === 'draft' && canManage ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditing(true)}
            >
              Редактировать турнир
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={onClose}>
            Закрыть
          </Button>
        </div>
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        {stateLabels[tournament.state]} · формат{' '}
        {tournament.format.replace('x', '×')}
      </p>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Начало</dt>
          <dd className="m-0">{formatDate(tournament.starts_at)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">
            Регистрация закрывается
          </dt>
          <dd className="m-0">
            {formatDate(tournament.registration_closes_at)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Лимит команд</dt>
          <dd className="m-0">{tournament.team_limit}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Мест участников</dt>
          <dd className="m-0">{tournament.participant_limit}</dd>
        </div>
      </dl>
      <p className="m-0 text-sm text-muted-foreground">
        Команда регистрируется внутри Murr Arena. Обычное событие клана для
        турнира не создаётся.
      </p>
      {typeof settings.description === 'string' && settings.description ? (
        <p className="m-0 whitespace-pre-wrap">{settings.description}</p>
      ) : null}
      {typeof settings.location === 'string' && settings.location ? (
        <p className="m-0 text-sm">
          <strong>Место проведения:</strong> {settings.location}
        </p>
      ) : null}
      {tournament.state === 'registration' ? (
        <RegistrationPanel
          tournamentId={id}
          registered={tournament.current_user_registered}
          canCancel={tournament.current_user_can_cancel_registration}
        />
      ) : null}
      {tournament.state === 'team_formation' ? (
        <TeamPanel
          tournamentId={id}
          format={tournament.format as '3x3' | '6x6'}
          teamLimit={tournament.team_limit}
        />
      ) : null}
      {tournament.state === 'team_formation' ||
      (tournament.state === 'drafting' &&
        tournament.draft_status === 'completed') ? (
        <SchedulePanel tournamentId={id} />
      ) : null}
      {tournament.state === 'drafting' ? (
        <DraftPanel
          tournamentId={id}
          teams={teams.data?.pages.flatMap((page) => page.items) ?? []}
          draftStatus={tournament.draft_status}
          currentTurn={tournament.draft_turn_no}
          turnEndsAt={tournament.draft_turn_ends_at}
        />
      ) : null}
      {tournament.state === 'completed' ? (
        <RewardPanel tournamentId={id} />
      ) : null}
      {canManage && !['completed', 'cancelled'].includes(tournament.state) ? (
        <RewardConfigPanel tournamentId={id} savedRewards={settings.rewards} />
      ) : null}
      {canManage ? (
        <div className="flex flex-wrap gap-2">
          {tournament.state === 'draft' ? (
            <Button
              type="button"
              disabled={publish.isPending}
              onClick={() => void publish.mutateAsync({ tournamentId: id })}
            >
              Открыть регистрацию
            </Button>
          ) : null}
          {tournament.state === 'registration' ? (
            <Button
              type="button"
              variant="secondary"
              disabled={transition.isPending}
              onClick={() =>
                void transition.mutateAsync({
                  tournamentId: id,
                  state: 'team_formation',
                })
              }
            >
              Закрыть регистрацию
            </Button>
          ) : null}
        </div>
      ) : null}
      {canManage && !tournament.has_started_match ? (
        <Button
          type="button"
          variant="outline"
          className="border-destructive text-destructive"
          onClick={() => setDeleteOpen(true)}
        >
          Удалить турнир
        </Button>
      ) : null}
      <ConfirmActionDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Удалить турнир?"
        description="Турнир, записи игроков, команды, матчи и результаты будут удалены без уведомления участников. Это действие нельзя отменить."
        confirmLabel="Удалить турнир"
        pendingLabel="Удаляем…"
        onConfirm={async () => {
          await remove.mutateAsync({ tournamentId: id })
          onClose()
        }}
      />
      <div className="grid gap-3 lg:grid-cols-3">
        <Collection
          title="Заявки"
          loading={entries.isPending}
          error={entries.isError}
          rows={entries.data?.pages.flatMap((page) => page.items) ?? []}
          keys={['character_name', 'character_class', 'role_preference']}
          hasNextPage={entries.hasNextPage}
          onMore={() => void entries.fetchNextPage()}
        />
        <Collection
          title="Команды"
          loading={teams.isPending}
          error={teams.isError}
          rows={teams.data?.pages.flatMap((page) => page.items) ?? []}
          keys={['name', 'status']}
          hasNextPage={teams.hasNextPage}
          onMore={() => void teams.fetchNextPage()}
        />
        <Collection
          title="Матчи"
          loading={matches.isPending}
          error={matches.isError}
          rows={matches.data?.pages.flatMap((page) => page.items) ?? []}
          keys={['stage', 'round_no', 'match_no', 'status']}
          hasNextPage={matches.hasNextPage}
          onMore={() => void matches.fetchNextPage()}
        />
      </div>
      {['scheduled', 'running', 'completed'].includes(tournament.state) ? (
        <MatchPanel
          tournamentId={id}
          rows={matches.data?.pages.flatMap((page) => page.items) ?? []}
          teams={teams.data?.pages.flatMap((page) => page.items) ?? []}
        />
      ) : null}
    </Panel>
  )
}

function Collection({
  title,
  loading,
  error,
  rows,
  keys,
  hasNextPage,
  onMore,
}: {
  title: string
  loading: boolean
  error: boolean
  rows: Array<Record<string, unknown>>
  keys: string[]
  hasNextPage: boolean
  onMore: () => void
}) {
  return (
    <section
      className="grid content-start gap-2 rounded-xl border border-border p-3"
      aria-label={title}
    >
      <h3 className="m-0 text-base">{title}</h3>
      {loading ? (
        <span className="text-sm text-muted-foreground">Загрузка…</span>
      ) : null}
      {error ? (
        <span role="alert" className="text-sm text-destructive">
          Не удалось загрузить. Обновите карточку турнира.
        </span>
      ) : null}
      {!loading && !error && rows.length === 0 ? (
        <span className="text-sm text-muted-foreground">Пока пусто</span>
      ) : null}
      <ul className="m-0 grid list-none gap-2 p-0">
        {rows.map((row) => (
          <li
            key={String(row.id)}
            className="rounded-lg bg-secondary/60 p-2 text-sm"
          >
            {keys.map((key) =>
              row[key] == null || row[key] === '' ? null : (
                <span key={key} className="mr-2">
                  {String(row[key])}
                </span>
              ),
            )}
          </li>
        ))}
      </ul>
      {hasNextPage ? (
        <Button type="button" variant="ghost" onClick={onMore}>
          Показать ещё
        </Button>
      ) : null}
    </section>
  )
}

function RegistrationPanel({
  tournamentId,
  registered,
  canCancel,
}: {
  tournamentId: string
  registered: boolean
  canCancel: boolean
}) {
  const register = usePvpAction<
    { tournamentId: string; consent: boolean; rolePreference: string | null },
    unknown
  >('pvp/register', tournamentId)
  const cancel = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/cancel-registration',
    tournamentId,
  )
  const form = useForm({
    defaultValues: { consent: false, rolePreference: '' },
    validators: {
      onChange: z.object({
        consent: z.literal(true),
        rolePreference: z.string().max(80),
      }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      await register.mutateAsync({
        tournamentId,
        consent: true,
        rolePreference: value.rolePreference.trim() || null,
      })
    },
  })
  if (registered) {
    return (
      <section className="grid gap-2 rounded-xl border border-border p-3">
        <h3 className="m-0 text-base">Регистрация игрока</h3>
        <Button type="button" variant="secondary" disabled>
          Вы зарегистрированы
        </Button>
        {canCancel ? (
          <Button
            type="button"
            variant="ghost"
            disabled={cancel.isPending}
            onClick={() => void cancel.mutateAsync({ tournamentId })}
          >
            {cancel.isPending ? 'Отменяем…' : 'Отменить регистрацию'}
          </Button>
        ) : null}
      </section>
    )
  }
  return (
    <section className="grid gap-2 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Регистрация игрока</h3>
      <p className="m-0 text-sm text-muted-foreground">
        Используется персонаж из вашего профиля. Укажите роль при желании и
        подтвердите согласие.
      </p>
      <form
        className="grid gap-2"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.Field name="rolePreference">
          {(field) => (
            <Input
              aria-label="Роль в команде (необязательно)"
              maxLength={80}
              placeholder="Роль в команде (необязательно)"
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(event) => field.handleChange(event.target.value)}
            />
          )}
        </form.Field>
        <form.Field name="consent">
          {(field) => (
            <label className="flex items-start gap-2 text-sm">
              <input
                className="mt-1 size-4 accent-primary"
                type="checkbox"
                checked={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.checked)}
              />
              <span>
                Я согласен участвовать в турнире и соблюдать его правила.
              </span>
            </label>
          )}
        </form.Field>
        <Button type="submit" disabled={register.isPending}>
          {register.isPending ? 'Отправляем…' : 'Зарегистрироваться'}
        </Button>
      </form>
    </section>
  )
}

function TeamPanel({
  tournamentId,
  format,
  teamLimit,
}: {
  tournamentId: string
  format: '3x3' | '6x6'
  teamLimit: number
}) {
  const teams = useArenaTeams(tournamentId)
  const create = usePvpAction<{ tournamentId: string; name: string }, unknown>(
    'pvp/team-create',
    tournamentId,
  )
  const apply = usePvpAction<
    { tournamentId: string; teamId: string; position: 'player' },
    unknown
  >('pvp/team-apply', tournamentId)
  const freeze = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/mpi-freeze',
    tournamentId,
  )
  const startDraft = usePvpAction<
    {
      tournamentId: string
      captainOrder: string[]
      turnSeconds: number
      autoPick: boolean
    },
    unknown
  >('pvp/draft-start', tournamentId)
  const { role, hasOfficerPermission } = useAccess()
  const canOrganize =
    role === 'admin' ||
    role === 'master' ||
    (role === 'officer' && hasOfficerPermission('pvp.manage'))
  const rows = teams.data?.pages.flatMap((page) => page.items) ?? []
  const canStartDraft =
    rows.length >= 2 && rows.every((row) => Number(row.main_member_count) === 1)
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Команды</h3>
      <p className="m-0 text-sm text-muted-foreground">
        Создайте свою команду как капитан или подайте заявку в открытую. Команда
        действует только в этом турнире.
      </p>
      <TeamCreateForm
        tournamentId={tournamentId}
        onCreate={(name) => create.mutateAsync({ tournamentId, name })}
        pending={create.isPending}
      />
      <ul className="m-0 grid gap-2 p-0 list-none sm:grid-cols-2">
        {rows.map((row) => (
          <li
            key={String(row.id)}
            className="grid gap-2 rounded-lg bg-secondary/60 p-3"
          >
            <strong>{String(row.name ?? 'Команда')}</strong>
            <span className="text-xs text-muted-foreground">
              {String(row.status)}
            </span>
            <Button
              type="button"
              variant="secondary"
              disabled={apply.isPending}
              onClick={() =>
                void apply.mutateAsync({
                  tournamentId,
                  teamId: String(row.id),
                  position: 'player',
                })
              }
            >
              Подать заявку
            </Button>
          </li>
        ))}
      </ul>
      {rows.length === 0 && !teams.isPending ? (
        <p className="m-0 text-sm text-muted-foreground">Команд пока нет.</p>
      ) : null}
      {canOrganize && canStartDraft ? (
        <Button
          type="button"
          variant="secondary"
          disabled={startDraft.isPending}
          onClick={() =>
            void startDraft.mutateAsync({
              tournamentId,
              captainOrder: rows.map((row) => String(row.id)),
              turnSeconds: 60,
              autoPick: false,
            })
          }
        >
          {startDraft.isPending ? 'Запускаем…' : 'Запустить капитанский драфт'}
        </Button>
      ) : null}
      {rows.length === 0 && !teams.isPending ? (
        <BalancedTeamsPanel
          tournamentId={tournamentId}
          format={format}
          teamLimit={teamLimit}
        />
      ) : null}
      {teams.hasNextPage ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => void teams.fetchNextPage()}
        >
          Ещё команды
        </Button>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        disabled={freeze.isPending}
        onClick={() => void freeze.mutateAsync({ tournamentId })}
      >
        Зафиксировать MPI по профилям
      </Button>
    </section>
  )
}

function TeamCreateForm({
  tournamentId,
  onCreate,
  pending,
}: {
  tournamentId: string
  onCreate: (name: string) => Promise<unknown>
  pending: boolean
}) {
  const form = useForm({
    defaultValues: { name: '' },
    validators: {
      onChange: z.object({ name: z.string().trim().min(1).max(80) }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      await onCreate(value.name.trim())
      form.reset()
    },
  })
  const { dialog } = useUnsavedChangesGuard(form.state.isDirty)
  return (
    <>
      {dialog}
      <form
        className="flex flex-wrap gap-2"
        aria-label={`Создать команду ${tournamentId}`}
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.Field name="name">
          {(field) => (
            <Input
              aria-label="Название команды"
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(event) => field.handleChange(event.target.value)}
              maxLength={80}
            />
          )}
        </form.Field>
        <Button type="submit" disabled={pending}>
          {pending ? 'Создаём…' : 'Создать команду'}
        </Button>
      </form>
    </>
  )
}

type ArenaBalancePreview = {
  teams: Record<string, string[]>
  sums: Record<string, number>
  differencePercent: number
  unassigned: string[]
  warnings: string[]
  teamCount: number
  teamSize: number
}

function BalancedTeamsPanel({
  tournamentId,
  format,
  teamLimit,
}: {
  tournamentId: string
  format: '3x3' | '6x6'
  teamLimit: number
}) {
  const [teamCount, setTeamCount] = useState(2)
  const preview = useMutation({
    mutationFn: () =>
      callApi<ArenaBalancePreview>('pvp/balance-preview', {
        tournamentId,
        seed: 1,
        teamCount,
      }),
  })
  const commit = usePvpAction<
    {
      tournamentId: string
      seed: number
      assignments: Array<{
        profileId: string
        teamNo: number
        position: 'captain' | 'player'
      }>
    },
    unknown
  >('pvp/balance-commit', tournamentId)
  const assignments = preview.data
    ? Object.entries(preview.data.teams).flatMap(([team, players]) =>
        players.map((profileId, index) => ({
          profileId,
          teamNo: Number(team.replace('team-', '')),
          position: index === 0 ? ('captain' as const) : ('player' as const),
        })),
      )
    : []
  const complete = Boolean(
    preview.data &&
    preview.data.unassigned.length === 0 &&
    Object.values(preview.data.teams).every(
      (players) => players.length === preview.data!.teamSize,
    ),
  )
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Автоматическая балансировка</h3>
      <p className="m-0 text-sm text-muted-foreground">
        MPI фиксируется по профилям и помогает сравнить состав. Это не рейтинг
        мастерства.
      </p>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Select
          aria-label="Количество команд для баланса"
          value={String(teamCount)}
          onValueChange={(value) => {
            setTeamCount(Number(value))
            preview.reset()
          }}
          options={Array.from(
            { length: Math.max(0, teamLimit - 1) },
            (_, index) => ({
              value: String(index + 2),
              label: `${index + 2} команды`,
            }),
          )}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={preview.isPending}
          onClick={() => preview.mutate()}
        >
          {preview.isPending
            ? 'Считаем…'
            : `Предпросмотр ${format.replace('x', '×')}`}
        </Button>
      </div>
      {preview.data ? (
        <div className="grid gap-2">
          <p className="m-0 text-sm">
            Разница MPI команд: {preview.data.differencePercent.toFixed(1)}% ·
            нераспределено: {preview.data.unassigned.length}
          </p>
          {preview.data.warnings.map((warning) => (
            <p key={warning} className="m-0 text-sm text-muted-foreground">
              {warning}
            </p>
          ))}
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(preview.data.teams).map(([team, players]) => (
              <div
                key={team}
                className="rounded-lg bg-secondary/60 p-2 text-sm"
              >
                {team.replace('team-', 'Команда ')} · MPI{' '}
                {preview.data!.sums[team]?.toFixed(1) ?? '—'} · игроков{' '}
                {players.length}
              </div>
            ))}
          </div>
          <Button
            type="button"
            disabled={!complete || commit.isPending}
            onClick={() =>
              void commit.mutateAsync({ tournamentId, seed: 1, assignments })
            }
          >
            {commit.isPending
              ? 'Сохраняем составы…'
              : 'Создать сбалансированные команды'}
          </Button>
        </div>
      ) : null}
      {preview.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          Не удалось сбалансировать. Проверьте число участников, MPI и лимит
          турнира.
        </p>
      ) : null}
    </section>
  )
}

function SchedulePanel({ tournamentId }: { tournamentId: string }) {
  const [system, setSystem] = useState<
    'round_robin' | 'single_elimination' | 'groups_playoffs'
  >('round_robin')
  const [thirdPlace, setThirdPlace] = useState(false)
  const body = {
    tournamentId,
    system,
    thirdPlace,
    ...(system === 'groups_playoffs'
      ? { groupCount: 2, qualifiersPerGroup: 1 }
      : {}),
  }
  const preview = useMutation({
    mutationFn: () =>
      callApi<Record<string, unknown> & { matches?: unknown[] }>(
        'pvp/schedule-preview',
        body,
      ),
  })
  const generate = usePvpAction<typeof body, unknown>(
    'pvp/schedule-generate',
    tournamentId,
  )
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Система турнира</h3>
      <p className="m-0 text-sm text-muted-foreground">
        Посмотрите предварительное расписание, затем опубликуйте его.
      </p>
      <Select
        aria-label="Система турнира"
        value={system}
        onValueChange={(value) => {
          setSystem(value as typeof system)
          preview.reset()
        }}
        options={[
          { value: 'round_robin', label: 'Каждый с каждым' },
          { value: 'single_elimination', label: 'На выбывание' },
          { value: 'groups_playoffs', label: 'Группы и плей-офф' },
        ]}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          className="size-4 accent-primary"
          type="checkbox"
          checked={thirdPlace}
          onChange={(event) => {
            setThirdPlace(event.target.checked)
            preview.reset()
          }}
        />
        Провести матч за 3 место
      </label>
      <Button
        type="button"
        variant="secondary"
        disabled={preview.isPending}
        onClick={() => preview.mutate()}
      >
        {preview.isPending ? 'Считаем…' : 'Предпросмотр расписания'}
      </Button>
      {preview.data ? (
        <div className="rounded-lg bg-secondary/60 p-3 text-sm">
          <strong>Матчей: {preview.data.matches?.length ?? 0}</strong>
          <p className="m-0 text-muted-foreground">
            Проверьте этапы и количество игр до публикации.
          </p>
        </div>
      ) : null}
      {preview.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          Не удалось построить расписание. Проверьте составы команд.
        </p>
      ) : null}
      <Button
        type="button"
        disabled={!preview.data || generate.isPending}
        onClick={() => void generate.mutateAsync(body)}
      >
        {generate.isPending ? 'Публикуем…' : 'Опубликовать расписание'}
      </Button>
    </section>
  )
}

function DraftPanel({
  tournamentId,
  teams,
  draftStatus,
  currentTurn,
  turnEndsAt,
}: {
  tournamentId: string
  teams: Array<Record<string, unknown>>
  draftStatus: string
  currentTurn: number
  turnEndsAt: string | null
}) {
  const pool = usePvpDraftPool(tournamentId)
  const pick = usePvpAction<
    { tournamentId: string; profileId: string },
    unknown
  >('pvp/draft-pick', tournamentId)
  const pause = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/draft-pause',
    tournamentId,
  )
  const resume = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/draft-resume',
    tournamentId,
  )
  const { role, hasOfficerPermission } = useAccess()
  const canOrganize =
    role === 'admin' ||
    role === 'master' ||
    (role === 'officer' && hasOfficerPermission('pvp.manage'))
  const players = pool.data?.pages.flatMap((page) => page.items) ?? []
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Драфт игроков</h3>
      <p className="m-0 text-sm text-muted-foreground">
        Ход {currentTurn + 1} ·{' '}
        {draftStatus === 'paused'
          ? 'Пауза'
          : turnEndsAt
            ? `до ${formatDateTimeMsk(turnEndsAt)}`
            : 'ожидание хода'}
      </p>
      {canOrganize ? (
        <Button
          type="button"
          variant="secondary"
          disabled={pause.isPending || resume.isPending}
          onClick={() =>
            void (draftStatus === 'paused' ? resume : pause).mutateAsync({
              tournamentId,
            })
          }
        >
          {draftStatus === 'paused'
            ? 'Продолжить драфт'
            : 'Приостановить драфт'}
        </Button>
      ) : null}
      <p className="m-0 text-sm text-muted-foreground">
        Выберите свободного участника. Сервер проверит, чей сейчас ход.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {teams.map((team) => (
          <span
            key={String(team.id)}
            className="rounded-lg bg-secondary/60 p-2 text-sm"
          >
            {String(team.name ?? 'Команда')} · {String(team.status)}
          </span>
        ))}
      </div>
      <ul className="m-0 grid gap-2 p-0 list-none sm:grid-cols-2">
        {players.map((player) => (
          <li
            key={String(player.id)}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary/60 p-2"
          >
            <span>
              {String(player.character_name ?? 'Участник')} ·{' '}
              {String(player.character_class ?? '')}
            </span>
            <Button
              type="button"
              size="sm"
              disabled={pick.isPending}
              onClick={() =>
                void pick.mutateAsync({
                  tournamentId,
                  profileId: String(player.profile_id),
                })
              }
            >
              Выбрать
            </Button>
          </li>
        ))}
      </ul>
      {players.length === 0 && !pool.isPending ? (
        <p className="m-0 text-sm text-muted-foreground">
          Свободных игроков нет.
        </p>
      ) : null}
      {pool.hasNextPage ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => void pool.fetchNextPage()}
        >
          Ещё участники
        </Button>
      ) : null}
    </section>
  )
}

function usePvpDraftPool(tournamentId: string) {
  return useInfiniteQuery({
    queryKey: ['arena', 'draft-pool', tournamentId],
    queryFn: ({ pageParam }) =>
      callApi<{
        items: Array<Record<string, unknown>>
        nextCursor: string | null
      }>('pvp/draft-pool', { tournamentId, cursor: pageParam, limit: 50 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  })
}

function MatchPanel({
  tournamentId,
  rows,
  teams,
}: {
  tournamentId: string
  rows: Array<Record<string, unknown>>
  teams: Array<Record<string, unknown>>
}) {
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null)
  const teamName = new Map(
    teams.map((team) => [String(team.id), String(team.name ?? 'Команда')]),
  )
  const currentMatch =
    rows.find((match) => match.status === 'running') ??
    rows.find((match) => match.status === 'scheduled')
  const groupedMatches = new Map<string, Array<Record<string, unknown>>>()
  for (const match of rows) {
    const key = `${String(match.stage)}:${String(match.round_no)}`
    groupedMatches.set(key, [...(groupedMatches.get(key) ?? []), match])
  }
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Расписание и матчи</h3>
      {currentMatch ? (
        <div className="rounded-lg border border-primary/40 bg-secondary/60 p-3">
          <strong>
            {currentMatch.status === 'running'
              ? 'Текущий матч'
              : 'Ближайший матч'}
          </strong>
          <p className="m-0 text-sm">
            {teamName.get(String(currentMatch.team_a_id)) ?? 'Команда A'} —{' '}
            {teamName.get(String(currentMatch.team_b_id)) ?? 'Команда B'}
          </p>
          <span className="text-xs text-muted-foreground">
            Раунд {String(currentMatch.round_no)} ·{' '}
            {String(currentMatch.scheduled_at ?? 'Время не назначено')}
          </span>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {[...groupedMatches.entries()].map(([key, stageMatches]) => (
          <section
            key={key}
            className="grid content-start gap-2 rounded-lg border border-border p-3"
          >
            <h4 className="m-0 text-sm">{key.replace(':', ' · раунд ')}</h4>
            <ol className="m-0 grid list-none gap-2 p-0">
              {stageMatches.map((match) => (
                <li
                  key={String(match.id)}
                  className="grid gap-2 rounded-lg bg-secondary/60 p-3"
                >
                  <strong>
                    {teamName.get(String(match.team_a_id)) ?? 'Команда A'} —{' '}
                    {teamName.get(String(match.team_b_id)) ?? 'Команда B'}
                  </strong>
                  <span className="text-sm text-muted-foreground">
                    Матч {String(match.match_no)} · {String(match.status)} · BO
                    {String(match.best_of)}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setSelectedMatchId(String(match.id))}
                  >
                    Открыть матч
                  </Button>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          Расписание ещё не создано.
        </p>
      ) : null}
      {selectedMatchId ? (
        <MatchDetails
          matchId={selectedMatchId}
          tournamentId={tournamentId}
          onClose={() => setSelectedMatchId(null)}
        />
      ) : null}
    </section>
  )
}

type PvpMatchDetail = {
  match: {
    id: string
    status: string
    team_a_id: string | null
    team_b_id: string | null
    judge_id: string | null
    best_of: number
    winner_team_id: string | null
  }
  scores: Array<{
    id: string
    round_no: number
    result: string
    winner_team_id: string | null
    comment: string | null
  }>
  disputes: Array<{ id: string; state: string; reason: string }>
  lineups: Array<{ profile_id: string; team_id: string }>
}

function MatchDetails({
  matchId,
  tournamentId,
  onClose,
}: {
  matchId: string
  tournamentId: string
  onClose: () => void
}) {
  const query = useArenaMatch(matchId)
  const { role, hasOfficerPermission } = useAccess()
  const session = useSession()
  const ready = usePvpAction<{ matchId: string }, unknown>(
    'pvp/match-ready',
    tournamentId,
  )
  const start = usePvpAction<{ matchId: string }, unknown>(
    'pvp/match-start',
    tournamentId,
  )
  const approve = usePvpAction<{ matchId: string }, unknown>(
    'pvp/match-approve',
    tournamentId,
  )
  if (query.isPending) {
    return <LoadingState label="Загружаем состояние матча…" />
  }
  if (query.isError || !query.data) {
    return (
      <ErrorState
        message="Не удалось загрузить матч."
        onRetry={() => void query.refetch()}
      />
    )
  }
  const detail = query.data as unknown as PvpMatchDetail
  const match = detail.match
  const isJudge = match.judge_id === session.session?.user.id
  const isOrganizer =
    role === 'admin' ||
    role === 'master' ||
    (role === 'officer' && hasOfficerPermission('pvp.manage'))
  return (
    <div
      className="grid gap-3 rounded-xl border border-border p-3"
      aria-label="Карточка матча"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="m-0 text-base">Матч · {match.status}</h4>
        <Button type="button" variant="ghost" onClick={onClose}>
          Закрыть
        </Button>
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        Формат BO{match.best_of} · судья{' '}
        {match.judge_id ? 'назначен' : 'не назначен'}
      </p>
      <ol className="m-0 grid list-none gap-2 p-0">
        {detail.scores.map((score) => (
          <li key={score.id} className="rounded-lg bg-secondary/60 p-2 text-sm">
            Раунд {score.round_no}:{' '}
            {score.result === 'win'
              ? `победа команды ${score.winner_team_id === match.team_a_id ? 'A' : 'B'}`
              : score.result}
            {score.comment ? ` · ${score.comment}` : ''}
          </li>
        ))}
      </ol>
      {isOrganizer && match.status === 'scheduled' ? (
        <JudgeAssignmentForm
          matchId={matchId}
          tournamentId={tournamentId}
          currentJudgeId={match.judge_id}
        />
      ) : null}
      {match.status === 'scheduled' || match.status === 'ready' ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={ready.isPending}
            onClick={() => void ready.mutateAsync({ matchId })}
          >
            Капитан: команда готова
          </Button>
          {isJudge ? (
            <Button
              type="button"
              disabled={start.isPending}
              onClick={() => void start.mutateAsync({ matchId })}
            >
              Судья: начать матч
            </Button>
          ) : null}
        </div>
      ) : null}
      {match.status === 'running' && isJudge ? (
        <RecordRoundForm detail={detail} tournamentId={tournamentId} />
      ) : null}
      {match.status === 'pending_approval' ? (
        <div className="grid gap-2">
          <p className="m-0 text-sm">
            Результат ожидает подтверждения судьи. Капитан может открыть спор до
            утверждения.
          </p>
          {isJudge ? (
            <Button
              type="button"
              disabled={approve.isPending}
              onClick={() => void approve.mutateAsync({ matchId })}
            >
              Судья: утвердить результат
            </Button>
          ) : null}
          {detail.lineups.some(
            (lineup) => lineup.profile_id === session.session?.user.id,
          ) ? (
            <DisputeForm matchId={matchId} tournamentId={tournamentId} />
          ) : null}
        </div>
      ) : null}
      {match.status === 'disputed' && isOrganizer
        ? detail.disputes
            .filter((dispute) => dispute.state === 'open')
            .map((dispute) => (
              <ResolveDisputeForm
                key={dispute.id}
                disputeId={dispute.id}
                tournamentId={tournamentId}
              />
            ))
        : null}
      {match.status === 'approved' && isOrganizer ? (
        <CorrectResultForm match={match} tournamentId={tournamentId} />
      ) : null}
      {detail.disputes.map((dispute) => (
        <p key={dispute.id} className="m-0 text-sm text-muted-foreground">
          Спор: {dispute.state} · {dispute.reason}
        </p>
      ))}
      {match.status === 'approved' ? (
        <strong>Результат утверждён судьями.</strong>
      ) : null}
    </div>
  )
}

function JudgeAssignmentForm({
  matchId,
  tournamentId,
  currentJudgeId,
}: {
  matchId: string
  tournamentId: string
  currentJudgeId: string | null
}) {
  const roster = useArenaRoster()
  const assign = usePvpAction<
    { matchId: string; judgeId: string; bestOf: 1 | 3 | 5 },
    unknown
  >('pvp/match-assign-judge', tournamentId)
  const candidates = roster.data?.pages.flatMap((page) => page.items) ?? []
  const form = useForm({
    defaultValues: { judgeId: currentJudgeId ?? '', bestOf: 1 as 1 | 3 | 5 },
    validators: {
      onChange: z.object({
        judgeId: z.string().uuid(),
        bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]),
      }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) =>
      assign.mutateAsync({
        matchId,
        judgeId: value.judgeId,
        bestOf: value.bestOf,
      }),
  })
  return (
    <form
      className="grid gap-2 rounded-lg border border-border p-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <h5 className="m-0 text-sm">Организатор: назначить судью и формат</h5>
      {roster.isError ? (
        <span role="alert" className="text-sm text-destructive">
          Не удалось загрузить список клана.
        </span>
      ) : null}
      <form.Field name="judgeId">
        {(field) => (
          <Select
            aria-label="Судья матча"
            value={field.state.value}
            onValueChange={(value) => field.handleChange(value)}
            options={candidates.map((candidate) => ({
              value: candidate.id,
              label: `${candidate.gameNickname} · ${candidate.role}`,
            }))}
            placeholder="Выберите судью"
          />
        )}
      </form.Field>
      <form.Field name="bestOf">
        {(field) => (
          <Select
            aria-label="Формат раунда"
            value={String(field.state.value)}
            onValueChange={(value) =>
              field.handleChange(Number(value) as 1 | 3 | 5)
            }
            options={[
              { value: '1', label: 'BO1' },
              { value: '3', label: 'BO3' },
              { value: '5', label: 'BO5' },
            ]}
          />
        )}
      </form.Field>
      {roster.hasNextPage ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => void roster.fetchNextPage()}
        >
          Ещё участники клана
        </Button>
      ) : null}
      <Button type="submit" variant="secondary" disabled={assign.isPending}>
        {assign.isPending ? 'Сохраняем…' : 'Назначить судью'}
      </Button>
    </form>
  )
}

function ResolveDisputeForm({
  disputeId,
  tournamentId,
}: {
  disputeId: string
  tournamentId: string
}) {
  const resolve = usePvpAction<
    { disputeId: string; decision: 'reject' | 'replay'; resolution: string },
    unknown
  >('pvp/match-dispute-resolve', tournamentId)
  const form = useForm({
    defaultValues: {
      decision: 'reject' as 'reject' | 'replay',
      resolution: '',
    },
    validators: {
      onChange: z.object({
        decision: z.enum(['reject', 'replay']),
        resolution: z.string().trim().min(5).max(2000),
      }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) =>
      resolve.mutateAsync({
        disputeId,
        decision: value.decision,
        resolution: value.resolution.trim(),
      }),
  })
  return (
    <form
      className="grid gap-2 rounded-lg border border-border p-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <h5 className="m-0 text-sm">Организатор: рассмотреть спор</h5>
      <form.Field name="decision">
        {(field) => (
          <Select
            aria-label="Решение по спору"
            value={field.state.value}
            options={[
              { value: 'reject', label: 'Отклонить и вернуть судье' },
              { value: 'replay', label: 'Назначить переигровку' },
            ]}
            onValueChange={(value) =>
              field.handleChange(value as typeof field.state.value)
            }
          />
        )}
      </form.Field>
      <form.Field name="resolution">
        {(field) => (
          <Input
            aria-label="Решение по спору"
            value={field.state.value}
            onChange={(event) => field.handleChange(event.target.value)}
            maxLength={2000}
            placeholder="Причина решения (не менее 5 символов)"
          />
        )}
      </form.Field>
      <Button type="submit" variant="secondary" disabled={resolve.isPending}>
        Сохранить решение
      </Button>
    </form>
  )
}

function CorrectResultForm({
  match,
  tournamentId,
}: {
  match: PvpMatchDetail['match']
  tournamentId: string
}) {
  const correct = usePvpAction<
    { matchId: string; winnerTeamId: string; reason: string },
    unknown
  >('pvp/match-result-correct', tournamentId)
  const form = useForm({
    defaultValues: { winnerTeamId: match.team_a_id ?? '', reason: '' },
    validators: {
      onChange: z.object({
        winnerTeamId: z.string().uuid(),
        reason: z.string().trim().min(5).max(1000),
      }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) =>
      correct.mutateAsync({
        matchId: match.id,
        winnerTeamId: value.winnerTeamId,
        reason: value.reason.trim(),
      }),
  })
  return (
    <form
      className="grid gap-2 rounded-lg border border-border p-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <h5 className="m-0 text-sm">
        Организатор: исправить официальный результат
      </h5>
      <form.Field name="winnerTeamId">
        {(field) => (
          <Select
            aria-label="Новый победитель"
            value={field.state.value}
            options={[
              { value: match.team_a_id ?? '', label: 'Команда A' },
              { value: match.team_b_id ?? '', label: 'Команда B' },
            ]}
            onValueChange={(value) => field.handleChange(value)}
          />
        )}
      </form.Field>
      <form.Field name="reason">
        {(field) => (
          <Input
            aria-label="Причина исправления результата"
            value={field.state.value}
            onChange={(event) => field.handleChange(event.target.value)}
            maxLength={1000}
            placeholder="Причина исправления"
          />
        )}
      </form.Field>
      <Button type="submit" variant="secondary" disabled={correct.isPending}>
        Сохранить исправление
      </Button>
    </form>
  )
}

function RecordRoundForm({
  detail,
  tournamentId,
}: {
  detail: PvpMatchDetail
  tournamentId: string
}) {
  const match = detail.match
  const record = usePvpAction<
    {
      matchId: string
      roundNo: number
      result: 'win' | 'draw' | 'replay' | 'warning' | 'technical'
      winnerTeamId: string | null
      comment: string | null
    },
    unknown
  >('pvp/match-round', tournamentId)
  const form = useForm({
    defaultValues: {
      result: 'win' as 'win' | 'draw' | 'replay' | 'warning' | 'technical',
      winnerTeamId: match.team_a_id ?? '',
      comment: '',
    },
    validators: {
      onChange: z.object({
        result: z.enum(['win', 'draw', 'replay', 'warning', 'technical']),
        winnerTeamId: z.string(),
        comment: z.string().max(1000),
      }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) =>
      record.mutateAsync({
        matchId: match.id,
        roundNo: detail.scores.length + 1,
        result: value.result,
        winnerTeamId: ['win', 'technical'].includes(value.result)
          ? value.winnerTeamId || null
          : null,
        comment: value.comment.trim() || null,
      }),
  })
  return (
    <form
      className="grid gap-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <h5 className="m-0 text-sm">
        Судья: записать раунд {detail.scores.length + 1}
      </h5>
      <form.Field name="result">
        {(field) => (
          <Select
            aria-label="Результат раунда"
            value={field.state.value}
            options={[
              { value: 'win', label: 'Победа' },
              { value: 'draw', label: 'Ничья' },
              { value: 'replay', label: 'Переигровка' },
              { value: 'warning', label: 'Предупреждение' },
              { value: 'technical', label: 'Технический результат' },
            ]}
            onValueChange={(value) =>
              field.handleChange(value as typeof field.state.value)
            }
          />
        )}
      </form.Field>
      <form.Field name="winnerTeamId">
        {(field) => (
          <Select
            aria-label="Победившая команда"
            value={field.state.value}
            options={[
              { value: match.team_a_id ?? '', label: 'Команда A' },
              { value: match.team_b_id ?? '', label: 'Команда B' },
            ]}
            onValueChange={(value) => field.handleChange(value)}
          />
        )}
      </form.Field>
      <form.Field name="comment">
        {(field) => (
          <Input
            aria-label="Комментарий к раунду"
            maxLength={1000}
            value={field.state.value}
            onChange={(event) => field.handleChange(event.target.value)}
            placeholder="Комментарий (если нужен)"
          />
        )}
      </form.Field>
      <Button type="submit" disabled={record.isPending}>
        {record.isPending ? 'Сохраняем…' : 'Записать раунд'}
      </Button>
    </form>
  )
}

function DisputeForm({
  matchId,
  tournamentId,
}: {
  matchId: string
  tournamentId: string
}) {
  const dispute = usePvpAction<{ matchId: string; reason: string }, unknown>(
    'pvp/match-dispute-open',
    tournamentId,
  )
  const form = useForm({
    defaultValues: { reason: '' },
    validators: {
      onChange: z.object({ reason: z.string().trim().min(5).max(2000) }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) =>
      dispute.mutateAsync({ matchId, reason: value.reason.trim() }),
  })
  return (
    <form
      className="grid gap-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="reason">
        {(field) => (
          <Input
            aria-label="Причина спора"
            value={field.state.value}
            onChange={(event) => field.handleChange(event.target.value)}
            placeholder="Причина спора"
            maxLength={2000}
          />
        )}
      </form.Field>
      <Button type="submit" variant="secondary" disabled={dispute.isPending}>
        {dispute.isPending ? 'Отправляем…' : 'Открыть спор'}
      </Button>
    </form>
  )
}

export function ArenaPage({ format }: { format: '3x3' | '6x6' }) {
  return (
    <ArenaAdminAccess sectionId={format === '3x3' ? 'arena-3x3' : 'arena-6x6'}>
      <ArenaPageContent format={format} />
    </ArenaAdminAccess>
  )
}

function ArenaPageContent({ format }: { format: '3x3' | '6x6' }) {
  const { role, hasOfficerPermission } = useAccess()
  const query = useArenaTournaments(format)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  const canOrganize =
    hasRole(role, MANAGER_ROLES) &&
    (role !== 'officer' || hasOfficerPermission('pvp.manage'))
  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <img
              src={arenaEmblem}
              alt=""
              className="size-12 shrink-0 object-contain sm:size-16"
            />
            <span>Murr Arena · {format.replace('x', '×')}</span>
          </span>
        }
        description="Твоя команда. Твоя тактика. Твоя победа. Внутренние PvP-турниры для участников клана."
      />
      {canOrganize ? <OrganizerActions format={format} /> : null}
      {selectedId ? (
        <TournamentDetails
          id={selectedId}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
      {query.isPending ? <LoadingState label="Загружаем турниры…" /> : null}
      {query.isError ? (
        <ErrorState
          message={errorMessage((query.error as AppError).code)}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.isSuccess && items.length === 0 ? (
        <EmptyState
          title="Турниров пока нет"
          description="Когда организатор откроет регистрацию, турнир появится здесь."
        />
      ) : null}
      <div className="grid gap-3">
        {items.map((item) => (
          <TournamentCard
            key={item.id}
            tournament={item}
            onOpen={setSelectedId}
          />
        ))}
      </div>
      {query.hasNextPage ? (
        <Button
          type="button"
          variant="secondary"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? 'Загружаем…' : 'Показать ещё'}
        </Button>
      ) : null}
    </div>
  )
}

function RewardConfigPanel({
  tournamentId,
  savedRewards,
}: {
  tournamentId: string
  savedRewards: unknown
}) {
  const save = usePvpAction<
    {
      tournamentId: string
      rewards: Array<{
        place: number
        description: string
        kind: 'currency' | 'item' | 'resource' | 'other'
        quantity: number
        distribution: 'team' | 'per_player'
      }>
    },
    unknown
  >('pvp/rewards-configure', tournamentId)
  const defaults: {
    firstDescription: string
    secondDescription: string
    thirdDescription: string
    firstKind: 'currency' | 'item' | 'resource' | 'other'
    secondKind: 'currency' | 'item' | 'resource' | 'other'
    thirdKind: 'currency' | 'item' | 'resource' | 'other'
    firstQuantity: number
    secondQuantity: number
    thirdQuantity: number
    firstDistribution: 'team' | 'per_player'
    secondDistribution: 'team' | 'per_player'
    thirdDistribution: 'team' | 'per_player'
  } = {
    firstDescription: '',
    secondDescription: '',
    thirdDescription: '',
    firstKind: 'other' as const,
    secondKind: 'other' as const,
    thirdKind: 'other' as const,
    firstQuantity: 1,
    secondQuantity: 1,
    thirdQuantity: 1,
    firstDistribution: 'team' as const,
    secondDistribution: 'team' as const,
    thirdDistribution: 'team' as const,
  }
  if (Array.isArray(savedRewards)) {
    for (const reward of savedRewards) {
      if (typeof reward !== 'object' || reward === null) {
        continue
      }
      const saved = reward as Record<string, unknown>
      if (![1, 2, 3].includes(Number(saved.place))) {
        continue
      }
      const place = Number(saved.place)
      const prefix = place === 1 ? 'first' : place === 2 ? 'second' : 'third'
      if (typeof saved.description === 'string') {
        defaults[`${prefix}Description` as keyof typeof defaults] =
          saved.description as never
      }
      if (
        ['currency', 'item', 'resource', 'other'].includes(String(saved.kind))
      ) {
        defaults[`${prefix}Kind` as keyof typeof defaults] = saved.kind as never
      }
      if (
        typeof saved.quantity === 'number' &&
        Number.isFinite(saved.quantity)
      ) {
        defaults[`${prefix}Quantity` as keyof typeof defaults] =
          saved.quantity as never
      }
      if (['team', 'per_player'].includes(String(saved.distribution))) {
        defaults[`${prefix}Distribution` as keyof typeof defaults] =
          saved.distribution as never
      }
    }
  }
  const form = useForm({
    defaultValues: defaults,
    validators: {
      onChange: z
        .object({
          firstDescription: z.string().max(500),
          secondDescription: z.string().max(500),
          thirdDescription: z.string().max(500),
          firstKind: z.enum(['currency', 'item', 'resource', 'other']),
          secondKind: z.enum(['currency', 'item', 'resource', 'other']),
          thirdKind: z.enum(['currency', 'item', 'resource', 'other']),
          firstQuantity: z.number().positive(),
          secondQuantity: z.number().positive(),
          thirdQuantity: z.number().positive(),
          firstDistribution: z.enum(['team', 'per_player']),
          secondDistribution: z.enum(['team', 'per_player']),
          thirdDistribution: z.enum(['team', 'per_player']),
        })
        .refine(
          (value) =>
            [
              value.firstDescription,
              value.secondDescription,
              value.thirdDescription,
            ].some((item) => item.trim()),
          { message: 'Укажите хотя бы одну награду' },
        ),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      const rewards = [
        {
          place: 1,
          description: value.firstDescription,
          kind: value.firstKind,
          quantity: value.firstQuantity,
          distribution: value.firstDistribution,
        },
        {
          place: 2,
          description: value.secondDescription,
          kind: value.secondKind,
          quantity: value.secondQuantity,
          distribution: value.secondDistribution,
        },
        {
          place: 3,
          description: value.thirdDescription,
          kind: value.thirdKind,
          quantity: value.thirdQuantity,
          distribution: value.thirdDistribution,
        },
      ]
        .filter((prize) => prize.description.trim())
        .map((prize) => ({ ...prize, description: prize.description.trim() }))
      await save.mutateAsync({ tournamentId, rewards })
    },
  })
  return (
    <section
      className="relative grid gap-5 overflow-hidden rounded-2xl border border-border-strong bg-surface-inset p-4 sm:p-6"
      aria-label="План наград турнира"
    >
      <header className="relative flex items-start gap-3 overflow-hidden rounded-xl border-b border-border/70 pb-4">
        <Gift
          className="mt-1 shrink-0 text-primary"
          size={28}
          aria-hidden="true"
        />
        <div className="grid gap-1">
          <h3 className="m-0 text-2xl">План наград</h3>
          <p className="m-0 text-sm text-muted-foreground">
            Задайте награды для призовых мест. Выдача и передача отмечаются
            вручную.
          </p>
        </div>
        <div
          className="pointer-events-none absolute inset-y-0 right-0 -z-0 w-1/2 bg-linear-to-l from-primary/10 to-transparent"
          aria-hidden="true"
        />
      </header>
      <form
        className="grid gap-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <div className="grid gap-4 xl:grid-cols-3">
          {[1, 2, 3].map((place) => {
            const descriptionName = (
              [
                'firstDescription',
                'secondDescription',
                'thirdDescription',
              ] as const
            )[place - 1]!
            const kindName = (
              ['firstKind', 'secondKind', 'thirdKind'] as const
            )[place - 1]!
            const quantityName = (
              ['firstQuantity', 'secondQuantity', 'thirdQuantity'] as const
            )[place - 1]!
            const distributionName = (
              [
                'firstDistribution',
                'secondDistribution',
                'thirdDistribution',
              ] as const
            )[place - 1]!
            const accents = [
              'border-primary/70 shadow-lg shadow-primary/10',
              'border-muted-foreground/50',
              'border-border-accent/70',
            ]
            const trophyTints = [
              '',
              'grayscale brightness-125',
              'sepia saturate-150 brightness-90',
            ]
            const placeLabelAccents = [
              'border-primary/50 bg-background/90 text-primary',
              'border-muted-foreground/50 bg-background/90 text-muted-foreground',
              'border-border-accent/70 bg-background/90 text-border-accent',
            ]
            return (
              <fieldset
                key={place}
                aria-label={`${place} место`}
                className={`grid min-w-0 content-start gap-3 rounded-2xl border bg-background/70 p-3 sm:p-4 ${accents[place - 1]}`}
              >
                <legend className="sr-only">{place} место</legend>
                <div className="relative grid aspect-[1.65/1] place-items-center overflow-hidden rounded-xl border border-border/70 bg-primary/5">
                  <img
                    src={arenaTrophy}
                    alt={`Кубок за ${place} место`}
                    className={`absolute inset-0 size-full object-contain opacity-90 ${trophyTints[place - 1]}`}
                  />
                  <span
                    className={`absolute bottom-2 rounded-full border px-5 py-1.5 text-sm font-bold shadow-lg backdrop-blur-sm ${placeLabelAccents[place - 1]}`}
                  >
                    {place} место
                  </span>
                </div>
                <div className="grid gap-2">
                  <div className="grid min-w-0 items-center gap-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-2">
                    <span className="flex items-center gap-2 text-sm">
                      <Coins
                        size={18}
                        className="shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      Тип награды
                    </span>
                    <form.Field name={kindName}>
                      {(field) => (
                        <Select
                          aria-label={`Тип награды ${place} место`}
                          value={field.state.value}
                          options={[
                            { value: 'currency', label: 'Юани' },
                            { value: 'item', label: 'Предмет' },
                            { value: 'resource', label: 'Ресурс' },
                            { value: 'other', label: 'Другое' },
                          ]}
                          onValueChange={(value) =>
                            field.handleChange(
                              value as typeof field.state.value,
                            )
                          }
                        />
                      )}
                    </form.Field>
                  </div>
                  <div className="grid min-w-0 items-center gap-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-2">
                    <label
                      htmlFor={`arena-reward-quantity-${place}`}
                      className="flex items-center gap-2 text-sm"
                    >
                      <Coins
                        size={18}
                        className="shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      Сумма / количество
                    </label>
                    <form.Field name={quantityName}>
                      {(field) => (
                        <RewardAmountInput
                          id={`arena-reward-quantity-${place}`}
                          label={`Сумма или количество ${place} место`}
                          value={field.state.value}
                          onValueChange={field.handleChange}
                        />
                      )}
                    </form.Field>
                  </div>
                  <div className="grid min-w-0 items-center gap-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-2">
                    <span className="flex items-center gap-2 text-sm">
                      <Users
                        size={18}
                        className="shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      Кому выдаётся
                    </span>
                    <form.Field name={distributionName}>
                      {(field) => (
                        <Select
                          aria-label={`Кому выдаётся ${place} место`}
                          value={field.state.value}
                          options={[
                            { value: 'team', label: 'Команде' },
                            { value: 'per_player', label: 'Каждому игроку' },
                          ]}
                          onValueChange={(value) =>
                            field.handleChange(
                              value as typeof field.state.value,
                            )
                          }
                        />
                      )}
                    </form.Field>
                  </div>
                  <div className="grid min-w-0 items-center gap-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-2">
                    <label
                      htmlFor={`arena-reward-description-${place}`}
                      className="flex items-center gap-2 text-sm"
                    >
                      <FilePenLine
                        size={18}
                        className="shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      Описание награды
                    </label>
                    <form.Field name={descriptionName}>
                      {(field) => (
                        <Input
                          id={`arena-reward-description-${place}`}
                          aria-label={`Описание награды ${place} место`}
                          maxLength={500}
                          placeholder="Например, главный приз турнира"
                          value={field.state.value}
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
                        />
                      )}
                    </form.Field>
                  </div>
                </div>
              </fieldset>
            )
          })}
        </div>
        <form.Subscribe selector={(state) => state.values}>
          {(values) => {
            const prizeFund = [
              { kind: values.firstKind, quantity: values.firstQuantity },
              { kind: values.secondKind, quantity: values.secondQuantity },
              { kind: values.thirdKind, quantity: values.thirdQuantity },
            ]
              .filter((reward) => reward.kind === 'currency')
              .reduce((total, reward) => total + reward.quantity, 0)
            const formattedPrizeFund = new Intl.NumberFormat('ru-RU', {
              notation: 'compact',
              compactDisplay: 'short',
              maximumFractionDigits: 2,
            }).format(prizeFund)
            return (
              <div className="grid items-center gap-4 border-t border-border/70 pt-4 sm:grid-cols-[minmax(0,1fr)_minmax(16rem,0.8fr)]">
                <div className="flex flex-wrap items-center gap-3 text-lg">
                  <Coins
                    className="shrink-0 text-primary"
                    size={28}
                    aria-hidden="true"
                  />
                  <span>Общий призовой фонд</span>
                  <strong className="text-xl text-primary" aria-live="polite">
                    {formattedPrizeFund} юаней
                  </strong>
                </div>
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? 'Сохраняем…' : 'Сохранить план наград'}
                </Button>
              </div>
            )
          }}
        </form.Subscribe>
      </form>
    </section>
  )
}

function RewardPanel({ tournamentId }: { tournamentId: string }) {
  const query = useArenaRewards(tournamentId)
  const issue = usePvpAction<{ rewardId: string }, unknown>(
    'pvp/reward-issue',
    tournamentId,
  )
  const confirm = usePvpAction<{ rewardId: string }, unknown>(
    'pvp/reward-received',
    tournamentId,
  )
  const session = useSession()
  const { role, hasOfficerPermission } = useAccess()
  const canOrganize =
    role === 'admin' ||
    role === 'master' ||
    (role === 'officer' && hasOfficerPermission('pvp.manage'))
  const rows = query.data?.pages.flatMap((page) => page.items) ?? []
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Награды</h3>
      {query.isPending ? (
        <span className="text-sm text-muted-foreground">Загрузка…</span>
      ) : null}
      {query.isError ? (
        <span role="alert" className="text-sm text-destructive">
          Не удалось загрузить список наград.
        </span>
      ) : null}
      {!query.isPending && !query.isError && rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          Награды пока не настроены.
        </p>
      ) : null}
      <ul className="m-0 grid list-none gap-2 p-0">
        {rows.map((reward) => {
          const own = reward.profile_id === session.session?.user.id
          return (
            <li
              key={String(reward.id)}
              className="grid gap-2 rounded-lg bg-secondary/60 p-3 sm:grid-cols-[1fr_auto] sm:items-center"
            >
              <div className="grid gap-1">
                <strong>
                  {String(reward.place)} место · {String(reward.description)}
                </strong>
                <span className="text-xs text-muted-foreground">
                  {String(reward.reward_kind)} · {String(reward.quantity)} ·{' '}
                  {reward.awarded_at ? 'Выдача отмечена' : 'Ожидает выдачи'}
                  {reward.received_at ? ' · Получение подтверждено' : ''}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {canOrganize && !reward.awarded_at ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={issue.isPending}
                    onClick={() =>
                      void issue.mutateAsync({ rewardId: String(reward.id) })
                    }
                  >
                    Отметить выдачу
                  </Button>
                ) : null}
                {own && reward.awarded_at && !reward.received_at ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={confirm.isPending}
                    onClick={() =>
                      void confirm.mutateAsync({ rewardId: String(reward.id) })
                    }
                  >
                    Подтвердить получение
                  </Button>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      {query.hasNextPage ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => void query.fetchNextPage()}
        >
          Ещё награды
        </Button>
      ) : null}
    </section>
  )
}

function OrganizerActions({ format }: { format: '3x3' | '6x6' }) {
  const [open, setOpen] = useState(false)
  return (
    <Panel className="grid gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-base">Организатору</h2>
          <p className="m-0 text-sm text-muted-foreground">
            Создайте внутренний PvP-турнир. Ивент клана не создаётся.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}Создать
          турнир
        </Button>
      </div>
      {open ? (
        <TournamentCreateForm
          format={format}
          onCreated={() => setOpen(false)}
        />
      ) : null}
    </Panel>
  )
}
