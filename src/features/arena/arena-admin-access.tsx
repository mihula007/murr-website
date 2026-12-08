import type { PropsWithChildren } from 'react'
import { useAccess } from '@/app/access'
import { NAV_SECTIONS } from '@/app/navigation'
import { SectionPlaceholder } from '@/features/sections/section-placeholder'

type ArenaSectionId = 'arena-3x3' | 'arena-6x6' | 'arena-hall'

export function ArenaAdminAccess({
  sectionId,
  children,
}: PropsWithChildren<{ sectionId: ArenaSectionId }>) {
  const { role } = useAccess()
  if (role === 'admin') {
    return children
  }

  const section = NAV_SECTIONS.find((candidate) => candidate.id === sectionId)
  if (!section) {
    throw new Error(`Unknown Murr Arena section: ${sectionId}`)
  }

  return <SectionPlaceholder section={section} />
}
