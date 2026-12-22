import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useForm, useStore } from '@tanstack/react-form'
import { z } from 'zod'
import { ChevronDown, ChevronUp, FilePenLine, Users } from 'lucide-react'
import { hasRole, MANAGER_ROLES, useAccess } from '@/app/access'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select } from '@/components/ui/select'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { EmptyState } from '@/components/states/empty-state'
import { ErrorState } from '@/components/states/error-state'
import { LoadingState } from '@/components/states/loading-state'
import { Panel } from '@/components/ui/surfaces'
import { ClassIcon } from '@/features/catalog/class-icon'
import { useClasses } from '@/features/catalog/use-classes'
import { formatDate, formatDateTimeMsk } from '@/lib/format-date'
import { errorMessage, type AppError } from '@/lib/errors'
import { callApi } from '@/lib/supabase/api'
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'
import { useSession } from '@/features/auth/session'
import { ArenaSectionLayout } from './arena-section-layout'
import arenaTrophy from '@/assets/arena/trophy.png'
import {
  useArenaEntries,
  useArenaMatches,
  useArenaResponsibleManagers,
  useArenaRewards,
  useArenaTeams,
  useArenaTournament,
  useArenaTournaments,
  usePvpAction,
  type PvpTournamentEntry,
  type PvpTournamentListItem,
} from './api'
import { TournamentCreateForm } from './tournament-create-form'
import { TournamentBroadcast } from './tournament-broadcast'
import { ConfirmActionDialog } from '@/components/confirm-action-dialog'
import {
  ScrollableVirtualList,
  VirtualList,
  pagingOf,
} from '@/components/virtual-list'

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

const matchStatusLabels: Record<string, string> = {
  scheduled: 'Ожидание',
  ready: 'Готов к началу',
  running: 'Идёт матч',
  pending_approval: 'Ожидает подтверждения',
  disputed: 'Открыт спор',
  approved: 'Завершён',
  cancelled: 'Отменён',
}

function TournamentCard({
  tournament,
  onOpen,
  onEdit,
  canManage,
  managers,
}: {
  tournament: PvpTournamentListItem
  onOpen: (id: string) => void
  onEdit: (id: string) => void
  canManage: boolean
  managers: Array<{ id: string; nickname: string }>
}) {
  const [participantsOpen, setParticipantsOpen] = useState(false)
  const entries = useArenaEntries(tournament.id, participantsOpen)
  const publish = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/tournament-publish',
    tournament.id,
  )
  const closeRegistration = usePvpAction<
    { tournamentId: string; state: string },
    unknown
  >('pvp/tournament-transition', tournament.id)
  const register = usePvpAction<
    { tournamentId: string; consent: true },
    unknown
  >('pvp/register', tournament.id)
  const cancelRegistration = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/cancel-registration',
    tournament.id,
  )
  const settings =
    typeof tournament.settings === 'object' &&
    tournament.settings !== null &&
    !Array.isArray(tournament.settings)
      ? (tournament.settings as Record<string, unknown>)
      : {}
  const rewards = Array.isArray(settings.rewards)
    ? (settings.rewards as Array<Record<string, unknown>>)
    : []
  const prizeFund = rewards.reduce((sum, reward) => {
    const quantity = Number(reward.quantity)
    return reward.kind === 'currency' && Number.isFinite(quantity)
      ? sum + quantity
      : sum
  }, 0)
  const prizeFundLabel = new Intl.NumberFormat('ru-RU').format(prizeFund)
  const responsibleId =
    typeof settings.responsibleProfileId === 'string'
      ? settings.responsibleProfileId
      : tournament.created_by
  const responsible = managers.find((manager) => manager.id === responsibleId)
  const formation =
    settings.teamFormation === 'manual' ? 'Вручную офицером' : 'Рандом по MPI'
  const entriesRows = entries.data?.pages.flatMap((page) => page.items) ?? []
  const stateLabel =
    tournament.state === 'registration'
      ? 'Регистрация открыта'
      : (stateLabels[tournament.state] ?? tournament.state)

  return (
    <Panel className="grid gap-4 p-4">
      <div className="grid gap-4 lg:grid-cols-[4.5rem_minmax(0,1fr)_auto] lg:items-center">
        <img
          src={arenaTrophy}
          alt=""
          className="size-16 object-contain"
          aria-hidden="true"
        />
        <div className="grid min-w-0 gap-1">
          <div className="text-xs text-muted-foreground">
            {stateLabel} · {tournament.format.replace('x', '×')}
          </div>
          <h3 className="m-0 w-fit text-2xl text-foreground">
            <button
              type="button"
              className="border-0 bg-transparent p-0 text-left text-inherit font-bold hover:text-primary"
              aria-label={`Открыть турнир: ${tournament.title}`}
              onClick={() => onOpen(tournament.id)}
            >
              {tournament.title}
            </button>
          </h3>
          <p className="m-0 text-sm">
            {formatDateTimeMsk(tournament.starts_at)} · {tournament.team_limit}{' '}
            команд · {tournament.participant_limit} участников
          </p>
          <p className="m-0 text-sm">Призовой фонд: {prizeFundLabel} юаней</p>
          <p className="m-0 text-sm">
            {formation} · {responsible?.nickname ?? 'Ответственный не указан'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <Button
            type="button"
            variant="secondary"
            disabled={
              register.isPending ||
              cancelRegistration.isPending ||
              (tournament.current_user_registered
                ? !tournament.current_user_can_cancel_registration
                : !tournament.registration_available)
            }
            onClick={() =>
              void (tournament.current_user_registered
                ? cancelRegistration.mutateAsync({
                    tournamentId: tournament.id,
                  })
                : register.mutateAsync({
                    tournamentId: tournament.id,
                    consent: true,
                  }))
            }
          >
            {tournament.current_user_registered
              ? 'Отменить регистрацию'
              : 'Регистрация'}
          </Button>
          {canManage && tournament.registration_open ? (
            <TournamentBroadcast tournamentId={tournament.id} />
          ) : null}
          {canManage &&
          (tournament.state === 'draft' ||
            (tournament.state === 'registration' &&
              tournament.registration_open)) ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => onEdit(tournament.id)}
            >
              <FilePenLine size={16} aria-hidden="true" /> Редактировать
            </Button>
          ) : null}
          {canManage && tournament.state === 'draft' ? (
            <Button
              type="button"
              disabled={publish.isPending}
              onClick={() =>
                void publish.mutateAsync({ tournamentId: tournament.id })
              }
            >
              Открыть регистрацию
            </Button>
          ) : null}
          {canManage && tournament.state === 'registration' ? (
            <Button
              type="button"
              variant="secondary"
              disabled={closeRegistration.isPending}
              onClick={() =>
                void closeRegistration.mutateAsync({
                  tournamentId: tournament.id,
                  state: 'team_formation',
                })
              }
            >
              Закрыть регистрацию
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            aria-expanded={participantsOpen}
            onClick={() => setParticipantsOpen((open) => !open)}
          >
            <Users size={16} aria-hidden="true" />
            Участники · {tournament.registration_count}
            {participantsOpen ? (
              <ChevronUp size={16} />
            ) : (
              <ChevronDown size={16} />
            )}
          </Button>
        </div>
      </div>
      {participantsOpen ? (
        <section
          className="grid gap-2 border-t border-border/70 pt-4"
          aria-label="Заявки участников"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="m-0 text-base">Заявки участников</h3>
            <strong>
              {tournament.registration_count} / {tournament.participant_limit}
            </strong>
          </div>
          {entries.isPending ? (
            <LoadingState label="Загружаем заявки…" />
          ) : null}
          {entries.isError ? (
            <ErrorState
              message={errorMessage((entries.error as AppError).code)}
              onRetry={() => void entries.refetch()}
            />
          ) : null}
          {entries.isSuccess && entriesRows.length === 0 ? (
            <p className="m-0 text-sm">Заявок пока нет.</p>
          ) : null}
          {entriesRows.length > 0 ? (
            <TournamentEntriesList
              rows={entriesRows}
              paging={pagingOf(entries)}
            />
          ) : null}
          <p className="m-0 text-xs text-muted-foreground">
            Формирование доступно после закрытия регистрации.
          </p>
        </section>
      ) : null}
    </Panel>
  )
}

