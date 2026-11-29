export type BroadcastSiteSource =
  | { kind: 'event'; id: string }
  | { kind: 'group'; eventId: string; groupId: string }
  | { kind: 'vote'; id: string }
  | null

export function broadcastSiteUrl(
  siteUrl: string,
  source: BroadcastSiteSource,
): string {
  const url = new URL(siteUrl)
  const path =
    source?.kind === 'vote'
      ? `/votes/${encodeURIComponent(source.id)}`
      : source?.kind === 'event'
        ? `/events/${encodeURIComponent(source.id)}`
        : source?.kind === 'group'
          ? `/events/${encodeURIComponent(source.eventId)}`
          : null
  if (path) {
    url.hash = `#${path}`
  }
  return url.toString()
}

export function groupNicknames(names: readonly string[]): string {
  return names
    .map((name) => name.trim())
    .filter(Boolean)
    .join(', ')
}

export function copyTextFits(text: string, limit: number): boolean {
  return Array.from(text).length <= limit
}
