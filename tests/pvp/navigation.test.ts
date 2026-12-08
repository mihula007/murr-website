import { describe, expect, it } from 'vitest'
import { ACCESS_ROLES } from '@/app/access'
import {
  canAccessPath,
  canManageArena,
  visibleNavigation,
} from '@/app/navigation'

describe('Murr Arena navigation', () => {
  it('shows only 3×3 and 6×6 Arena sections to clan members', () => {
    for (const role of ACCESS_ROLES) {
      const arena = visibleNavigation(role, ['pvp.manage']).find(
        (category) => category.id === 'arena',
      )
      expect(arena?.sections.map((section) => section.path) ?? []).toEqual(
        ['member', 'officer', 'master', 'admin'].includes(role)
          ? ['/arena/3x3', '/arena/6x6']
          : [],
      )
    }
  })

  it('protects Arena routes and organizer permission from other roles', () => {
    for (const role of ACCESS_ROLES) {
      for (const path of ['/arena/3x3', '/arena/6x6']) {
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
})
