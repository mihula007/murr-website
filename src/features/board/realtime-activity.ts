export function previewIntervalMs(participants: number, activeDrawers: number) {
  const receivers = Math.max(0, participants - 1)
  if (receivers === 0) {
    return 200
  }
  // Keep room sends plus recipient deliveries near 8 messages per second so
  // other site features retain most of the project's Realtime capacity.
  return Math.max(
    250,
    Math.ceil((participants * Math.max(1, activeDrawers) * 1000) / 8),
  )
}

export function cursorIntervalMs(participants: number) {
  return Math.max(1000, Math.ceil((participants * participants * 1000) / 2))
}

export function messageBytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}