function TournamentDetails({
  id,
  onClose,
  initialEditing = false,
}: {
  id: string
  onClose: () => void
  initialEditing?: boolean
}) {
  const query = useArenaTournament(id, initialEditing)
  const [editing, setEditing] = useState(initialEditing)
  const [activeTab, setActiveTab] = useState<string | null>(null)
  const entries = useArenaEntries(id)
  const entriesRows = entries.data?.pages.flatMap((page) => page.items) ?? []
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
  if (initialEditing && !query.isFetchedAfterMount) {
    return (
      <Panel>
        <LoadingState label="Обновляем карточку турнира…" />
      </Panel>
    )
  }
  const tournament = query.data
  const defaultTab =
    tournament.state === 'team_formation' || tournament.state === 'drafting'
      ? 'teams'
      : ['scheduled', 'running', 'completed'].includes(tournament.state)
        ? 'matches'
        : 'teams'
  const selectedTab = activeTab ?? defaultTab
  const registrationCount = Number.isFinite(tournament.registration_count)
    ? tournament.registration_count
    : 0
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
  const canEdit =
    canManage &&
    (tournament.state === 'draft' ||
      (tournament.state === 'registration' && tournament.registration_open))
  if (editing && canEdit) {
    return (
      <Panel className="grid min-w-0 gap-4 p-4" aria-label="Карточка турнира">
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
    <Panel className="grid min-w-0 gap-4 p-4" aria-label="Карточка турнира">
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-2xl">{tournament.title}</h2>
        <h3 className="pointer-events-none m-0 text-center text-xl font-semibold leading-tight sm:text-2xl lg:absolute lg:left-[62%] lg:max-w-[20%] lg:-translate-x-1/2 xl:left-[65%] xl:max-w-[24%] 2xl:left-[68%] 2xl:max-w-[32rem]">
          Заявки на участие в турнире
        </h3>
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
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
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(19rem,0.8fr)_minmax(0,1.5fr)]">
        <div className="grid content-start gap-3">
          <dl className="grid grid-cols-2 gap-2">
            <div className="grid content-start gap-1 rounded-xl border border-border bg-background/30 p-3">
              <dt className="text-xs text-muted-foreground">Начало турнира</dt>
              <dd className="m-0">{formatDate(tournament.starts_at)}</dd>
            </div>
            <div className="grid content-start gap-1 rounded-xl border border-border bg-background/30 p-3">
              <dt className="text-xs text-muted-foreground">
                Конец регистрации
              </dt>
              <dd className="m-0">
                {formatDate(tournament.registration_closes_at)}
              </dd>
            </div>
            <div className="grid content-start gap-1 rounded-xl border border-border bg-background/30 p-3">
              <dt className="text-xs text-muted-foreground">Лимит команд</dt>
              <dd className="m-0">{tournament.team_limit}</dd>
            </div>
            {typeof settings.location === 'string' && settings.location ? (
              <div className="grid content-start gap-1 rounded-xl border border-border bg-background/30 p-3">
                <dt className="text-xs text-muted-foreground">
                  Место проведения
                </dt>
                <dd className="m-0">{settings.location}</dd>
              </div>
            ) : null}
          </dl>
          <section className="grid gap-2" aria-label="Регистрация участников">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">Регистрация участников</span>
              <strong>
                {registrationCount} / {tournament.participant_limit}
              </strong>
            </div>
            <progress
              className="h-2 w-full accent-primary"
              aria-label="Регистрация участников"
              value={Math.min(registrationCount, tournament.participant_limit)}
              max={tournament.participant_limit}
            />
          </section>
          <p className="m-0 text-sm text-muted-foreground">
            Команда регистрируется внутри Murr Arena. Обычное событие клана для
            турнира не создаётся.
          </p>
          <section
            className="grid content-start gap-1"
            aria-label="Описание турнира"
          >
            <span className="text-xs text-muted-foreground">
              Описание турнира
            </span>
            <p className="m-0 whitespace-pre-wrap">
              {typeof settings.description === 'string' && settings.description
                ? settings.description
                : 'Описание не добавлено.'}
            </p>
          </section>
        </div>
        <section
          className="grid min-w-0 content-start gap-2 rounded-xl border border-border p-3"
          aria-label="Заявки участников турнира"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Участники</span>
            <strong className="text-xs">
              {registrationCount} / {tournament.participant_limit}
            </strong>
          </div>
          {entries.isPending ? (
            <span className="text-sm text-muted-foreground">Загрузка…</span>
          ) : null}
          {entries.isError ? (
            <span role="alert" className="text-sm text-destructive">
              Не удалось загрузить список заявок.
            </span>
          ) : null}
          {entries.isSuccess && entriesRows.length === 0 ? (
            <span className="text-sm text-muted-foreground">Пока пусто</span>
          ) : null}
          {entriesRows.length > 0 ? (
            <TournamentEntriesList
              rows={entriesRows}
              paging={pagingOf(entries)}
            />
          ) : null}
        </section>
      </div>
      <Tabs
        value={selectedTab}
        onValueChange={setActiveTab}
        className="min-w-0"
      >
        <TabsList aria-label="Раздел турнира" className="mb-1">
          <TabsTrigger value="teams" className="inline-flex items-center gap-2">
            Команды{' '}
            <span className="rounded bg-secondary px-1.5 text-xs">
              {teams.data?.pages.flatMap((page) => page.items).length ?? 0}
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="matches"
            className="inline-flex items-center gap-2"
          >
            Матчи{' '}
            <span className="rounded bg-secondary px-1.5 text-xs">
              {matches.data?.pages.flatMap((page) => page.items).length ?? 0}
            </span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="teams" className="min-w-0">
          {['team_formation', 'scheduled', 'running', 'completed'].includes(
            tournament.state,
          ) ? (
            <TeamPanel
              tournamentId={id}
              format={tournament.format as '3x3' | '6x6'}
              teamLimit={tournament.team_limit}
              registrationCount={registrationCount}
              formation={settings.teamFormation === 'manual' ? 'manual' : 'mpi'}
              hasStartedMatch={tournament.has_started_match}
            />
          ) : (
            <p className="m-0 rounded-xl border border-border p-4 text-sm text-muted-foreground">
              Формирование команд станет доступно после закрытия регистрации.
            </p>
          )}
          {tournament.state === 'team_formation' ||
          (tournament.state === 'drafting' &&
            tournament.draft_status === 'completed') ? (
            <SchedulePanel
              tournamentId={id}
              teamCount={
                teams.data?.pages.flatMap((page) => page.items).length ?? 0
              }
              onGenerated={() => setActiveTab('matches')}
            />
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
        </TabsContent>
        <TabsContent value="matches" className="min-w-0">
          {['scheduled', 'running', 'completed'].includes(tournament.state) ? (
            <MatchPanel
              tournamentId={id}
              rows={matches.data?.pages.flatMap((page) => page.items) ?? []}
              teams={teams.data?.pages.flatMap((page) => page.items) ?? []}
              rewards={
                Array.isArray(settings.rewards)
                  ? (settings.rewards as Array<Record<string, unknown>>)
                  : []
              }
              state={tournament.state}
              canManage={canManage && tournament.state !== 'completed'}
              scheduleSystem={
                settings.schedule && typeof settings.schedule === 'object'
                  ? String(
                      (settings.schedule as Record<string, unknown>).system ??
                        '',
                    )
                  : ''
              }
              hasNextPage={matches.hasNextPage ?? false}
              onMore={() => void matches.fetchNextPage()}
            />
          ) : (
            <p className="m-0 rounded-xl border border-border p-4 text-sm text-muted-foreground">
              Матчи появятся после выбора системы турнира и создания сетки.
            </p>
          )}
        </TabsContent>
      </Tabs>
      {canManage ? (
        <div className="flex flex-wrap gap-2">
          {tournament.state === 'registration' ? (
            <TournamentBroadcast tournamentId={id} />
          ) : null}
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
              onClick={async () => {
                await transition.mutateAsync({
                  tournamentId: id,
                  state: 'team_formation',
                })
                setActiveTab('teams')
              }}
            >
              Закрыть регистрацию
            </Button>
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
        </div>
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
    </Panel>
  )
}

function ArenaClassIcon({
  className,
  compact = false,
}: {
  className: string
  compact?: boolean
}) {
  const classes = useClasses()
  const matched = classes.data?.find(
    (item) =>
      item.name.toLocaleLowerCase('ru-RU') ===
      className.trim().toLocaleLowerCase('ru-RU'),
  )
  return matched ? (
    <span>
      <span className="sr-only">Класс персонажа: {className}</span>
      <ClassIcon
        classId={matched.id}
        className={className}
        wrapperClassName={compact ? 'size-5 sm:size-6' : 'size-7'}
      />
    </span>
  ) : null
}
function TournamentEntriesList({
  rows,
  paging,
}: {
  rows: PvpTournamentEntry[]
  paging: ReturnType<typeof pagingOf>
}) {
  const items = rows.map((entry, index) => ({ entry, number: index + 1 }))
  const stats: Array<{ key: 'pa' | 'pz' | 'bu' | 'hp' | 'bd'; label: string }> =
    [
      { key: 'pa', label: 'ПА' },
      { key: 'pz', label: 'ПЗ' },
      { key: 'bu', label: 'БУ' },
      { key: 'hp', label: 'ХП' },
      { key: 'bd', label: 'БД' },
    ]
  return (
    <ScrollableVirtualList
      items={items}
      getKey={(item) => item.entry.id}
      label="Заявки участников турнира"
      estimateSize={36}
      viewportRows={10}
      viewportHeight="calc(10 * 36px + 9 * 8px + 24px)"
      paging={paging}
      showLoadMore={false}
      gridClassName="grid-cols-1"
      stickyHeader={
        <div className="grid h-6 grid-cols-[14px_20px_minmax(0,1fr)_repeat(5,minmax(0,1fr))_32px] items-center gap-0.5 px-2 text-[8px] font-medium leading-none text-muted-foreground sm:grid-cols-[18px_24px_minmax(0,1fr)_repeat(5,minmax(0,0.4fr))_46px] sm:gap-1 sm:text-[10px]">
          <span className="text-right">№</span>
          <span aria-hidden="true" />
          <span>Игрок</span>
          {stats.map(({ key, label }) => (
            <span key={key} className="text-center">
              {label}
            </span>
          ))}
          <span className="text-right">MPI</span>
        </div>
      }
      renderItem={({ entry, number }) => (
        <div className="grid h-9 grid-cols-[14px_20px_minmax(0,1fr)_repeat(5,minmax(0,1fr))_32px] items-center gap-0.5 overflow-hidden rounded-md bg-secondary/40 px-2 text-[9px] leading-none tabular-nums sm:grid-cols-[18px_24px_minmax(0,1fr)_repeat(5,minmax(0,0.4fr))_46px] sm:gap-1 sm:text-xs">
          <span className="text-right text-muted-foreground">{number}.</span>
          <ArenaClassIcon className={entry.character_class} compact />
          <span className="truncate font-medium">{entry.character_name}</span>
          {stats.map(({ key, label }) => (
            <span
              key={key}
              className="min-w-0 text-center leading-tight [overflow-wrap:anywhere]"
            >
              <span className="sr-only">{label}: </span>
              {entry[key] == null ? '—' : entry[key]}
            </span>
          ))}
          <strong className="min-w-0 text-right leading-tight [overflow-wrap:anywhere]">
            {entry.mpi == null
              ? '—'
              : new Intl.NumberFormat('ru-RU', {
                  maximumFractionDigits: 0,
                }).format(entry.mpi)}
          </strong>
        </div>
      )}
    />
  )
}

function TeamPanel({
  tournamentId,
  format,
  teamLimit,
  registrationCount,
  formation,
  hasStartedMatch,
}: {
  tournamentId: string
  format: '3x3' | '6x6'
  teamLimit: number
  registrationCount: number
  formation: 'mpi' | 'manual'
  hasStartedMatch: boolean
}) {
  const teams = useArenaTeams(tournamentId)
  const { role, hasOfficerPermission } = useAccess()
  const canOrganize =
    role === 'admin' ||
    role === 'master' ||
    (role === 'officer' && hasOfficerPermission('pvp.manage'))
  const form = usePvpAction<
    { tournamentId: string; reform?: boolean },
    {
      teamsCreated: number
      freePlayerCount: number
      incompleteMpiCount: number
    }
  >('pvp/balance-commit', tournamentId)
  const rows = teams.data?.pages.flatMap((page) => page.items) ?? []
  const minimum = (format === '3x3' ? 3 : 6) * 2
  const [reformOpen, setReformOpen] = useState(false)
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Команды</h3>
      {formation === 'manual' && rows.length === 0 ? (
        <ManualTeamAssignmentPanel
          tournamentId={tournamentId}
          format={format}
          teamLimit={teamLimit}
        />
      ) : null}
      {formation === 'manual' && rows.length > 0 ? (
        <p className="m-0 rounded-lg bg-secondary/60 p-3 text-sm">
          Составы команд сформированы.
        </p>
      ) : null}
      {formation === 'mpi' && rows.length === 0 ? (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            Команды будут собраны из заявок так, чтобы их MPI был как можно
            ближе. Неполные значения MPI учитываются без перераспределения веса.
          </p>
          {canOrganize ? (
            <Button
              type="button"
              className="w-fit"
              disabled={registrationCount < minimum || form.isPending}
              onClick={() => void form.mutateAsync({ tournamentId })}
            >
              {form.isPending ? 'Формируем команды…' : 'Сформировать команды'}
            </Button>
          ) : null}
          {canOrganize && registrationCount < minimum ? (
            <p className="m-0 text-sm text-muted-foreground">
              Нужно минимум {minimum} заявок для {format.replace('x', '×')}.
            </p>
          ) : null}
        </>
      ) : null}
      {formation === 'mpi' && typeof form.data?.teamsCreated === 'number' ? (
        <output className="m-0 text-sm text-muted-foreground">
          Сформировано команд: {form.data.teamsCreated}. Свободных заявок:{' '}
          {form.data.freePlayerCount}.
        </output>
      ) : null}
      {formation === 'mpi' && rows.length > 0 && canOrganize ? (
        <>
          <Button
            type="button"
            variant="secondary"
            className="w-fit"
            disabled={hasStartedMatch || form.isPending}
            onClick={() => setReformOpen(true)}
          >
            Переформировать команды
          </Button>
          {hasStartedMatch ? (
            <p className="m-0 text-sm text-muted-foreground">
              Переформирование доступно до начала первого матча.
            </p>
          ) : null}
          <ConfirmActionDialog
            open={reformOpen}
            onOpenChange={setReformOpen}
            title="Переформировать команды?"
            description="Текущие составы и расписание будут удалены и собраны заново по сохранённым MPI. Это действие доступно только до начала первого матча."
            confirmLabel="Переформировать"
            pendingLabel="Переформируем…"
            onConfirm={async () => {
              await form.mutateAsync({ tournamentId, reform: true })
            }}
          />
        </>
      ) : null}
      {formation === 'mpi' &&
      typeof form.data?.incompleteMpiCount === 'number' &&
      form.data.incompleteMpiCount > 0 ? (
        <output className="m-0 text-sm text-muted-foreground">
          У {form.data.incompleteMpiCount} участников неполные данные MPI.
          Команды сформированы с учётом только известных значений.
        </output>
      ) : null}
      {rows.length > 0 ? <TeamRosterCards teams={rows} /> : null}
      {rows.length === 0 && !teams.isPending ? (
        <p className="m-0 text-sm text-muted-foreground">Команд пока нет.</p>
      ) : null}
      {teams.hasNextPage ? (
        <Button
          type="button"
          variant="ghost"
          className="w-fit"
          onClick={() => void teams.fetchNextPage()}
        >
          Ещё команды
        </Button>
      ) : null}
    </section>
  )
}

type ManualAssignment = { teamNo: string; position: 'captain' | 'player' }

function ManualTeamAssignmentPanel({
  tournamentId,
  format,
  teamLimit,
}: {
  tournamentId: string
  format: '3x3' | '6x6'
  teamLimit: number
}) {
  const entries = useArenaEntries(tournamentId)
  const commit = usePvpAction<
    {
      tournamentId: string
      assignments: Array<{
        profileId: string
        teamNo: number
        position: 'captain' | 'player'
      }>
    },
    unknown
  >('pvp/balance-commit', tournamentId)
  const { role, hasOfficerPermission } = useAccess()
  const canOrganize =
    role === 'admin' ||
    role === 'master' ||
    (role === 'officer' && hasOfficerPermission('pvp.manage'))
  const form = useForm({
    defaultValues: {
      teamCount: 2,
      assignments: {} as Record<string, ManualAssignment>,
    },
    validators: {
      onSubmit: z.object({
        teamCount: z.number().int().min(2).max(100),
        assignments: z.record(
          z.string(),
          z.object({
            teamNo: z.string(),
            position: z.enum(['captain', 'player']),
          }),
        ),
      }),
    },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      const assignments = Object.entries(value.assignments)
        .filter(([, assignment]) => assignment.teamNo !== '')
        .map(([profileId, assignment]) => ({
          profileId,
          teamNo: Number(assignment.teamNo),
          position: assignment.position,
        }))
      await commit.mutateAsync({ tournamentId, assignments })
      form.reset()
    },
  })
  const { dialog } = useUnsavedChangesGuard(form.state.isDirty)
  const rows = entries.data?.pages.flatMap((page) => page.items) ?? []
  const teamSize = format === '3x3' ? 3 : 6
  const values = useStore(form.store, (state) => state.values)
  const assignments = values.assignments
  const teamCount = values.teamCount
  const counts = Array.from({ length: teamCount }, (_, index) => {
    const teamNo = String(index + 1)
    const assigned = Object.values(assignments).filter(
      (item) => item.teamNo === teamNo,
    )
    return {
      players: assigned.length,
      captains: assigned.filter((item) => item.position === 'captain').length,
    }
  })
  const selectedCount = Object.values(assignments).filter(
    (item) => item.teamNo !== '',
  ).length
  const complete =
    counts.every((team) => team.players === teamSize && team.captains === 1) &&
    selectedCount === teamCount * teamSize
  return (
    <>
      {dialog}
      <form
        className="grid gap-3"
        aria-label="Ручное распределение команд"
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        <h4 className="m-0">Распределение игроков вручную</h4>
        <p className="m-0 text-sm text-muted-foreground">
          Выберите число команд. Для каждой команды назначьте {teamSize} игроков
          и одного капитана. Остальные останутся свободными.
        </p>
        <form.Field name="teamCount">
          {(field) => (
            <Select
              aria-label="Количество команд вручную"
              value={String(field.state.value)}
              onValueChange={(value) => field.handleChange(Number(value))}
              options={Array.from(
                { length: Math.max(0, teamLimit - 1) },
                (_, index) => ({
                  value: String(index + 2),
                  label: `${index + 2} команды`,
                }),
              )}
            />
          )}
        </form.Field>
        <div className="grid gap-2 sm:grid-cols-2">
          {counts.map((team, index) => (
            <p
              key={index}
              className="m-0 rounded-lg bg-secondary/60 p-2 text-sm"
            >
              Команда {index + 1}: {team.players}/{teamSize}, капитанов{' '}
              {team.captains}/1
            </p>
          ))}
        </div>
        {entries.isPending ? (
          <LoadingState label="Загружаем участников…" />
        ) : null}
        {entries.isError ? (
          <ErrorState
            message="Не удалось загрузить список участников."
            onRetry={() => void entries.refetch()}
          />
        ) : null}
        {rows.length > 0 ? (
          <form.Field name="assignments">
            {(field) => (
              <VirtualList
                items={rows}
                getKey={(item) => String(item.profile_id)}
                label="Участники для распределения"
                estimateSize={72}
                paging={pagingOf(entries)}
                renderItem={(item) => {
                  const profileId = String(item.profile_id)
                  const value = field.state.value[profileId] ?? {
                    teamNo: '',
                    position: 'player' as const,
                  }
                  return (
                    <div className="grid min-w-0 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[minmax(0,1fr)_12rem_12rem] sm:items-center">
                      <strong className="truncate">
                        {String(
                          item.nickname ?? item.character_name ?? 'Участник',
                        )}
                      </strong>
                      <Select
                        aria-label={`Команда игрока ${profileId}`}
                        value={value.teamNo || 'free'}
                        onValueChange={(teamNo) =>
                          field.handleChange({
                            ...field.state.value,
                            [profileId]: {
                              ...value,
                              teamNo: teamNo === 'free' ? '' : teamNo,
                            },
                          })
                        }
                        options={[
                          { value: 'free', label: 'Не распределён' },
                          ...Array.from({ length: teamCount }, (_, index) => ({
                            value: String(index + 1),
                            label: `Команда ${index + 1}`,
                          })),
                        ]}
                      />
                      <Select
                        aria-label={`Роль игрока ${profileId}`}
                        value={value.position}
                        onValueChange={(position) =>
                          field.handleChange({
                            ...field.state.value,
                            [profileId]: {
                              ...value,
                              position:
                                position as ManualAssignment['position'],
                            },
                          })
                        }
                        options={[
                          { value: 'player', label: 'Игрок' },
                          { value: 'captain', label: 'Капитан' },
                        ]}
                      />
                    </div>
                  )
                }}
              />
            )}
          </form.Field>
        ) : null}
        <Button
          type="submit"
          className="w-fit"
          disabled={
            !canOrganize ||
            !complete ||
            commit.isPending ||
            entries.isPending ||
            rows.length === 0
          }
        >
          {commit.isPending ? 'Сохраняем составы…' : 'Сохранить составы команд'}
        </Button>
      </form>
    </>
  )
}

function SchedulePanel({
  tournamentId,
  teamCount,
  onGenerated,
}: {
  tournamentId: string
  teamCount: number
  onGenerated: () => void
}) {
  const [system, setSystem] = useState<
    'round_robin' | 'single_elimination' | 'groups_playoffs'
  >('round_robin')
  const [thirdPlace, setThirdPlace] = useState(false)
  const canPlayThirdPlace = system === 'single_elimination' && teamCount >= 4
  const body = {
    tournamentId,
    system,
    thirdPlace: canPlayThirdPlace && thirdPlace,
    ...(system === 'groups_playoffs'
      ? { groupCount: 2, qualifiersPerGroup: 1 }
      : {}),
  }
  const generate = usePvpAction<typeof body, unknown>(
    'pvp/schedule-generate',
    tournamentId,
  )
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      <h3 className="m-0 text-base">Система турнира</h3>
      <p className="m-0 text-sm text-muted-foreground">
        Выберите систему турнира, затем опубликуйте расписание. При публикации
        составы команд фиксируются.
      </p>
      <Select
        aria-label="Система турнира"
        value={system}
        className="w-fit min-w-48 max-w-full"
        onValueChange={(value) => {
          setSystem(value as typeof system)
        }}
        options={[
          { value: 'round_robin', label: 'Каждый с каждым' },
          { value: 'single_elimination', label: 'На выбывание' },
          { value: 'groups_playoffs', label: 'Группы и плей-офф' },
        ]}
      />
      {canPlayThirdPlace ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            className="size-4 accent-primary"
            type="checkbox"
            checked={thirdPlace}
            onChange={(event) => setThirdPlace(event.target.checked)}
          />
          Провести матч за 3 место
        </label>
      ) : null}
      <Button
        type="button"
        className="w-fit"
        disabled={generate.isPending || teamCount < 2}
        onClick={async () => {
          await generate.mutateAsync(body)
          onGenerated()
        }}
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
          className="w-fit"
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
            <span className="inline-flex items-center gap-2">
              <span>{String(player.character_name ?? 'Участник')}</span>
              {typeof player.character_class === 'string' ? (
                <ArenaClassIcon className={player.character_class} />
              ) : null}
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

function TeamRosterCards({ teams }: { teams: Array<Record<string, unknown>> }) {
  const totals = teams
    .map((team) => team.mpi_total)
    .filter((value): value is number => typeof value === 'number')
  const average = totals.reduce((sum, value) => sum + value, 0) / totals.length
  const spread =
    totals.length > 1 && average > 0
      ? ((Math.max(...totals) - Math.min(...totals)) / average) * 100
      : null
  return (
    <div className="grid gap-2">
      {spread !== null ? (
        <p className="m-0 text-sm text-muted-foreground">
          Разница MPI:{' '}
          {spread.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%
        </p>
      ) : null}
      <ul className="m-0 grid gap-2 p-0 list-none sm:grid-cols-2 xl:grid-cols-4">
        {teams.map((team, index) => (
          <li
            key={String(team.id)}
            className="grid content-start gap-2 rounded-lg border border-border bg-background/30 p-3"
          >
            <strong className="text-primary">
              {String(team.name ?? `Команда ${index + 1}`)}
              {typeof team.mpi_total === 'number'
                ? ` · ${Math.round(team.mpi_total).toLocaleString('ru-RU')} MPI`
                : ''}
            </strong>
            {Array.isArray(team.members) && team.members.length > 0 ? (
              <ul className="m-0 grid list-none gap-1 p-0">
                {(team.members as Array<Record<string, unknown>>).map(
                  (member) => (
                    <li
                      key={String(member.profile_id)}
                      className="flex justify-between gap-2 border-b border-border/70 py-1 text-xs last:border-0"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <ArenaClassIcon
                          className={String(member.character_class)}
                          compact
                        />
                        <span className="truncate">
                          {String(member.character_name)}
                        </span>
                      </span>
                      <strong className="shrink-0">
                        {typeof member.mpi === 'number'
                          ? Math.round(member.mpi).toLocaleString('ru-RU')
                          : '—'}
                      </strong>
                    </li>
                  ),
                )}
              </ul>
            ) : (
              <span className="text-xs text-muted-foreground">
                Состав пока не указан
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function MatchPanel({
  tournamentId,
  rows,
  teams,
  rewards,
  state,
  canManage,
  scheduleSystem,
  hasNextPage,
  onMore,
}: {
  tournamentId: string
  rows: Array<Record<string, unknown>>
  teams: Array<Record<string, unknown>>
  rewards: Array<Record<string, unknown>>
  state: string
  canManage: boolean
  scheduleSystem: string
  hasNextPage: boolean
  onMore: () => void
}) {
  const complete = usePvpAction<{ tournamentId: string }, unknown>(
    'pvp/tournament-complete',
    tournamentId,
  )
  const teamName = new Map(
    teams.map((team) => [String(team.id), String(team.name ?? 'Команда')]),
  )
  const thirdPlaceMatch = rows.find((match) => match.stage === 'third_place')
  const thirdPlaceFinished =
    thirdPlaceMatch &&
    ['approved', 'cancelled'].includes(String(thirdPlaceMatch.status))
  const groupedMatches = new Map<string, Array<Record<string, unknown>>>()
  for (const match of rows) {
    const key = `${String(match.stage)}:${String(match.round_no)}`
    groupedMatches.set(key, [...(groupedMatches.get(key) ?? []), match])
  }
  const bracketRounds = [...groupedMatches.entries()].sort(
    ([, first], [, second]) => {
      const roundDifference =
        Number(first[0]?.round_no ?? 0) - Number(second[0]?.round_no ?? 0)
      const stageOrder = (stage: unknown) =>
        stage === 'third_place'
          ? 0
          : ['elimination', 'playoff'].includes(String(stage))
            ? 1
            : 2
      return (
        roundDifference ||
        stageOrder(first[0]?.stage) - stageOrder(second[0]?.stage) ||
        String(first[0]?.stage ?? '').localeCompare(
          String(second[0]?.stage ?? ''),
        )
      )
    },
  )
  const advancingRounds = bracketRounds.filter(
    ([, matches]) => matches[0]?.stage !== 'third_place',
  )
  const thirdPlaceMatches =
    bracketRounds.find(
      ([, matches]) => matches[0]?.stage === 'third_place',
    )?.[1] ?? []
  const firstAdvancingRound = advancingRounds[0]?.[1] ?? []
  const bracketRows = Math.max(2, firstAdvancingRound.length * 2)
  const bracketLayoutClasses: Record<number, string> = {
    2: 'md:grid-rows-[repeat(2,minmax(0,1fr))] md:min-h-40',
    4: 'md:grid-rows-[repeat(4,minmax(0,1fr))] md:min-h-80',
    8: 'md:grid-rows-[repeat(8,minmax(0,1fr))] md:min-h-160',
    16: 'md:grid-rows-[repeat(16,minmax(0,1fr))] md:min-h-320',
    32: 'md:grid-rows-[repeat(32,minmax(0,1fr))] md:min-h-640',
    64: 'md:grid-rows-[repeat(64,minmax(0,1fr))] md:min-h-1280',
  }
  const matchSpanClasses: Record<number, string> = {
    2: 'md:row-span-[2]',
    4: 'md:row-span-[4]',
    8: 'md:row-span-[8]',
    16: 'md:row-span-[16]',
    32: 'md:row-span-[32]',
    64: 'md:row-span-[64]',
  }
  const allMatchesFinished =
    rows.length > 0 &&
    !hasNextPage &&
    rows.every((match) =>
      ['approved', 'cancelled'].includes(String(match.status)),
    )
  const finalRound = Math.max(
    0,
    ...rows
      .filter((match) =>
        ['elimination', 'playoff'].includes(String(match.stage)),
      )
      .map((match) => Number(match.round_no)),
  )
  const finalMatchStarted = rows.some(
    (match) =>
      ['elimination', 'playoff'].includes(String(match.stage)) &&
      Number(match.round_no) === finalRound &&
      (match.status !== 'scheduled' || Boolean(match.started_at)),
  )
  const finalMatch = rows.find(
    (match) =>
      ['elimination', 'playoff'].includes(String(match.stage)) &&
      Number(match.round_no) === finalRound &&
      match.status === 'approved' &&
      match.winner_team_id,
  )
  const firstPlaceTeamId = finalMatch ? String(finalMatch.winner_team_id) : null
  const secondPlaceTeamId = finalMatch
    ? ([finalMatch.team_a_id, finalMatch.team_b_id]
        .map(String)
        .find((teamId) => teamId !== firstPlaceTeamId) ?? null)
    : null
  const thirdPlaceTeamId =
    thirdPlaceMatch?.status === 'approved' && thirdPlaceMatch.winner_team_id
      ? String(thirdPlaceMatch.winner_team_id)
      : null
  return (
    <section className="grid gap-3 rounded-xl border border-border p-3">
      {teams.length > 0 ? <TeamRosterCards teams={teams} /> : null}
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-2xl">Турнирная сетка</h3>
        {rows.length > 0 ? (
          <strong className="text-sm text-muted-foreground">
            Команд: {teams.length}
          </strong>
        ) : null}
      </div>
      {scheduleSystem ? (
        <p className="m-0 text-sm text-muted-foreground">
          Система турнира:{' '}
          {scheduleSystem === 'single_elimination'
            ? 'на выбывание'
            : scheduleSystem === 'round_robin'
              ? 'каждый с каждым'
              : scheduleSystem === 'groups_playoffs'
                ? 'группы и плей-офф'
                : scheduleSystem}
        </p>
      ) : null}
      <div className="grid min-w-0 gap-6 2xl:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.9fr)]">
        <div className="grid min-w-0 content-start gap-4">
          <div className="grid gap-4 md:grid-flow-col md:auto-cols-[minmax(18rem,20rem)] md:items-stretch md:gap-16 md:overflow-x-auto md:pb-2">
            {advancingRounds.map(([key, stageMatches], progressionIndex) => {
              const roundSpan = 2 ** (progressionIndex + 1)
              const firstMatch = stageMatches[0]
              const isFinalRound =
                ['elimination', 'playoff'].includes(
                  String(firstMatch?.stage),
                ) && Number(firstMatch?.round_no) === finalRound
              const isSemifinalRound =
                ['elimination', 'playoff'].includes(
                  String(firstMatch?.stage),
                ) && finalRound - Number(firstMatch?.round_no) === 1
              const roundTitle =
                firstMatch?.stage === 'elimination' ||
                firstMatch?.stage === 'playoff'
                  ? isFinalRound
                    ? 'Финал'
                    : isSemifinalRound
                      ? 'Полуфиналы'
                      : `1/${2 ** (finalRound - Number(firstMatch?.round_no))} финала`
                  : `${String(firstMatch?.stage ?? key)} · раунд ${String(firstMatch?.round_no ?? '')}`
              return (
                <section
                  key={key}
                  className={`relative grid content-start gap-3 md:min-w-72 ${thirdPlaceMatches.length > 0 ? 'md:pt-40' : ''}`}
                >
                  {!isFinalRound && !isSemifinalRound ? (
                    <h4 className="m-0 h-5 text-center text-sm text-primary">
                      {roundTitle}
                    </h4>
                  ) : (
                    <div aria-hidden="true" className="h-5" />
                  )}
                  {isFinalRound && thirdPlaceMatches.length > 0 ? (
                    <div className="grid gap-1 md:absolute md:inset-x-0 md:top-0 md:z-10">
                      <h4 className="m-0 text-center text-sm text-primary">
                        Матч за 3 место
                      </h4>
                      {thirdPlaceMatches.map((match) => (
                        <div
                          key={String(match.id)}
                          className="grid gap-2 rounded-lg border border-border bg-secondary/30 p-3"
                        >
                          <span className="text-sm text-muted-foreground">
                            Матч {String(match.match_no)} ·{' '}
                            {matchStatusLabels[String(match.status)] ??
                              String(match.status)}{' '}
                            · BO{String(match.best_of)}
                          </span>
                          {match.team_a_id && match.team_b_id ? (
                            <MatchScoreControls
                              tournamentId={tournamentId}
                              match={match}
                              teamNameA={
                                teamName.get(String(match.team_a_id)) ??
                                'Команда A'
                              }
                              teamNameB={
                                teamName.get(String(match.team_b_id)) ??
                                'Команда B'
                              }
                              canManage={canManage}
                              undoBlocked={finalMatchStarted}
                              scoreBlocked={false}
                            />
                          ) : (
                            <p className="m-0 text-sm text-muted-foreground">
                              Ожидание команд
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <ol
                    className={`m-0 grid flex-1 list-none gap-4 p-0 md:grid-flow-row md:gap-y-0 ${bracketLayoutClasses[bracketRows] ?? bracketLayoutClasses[64]}`}
                  >
                    {stageMatches.map((match) => {
                      const isFinalMatch =
                        ['elimination', 'playoff'].includes(
                          String(match.stage),
                        ) && Number(match.round_no) === finalRound
                      const finalBlockedByThirdPlace =
                        isFinalMatch &&
                        Boolean(thirdPlaceMatch) &&
                        !thirdPlaceFinished
                      const hasSources = progressionIndex > 0
                      const matchSpan = roundSpan
                      return (
                        <li
                          key={String(match.id)}
                          className={`relative flex min-w-0 items-center ${matchSpanClasses[matchSpan] ?? matchSpanClasses[64]} ${progressionIndex < advancingRounds.length - 1 ? 'md:after:absolute md:after:right-[-2rem] md:after:top-1/2 md:after:w-9 md:after:border-t-2 md:after:border-primary/70' : ''} ${hasSources ? 'md:before:absolute md:before:left-[-2rem] md:before:top-1/4 md:before:bottom-1/4 md:before:border-l-2 md:before:border-primary/70' : ''}`}
                        >
                          {hasSources ? (
                            <span
                              aria-hidden="true"
                              className="absolute left-[-2rem] top-1/2 hidden w-9 border-t-2 border-primary/70 md:block"
                            />
                          ) : null}
                          <div className="relative grid w-full gap-1">
                            {isFinalMatch || isSemifinalRound ? (
                              <h4 className="m-0 text-center text-sm text-primary md:absolute md:inset-x-0 md:bottom-full md:mb-1">
                                {isFinalMatch ? 'Финал' : 'Полуфинал'}
                              </h4>
                            ) : null}
                            <div className="grid gap-2 rounded-lg border border-border bg-secondary/30 p-3">
                              <span className="text-sm text-muted-foreground">
                                Матч {String(match.match_no)} ·{' '}
                                {matchStatusLabels[String(match.status)] ??
                                  String(match.status)}{' '}
                                · BO
                                {String(match.best_of)}
                              </span>
                              {match.team_a_id && match.team_b_id ? (
                                <MatchScoreControls
                                  tournamentId={tournamentId}
                                  match={match}
                                  teamNameA={
                                    teamName.get(String(match.team_a_id)) ??
                                    'Команда A'
                                  }
                                  teamNameB={
                                    teamName.get(String(match.team_b_id)) ??
                                    'Команда B'
                                  }
                                  canManage={canManage}
                                  undoBlocked={Boolean(
                                    (match.status === 'approved' &&
                                      (rows.some(
                                        (next) =>
                                          next.stage === match.stage &&
                                          Number(next.round_no) ===
                                            Number(match.round_no) + 1 &&
                                          Number(next.match_no) ===
                                            Math.ceil(
                                              Number(match.match_no) / 2,
                                            ) &&
                                          (next.status !== 'scheduled' ||
                                            next.started_at),
                                      ) ||
                                        rows.some(
                                          (next) =>
                                            ['elimination', 'playoff'].includes(
                                              String(match.stage),
                                            ) &&
                                            next.stage === 'third_place' &&
                                            Number(next.round_no) ===
                                              Number(match.round_no) + 1 &&
                                            (next.status !== 'scheduled' ||
                                              next.started_at),
                                        ))) ||
                                    (match.stage === 'third_place' &&
                                      finalMatchStarted),
                                  )}
                                  scoreBlocked={finalBlockedByThirdPlace}
                                />
                              ) : (
                                <p className="m-0 text-sm text-muted-foreground">
                                  Ожидание команды
                                </p>
                              )}
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ol>
                </section>
              )
            })}
          </div>
        </div>
        {advancingRounds.length > 0 ? (
          <TournamentPodium
            teams={teams}
            rewards={rewards}
            placements={[
              {
                place: 1,
                teamId: firstPlaceTeamId,
                pendingText: 'Определится после финала',
              },
              {
                place: 2,
                teamId: secondPlaceTeamId,
                pendingText: 'Определится после финала',
              },
              {
                place: 3,
                teamId: thirdPlaceTeamId,
                pendingText: thirdPlaceMatch
                  ? 'Определится после матча за 3 место'
                  : 'Матч за 3 место не назначен',
              },
            ]}
          />
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          Расписание ещё не создано.
        </p>
      ) : null}
      {hasNextPage ? (
        <Button type="button" variant="secondary" onClick={onMore}>
          Показать следующие матчи
        </Button>
      ) : null}
      {allMatchesFinished && state === 'running' ? (
        <div className="grid gap-3">
          <p className="m-0 text-sm text-muted-foreground">
            Финал сыгран. Завершите турнир, чтобы убрать его из активных
            соревнований.
          </p>
          {canManage ? (
            <Button
              type="button"
              className="w-fit"
              disabled={complete.isPending}
              onClick={() => void complete.mutateAsync({ tournamentId })}
            >
              {complete.isPending ? 'Завершаем…' : 'Завершить турнир'}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

function TournamentPodium({
  teams,
  rewards,
  placements,
}: {
  teams: Array<Record<string, unknown>>
  rewards: Array<Record<string, unknown>>
  placements: Array<{
    place: number
    teamId: string | null
    pendingText: string
  }>
}) {
  return (
    <aside
      aria-label="Призовые места турнира"
      className="grid content-start gap-3"
    >
      <h3 className="m-0 text-xl">Призовые места</h3>
      <div className="grid gap-2 xl:grid-cols-3">
        {placements.map(({ place, teamId, pendingText }, index) => {
          const team = teams.find((item) => String(item.id) === teamId)
          const members = Array.isArray(team?.members)
            ? (team.members as Array<Record<string, unknown>>)
            : []
          const reward = rewards.find((item) => Number(item.place) === place)
          const rewardQuantity = Number(reward?.quantity)
          const rewardKind = reward?.kind
          const rewardUnit =
            rewardKind === 'currency'
              ? 'юаней'
              : rewardKind === 'item'
                ? 'предметов'
                : rewardKind === 'resource'
                  ? 'ресурсов'
                  : 'ед.'
          const rewardLabel =
            reward && Number.isFinite(rewardQuantity)
              ? `${new Intl.NumberFormat('ru-RU').format(rewardQuantity)} ${rewardUnit} · ${reward.distribution === 'per_player' ? 'каждому игроку' : 'команде'}${typeof reward.description === 'string' && reward.description.trim() ? ` · ${reward.description.trim()}` : ''}`
              : 'Награда не указана'
          return (
            <section
              key={place}
              className={`grid content-start gap-1.5 rounded-lg border p-2.5 ${index === 0 ? 'border-primary/50 bg-primary/5' : 'border-border bg-secondary/30'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <strong className={index === 0 ? 'text-primary' : ''}>
                  {place} место
                </strong>
                {index === 0 ? (
                  <img
                    src={arenaTrophy}
                    alt=""
                    className="size-8 object-contain"
                  />
                ) : null}
              </div>
              {team ? (
                <>
                  <strong className="truncate text-sm">
                    {String(team.name ?? 'Команда')}
                  </strong>
                  {members.length > 0 ? (
                    <ul className="m-0 grid list-none gap-0 p-0">
                      {members.map((member) => (
                        <li
                          key={String(member.profile_id)}
                          className="flex min-w-0 items-center gap-1.5 py-0.5 text-xs"
                        >
                          <ArenaClassIcon
                            className={String(member.character_class)}
                            compact
                          />
                          <span className="truncate">
                            {String(member.character_name)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Состав пока не указан
                    </span>
                  )}
                </>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {pendingText}
                </span>
              )}
              <span className="border-t border-border/70 pt-1 text-xs text-muted-foreground">
                {rewardLabel}
              </span>
            </section>
          )
        })}
      </div>
    </aside>
  )
}

function MatchScoreControls({
  tournamentId,
  match,
  teamNameA,
  teamNameB,
  canManage,
  undoBlocked,
  scoreBlocked,
}: {
  tournamentId: string
  match: Record<string, unknown>
  teamNameA: string
  teamNameB: string
  canManage: boolean
  undoBlocked: boolean
  scoreBlocked: boolean
}) {
  const record = usePvpAction<
    {
      matchId: string
      roundNo: number
      result: 'win'
      winnerTeamId: string
      comment: null
    },
    unknown
  >('pvp/match-round', tournamentId)
  const undo = usePvpAction<{ matchId: string; teamId: string }, unknown>(
    'pvp/match-round-undo',
    tournamentId,
  )
  const teams = [
    {
      id: String(match.team_a_id),
      name: teamNameA,
      wins: Number(match.team_a_wins ?? 0),
    },
    {
      id: String(match.team_b_id),
      name: teamNameB,
      wins: Number(match.team_b_wins ?? 0),
    },
  ]
  return (
    <div className="grid gap-1">
      {teams.map((team) => (
        <div
          key={team.id}
          className="flex items-center justify-between gap-2 border-b border-border/70 py-1 last:border-0"
        >
          <strong
            className={match.winner_team_id === team.id ? 'text-primary' : ''}
          >
            {team.name}
          </strong>
          <div className="flex items-center gap-2">
            {canManage ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Уменьшить счёт: ${team.name}`}
                disabled={team.wins === 0 || undo.isPending || undoBlocked}
                onClick={() =>
                  void undo.mutateAsync({
                    matchId: String(match.id),
                    teamId: team.id,
                  })
                }
              >
                −
              </Button>
            ) : null}
            <strong className="min-w-5 text-center text-lg tabular-nums">
              {team.wins}
            </strong>
            {canManage ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Добавить победу: ${team.name}`}
                disabled={
                  match.status === 'approved' ||
                  record.isPending ||
                  scoreBlocked
                }
                onClick={() =>
                  void record.mutateAsync({
                    matchId: String(match.id),
                    roundNo: Number(match.round_count ?? 0) + 1,
                    result: 'win',
                    winnerTeamId: team.id,
                    comment: null,
                  })
                }
              >
                ＋
              </Button>
            ) : null}
          </div>
        </div>
      ))}
      {scoreBlocked ? (
        <span className="text-xs text-muted-foreground">
          Сначала проведите матч за 3 место.
        </span>
      ) : null}
    </div>
  )
}

export function ArenaPage({
  format,
  tournamentId,
}: {
  format: '3x3' | '6x6'
  tournamentId?: string | undefined
}) {
  return (
    <ArenaSectionLayout active={format}>
      <ArenaPageContent
        key={`${format}:${tournamentId ?? ''}`}
        format={format}
        tournamentId={tournamentId}
      />
    </ArenaSectionLayout>
  )
}

function ArenaPageContent({
  format,
  tournamentId,
}: {
  format: '3x3' | '6x6'
  tournamentId?: string | undefined
}) {
  const { role, hasOfficerPermission } = useAccess()
  const query = useArenaTournaments(format, [
    'draft',
    'registration',
    'team_formation',
    'drafting',
    'scheduled',
    'running',
  ])
  const archive = useArenaTournaments(format, ['completed', 'cancelled'])
  const [selectedId, setSelectedId] = useState<string | null>(
    tournamentId ?? null,
  )
  const [startEditingId, setStartEditingId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [createDirty, setCreateDirty] = useState(false)
  const [hideCreateConfirmationOpen, setHideCreateConfirmationOpen] =
    useState(false)
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  const archiveItems = archive.data?.pages.flatMap((page) => page.items) ?? []
  const canOrganize =
    hasRole(role, MANAGER_ROLES) &&
    (role !== 'officer' || hasOfficerPermission('pvp.manage'))
  const managers = useArenaResponsibleManagers(canOrganize)
  return (
    <div className="grid min-w-0 gap-5">
      <ConfirmActionDialog
        open={hideCreateConfirmationOpen}
        onOpenChange={setHideCreateConfirmationOpen}
        title="Скрыть форму создания?"
        description="Несохранённые изменения будут потеряны."
        confirmLabel="Скрыть форму"
        pendingLabel="Скрываем…"
        onConfirm={async () => {
          setCreateDirty(false)
          setCreateOpen(false)
        }}
      />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-2xl">Турниры {format.replace('x', '×')}</h2>
        {!selectedId && canOrganize ? (
          <Button
            type="button"
            aria-expanded={createOpen}
            onClick={() => {
              if (!createOpen) {
                setCreateOpen(true)
              } else if (createDirty) {
                setHideCreateConfirmationOpen(true)
              } else {
                setCreateOpen(false)
              }
            }}
          >
            {createOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            {createOpen ? 'Скрыть форму' : '＋ Создать турнир'}
          </Button>
        ) : null}
      </div>
      {!selectedId && canOrganize && createOpen ? (
        <Panel className="grid gap-3 p-4">
          <TournamentCreateForm
            format={format}
            onCreated={() => {
              setCreateDirty(false)
              setCreateOpen(false)
            }}
            onDirtyChange={setCreateDirty}
          />
        </Panel>
      ) : null}
      {selectedId ? (
        <TournamentDetails
          id={selectedId}
          initialEditing={startEditingId === selectedId}
          onClose={() => {
            setSelectedId(null)
            setStartEditingId(null)
          }}
        />
      ) : null}
      {!selectedId && query.isPending ? (
        <LoadingState label="Загружаем турниры…" />
      ) : null}
      {!selectedId && query.isError ? (
        <ErrorState
          message={errorMessage((query.error as AppError).code)}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {!selectedId && query.isSuccess && items.length === 0 ? (
        <EmptyState
          title="Турниров пока нет"
          description="Когда организатор откроет регистрацию, турнир появится здесь."
        />
      ) : null}
      {!selectedId ? (
        <div className="grid gap-3">
          {items.map((item) => (
            <TournamentCard
              key={item.id}
              tournament={item}
              onOpen={setSelectedId}
              onEdit={(id) => {
                setStartEditingId(id)
                setSelectedId(id)
              }}
              canManage={canOrganize}
              managers={managers.data?.items ?? []}
            />
          ))}
        </div>
      ) : null}
      {!selectedId && archiveItems.length > 0 ? (
        <section className="grid gap-3">
          <Button
            type="button"
            variant="ghost"
            className="w-fit"
            aria-expanded={archiveOpen}
            onClick={() => setArchiveOpen((open) => !open)}
          >
            {archiveOpen
              ? 'Скрыть архив'
              : `Архив соревнований · ${archiveItems.length}`}
          </Button>
          {archiveOpen ? (
            <div className="grid gap-3">
              {archiveItems.map((item) => (
                <TournamentCard
                  key={item.id}
                  tournament={item}
                  onOpen={setSelectedId}
                  onEdit={(id) => {
                    setStartEditingId(id)
                    setSelectedId(id)
                  }}
                  canManage={canOrganize}
                  managers={managers.data?.items ?? []}
                />
              ))}
              {archive.hasNextPage ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void archive.fetchNextPage()}
                >
                  Показать ещё из архива
                </Button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
      {!selectedId && query.hasNextPage ? (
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
