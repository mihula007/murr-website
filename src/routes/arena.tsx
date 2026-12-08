import { createRoute } from '@tanstack/react-router'
import { INTERNAL_ROLES } from '@/app/access'
import { RouteGate } from '@/components/route-gate'
import { ArenaPage } from '@/features/arena/arena-page'
import { HallOfFamePage } from '@/features/arena/hall-of-fame-page'
import { rootRoute } from './root'

function ArenaFormatPage({ format }: { format: '3x3' | '6x6' }) {
  return (
    <RouteGate roles={INTERNAL_ROLES}>
      <ArenaPage format={format} />
    </RouteGate>
  )
}

export const arena3x3Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/arena/3x3',
  component: () => <ArenaFormatPage format="3x3" />,
})

export const arena6x6Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/arena/6x6',
  component: () => <ArenaFormatPage format="6x6" />,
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
