export const MPI_FORMULA_VERSION = 'mpi-v2' as const

export const MPI_STAT_KEYS = ['pa', 'pz', 'bu', 'bd', 'hp'] as const
export type MpiStatKey = (typeof MPI_STAT_KEYS)[number]
export type MpiStats = Partial<Record<MpiStatKey, number | null>>
type MpiStatsInput = Partial<Record<MpiStatKey, number | string | null>>
export type MpiWeights = Record<MpiStatKey, number>
export type ClassBaselines = Record<string, Partial<Record<MpiStatKey, number>>>

export const DEFAULT_MPI_WEIGHTS: MpiWeights = {
  pa: 0.25,
  pz: 0.25,
  bu: 0.1,
  bd: 0.3,
  hp: 0.1,
}

export type MpiFormulaConfig = {
  formulaVersion: typeof MPI_FORMULA_VERSION
  weights: MpiWeights
  classBaselines: ClassBaselines
}

type BaselineInput = Partial<Record<MpiStatKey, number>> | ClassBaselines

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const center = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? ((sorted[center - 1] ?? 0) + (sorted[center] ?? 0)) / 2
    : (sorted[center] ?? 0)
}

function numericValue(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return undefined
  }
  if (value === '') {
    return undefined
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

export function normalizeMpiStats(stats: MpiStatsInput): MpiStats {
  const result: MpiStats = {}
  for (const key of MPI_STAT_KEYS) {
    const value = stats[key]
    if (value === null) {
      result[key] = null
      continue
    }
    const parsed = numericValue(value)
    if (parsed !== undefined) {
      result[key] = parsed
    }
  }
  return result
}

export function computeClassBaselines(
  roster: ReadonlyArray<{ characterClass: string; stats: MpiStats }>,
): ClassBaselines {
  const valuesByClass = new Map<string, Map<MpiStatKey, number[]>>()
  for (const entry of roster) {
    const byKey = valuesByClass.get(entry.characterClass) ?? new Map()
    for (const key of MPI_STAT_KEYS) {
      const value = numericValue(entry.stats[key])
      if (value !== undefined) {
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
  const normalizedWeights = weights
  const missingFields: MpiStatKey[] = []
  const invalidBaselines: MpiStatKey[] = []
  let total = 0
  let hasUsableComponent = false

  for (const key of MPI_STAT_KEYS) {
    const value = numericValue((stats as MpiStatsInput)[key])
    const baseline = getBaseline(baselines, characterClass, key)
    if (value === undefined) {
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
    hasUsableComponent = true
    total += (value / baseline) * weight
  }

  return {
    score: hasUsableComponent ? total * 1000 : null,
    formulaVersion: MPI_FORMULA_VERSION,
    normalizedWeights,
    missingFields,
    invalidBaselines,
  }
}
