import { describe, expect, it } from 'vitest'
import {
  generateRoundRobin,
  generateSingleElimination,
  generateGroupsPlayoffs,
} from '../../supabase/functions/_shared/pvp/algorithms/schedule.ts'

const teams = ['a', 'b', 'c', 'd', 'e']

describe('tournament schedules', () => {
  it('creates every round-robin pairing once and rests one team on odd rounds', () => {
    const schedule = generateRoundRobin(teams)
    expect(schedule).toHaveLength(10)
    expect(
      new Set(
        schedule.map((match) =>
          [match.teamAId, match.teamBId].sort().join(':'),
        ),
      ).size,
    ).toBe(10)
    const rounds = new Map<number, string[]>()
    for (const match of schedule) {
      const round = rounds.get(match.roundNo) ?? []
      round.push(match.teamAId!, match.teamBId!)
      rounds.set(match.roundNo, round)
    }
    for (const participants of rounds.values()) {
      expect(new Set(participants).size).toBe(participants.length)
    }
  })

  it('includes first-round BYEs and future bracket slots for an arbitrary field', () => {
    const schedule = generateSingleElimination(teams, { thirdPlace: true })
    expect(schedule.filter((match) => match.roundNo === 1)).toHaveLength(4)
    expect(
      schedule.filter(
        (match) => match.roundNo === 1 && (!match.teamAId || !match.teamBId),
      ),
    ).toHaveLength(3)
    expect(
      schedule.filter(
        (match) => match.roundNo === 1 && match.teamAId && match.teamBId,
      ),
    ).toHaveLength(1)
    expect(schedule.some((match) => match.stage === 'third_place')).toBe(true)
    expect(
      schedule
        .filter((match) => match.roundNo > 1)
        .every((match) => !match.teamAId && !match.teamBId),
    ).toBe(true)
  })

  it('supports common bracket sizes and assigns every entrant once in round one', () => {
    for (const teamCount of [2, 3, 4, 8, 16]) {
      const field = Array.from(
        { length: teamCount },
        (_, index) => `team-${index}`,
      )
      const schedule = generateSingleElimination(field, { seed: 42 })
      const firstRound = schedule.filter((match) => match.roundNo === 1)
      const bracketSize = 2 ** Math.ceil(Math.log2(teamCount))
      expect(firstRound).toHaveLength(bracketSize / 2)
      expect(
        firstRound
          .flatMap((match) => [match.teamAId, match.teamBId])
          .filter(Boolean)
          .sort(),
      ).toEqual([...field].sort())
      expect(schedule).toHaveLength(bracketSize - 1)
      const withThirdPlace = generateSingleElimination(field, {
        seed: 42,
        thirdPlace: true,
      })
      expect(
        withThirdPlace.filter((match) => match.stage === 'elimination'),
      ).toEqual(schedule)
      expect(
        withThirdPlace.filter((match) => match.stage === 'third_place'),
      ).toHaveLength(teamCount < 4 ? 0 : 1)
    }
  })

  it('distributes groups evenly and schedules each group plus playoff placeholder', () => {
    const result = generateGroupsPlayoffs(teams, {
      groupCount: 2,
      qualifiersPerGroup: 2,
    })
    expect(result.groups).toEqual({
      group1: ['a', 'c', 'e'],
      group2: ['b', 'd'],
    })
    expect(
      result.matches.some((match) => match.stage.startsWith('group-')),
    ).toBe(true)
    expect(result.matches.some((match) => match.stage === 'playoff')).toBe(true)
  })
})
