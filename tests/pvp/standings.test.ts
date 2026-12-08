import { describe, expect, it } from 'vitest'
import { computeStandings } from '../../supabase/functions/_shared/pvp/algorithms/standings.ts'

describe('official tournament standings', () => {
  it('uses points, head-to-head and round difference in the published order', () => {
    const result = computeStandings(
      ['a', 'b', 'c'],
      [
        {
          teamAId: 'a',
          teamBId: 'b',
          winnerTeamId: 'a',
          roundsA: 2,
          roundsB: 1,
        },
        {
          teamAId: 'b',
          teamBId: 'c',
          winnerTeamId: 'b',
          roundsA: 2,
          roundsB: 0,
        },
        {
          teamAId: 'c',
          teamBId: 'a',
          winnerTeamId: 'c',
          roundsA: 2,
          roundsB: 1,
        },
      ],
      [
        'points',
        'head_to_head',
        'round_difference',
        'rounds_won',
        'additional_match',
      ],
    )
    expect(result.rows.map((row) => row.teamId)).toEqual(['b', 'a', 'c'])
    expect(result.rows[0]).toMatchObject({
      played: 2,
      wins: 1,
      losses: 1,
      points: 3,
    })
  })

  it('does not count unapproved matches and marks unresolved ties for another match', () => {
    const result = computeStandings(
      ['a', 'b'],
      [
        {
          teamAId: 'a',
          teamBId: 'b',
          winnerTeamId: 'a',
          roundsA: 2,
          roundsB: 0,
          approved: false,
        },
      ],
      ['points', 'round_difference', 'rounds_won', 'additional_match'],
    )
    expect(result.rows.every((row) => row.played === 0)).toBe(true)
    expect(result.additionalMatchTeams).toEqual(['a', 'b'])
  })

  it('uses head-to-head before round difference when points are tied', () => {
    const result = computeStandings(
      ['a', 'b', 'c', 'd', 'e'],
      [
        {
          teamAId: 'a',
          teamBId: 'b',
          winnerTeamId: 'a',
          roundsA: 2,
          roundsB: 1,
        },
        {
          teamAId: 'a',
          teamBId: 'c',
          winnerTeamId: 'c',
          roundsA: 0,
          roundsB: 2,
        },
        {
          teamAId: 'b',
          teamBId: 'c',
          winnerTeamId: 'b',
          roundsA: 2,
          roundsB: 0,
        },
        {
          teamAId: 'a',
          teamBId: 'd',
          winnerTeamId: 'a',
          roundsA: 2,
          roundsB: 0,
        },
        {
          teamAId: 'b',
          teamBId: 'e',
          winnerTeamId: 'b',
          roundsA: 2,
          roundsB: 0,
        },
      ],
      ['points', 'head_to_head', 'round_difference', 'rounds_won'],
    )
    expect(result.rows.slice(0, 2).map((row) => row.teamId)).toEqual(['a', 'b'])
  })
})
