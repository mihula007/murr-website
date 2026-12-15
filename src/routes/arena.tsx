import { createRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { INTERNAL_ROLES } from '@/app/access'
import { RouteGate } from '@/components/route-gate'
import { ArenaPage } from '@/features/arena/arena-page'
import { HallOfFamePage } from '@/features/arena/hall-of-fame-page'
import { rootRoute } from './root'

const arenaSearchSchema = z.object({
  tournament: z.guid().optional().catch(undefined),
})

function ArenaFormatPage({
  format,
  tournamentId,
}: {
  format: '3x3' | '6x6'
  tournamentId?: string | undefined
}) {
  return (
    <RouteGate roles={INTERNAL_ROLES}>
      <ArenaPage format={format} tournamentId={tournamentId} />
    </RouteGate>
  )
}

export const arena3x3Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/arena/3x3',
  validateSearch: arenaSearchSchema,
  component: () => (
    <ArenaFormatPage
      format="3x3"
      tournamentId={arena3x3Route.useSearch({
        select: (search) =>
          'tournament' in search ? search.tournament : undefined,
      })}
    />
  ),
})

export const arena6x6Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/arena/6x6',
  validateSearch: arenaSearchSchema,
  component: () => (
    <ArenaFormatPage
      format="6x6"
      tournamentId={arena6x6Route.useSearch({
        select: (search) =>
          'tournament' in search ? search.tournament : undefined,
      })}
    />
  ),
})

export const arenaHallRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/arena/hall',
  component: () => (
    <RouteGate roles={INTERNAL_ROLES}>
      <HallOfFamePage />
    </RouteGate>
  ),
})
