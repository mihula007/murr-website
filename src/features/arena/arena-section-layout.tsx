import type { PropsWithChildren } from 'react'
import { Link } from '@tanstack/react-router'
import arenaEmblem from '@/assets/arena/emblem.png'

type ArenaSection = '3x3' | '6x6' | 'hall'

const sections: Array<{
  id: ArenaSection
  label: string
  to: '/arena/3x3' | '/arena/6x6' | '/arena/hall'
}> = [
  { id: '3x3', label: '3×3', to: '/arena/3x3' },
  { id: '6x6', label: '6×6', to: '/arena/6x6' },
  { id: 'hall', label: 'Зал славы', to: '/arena/hall' },
]

export function ArenaSectionLayout({
  active,
  children,
}: PropsWithChildren<{ active: ArenaSection }>) {
  return (
    <div className="grid w-full min-w-0 gap-6">
      <header className="flex min-w-0 items-center gap-4 sm:gap-5">
        <img
          src={arenaEmblem}
          alt=""
          className="size-16 shrink-0 object-contain sm:size-20"
        />
        <div className="grid min-w-0 gap-1">
          <p className="m-0 text-xs font-semibold tracking-[0.16em] text-primary uppercase">
            Murr Arena
          </p>
          <p className="m-0 font-heading text-3xl font-bold sm:text-4xl">
            Murr Arena
          </p>
          <p className="m-0 text-sm text-muted-foreground">
            Твоя команда. Твоя тактика. Твоя победа.
          </p>
        </div>
      </header>
      <nav
        aria-label="Разделы Murr Arena"
        className="flex min-w-0 gap-2 overflow-x-auto border-b border-border-strong"
      >
        {sections.map((section) => {
          const selected = section.id === active
          return (
            <Link
              key={section.id}
              to={section.to}
              aria-current={selected ? 'page' : undefined}
              className={`shrink-0 border-b-2 px-4 py-3 text-sm font-semibold whitespace-nowrap no-underline transition-colors ${selected ? 'border-primary bg-primary/5 text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            >
              {section.label}
            </Link>
          )
        })}
      </nav>
      {children}
    </div>
  )
}
