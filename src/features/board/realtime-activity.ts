export function previewIntervalMs(participants: number, activeDrawers: number) {
  const receivers = Math.max(0, participants - 1)
  if (receivers === 0) {
    return 200
  }
  // Keep the room below roughly 90 preview deliveries per second. One send
  // is charged once per receiving participant by the free Realtime quota.
  return Math.max(
    200,
    Math.ceil((receivers * Math.max(1, activeDrawers) * 1000) / 90),
  )
}

export function cursorIntervalMs(participants: number) {
  const receivers = Math.max(0, participants - 1)
  return Math.max(500, Math.ceil((receivers * 1000) / 90))
}

export function messageBytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}
