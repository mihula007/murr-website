export type BalanceEntry = {
  id: string
  mpi: number | null
  characterClass: string
  roles: readonly string[]
  lockedTeamId?: string
}

export type BalanceConstraints = {
  teamCount: number
  teamSize: number
  requiredRoles?: readonly string[]
}

export type BalancePreview = {
  teams: Record<string, string[]>
  sums: Record<string, number>
  differencePercent: number
  unassigned: string[]
  warnings: string[]
}

function seededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

export function balanceEntries(
  entries: readonly BalanceEntry[],
  constraints: BalanceConstraints,
  seed: number,
): BalancePreview {
  const teamIds = Array.from(
    { length: Math.max(0, Math.floor(constraints.teamCount)) },
    (_, index) => `team-${index + 1}`,
  )
  const teams = Object.fromEntries(teamIds.map((id) => [id, [] as string[]]))
  const sums = Object.fromEntries(teamIds.map((id) => [id, 0]))
  const roster = new Map(entries.map((entry) => [entry.id, entry]))
  const warnings: string[] = []
  const unassigned: string[] = []
  const validMpis = entries.flatMap((entry) =>
    typeof entry.mpi === 'number' &&
    Number.isFinite(entry.mpi) &&
    entry.mpi >= 0
      ? [entry.mpi]
      : [],
  )
  const fallbackMpi = validMpis.length
    ? validMpis.reduce((sum, value) => sum + value, 0) / validMpis.length
    : 0
  const scoreOf = (entry: BalanceEntry) => {
    if (entry.mpi === null || !Number.isFinite(entry.mpi) || entry.mpi < 0) {
      return fallbackMpi
    }
    return entry.mpi
  }
  const capacity = Math.max(0, Math.floor(constraints.teamSize))

  for (const entry of entries) {
    if (entry.mpi === null || !Number.isFinite(entry.mpi) || entry.mpi < 0) {
      warnings.push(
        `Для игрока ${entry.id} нет полного MPI; использовано среднее для расчёта.`,
      )
    }
  }

  for (const entry of entries.filter((item) => item.lockedTeamId)) {
    const teamId = entry.lockedTeamId
    if (!teamId || !(teamId in teams)) {
      warnings.push(`Закреплённая команда игрока ${entry.id} неизвестна.`)
      unassigned.push(entry.id)
      continue
    }
    if (teams[teamId]!.length >= capacity) {
      warnings.push(
        `В команде ${teamId} превышен размер; игрок ${entry.id} не распределён.`,
      )
      unassigned.push(entry.id)
      continue
    }
    teams[teamId]!.push(entry.id)
    sums[teamId]! += scoreOf(entry)
  }

  const random = seededRandom(seed)
  const pool = entries
    .filter((entry) => !entry.lockedTeamId)
    .map((entry) => ({
      entry,
      tie: random(),
    }))
  pool.sort((a, b) => scoreOf(b.entry) - scoreOf(a.entry) || a.tie - b.tie)

  for (const { entry } of pool) {
    const choices = teamIds.filter((teamId) => teams[teamId]!.length < capacity)
    if (choices.length === 0) {
      unassigned.push(entry.id)
      warnings.push(`Нет свободного места для игрока ${entry.id}.`)
      continue
    }
    choices.sort((left, right) => {
      const leftRoles = new Set(
        teams[left]!.flatMap((id) => roster.get(id)?.roles ?? []),
      )
      const rightRoles = new Set(
        teams[right]!.flatMap((id) => roster.get(id)?.roles ?? []),
      )
      const missingRoleCount = (teamRoles: Set<string>) =>
        (constraints.requiredRoles ?? []).filter((role) => !teamRoles.has(role))
          .length
      const leftGap =
        missingRoleCount(leftRoles) -
        (entry.roles.some((role) =>
          (constraints.requiredRoles ?? []).includes(role),
        )
          ? 1
          : 0)
      const rightGap =
        missingRoleCount(rightRoles) -
        (entry.roles.some((role) =>
          (constraints.requiredRoles ?? []).includes(role),
        )
          ? 1
          : 0)
      return (
        leftGap - rightGap ||
        sums[left]! - sums[right]! ||
        left.localeCompare(right)
      )
    })
    const selected = choices[0]
    if (!selected) {
      continue
    }
    teams[selected]!.push(entry.id)
    sums[selected]! += scoreOf(entry)
  }

  for (const [teamId, ids] of Object.entries(teams)) {
    const roles = new Set(ids.flatMap((id) => roster.get(id)?.roles ?? []))
    for (const requiredRole of constraints.requiredRoles ?? []) {
      if (!roles.has(requiredRole)) {
        warnings.push(`Команде ${teamId} не хватает роли «${requiredRole}».`)
      }
    }
  }
  if (unassigned.length > 0) {
    warnings.push('Не все участники помещаются в заданный размер команд.')
  }

  const totals = Object.values(sums)
  const average = totals.length
    ? totals.reduce((sum, value) => sum + value, 0) / totals.length
    : 0
  const max = totals.length ? Math.max(...totals) : 0
  const min = totals.length ? Math.min(...totals) : 0
  return {
    teams,
    sums,
    differencePercent: average > 0 ? ((max - min) / average) * 100 : 0,
    unassigned,
    warnings: [...new Set(warnings)],
  }
}
