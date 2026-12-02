import type { BoardDrawAction } from '@contracts/board'

export function removeConfirmedPendingDrawings(
  pending: ReadonlyMap<string, BoardDrawAction>,
  operations: readonly { operationId: string }[],
) {
  if (operations.length === 0) {
    return new Map(pending)
  }
  const confirmed = new Set(
    operations.map((operation) => operation.operationId),
  )
  return new Map(
    [...pending].filter(([operationId]) => !confirmed.has(operationId)),
  )
}
