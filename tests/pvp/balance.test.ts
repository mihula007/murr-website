import { describe, expect, it } from 'vitest'
import { balanceEntries } from '../../supabase/functions/_shared/pvp/algorithms/balance.ts'

const players = [
  { id: 'a', mpi: 1000, characterClass: 'Маг', roles: ['ДД'] },
  { id: 'b', mpi: 900, characterClass: 'Маг', roles: ['ДД'] },
  { id: 'c', mpi: 800, characterClass: 'Танк', roles: ['Танк'] },
  { id: 'd', mpi: 700, characterClass: 'Жрец', roles: ['Поддержка'] },
  { id: 'e', mpi: 600, characterClass: 'Лучник', roles: ['ДД'] },
]

describe('balanced team preview', () => {
  it('is reproducible and keeps locked players in their team', () => {
    const entries = [
      ...players,
      {
        id: 'locked',
        mpi: 650,
        characterClass: 'Воин',
        roles: ['Контроль'],
        lockedTeamId: 'team-2',
      },
    ]
    const first = balanceEntries(entries, { teamCount: 2, teamSize: 3 }, 42)
    const second = balanceEntries(entries, { teamCount: 2, teamSize: 3 }, 42)
    expect(first.teams).toEqual(second.teams)
    expect(first.teams['team-2']).toContain('locked')
    expect(first.teams['team-1']?.length).toBeLessThanOrEqual(3)
  })

  it('reports role gaps and imperfect balance instead of hiding them', () => {
    const result = balanceEntries(
      players,
      {
        teamCount: 2,
        teamSize: 3,
        requiredRoles: ['Поддержка', 'Танк'],
      },
      7,
    )
    expect(result.warnings.length).toBeGreaterThan(0)
    expect(result.differencePercent).toBeGreaterThanOrEqual(0)
  })

  it('does not replace missing MPI with a made-up average', () => {
    const result = balanceEntries(
      [
        { id: 'known', mpi: 1000, characterClass: 'Маг', roles: [] },
        { id: 'missing-a', mpi: null, characterClass: 'Танк', roles: [] },
        { id: 'missing-b', mpi: null, characterClass: 'Жрец', roles: [] },
        { id: 'other', mpi: 800, characterClass: 'Лучник', roles: [] },
      ],
      { teamCount: 2, teamSize: 2 },
      11,
    )
    expect(result.sums['team-1']! + result.sums['team-2']!).toBe(1800)
    expect(result.warnings).toContain(
      'Для части игроков MPI неполный; баланс учитывает только известные значения.',
    )
  })
})
