import type { BoardAction, BoardDrawAction, BoardState } from '@contracts/board'

const emptyState = (): BoardState => ({ elements: [], history: {} })
export const createBoardState = emptyState

function nextVersion(state: BoardState) {
  return (
    Math.max(0, ...Object.values(state.history).map((item) => item.version)) + 1
  )
}

function recordAction(
  state: BoardState,
  action: BoardAction,
  authorId: string,
  operationId: string,
): BoardState {
  if (
    state.history[operationId] ||
    state.elements.some((item) => item.id === operationId)
  )
    return state
  const version = nextVersion(state)
  const elements = state.elements.map((element) => ({
    ...element,
    erasedBy: [...element.erasedBy],
  }))
  const history = { ...state.history }
  if (action.type === 'erase') {
    const targetIds = action.targetIds.filter((id) =>
      elements.some((item) => item.id === id),
    )
    for (const id of targetIds) {
      const target = elements.find((item) => item.id === id)
      if (target && !target.erasedBy.includes(operationId))
        target.erasedBy.push(operationId)
    }
    history[operationId] = { authorId, action, targetIds, version }
  } else if (action.type !== 'undo' && action.type !== 'redo') {
    elements.push({ id: operationId, authorId, action, erasedBy: [], version })
    history[operationId] = { authorId, action, version }
  } else {
    history[operationId] = { authorId, action, version }
  }
  return { elements, history }
}

export function applyAction(
  state: BoardState,
  action: BoardDrawAction,
  authorId: string,
  operationId: string,
): BoardState {
  return recordAction(state, action, authorId, operationId)
}

function latestOwn(
  state: BoardState,
  authorId: string,
  type: 'undo' | 'redo' | 'draw',
) {
  return Object.entries(state.history)
    .filter(
      ([, value]) =>
        value.authorId === authorId &&
        (type === 'draw'
          ? value.action.type !== 'undo' &&
            value.action.type !== 'redo' &&
            !value.undoId
          : value.action.type === type),
    )
    .sort(([, a], [, b]) => b.version - a.version)[0]
}

export function undoOwnAction(
  state: BoardState,
  authorId: string,
  operationId: string,
): BoardState {
  if (state.history[operationId]) return state
  const [targetId, target] = latestOwn(state, authorId, 'draw') ?? []
  if (!targetId || !target || target.undoId) return state
  const elements = state.elements.map((element) => ({
    ...element,
    erasedBy: [...element.erasedBy],
  }))
  if (target.action.type === 'erase') {
    for (const id of target.targetIds ?? []) {
      const element = elements.find((item) => item.id === id)
      if (element)
        element.erasedBy = element.erasedBy.filter(
          (marker) => marker !== targetId,
        )
    }
  } else {
    const element = elements.find((item) => item.id === targetId)
    if (element) element.erasedBy.push(operationId)
  }
  return {
    elements,
    history: {
      ...state.history,
      [targetId]: { ...target, undoId: operationId },
      [operationId]: {
        authorId,
        action: { type: 'undo' },
        targetIds: [targetId],
        version: nextVersion(state),
      },
    },
  }
}

export function redoOwnAction(
  state: BoardState,
  authorId: string,
  operationId: string,
): BoardState {
  if (state.history[operationId]) return state
  const latest = latestOwn(state, authorId, 'undo')
  const lastOwnVersion = Math.max(
    0,
    ...Object.values(state.history)
      .filter((value) => value.authorId === authorId)
      .map((value) => value.version),
  )
  if (!latest || latest[1].version !== lastOwnVersion) return state
  const [undoId, undo] = latestOwn(state, authorId, 'undo') ?? []
  const targetId = undo?.targetIds?.[0]
  const target = targetId ? state.history[targetId] : undefined
  if (!undoId || !undo || !targetId || !target || target.undoId !== undoId)
    return state
  const elements = state.elements.map((element) => ({
    ...element,
    erasedBy: [...element.erasedBy],
  }))
  if (target.action.type === 'erase') {
    for (const id of target.targetIds ?? []) {
      const element = elements.find((item) => item.id === id)
      if (element && !element.erasedBy.includes(targetId))
        element.erasedBy.push(targetId)
    }
  } else {
    const element = elements.find((item) => item.id === targetId)
    if (element)
      element.erasedBy = element.erasedBy.filter((marker) => marker !== undoId)
  }
  const version = nextVersion(state)
  return {
    elements,
    history: {
      ...state.history,
      [targetId]: { ...target, undoId: undefined },
      [operationId]: {
        authorId,
        action: { type: 'redo' },
        targetIds: [targetId],
        version,
      },
    },
  }
}
