import {
  boardActionSchema,
  type BoardOperationRecord,
  type BoardSessionState,
} from '@contracts/board'
import { applyAction } from './history'

export type BoardSyncResult = {
  state: BoardSessionState
  needsResync: boolean
  applied: number
  duplicates: number
}

/** Replays an ordered diff on top of a snapshot, preserving the version cursor. */
export function reconcileBoardEvents(
  snapshot: BoardSessionState,
  events: readonly BoardOperationRecord[],
): BoardSyncResult {
  let state = snapshot
  let applied = 0
  let duplicates = 0
  let needsResync = false
  const seen = new Set(snapshot.operations.map((item) => item.operationId))
  const ordered = [...events].sort((a, b) => a.version - b.version)
  for (const event of ordered) {
    if (event.version <= state.version || seen.has(event.operationId)) {
      duplicates += 1
      continue
    }
    if (
      event.version !== state.version + 1 ||
      !snapshot.members.some((member) => member.userId === event.authorId)
    ) {
      needsResync = true
      break
    }
    const action = boardActionSchema.safeParse(event.action)
    if (!action.success) {
      needsResync = true
      break
    }
    state = {
      ...state,
      version: event.version,
      state: applyAction(
        state.state,
        action.data,
        event.authorId,
        event.operationId,
        event.version,
      ),
    }
    seen.add(event.operationId)
    applied += 1
  }
  return { state, needsResync, applied, duplicates }
}

/** Single event entry point used by Broadcast and tests. */
export function applyBoardOperation(
  snapshot: BoardSessionState,
  event: BoardOperationRecord,
) {
  return reconcileBoardEvents(snapshot, [event])
}
