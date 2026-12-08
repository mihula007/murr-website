import { describe, expect, it } from 'vitest'
import { ACCESS_ROLES, type AccessRole } from '@/app/access'
import {
  NAV_SECTIONS,
  canAccessPath,
  visibleNavigation,
} from '@/app/navigation'

const MEMBER_SECTIONS = [
  'events',
  'kh',
  'votes',
  'roster',
  'publications',
  'market',
  'rating',
  'arena-3x3',
  'arena-6x6',
  'arena-hall',
]
const FORGE_SECTIONS = [
  'yuan',
  'gods',
  'rings',
  'robe',
  'equipment',
  'night-weapon',
  'chienkun',
  'titles',
]
const MANAGER_SECTIONS = [...MEMBER_SECTIONS, 'board']
const OFFICER_SECTIONS = [...MANAGER_SECTIONS, ...FORGE_SECTIONS]

const expected: Record<AccessRole, string[]> = {
  guest: [],
  applicant: [],
  reader: [],
  member: [...MEMBER_SECTIONS, ...FORGE_SECTIONS],
  officer: OFFICER_SECTIONS,
  master: [
    ...MANAGER_SECTIONS,
    ...FORGE_SECTIONS,
    'applications',
    'activity',
    'broadcast',
    'permissions',
  ],
  admin: [
    ...MANAGER_SECTIONS,
    ...FORGE_SECTIONS,
    'applications',
    'activity',
    'broadcast',
    'permissions',
    'admin',
  ],
}

function visibleIds(role: AccessRole) {
  return visibleNavigation(role, []).flatMap((category) =>
    category.sections.map((section) => section.id),
  )
}

describe('visibleNavigation', () => {
  it.each(ACCESS_ROLES)('показывает роли %s разделы по ACL', (role) => {
    expect([...visibleIds(role)].sort()).toEqual([...expected[role]].sort())
  })

  it('не возвращает пустых категорий (HOM-01)', () => {
    for (const role of ACCESS_ROLES) {
      for (const category of visibleNavigation(role)) {
        expect(category.sections.length).toBeGreaterThan(0)
      }
    }
  })

  it('группирует разделы по категориям HOM-02', () => {
    expect(visibleNavigation('guest').map((c) => c.label)).toEqual([])
    expect(visibleNavigation('member').map((c) => c.label)).toEqual([
      'Клан',
      'Сообщество',
      'Калькулятор',
      'Murr Arena',
    ])
    expect(
      NAV_SECTIONS.find((section) => section.id === 'board')?.category,
    ).toBe('management')
    expect(visibleNavigation('member').some((c) => c.id === 'management')).toBe(
      false,
    )
    const officer = visibleNavigation('officer', [
      'applications.review',
      'activity.view_export',
      'broadcasts.send',
    ])
    expect(officer.map((c) => c.label)).toEqual([
      'Клан',
      'Сообщество',
      'Калькулятор',
      'Murr Arena',
      'Управление',
    ])
    expect(officer[4]?.sections.map((s) => s.label)).toEqual([
      'Доска',
      'Заявки',
      'Учёт активности',
      'Рассылка',
    ])
    expect(
      visibleNavigation('admin', [])[4]?.sections.map((s) => s.label),
    ).toContain('Администрирование')
    expect(
      visibleNavigation('master', [])[4]?.sections.map((s) => s.label),
    ).toContain('Мастерка')
  })
})

describe('canAccessPath', () => {
  it('разрешает разделы только перечисленным ролям', () => {
    expect(canAccessPath('guest', '/votes')).toBe(false)
    expect(canAccessPath('reader', '/events')).toBe(false)
    expect(canAccessPath('member', '/votes')).toBe(true)
    expect(canAccessPath('reader', '/kh')).toBe(false)
    expect(canAccessPath('member', '/kh')).toBe(true)
    expect(canAccessPath('member', '/clan/board')).toBe(false)
    expect(canAccessPath('officer', '/clan/board')).toBe(true)
    expect(canAccessPath('member', '/admin')).toBe(false)
    expect(canAccessPath('officer', '/applications', [])).toBe(false)
    expect(
      canAccessPath('officer', '/applications', ['applications.review']),
    ).toBe(true)
    expect(canAccessPath('officer', '/admin')).toBe(false)
    expect(canAccessPath('master', '/applications', [])).toBe(true)
    expect(canAccessPath('master', '/admin')).toBe(false)
    expect(canAccessPath('admin', '/admin')).toBe(true)
  })

  it('не ограничивает пути вне конфигурации разделов', () => {
    expect(canAccessPath('guest', '/')).toBe(true)
    expect(canAccessPath('guest', '/account')).toBe(true)
  })
})

describe('конфигурация разделов', () => {
  it('пути уникальны и начинаются с /', () => {
    const paths = NAV_SECTIONS.map((section) => section.path)
    expect(new Set(paths).size).toBe(paths.length)
    for (const path of paths) {
      expect(path.startsWith('/')).toBe(true)
    }
  })

  it('id разделов уникальны', () => {
    const ids = NAV_SECTIONS.map((section) => section.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('категория Калькулятор', () => {
  it('показывает восемь разделов членам клана и старше', () => {
    expect(
      visibleNavigation('member')
        .find((x) => x.id === 'forge')
        ?.sections.map((x) => x.label),
    ).toEqual([
      'Юани',
      'Боги',
      'Кольца',
      'Плащ',
      'Эквип',
      'Пуха',
      'Мирозданки',
      'Жребия',
    ])
    for (const role of ['member', 'officer', 'master', 'admin'] as const) {
      expect(visibleNavigation(role).some((x) => x.id === 'forge')).toBe(true)
    }
    for (const role of ['guest', 'applicant', 'reader'] as const) {
      expect(visibleNavigation(role).some((x) => x.id === 'forge')).toBe(false)
    }
  })
  it('закрывает прямую ссылку гостям и оставляет заглушку внутренним ролям', () => {
    expect(canAccessPath('guest', '/forge/gods')).toBe(false)
    expect(canAccessPath('applicant', '/forge/gods')).toBe(false)
    expect(canAccessPath('reader', '/forge/gods')).toBe(false)
    expect(canAccessPath('member', '/forge/gods')).toBe(true)
    expect(canAccessPath('guest', '/forge/yuan')).toBe(false)
    expect(canAccessPath('member', '/forge/yuan')).toBe(true)
  })
})
