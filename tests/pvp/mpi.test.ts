import { describe, expect, it } from 'vitest'
import {
  calculateMpi,
  computeClassBaselines,
  DEFAULT_MPI_WEIGHTS,
} from '../../supabase/functions/_shared/pvp/algorithms/mpi.ts'

describe('Murr Player Index', () => {
  it('uses medians per class and ignores missing stat values', () => {
    const baselines = computeClassBaselines([
      { characterClass: 'Маг', stats: { pa: 100, pz: 80 } },
      { characterClass: 'Маг', stats: { pa: 200, pz: 120 } },
      { characterClass: 'Маг', stats: { pa: 300, pz: null } },
    ])
    expect(baselines['Маг']).toEqual({ pa: 200, pz: 100 })
    expect(
      computeClassBaselines([
        { characterClass: 'Воин', stats: { pa: 100 } },
        { characterClass: 'Воин', stats: { pa: 200 } },
      ])['Воин']?.pa,
    ).toBe(150)
  })

  it('calculates the weighted normalized score and records incomplete data', () => {
    const result = calculateMpi(
      { pa: 200, pz: 100, bu: 100, bd: 300, hp: 100 },
      { pa: 200, pz: 100, bu: 100, bd: 300, hp: 100 },
      DEFAULT_MPI_WEIGHTS,
    )
    expect(result.score).toBe(1000)
    expect(result.formulaVersion).toBe('mpi-v1')

    const incomplete = calculateMpi(
      { pa: 200, pz: null, bu: 100, bd: 300, hp: 100 },
      { pa: 200, pz: 100, bu: 100, bd: 300, hp: 100 },
      DEFAULT_MPI_WEIGHTS,
    )
    expect(incomplete.missingFields).toContain('pz')
    expect(incomplete.score).toBeCloseTo(1000)
  })

  it('excludes a component when its baseline is zero without dividing by zero', () => {
    const result = calculateMpi(
      { pa: 500, pz: 100, bu: 100, bd: 300, hp: 100 },
      { pa: 0, pz: 100, bu: 100, bd: 300, hp: 100 },
      DEFAULT_MPI_WEIGHTS,
    )
    expect(result.score).toBe(1000)
    expect(result.invalidBaselines).toContain('pa')
  })

  it('normalizes valid custom weights to a total of one', () => {
    const result = calculateMpi(
      { pa: 1, pz: 1, bu: 1, bd: 1, hp: 1 },
      { pa: 1, pz: 1, bu: 1, bd: 1, hp: 1 },
      { pa: 2, pz: 2, bu: 1, bd: 3, hp: 1 },
    )
    expect(
      Object.values(result.normalizedWeights).reduce((a, b) => a + b, 0),
    ).toBeCloseTo(1)
    expect(result.normalizedWeights.bd).toBeCloseTo(3 / 9)
    expect(result.score).toBe(1000)
  })
})
