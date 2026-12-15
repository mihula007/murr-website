import { PackageOpen, Sparkles } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useAccess } from '@/app/access'
import { ErrorState } from '@/components/states/error-state'
import { LoadingState } from '@/components/states/loading-state'
import { PageHeader } from '@/components/states/page-header'
import { pagingOf } from '@/components/virtual-list'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSession } from '@/features/auth/session'
import {
  KH_BUYOUT_IDS,
  KH_REGULAR_IDS,
  type KhQueueEntry,
  type KhQueueId,
} from '@contracts/kh'
import {
  useIssueKhReward,
  useJoinKhQueue,
  useKhQueues,
  useLeaveKhQueue,
  useKhQueueSettings,
  useRemoveKhQueueEntry,
  useSetKhMark,
  useSetKhQueueLimit,
  useSetKhQueueRepeat,
} from './api'
import { KhAddMemberDialog } from './kh-add-member-dialog'
import { KhQueueBoard, type KhQueueBoardData } from './kh-queue-board'
import { KhHistoryPanel } from './kh-history-panel'
import { KhManagementPanel } from './kh-management-panel'
import { KhMarksPanel } from './kh-marks-panel'
import { KhSetMarkDialog } from './kh-set-mark-dialog'

export function KhQueuesPage() {
  const { role, hasOfficerPermission } = useAccess()
  const session = useSession()
  const queues = useKhQueues()
  const settings = useKhQueueSettings()
  const join = useJoinKhQueue()
  const leave = useLeaveKhQueue()
  const issue = useIssueKhReward()
  const remove = useRemoveKhQueueEntry()
  const repeat = useSetKhQueueRepeat()
  const setLimit = useSetKhQueueLimit()
  const setMark = useSetKhMark()
  const [tab, setTab] = useState('queues')
  const [addingQueue, setAddingQueue] = useState<KhQueueId | null>(null)
  const [markingEntry, setMarkingEntry] = useState<{
    queueKey: KhQueueId
    entry: KhQueueEntry
  } | null>(null)
  const canViewHistory = role === 'admin' || role === 'master'
  const canManageLimit =
    canViewHistory || hasOfficerPermission('kh.configure_limit')
  const joinFailedUnexpectedly =
    join.isError && join.error.code !== 'state_conflict'

  if (queues.isPending || settings.isPending) {
    return <LoadingState label="Загружаем очереди КХ…" />
  }
  if (queues.isError || settings.isError || !queues.data || !settings.data) {
    return (
      <ErrorState
        title="Не удалось загрузить очереди КХ"
        onRetry={() => void queues.refetch()}
      />
    )
  }
  const paging = pagingOf(queues)
  const data = queues.data as KhQueueBoardData
  const settingData = settings.data
  const queueBoard = (queueKeys: readonly KhQueueId[]) => (
    <KhQueueBoard
      queueKeys={queueKeys}
      queues={data}
      accessRole={role}
      {...(session.session ? { userId: session.session.user.id } : {})}
      paging={paging}
      maxActiveQueues={settingData.maxActiveQueues}
      activeQueueCount={settingData.activeQueueCount}
      limitedQueueKeys={settingData.limitedQueueKeys}
      canManageLimit={canManageLimit}
      settingsUpdating={setLimit.isPending}
      onLimitQueueChange={(queueKey, enabled) => {
        const limitedQueueKeys = enabled
          ? [...settingData.limitedQueueKeys, queueKey]
          : settingData.limitedQueueKeys.filter((key) => key !== queueKey)
        setLimit.mutate({
          maxActiveQueues: Math.min(
            settingData.maxActiveQueues,
            limitedQueueKeys.length,
          ),
          limitedQueueKeys,
        })
      }}
      onJoin={(queueKey) => join.mutate({ queueKey })}
      onLeave={(queueKey, entryId) => leave.mutate({ queueKey, entryId })}
      onIssue={(queueKey, entryId) => issue.mutate({ queueKey, entryId })}
      onRemove={(queueKey, entryId) => remove.mutate({ queueKey, entryId })}
      onAddMember={(queueKey) => setAddingQueue(queueKey)}
      onToggleMark={(queueKey, entry, markId) => {
        const target = entry.userId
          ? { kind: 'profile' as const, userId: entry.userId }
          : { kind: 'entry' as const, entryId: entry.id }
        if (markId) {
          setMark.mutate({ target, marked: false, markId })
        } else {
          setMarkingEntry({ queueKey, entry })
        }
      }}
      onRepeat={(queueKey, entryId, autoRejoin) =>
        repeat.mutateAsync({ queueKey, entryId, autoRejoin })
      }
    />
  )
  const hero = (tabs?: ReactNode) => (
    <section
      data-testid="kh-hero"
      className="relative isolate min-w-0 overflow-hidden rounded-2xl border border-border-accent/75 bg-surface-from shadow-xl"
    >
      <img
        aria-hidden="true"
        alt=""
        src="/kh-rewards/kh-hall-background.png"
        className="absolute inset-0 size-full object-cover object-center opacity-45"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-90 from-background/95 via-background/75 to-background/60"
      />
      <div className="relative z-10 flex min-w-0 flex-col gap-4 p-4 sm:gap-5 sm:p-6">
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <PageHeader
            className="mb-0 min-w-0 flex-1 items-start gap-0"
            title={
              <span className="group/kh-hero flex min-w-0 items-center gap-3">
                <span className="relative grid size-14 shrink-0 place-items-center rounded-2xl border border-primary/60 bg-linear-145/srgb from-primary/30 to-surface-to/90 text-highlight shadow-lg transition-[transform,box-shadow] duration-300 group-hover/kh-hero:-translate-y-1 group-hover/kh-hero:rotate-3 group-hover/kh-hero:shadow-xl motion-reduce:transition-none">
                  <PackageOpen
                    aria-hidden="true"
                    className="size-8 drop-shadow-sm"
                  />
                  <Sparkles
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 size-5 animate-pulse text-highlight drop-shadow-glow motion-reduce:animate-none"
                  />
                </span>
                <span className="min-w-0 break-words">Очередь наград КХ</span>
              </span>
            }
            description="Нажмите на свободный слот, чтобы встать в очередь на награду. Свою запись можно убрать до выдачи."
          />
          {canManageLimit ? (
            <KhManagementPanel
              value={settingData.maxActiveQueues}
              maxAllowed={settingData.limitedQueueKeys.length}
              onSave={(maxActiveQueues) => setLimit.mutate({ maxActiveQueues })}
            />
          ) : null}
        </div>
        {tabs}
      </div>
    </section>
  )
  return (
    <div className="[overflow-anchor:none] space-y-7">
      {joinFailedUnexpectedly ||
      leave.isError ||
      issue.isError ||
      remove.isError ||
      repeat.isError ||
      setLimit.isError ? (
        <ErrorState
          title="Не удалось обновить очередь"
          message="Изменение не сохранено. Обновите список и попробуйте ещё раз."
          onRetry={() => void queues.refetch()}
        />
      ) : null}
      {paging.loadError ? (
        <ErrorState
          title="Не удалось загрузить продолжение очереди"
          onRetry={paging.onLoadMore}
        />
      ) : null}
      <Tabs value={tab} onValueChange={setTab}>
        {hero(
          <div className="min-w-0 border-t border-border-accent/60 pt-3">
            <TabsList
              aria-label="Раздел КХ"
              className="max-w-full flex-wrap overflow-visible border-0"
            >
              <TabsTrigger value="queues">Очередь</TabsTrigger>
              <TabsTrigger value="buyout">Выкуп</TabsTrigger>
              {canViewHistory ? (
                <TabsTrigger value="history">История выдачи</TabsTrigger>
              ) : null}
              {canViewHistory ? (
                <TabsTrigger value="marks">Отметки</TabsTrigger>
              ) : null}
            </TabsList>
          </div>,
        )}
        <TabsContent value="queues">{queueBoard(KH_REGULAR_IDS)}</TabsContent>
        <TabsContent value="buyout">
          <div
            className={
              canViewHistory
                ? 'grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]'
                : undefined
            }
          >
            {queueBoard(KH_BUYOUT_IDS)}
            {canViewHistory ? (
              <section aria-label="История выкупа" className="min-w-0">
                <h2 className="text-sm leading-5 text-muted-foreground">
                  История выкупа
                </h2>
                <KhHistoryPanel queueKeys={KH_BUYOUT_IDS} compact />
              </section>
            ) : null}
          </div>
        </TabsContent>
        {canViewHistory ? (
          <TabsContent value="history">
            <KhHistoryPanel queueKeys={KH_REGULAR_IDS} />
          </TabsContent>
        ) : null}
        {canViewHistory ? (
          <TabsContent value="marks">
            <KhMarksPanel />
          </TabsContent>
        ) : null}
      </Tabs>
      {canViewHistory && addingQueue ? (
        <KhAddMemberDialog
          key={addingQueue}
          queueKey={addingQueue}
          open
          onOpenChange={(open) => {
            if (!open) {
              setAddingQueue(null)
            }
          }}
        />
      ) : null}
      {canViewHistory && markingEntry ? (
        <KhSetMarkDialog
          key={`${markingEntry.queueKey}:${markingEntry.entry.id}`}
          queueKey={markingEntry.queueKey}
          entry={markingEntry.entry}
          open
          onOpenChange={(open) => {
            if (!open) {
              setMarkingEntry(null)
            }
          }}
        />
      ) : null}
    </div>
  )
}
