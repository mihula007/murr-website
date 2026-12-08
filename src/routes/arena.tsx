import { createRoute } from '@tanstack/react-router'
import { INTERNAL_ROLES } from '@/app/access'
import { RouteGate } from '@/components/route-gate'
import { rootRoute } from './root'

function ArenaFormatPage({ format }: { format: '3x3' | '6x6' }) {
  return (
    <RouteGate roles={INTERNAL_ROLES}>
      <section className="space-y-4">
        <h1 className="text-3xl">PvP активности {format.replace('x', '×')}</h1>
        <p className="text-muted-foreground">
          Турниры и матчи формата {format.replace('x', '×')}.
        </p>
      </section>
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
