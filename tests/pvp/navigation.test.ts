import { describe, expect, it } from 'vitest'
import { ACCESS_ROLES } from '@/app/access'
import {
  canAccessPath,
  canManageArena,
  visibleNavigation,
} from '@/app/navigation'
import { sectionRoutes } from '@/routes/sections'

describe('Murr Arena navigation', () => {
  it('shows all three Murr Arena sections only to clan members', () => {
    for (const role of ACCESS_ROLES) {
      const arena = visibleNavigation(role, ['pvp.manage']).find(
        (category) => category.id === 'arena',
      )
      expect(arena?.sections.map((section) => section.path) ?? []).toEqual(
        ['member', 'officer', 'master', 'admin'].includes(role)
          ? ['/arena/3x3', '/arena/6x6', '/arena/hall']
          : [],
      )
    }
  })

  it('protects Arena routes and organizer permission from other roles', () => {
    for (const role of ACCESS_ROLES) {
      for (const path of ['/arena/3x3', '/arena/6x6', '/arena/hall']) {
        expect(canAccessPath(role, path, [])).toBe(
          ['member', 'officer', 'master', 'admin'].includes(role),
        )
      }
    }
    expect(canManageArena('officer', [])).toBe(false)
    expect(canManageArena('officer', ['pvp.manage'])).toBe(true)
    expect(canManageArena('master', [])).toBe(true)
    expect(canManageArena('admin', [])).toBe(true)
  })

  it('does not also register the standalone hall as a placeholder route', () => {
    expect(
      sectionRoutes.map((route) => (route.options as { path?: string }).path),
    ).not.toContain('/arena/hall')
  })
})
