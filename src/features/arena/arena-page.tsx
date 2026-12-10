import { useState } from 'react'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { useForm, useStore } from '@tanstack/react-form'
import { z } from 'zod'
import { ChevronDown, ChevronUp, FilePenLine, Users } from 'lucide-react'
import { hasRole, MANAGER_ROLES, useAccess } from '@/app/access'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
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
import { ArenaAdminAccess } from './arena-admin-access'
import { ArenaSectionLayout } from './arena-section-layout'
import arenaTrophy from '@/assets/arena/trophy.png'
import {
  useArenaEntries,
  useArenaMatches,
  useArenaResponsibleManagers,
  useArenaMatch,
  useArenaRewards,
  useArenaRoster,
  useArenaTeams,
  useArenaTournament,
  useArenaTournaments,
  usePvpAction,
  type PvpTournamentEntry,
  type PvpTournamentListItem,
} from './api'
import { TournamentCreateForm } from './tournament-create-form'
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

function TournamentCard({
  tournament,
  onOpen,
  canManage,
  managers,
}: {
  tournament: PvpTournamentListItem
  onOpen: (id: string) => void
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
          {canManage ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpen(tournament.id)}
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
}: {
  id: string
  onClose: () => void
}) {
  const query = useArenaTournament(id)
  const [editing, setEditing] = useState(false)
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
      {tournament.state === 'team_formation' ? (
        <TeamPanel
          tournamentId={id}
          format={tournament.format as '3x3' | '6x6'}
          teamLimit={tournament.team_limit}
          formation={settings.teamFormation === 'manual' ? 'manual' : 'mpi'}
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
      <div className="grid gap-3 lg:grid-cols-3">
        <section
          className="grid content-start gap-2 rounded-xl border border-border p-3"
          aria-label="Заявки"
        >
          <h3 className="m-0 text-base">Заявки</h3>
          {entries.isPending ? <span>Загрузка…</span> : null}
          {entries.isError ? (
            <span role="alert" className="text-sm text-destructive">
              Не удалось загрузить. Обновите карточку турнира.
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
                  {key === 'character_class' ? (
                    <ArenaClassIcon className={String(row[key])} />
                  ) : (
                    String(row[key])
                  )}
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
      viewportRows={15}
      viewportHeight="calc(15 * 36px + 14 * 8px + 24px)"
      paging={paging}
      showLoadMore={false}
      gridClassName="grid-cols-1"
      stickyHeader={
        <div className="grid h-6 grid-cols-[14px_20px_minmax(36px,1fr)_repeat(5,minmax(25px,auto))_minmax(32px,auto)] items-center gap-0.5 px-2 text-[8px] font-medium leading-none text-muted-foreground sm:grid-cols-[18px_24px_minmax(60px,1fr)_repeat(5,minmax(34px,0.4fr))_minmax(46px,0.55fr)] sm:gap-1 sm:text-[10px]">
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
        <div className="grid h-9 grid-cols-[14px_20px_minmax(36px,1fr)_repeat(5,minmax(25px,auto))_minmax(32px,auto)] items-center gap-0.5 rounded-md bg-secondary/40 px-2 text-[9px] leading-none tabular-nums sm:grid-cols-[18px_24px_minmax(60px,1fr)_repeat(5,minmax(34px,0.4fr))_minmax(46px,0.55fr)] sm:gap-1 sm:text-xs">
          <span className="text-right text-muted-foreground">{number}.</span>
          <ArenaClassIcon className={entry.character_class} compact />
          <span className="truncate font-medium">{entry.character_name}</span>
          {stats.map(({ key, label }) => (
            <span key={key} className="min-w-0 truncate text-center">
              <span className="sr-only">{label}: </span>
              {entry[key] == null ? '—' : entry[key]}
            </span>
          ))}
          <strong className="truncate text-right">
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
function TeamPanel({
  tournamentId,
  format,
  teamLimit,
  formation,
}: {
  tournamentId: string
  format: '3x3' | '6x6'
  teamLimit: number
  formation: 'mpi' | 'manual'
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
      {formation === 'mpi' ? (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            Создайте свою команду как капитан или подайте заявку в открытую.
            Команда действует только в этом турнире.
          </p>
          <TeamCreateForm
            tournamentId={tournamentId}
            onCreate={(name) => create.mutateAsync({ tournamentId, name })}
            pending={create.isPending}
          />
        </>
      ) : null}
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
            {formation === 'mpi' ? (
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
            ) : null}
          </li>
        ))}
      </ul>
      {rows.length === 0 && !teams.isPending ? (
        <p className="m-0 text-sm text-muted-foreground">Команд пока нет.</p>
      ) : null}
      {formation === 'mpi' && canOrganize && canStartDraft ? (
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
      {formation === 'mpi' && rows.length === 0 && !teams.isPending ? (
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
      {formation === 'mpi' ? (
        <Button
          type="button"
          variant="secondary"
          disabled={freeze.isPending}
          onClick={() => void freeze.mutateAsync({ tournamentId })}
        >
          Зафиксировать MPI по профилям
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
    <ArenaSectionLayout active={format}>
      <ArenaAdminAccess
        sectionId={format === '3x3' ? 'arena-3x3' : 'arena-6x6'}
      >
        <ArenaPageContent format={format} />
      </ArenaAdminAccess>
    </ArenaSectionLayout>
  )
}

function ArenaPageContent({ format }: { format: '3x3' | '6x6' }) {
  const { role, hasOfficerPermission } = useAccess()
  const query = useArenaTournaments(format)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [createDirty, setCreateDirty] = useState(false)
  const [hideCreateConfirmationOpen, setHideCreateConfirmationOpen] =
    useState(false)
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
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
        {canOrganize ? (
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
      {canOrganize && createOpen ? (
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
            canManage={canOrganize}
            managers={managers.data?.items ?? []}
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
