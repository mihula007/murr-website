export type GeneratedMatch = {
  stage: string
  roundNo: number
  matchNo: number
  teamAId: string | null
  teamBId: string | null
}

function validateTeams(teams: readonly string[]) {
  if (
    teams.length < 2 ||
    new Set(teams).size !== teams.length ||
    teams.some((team) => !team.trim())
  ) {
    throw new Error('Для расписания нужны минимум две разные команды')
  }
}

export function generateRoundRobin(
  teams: readonly string[],
  stage = 'round_robin',
): GeneratedMatch[] {
  validateTeams(teams)
  const slots: Array<string | null> = [...teams]
  if (slots.length % 2 === 1) {
    slots.push(null)
  }
  const schedule: GeneratedMatch[] = []
  const rounds = slots.length - 1
  const half = slots.length / 2
  for (let roundNo = 1; roundNo <= rounds; roundNo += 1) {
    let matchNo = 0
    for (let index = 0; index < half; index += 1) {
      const teamAId = slots[index] ?? null
      const teamBId = slots[slots.length - 1 - index] ?? null
      if (teamAId && teamBId) {
        matchNo += 1
        schedule.push({ stage, roundNo, matchNo, teamAId, teamBId })
      }
    }
    const fixed = slots[0]
    const rotated = slots.slice(1)
    const tail = rotated.pop()
    rotated.unshift(tail ?? null)
    slots.splice(0, slots.length, fixed ?? null, ...rotated)
  }
  return schedule
}

export function generateSingleElimination(
  teams: readonly string[],
  options: { thirdPlace?: boolean; seed?: number } = {},
): GeneratedMatch[] {
  validateTeams(teams)
  const slots = [...teams]
  if (options.seed !== undefined) {
    let state = options.seed >>> 0
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return state / 4294967296
    }
    for (let index = slots.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1))
      const current = slots[index]!
      slots[index] = slots[other]!
      slots[other] = current
    }
  }
  let bracketSize = 1
  while (bracketSize < slots.length) {
    bracketSize *= 2
  }
  const schedule: GeneratedMatch[] = []
  const firstRoundMatches = bracketSize / 2
  const byeCount = bracketSize - teams.length
  let teamIndex = 0
  for (let index = 0; index < firstRoundMatches; index += 1) {
    const teamAId = slots[teamIndex++] ?? null
    const teamBId = index < byeCount ? null : (slots[teamIndex++] ?? null)
    schedule.push({
      stage: 'elimination',
      roundNo: 1,
      matchNo: index + 1,
      teamAId,
      teamBId,
    })
  }
  let matchesInRound = firstRoundMatches
  let roundNo = 2
  while (matchesInRound > 1) {
    matchesInRound = Math.floor(matchesInRound / 2)
    for (let matchNo = 1; matchNo <= matchesInRound; matchNo += 1) {
      schedule.push({
        stage: 'elimination',
        roundNo,
        matchNo,
        teamAId: null,
        teamBId: null,
      })
    }
    roundNo += 1
  }
  // Для матча за 3 место нужны проигравшие в двух сыгранных полуфиналах.
  if (options.thirdPlace && teams.length >= 4) {
    schedule.push({
      stage: 'third_place',
      roundNo: roundNo - 1,
      matchNo: 1,
      teamAId: null,
      teamBId: null,
    })
  }
  return schedule
}

export function generateGroupsPlayoffs(
  teams: readonly string[],
  options: { groupCount: number; qualifiersPerGroup: number },
) {
  validateTeams(teams)
  if (
    !Number.isInteger(options.groupCount) ||
    options.groupCount < 2 ||
    options.groupCount > Math.floor(teams.length / 2) ||
    !Number.isInteger(options.qualifiersPerGroup) ||
    options.qualifiersPerGroup < 1
  ) {
    throw new Error('Параметры группового этапа недопустимы')
  }
  const groups = Object.fromEntries(
    Array.from({ length: options.groupCount }, (_, index) => [
      `group${index + 1}`,
      [] as string[],
    ]),
  ) as Record<string, string[]>
  teams.forEach((team, index) => {
    groups[`group${(index % options.groupCount) + 1}`]!.push(team)
  })
  if (
    Object.values(groups).some(
      (group) => group.length < options.qualifiersPerGroup,
    )
  ) {
    throw new Error('Число выходящих не помещается в состав одной из групп')
  }
  const matches = Object.values(groups).flatMap((group, index) =>
    generateRoundRobin(group, `group-${index + 1}`),
  )
  const playoffSlots = options.groupCount * options.qualifiersPerGroup
  let bracketSize = 1
  while (bracketSize < playoffSlots) {
    bracketSize *= 2
  }
  const firstRound = bracketSize / 2
  for (let matchNo = 1; matchNo <= firstRound; matchNo += 1) {
    matches.push({
      stage: 'playoff',
      roundNo: 1,
      matchNo,
      teamAId: null,
      teamBId: null,
    })
  }
  let matchCount = firstRound
  let roundNo = 2
  while (matchCount > 1) {
    matchCount = Math.floor(matchCount / 2)
    for (let matchNo = 1; matchNo <= matchCount; matchNo += 1) {
      matches.push({
        stage: 'playoff',
        roundNo,
        matchNo,
        teamAId: null,
        teamBId: null,
      })
    }
    roundNo += 1
  }
  return { groups, matches }
}
