export type StandingsMatch = {
  teamAId: string
  teamBId: string
  winnerTeamId: string | null
  roundsA: number
  roundsB: number
  approved?: boolean
}

export type TiebreakRule =
  | 'points'
  | 'head_to_head'
  | 'round_difference'
  | 'rounds_won'
  | 'additional_match'

export type StandingRow = {
  teamId: string
  played: number
  wins: number
  losses: number
  roundsWon: number
  roundsLost: number
  roundDifference: number
  points: number
  place: number
}

export function computeStandings(
  teams: readonly string[],
  matches: readonly StandingsMatch[],
  tiebreakRules: readonly TiebreakRule[],
) {
  const rows = new Map<string, Omit<StandingRow, 'place'>>(
    teams.map((teamId) => [
      teamId,
      {
        teamId,
        played: 0,
        wins: 0,
        losses: 0,
        roundsWon: 0,
        roundsLost: 0,
        roundDifference: 0,
        points: 0,
      },
    ]),
  )
  const headToHead = new Map<string, Map<string, number>>()
  for (const match of matches) {
    if (
      match.approved === false ||
      !match.winnerTeamId ||
      (match.winnerTeamId !== match.teamAId &&
        match.winnerTeamId !== match.teamBId) ||
      !rows.has(match.teamAId) ||
      !rows.has(match.teamBId) ||
      !rows.has(match.winnerTeamId)
    ) {
      continue
    }
    const a = rows.get(match.teamAId)!
    const b = rows.get(match.teamBId)!
    a.played += 1
    b.played += 1
    a.roundsWon += match.roundsA
    a.roundsLost += match.roundsB
    b.roundsWon += match.roundsB
    b.roundsLost += match.roundsA
    a.roundDifference = a.roundsWon - a.roundsLost
    b.roundDifference = b.roundsWon - b.roundsLost
    const winner = rows.get(match.winnerTeamId)!
    const loser = match.winnerTeamId === match.teamAId ? b : a
    winner.wins += 1
    winner.points += 3
    loser.losses += 1
    const outcomesA = headToHead.get(match.teamAId) ?? new Map<string, number>()
    const outcomesB = headToHead.get(match.teamBId) ?? new Map<string, number>()
    outcomesA.set(match.teamBId, match.winnerTeamId === match.teamAId ? 3 : 0)
    outcomesB.set(match.teamAId, match.winnerTeamId === match.teamBId ? 3 : 0)
    headToHead.set(match.teamAId, outcomesA)
    headToHead.set(match.teamBId, outcomesB)
  }

  const ruleOrder = tiebreakRules.filter((rule) => rule !== 'additional_match')
  const headToHeadScore = (teamId: string, group: readonly string[]) =>
    group.reduce(
      (sum, opponent) => sum + (headToHead.get(teamId)?.get(opponent) ?? 0),
      0,
    )
  const score = (
    teamId: string,
    rule: TiebreakRule,
    group: readonly string[],
  ) => {
    const row = rows.get(teamId)!
    if (rule === 'points') {
      return row.points
    }
    if (rule === 'head_to_head') {
      return headToHeadScore(teamId, group)
    }
    if (rule === 'round_difference') {
      return row.roundDifference
    }
    return row.roundsWon
  }
  const sorted = [...teams].sort((a, b) => {
    const samePoints = rows.get(a)!.points === rows.get(b)!.points
    const group = samePoints
      ? teams.filter(
          (teamId) => rows.get(teamId)!.points === rows.get(a)!.points,
        )
      : teams
    for (const rule of ruleOrder) {
      const delta = score(b, rule, group) - score(a, rule, group)
      if (delta !== 0) {
        return delta
      }
    }
    return a.localeCompare(b)
  })
  const additionalMatchTeams: string[] = []
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1]!
    const current = sorted[index]!
    if (
      rows.get(previous)!.points === rows.get(current)!.points &&
      ruleOrder.every(
        (rule) =>
          score(previous, rule, sorted) === score(current, rule, sorted),
      ) &&
      tiebreakRules.includes('additional_match')
    ) {
      if (!additionalMatchTeams.includes(previous)) {
        additionalMatchTeams.push(previous)
      }
      additionalMatchTeams.push(current)
    }
  }
  return {
    rows: sorted.map((teamId, index) => ({
      ...rows.get(teamId)!,
      place: index + 1,
    })),
    additionalMatchTeams: [...new Set(additionalMatchTeams)],
  }
}
