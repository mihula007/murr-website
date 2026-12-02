import type { BoardPresenceMember } from '@contracts/board'

export type OnlineBoardMember = BoardPresenceMember & {
  status: 'online' | 'drawing' | 'moving'
}
const objectValue = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

/** Presence only marks activity; names and colors always come from the server snapshot. */
export function resolveBoardPresence(
  raw: Record<string, unknown[]>,
  members: BoardPresenceMember[],
): OnlineBoardMember[] {
  const known = new Map(members.map((member) => [member.userId, member]))
  return Object.entries(raw)
    .flatMap(([userId, entries]) => {
      const member = known.get(userId)
      if (!member) {
        return []
      }
      const status: OnlineBoardMember['status'] = entries.some(
        (entry) => objectValue(entry) && entry.status === 'drawing',
      )
        ? 'drawing'
        : entries.some(
              (entry) => objectValue(entry) && entry.status === 'moving',
            )
          ? 'moving'
          : 'online'
      return [{ ...member, status }]
    })
    .sort((a, b) => a.nickname.localeCompare(b.nickname, 'ru'))
}
