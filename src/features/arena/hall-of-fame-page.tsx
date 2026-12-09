import { useState } from 'react'
import { EmptyState } from '@/components/states/empty-state'
import { ErrorState } from '@/components/states/error-state'
import { LoadingState } from '@/components/states/loading-state'
import { Select } from '@/components/ui/select'
import { Panel } from '@/components/ui/surfaces'
import { pagingOf, VirtualList } from '@/components/virtual-list'
import { useArenaHallOfFame, type PvpHallOfFameEntry } from './api'
import { ArenaAdminAccess } from './arena-admin-access'
import { ArenaSectionLayout } from './arena-section-layout'

type HallFormat = 'all' | '3x3' | '6x6'

const formatOptions = [
  { value: 'all', label: 'Все форматы' },
  { value: '3x3', label: '3×3' },
  { value: '6x6', label: '6×6' },
]

export function HallOfFamePage() {
  return (
    <ArenaSectionLayout active="hall">
      <ArenaAdminAccess sectionId="arena-hall">
        <HallOfFameContent />
      </ArenaAdminAccess>
    </ArenaSectionLayout>
  )
}

function HallOfFameContent() {
  const [format, setFormat] = useState<HallFormat>('all')
  const query = useArenaHallOfFame(format)
  const rows = query.data?.pages.flatMap((page) => page.items) ?? []

  let content
  if (query.isPending) {
    content = <LoadingState label="Загружаем зал славы…" />
  } else if (query.isError) {
    content = <ErrorState onRetry={() => void query.refetch()} />
  } else if (rows.length === 0) {
    content = (
      <EmptyState
        title="Призовых мест пока нет"
        description="Здесь появятся итоги завершённых турниров Murr Arena."
      />
    )
  } else {
    content = (
      <VirtualList<PvpHallOfFameEntry>
        label="Призовые места Murr Arena"
        items={rows}
        getKey={(row) => row.id}
        estimateSize={96}
        paging={pagingOf(query)}
        renderItem={(row) => (
          <Panel className="flex min-w-0 flex-wrap items-center justify-between gap-3 p-4">
            <div className="grid min-w-0 gap-1">
              <span className="font-semibold">
                {row.place} место · {row.team_name}
              </span>
              <span className="break-words text-sm text-muted-foreground">
                {row.tournament_title}
              </span>
            </div>
            <span className="shrink-0 rounded-full bg-secondary px-3 py-1 text-sm">
              {row.format.replace('x', '×')}
            </span>
          </Panel>
        )}
      />
    )
  }

  return (
    <div className="grid w-full gap-6">
      <div className="grid gap-1">
        <h1 className="m-0 text-3xl sm:text-4xl">Зал славы</h1>
        <p className="m-0 text-sm text-muted-foreground">
          Призовые места и победители завершённых турниров Murr Arena.
        </p>
      </div>
      <section className="grid gap-3">
        <Select
          aria-label="Формат результатов"
          value={format}
          onValueChange={(value) => setFormat(value as HallFormat)}
          options={formatOptions}
          className="max-w-xs"
        />
        {content}
      </section>
    </div>
  )
}
