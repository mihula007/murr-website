export const arenaKeys = {
  all: ['arena'] as const,
  tournaments: (format: '3x3' | '6x6', states: string[] = []) =>
    ['arena', 'tournaments', format, states] as const,
  tournament: (id: string) => ['arena', 'tournament', id] as const,
  entries: (id: string) => ['arena', 'entries', id] as const,
  teams: (id: string) => ['arena', 'teams', id] as const,
  matches: (id: string) => ['arena', 'matches', id] as const,
  rewards: (id: string) => ['arena', 'rewards', id] as const,
  match: (id: string) => ['arena', 'match', id] as const,
  personalMatches: ['arena', 'personal-matches'] as const,
  hall: (format: 'all' | '3x3' | '6x6') => ['arena', 'hall', format] as const,
}
