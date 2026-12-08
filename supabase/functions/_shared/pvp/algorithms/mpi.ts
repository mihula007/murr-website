export const MPI_FORMULA_VERSION = 'mpi-v1' as const

export const MPI_STAT_KEYS = ['pa', 'pz', 'bu', 'bd', 'hp'] as const
export type MpiStatKey = (typeof MPI_STAT_KEYS)[number]
export type MpiStats = Partial<Record<MpiStatKey, number | null>>
export type MpiWeights = Record<MpiStatKey, number>
export type ClassBaselines = Record<string, Partial<Record<MpiStatKey, number>>>

export const DEFAULT_MPI_WEIGHTS: MpiWeights = {
  pa: 0.25,
  pz: 0.25,
  bu: 0.1,
  bd: 0.3,
  hp: 0.1,
}

type BaselineInput = Partial<Record<MpiStatKey, number>> | ClassBaselines

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const center = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? ((sorted[center - 1] ?? 0) + (sorted[center] ?? 0)) / 2
    : (sorted[center] ?? 0)
}

export function computeClassBaselines(
  roster: ReadonlyArray<{ characterClass: string; stats: MpiStats }>,
): ClassBaselines {
  const valuesByClass = new Map<string, Map<MpiStatKey, number[]>>()
  for (const entry of roster) {
    const byKey = valuesByClass.get(entry.characterClass) ?? new Map()
    for (const key of MPI_STAT_KEYS) {
      const value = entry.stats[key]
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        const values = byKey.get(key) ?? []
        values.push(value)
        byKey.set(key, values)
      }
    }
    valuesByClass.set(entry.characterClass, byKey)
  }

  const result: ClassBaselines = {}
  for (const [characterClass, byKey] of valuesByClass) {
    const baseline: Partial<Record<MpiStatKey, number>> = {}
    for (const [key, values] of byKey) {
      baseline[key] = median(values)
    }
    result[characterClass] = baseline
  }
  return result
}

function normalizeWeights(weights: MpiWeights): MpiWeights {
  const valid = MPI_STAT_KEYS.map((key) => {
    const value = weights[key]
    return Number.isFinite(value) && value > 0 ? value : 0
  })
  const total = valid.reduce((sum, value) => sum + value, 0)
  if (total <= 0) {
    throw new Error('Веса MPI должны иметь положительную сумму')
  }
  return Object.fromEntries(
    MPI_STAT_KEYS.map((key, index) => [key, (valid[index] ?? 0) / total]),
  ) as MpiWeights
}

function getBaseline(
  baselines: BaselineInput,
  characterClass: string | undefined,
  key: MpiStatKey,
) {
  if (characterClass && characterClass in baselines) {
    return (baselines as ClassBaselines)[characterClass]?.[key]
  }
  return (baselines as Partial<Record<MpiStatKey, number>>)[key]
}

export function calculateMpi(
  stats: MpiStats,
  baselines: BaselineInput,
  weights: MpiWeights = DEFAULT_MPI_WEIGHTS,
  characterClass?: string,
) {
  const normalizedWeights = normalizeWeights(weights)
  const missingFields: MpiStatKey[] = []
  const invalidBaselines: MpiStatKey[] = []
  let total = 0
  let usedWeight = 0

  for (const key of MPI_STAT_KEYS) {
    const value = stats[key]
    const baseline = getBaseline(baselines, characterClass, key)
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      missingFields.push(key)
      continue
    }
    if (
      typeof baseline !== 'number' ||
      !Number.isFinite(baseline) ||
      baseline <= 0
    ) {
      invalidBaselines.push(key)
      continue
    }
    const weight = normalizedWeights[key]
    total += (value / baseline) * weight
    usedWeight += weight
  }

  return {
    score: usedWeight > 0 ? (total / usedWeight) * 1000 : null,
    formulaVersion: MPI_FORMULA_VERSION,
    normalizedWeights,
    missingFields,
    invalidBaselines,
  }
}
