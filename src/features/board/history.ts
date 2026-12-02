import type { BoardAction, BoardDrawAction, BoardState } from '@contracts/board'

const emptyState = (): BoardState => ({ elements: [], history: {} })
export const createBoardState = emptyState

function nextVersion(state: BoardState) {
  return (
    Math.max(0, ...Object.values(state.history).map((item) => item.version)) + 1
  )
}

function latestOwn(state: BoardState, authorId: string, type: 'undo' | 'draw') {
  return Object.entries(state.history)
    .filter(
      ([, value]) =>
        value.authorId === authorId &&
        (type === 'draw'
          ? value.action.type !== 'undo' &&
            value.action.type !== 'redo' &&
            !value.undoId
          : value.action.type === 'undo'),
    )
    .sort(([, a], [, b]) => b.version - a.version)[0]
}

function apply(
  state: BoardState,
  action: BoardAction,
  authorId: string,
  operationId: string,
  suppliedVersion?: number,
): BoardState {
  if (
    state.history[operationId] ||
    state.elements.some((item) => item.id === operationId)
  ) {
    return state
  }
  const version = suppliedVersion ?? nextVersion(state)
  const elements = state.elements.map((element) => ({
    ...element,
    erasedBy: [...element.erasedBy],
  }))
  const history = { ...state.history }

  if (action.type === 'undo' || action.type === 'redo') {
    const targetTuple =
      action.type === 'undo'
        ? latestOwn(state, authorId, 'draw')
        : latestOwn(state, authorId, 'undo')
    const targetId =
      action.type === 'undo'
        ? targetTuple?.[0]
        : targetTuple?.[1].targetIds?.[0]
    const target = targetId ? history[targetId] : undefined
    if (!targetId || !target || target.authorId !== authorId) {
      return state
    }
    if (target.action.type === 'erase' && target.action.targetIds) {
      for (const id of target.targetIds ?? []) {
        const element = elements.find((item) => item.id === id)
        if (!element) {
          continue
        }
        element.erasedBy =
          action.type === 'undo'
            ? element.erasedBy.filter((marker) => marker !== targetId)
            : [...new Set([...element.erasedBy, targetId])]
      }
    } else {
      const element = elements.find((item) => item.id === targetId)
      if (element && action.type === 'undo') {
        element.erasedBy.push(operationId)
      } else if (element && target.undoId) {
        element.erasedBy = element.erasedBy.filter(
          (marker) => marker !== target.undoId,
        )
      }
    }
    history[targetId] = {
      ...target,
      undoId: action.type === 'undo' ? operationId : undefined,
    }
    history[operationId] = { authorId, action, targetIds: [targetId], version }
    return { elements, history }
  }

  if (action.type === 'erase' && action.targetIds) {
    const targetIds = action.targetIds.filter((id) =>
      elements.some((item) => item.id === id),
    )
    for (const id of targetIds) {
      const target = elements.find((item) => item.id === id)
      if (target && !target.erasedBy.includes(operationId)) {
        target.erasedBy.push(operationId)
      }
    }
    history[operationId] = { authorId, action, targetIds, version }
  } else {
    elements.push({ id: operationId, authorId, action, erasedBy: [], version })
    history[operationId] = { authorId, action, version }
  }
  return { elements, history }
}

export function applyAction(
  state: BoardState,
  action: BoardAction,
  authorId: string,
  operationId: string,
  version?: number,
): BoardState {
  return apply(state, action, authorId, operationId, version)
}

export function undoOwnAction(
  state: BoardState,
  authorId: string,
  operationId: string,
): BoardState {
  if (state.history[operationId]) {
    return state
  }
  return apply(state, { type: 'undo' }, authorId, operationId)
}

export function redoOwnAction(
  state: BoardState,
  authorId: string,
  operationId: string,
): BoardState {
  if (state.history[operationId]) {
    return state
  }
  const lastUndo = latestOwn(state, authorId, 'undo')
  const lastOwnVersion = Math.max(
    0,
    ...Object.values(state.history)
      .filter((value) => value.authorId === authorId)
      .map((value) => value.version),
  )
  if (!lastUndo || lastUndo[1].version !== lastOwnVersion) {
    return state
  }
  return apply(state, { type: 'redo' }, authorId, operationId)
}

export type DrawAction = BoardDrawAction
