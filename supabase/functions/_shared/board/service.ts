import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'
import type { AppDeps } from '../app.ts'
import { auditPerson, writeAudit } from '../audit/service.ts'
import {
  requireProfile,
  requireRole,
  type Actor,
  type ProfiledActor,
} from '../auth/actor.ts'
import {
  boardCreateSchema,
  boardDrawingPermissionSchema,
  boardCameraSchema,
  boardChatListSchema,
  boardChatSendSchema,
  boardBackgroundStartSchema,
  boardBackgroundCompleteSchema,
  boardBackgroundRemoveSchema,
  boardHeartbeatSchema,
  boardJoinSchema,
  boardOperationSchema,
  boardSessionIdSchema,
  boardStateSchema,
  BOARD_MAX_ELEMENTS,
  BOARD_MAX_MEMBERS,
  BOARD_MAX_OPERATIONS,
  BOARD_OPERATION_LOG_SIZE,
  type BoardAction,
  type BoardElement,
  type BoardState,
} from '../contracts/board.ts'
import { withTransaction, type Executor } from '../db/client.ts'
import { ApiError } from '../http/errors.ts'
import { parseBody } from '../http/validation.ts'
import { boardRepository } from './repository.ts'
import { requireOfficerPermission } from '../officer-permissions/service.ts'
import {
  inspectBoardImage,
  assertBoardImageDimensions,
} from '../contracts/board-image.ts'

const BUCKET = 'board-backgrounds'
const OWNER_ROLES = ['officer', 'master', 'admin'] as const
const PRESENCE_COLORS = [
  '#d86b5d',
  '#dd9b47',
  '#d2bd50',
  '#73a968',
  '#46a99c',
  '#568ec1',
  '#786bc3',
  '#ad69ba',
  '#d36d9a',
  '#8a795f',
  '#4c9a75',
  '#6378a8',
] as const
const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex')
const hexBytes = (hex: string) => {
  const bytes = new Uint8Array(hex.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}
const utf8ByteLength = (value: string) =>
  new TextEncoder().encode(value).byteLength
const matchesInvite = (token: string, expected: string | null) => {
  if (!expected || !/^[a-f0-9]{64}$/i.test(expected)) {
    return false
  }
  return timingSafeEqual(hexBytes(tokenHash(token)), hexBytes(expected))
}
const inviteToken = () => randomBytes(32).toString('base64url')
const asState = (value: unknown): BoardState => boardStateSchema.parse(value)

async function activeSession(
  deps: AppDeps,
  db: Executor,
  id: string,
  lock = false,
) {
  const row = await boardRepository.activeSession(
    db,
    id,
    deps.now().toISOString(),
    lock,
  )
  if (!row) {
    throw new ApiError('not_found')
  }
  return row
}
async function requireMember(db: Executor, id: string, userId: string) {
  const row = await boardRepository.hasMember(db, id, userId)
  if (!row) {
    throw new ApiError('not_found')
  }
}
async function addMembership(tx: Executor, sessionId: string, userId: string) {
  await boardRepository.addMember(tx, sessionId, userId)
  await boardRepository.addRealtimeMembership(tx, sessionId, userId)
}
function member(actor: Actor): ProfiledActor {
  const user = requireProfile(actor)
  if (!['member', ...OWNER_ROLES].includes(user.profile.access_role as never)) {
    throw new ApiError('forbidden')
  }
  return user
}
function owner(actor: Actor) {
  return requireRole(actor, OWNER_ROLES)
}
async function sessionOwner(
  deps: AppDeps,
  db: Executor,
  id: string,
  actor: ProfiledActor,
  lock = false,
) {
  const row = await activeSession(deps, db, id, lock)
  if (row.owner_id !== actor.userId) {
    throw new ApiError('forbidden')
  }
  return row
}
async function writeRealtime(
  deps: AppDeps,
  sessionId: string,
  event: string,
  payload: Record<string, unknown>,
) {
  // Broadcast is an optimization for prompt delivery. PostgreSQL remains the source of truth.
  try {
    await deps.realtimeSend?.({
      topic: sessionId,
      event,
      payload: Object.fromEntries(
        Object.entries(payload).map(([k, v]) => [
          k,
          typeof v === 'string' ? v : JSON.stringify(v),
        ]),
      ),
    })
  } catch {
    // Persisted state is authoritative. Reconnects always re-read its version.
  }
}
function applyAction(
  state: BoardState,
  action: BoardAction,
  operationId: string,
  authorId: string,
  version: number,
  undoStack: string[],
  redoStack: string[],
) {
  const elements = state.elements.map((element) => ({
    ...element,
    erasedBy: [...element.erasedBy],
  }))
  const history = { ...state.history }
  const undo = [...undoStack]
  const redo = [...redoStack]
  if (action.type === 'undo' || action.type === 'redo') {
    const source = action.type === 'undo' ? undo : redo
    const destination = action.type === 'undo' ? redo : undo
    const targetId = source.pop()
    if (targetId) {
      const target = history[targetId]
      if (target?.authorId === authorId) {
        const element = elements.find((item) => item.id === targetId)
        if (target.action.type === 'erase' && target.action.targetIds) {
          for (const id of target.targetIds ?? []) {
            const affected = elements.find((item) => item.id === id)
            if (!affected) {
              continue
            }
            affected.erasedBy =
              action.type === 'undo'
                ? affected.erasedBy.filter((marker) => marker !== targetId)
                : [...new Set([...affected.erasedBy, targetId])]
          }
          history[targetId] = {
            ...target,
            undoId: action.type === 'undo' ? operationId : undefined,
          }
        } else if (element && action.type === 'undo') {
          element.erasedBy.push(operationId)
          history[targetId] = { ...target, undoId: operationId }
        } else if (element && target.undoId) {
          element.erasedBy = element.erasedBy.filter(
            (id) => id !== target.undoId,
          )
          history[targetId] = { ...target, undoId: undefined }
        }
        destination.push(targetId)
      }
    }
    return { state: { elements, history }, undo, redo }
  }
  if (action.type === 'erase' && action.targetIds) {
    const eligible = action.targetIds.filter((id) =>
      elements.some((el) => el.id === id && !el.erasedBy.includes(operationId)),
    )
    for (const id of eligible) {
      const el = elements.find((item) => item.id === id)
      if (el) {
        el.erasedBy.push(operationId)
      }
    }
    history[operationId] = { authorId, action, targetIds: eligible, version }
  } else {
    if (elements.length >= BOARD_MAX_ELEMENTS) {
      throw new ApiError('state_conflict')
    }
    const element: BoardElement = {
      id: operationId,
      authorId,
      action,
      erasedBy: [],
      version,
    }
    elements.push(element)
    history[operationId] = { authorId, action, version }
  }
  undo.push(operationId)
  if (undo.length > 100) {
    undo.shift()
  }
  redo.length = 0
  return { state: { elements, history }, undo, redo }
}

export async function boardSessions(deps: AppDeps, actor: Actor) {
  const user = requireRole(actor, OWNER_ROLES)
  const rows = await boardRepository.listSessions(
    deps.db,
    user.userId,
    deps.now().toISOString(),
  )
  return {
    items: rows.map((r) => ({
      id: r.id,
      title: r.title,
      ownerNickname: r.game_nickname,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      isOwner: r.owner_id === user.userId,
    })),
  }
}
export async function boardCreate(deps: AppDeps, actor: Actor, body: unknown) {
  const user = await requireOfficerPermission(deps, actor, 'board.create')
  const input = parseBody(boardCreateSchema, body)
  const token = inviteToken()
  const id = randomUUID()
  const result = await withTransaction(deps.db, async (tx) => {
    const current = await boardRepository.ownedActiveSessions(
      tx,
      user.userId,
      deps.now().toISOString(),
    )
    if (current.length >= 50) {
      throw new ApiError('state_conflict')
    }
    const row = await boardRepository.createSession(tx, {
      id,
      ownerId: user.userId,
      title: input.title,
      inviteHash: tokenHash(token),
      allowMemberDrawing: input.allowMemberDrawing,
    })
    await addMembership(tx, id, user.userId)
    await writeAudit(tx, {
      category: 'boards',
      action: 'board_created',
      summary: 'Создана доска тактики',
      actor: auditPerson(user),
      target: { kind: 'board', id },
      details: { title: input.title },
    })
    return row
  })
  return {
    session: {
      id: result.id,
      title: result.title,
      createdAt: result.created_at,
      expiresAt: result.expires_at,
      isOwner: true,
    },
    inviteToken: token,
  }
}
export async function boardJoin(deps: AppDeps, actor: Actor, body: unknown) {
  const user = member(actor)
  const input = parseBody(boardJoinSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const session = await activeSession(deps, tx, input.sessionId, true)
    if (!matchesInvite(input.inviteToken, session.invite_hash)) {
      throw new ApiError('not_found')
    }
    const alreadyJoined = await boardRepository.hasMember(
      tx,
      session.id,
      user.userId,
    )
    if (!alreadyJoined) {
      const count = await boardRepository.countMembers(tx, session.id)
      if (Number(count.count) >= BOARD_MAX_MEMBERS) {
        throw new ApiError('state_conflict')
      }
    }
    await addMembership(tx, session.id, user.userId)
    await boardRepository.touchSession(tx, session.id, deps.now().toISOString())
    return { sessionId: session.id }
  })
}
export async function boardState(deps: AppDeps, actor: Actor, body: unknown) {
  const user = member(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  const session = await withTransaction(deps.db, async (tx) => {
    const row = await activeSession(deps, tx, sessionId, true)
    await requireMember(tx, sessionId, user.userId)
    const now = deps.now().toISOString()
    await boardRepository.heartbeat(tx, sessionId, user.userId, now)
    await boardRepository.touchSession(tx, sessionId, now)
    return row
  })
  const background = await boardRepository.currentBackground(deps.db, sessionId)
  const memberRows = await boardRepository.members(deps.db, sessionId)
  const signedUrl = background
    ? await deps.storage.signedUrl(BUCKET, background.path, 300)
    : null
  return {
    sessionId,
    title: session.title,
    ownerId: session.owner_id,
    expiresAt: session.expires_at,
    allowMemberDrawing: session.allow_member_drawing,
    camera: {
      zoom: Number(session.camera_zoom),
      x: Number(session.camera_x),
      y: Number(session.camera_y),
    },
    version: Number(session.version),
    state: asState(session.state),
    members: memberRows.map((item) => ({
      userId: item.user_id,
      nickname: item.game_nickname,
      color:
        PRESENCE_COLORS[
          Number.parseInt(item.user_id.slice(0, 8), 16) % PRESENCE_COLORS.length
        ]!,
    })),
    background:
      background && signedUrl
        ? {
            path: background.path,
            mimeType: background.mime_type,
            sizeBytes: background.size_bytes,
            width: background.width,
            height: background.height,
            signedUrl,
          }
        : null,
    operations: await boardRepository
      .operations(
        deps.db,
        sessionId,
        Math.max(0, Number(session.version) - BOARD_OPERATION_LOG_SIZE),
      )
      .then((rows) =>
        rows.map((r) => ({
          operationId: r.operation_id,
          version: Number(r.version),
          authorId: r.author_id ?? '',
          action: r.action as BoardAction,
        })),
      ),
  }
}

export async function boardCamera(deps: AppDeps, actor: Actor, body: unknown) {
  const user = member(actor)
  const input = parseBody(boardCameraSchema, body)
  await withTransaction(deps.db, async (tx) => {
    await activeSession(deps, tx, input.sessionId, true)
    await requireMember(tx, input.sessionId, user.userId)
    await boardRepository.saveCamera(tx, input.sessionId, input)
  })
  const camera = { zoom: input.zoom, x: input.x, y: input.y }
  await writeRealtime(deps, input.sessionId, 'camera', {
    authorId: user.userId,
    camera,
  })
  return { sessionId: input.sessionId, camera }
}

export async function boardChatList(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = member(actor)
  const { sessionId } = parseBody(boardChatListSchema, body)
  await activeSession(deps, deps.db, sessionId)
  await requireMember(deps.db, sessionId, user.userId)
  const rows = await boardRepository.chatMessages(deps.db, sessionId)
  return {
    items: rows.reverse().map((row) => ({
      id: row.id,
      authorId: row.author_id ?? '',
      authorNickname: row.author_nickname,
      message: row.message,
      createdAt: row.created_at,
    })),
  }
}

export async function boardChatSend(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = member(actor)
  const input = parseBody(boardChatSendSchema, body)
  const now = deps.now()
  const row = await withTransaction(deps.db, async (tx) => {
    const session = await activeSession(deps, tx, input.sessionId, true)
    await requireMember(tx, input.sessionId, user.userId)
    const recent = await boardRepository.recentChatCount(
      tx,
      input.sessionId,
      user.userId,
      new Date(now.getTime() - 1000).toISOString(),
    )
    if (Number(recent.count) > 0) {
      throw new ApiError('state_conflict')
    }
    const created = await boardRepository.insertChatMessage(tx, {
      id: randomUUID(),
      sessionId: input.sessionId,
      authorId: user.userId,
      authorNickname: user.profile.game_nickname,
      message: input.message,
      createdAt: now.toISOString(),
    })
    await boardRepository.trimChatMessages(tx, input.sessionId)
    await boardRepository.touchSession(tx, session.id, now.toISOString())
    return created
  })
  const message = {
    id: row.id,
    authorId: row.author_id ?? user.userId,
    authorNickname: row.author_nickname,
    message: row.message,
    createdAt: row.created_at,
  }
  await writeRealtime(deps, input.sessionId, 'chat-message', { message })
  return { message }
}
export async function boardOperation(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = member(actor)
  const input = parseBody(boardOperationSchema, body)
  if (utf8ByteLength(JSON.stringify(input.action)) > 8192) {
    throw new ApiError('validation_failed')
  }
  const result = await withTransaction(deps.db, async (tx) => {
    const session = await activeSession(deps, tx, input.sessionId, true)
    await requireMember(tx, input.sessionId, user.userId)
    if (session.owner_id !== user.userId && !session.allow_member_drawing) {
      throw new ApiError('forbidden')
    }
    const prior = await boardRepository.operation(
      tx,
      input.sessionId,
      input.operationId,
    )
    if (prior) {
      return {
        operationId: input.operationId,
        version: Number(prior.version),
        duplicate: true,
      }
    }
    if (Number(session.action_count) >= BOARD_MAX_OPERATIONS) {
      throw new ApiError('state_conflict')
    }
    const memberRow = await boardRepository.memberStacks(
      tx,
      input.sessionId,
      user.userId,
    )
    const version = Number(session.version) + 1
    const changed = applyAction(
      asState(session.state),
      input.action,
      input.operationId,
      user.userId,
      version,
      memberRow.undo_stack as string[],
      memberRow.redo_stack as string[],
    )
    const stateJson = JSON.stringify(changed.state)
    if (utf8ByteLength(stateJson) > 1_048_576) {
      throw new ApiError('state_conflict')
    }
    await boardRepository.saveState(
      tx,
      input.sessionId,
      changed.state,
      version,
      Number(session.action_count) + 1,
      deps.now().toISOString(),
    )
    await boardRepository.saveMemberStacks(
      tx,
      input.sessionId,
      user.userId,
      changed.undo,
      changed.redo,
      deps.now().toISOString(),
    )
    await boardRepository.insertOperation(tx, {
      sessionId: input.sessionId,
      operationId: input.operationId,
      version,
      authorId: user.userId,
      action: input.action,
    })
    const old = await boardRepository.oldOperations(
      tx,
      input.sessionId,
      BOARD_OPERATION_LOG_SIZE,
    )
    if (old.length) {
      await boardRepository.compactOperations(
        tx,
        input.sessionId,
        old.map((r) => r.operation_id),
      )
    }
    return { operationId: input.operationId, version, duplicate: false }
  })
  if (!result.duplicate) {
    await writeRealtime(deps, input.sessionId, 'operation', {
      ...result,
      authorId: user.userId,
      action: input.action,
    })
  }
  return { operationId: result.operationId, version: result.version }
}
export async function boardDrawingPermission(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = owner(actor)
  const input = parseBody(boardDrawingPermissionSchema, body)
  await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, input.sessionId, user, true)
    await boardRepository.setMemberDrawing(
      tx,
      input.sessionId,
      input.allowMemberDrawing,
    )
    await boardRepository.touchSession(
      tx,
      input.sessionId,
      deps.now().toISOString(),
    )
  })
  await writeRealtime(deps, input.sessionId, 'drawing-permission', {
    allowMemberDrawing: input.allowMemberDrawing,
  })
  return {
    sessionId: input.sessionId,
    allowMemberDrawing: input.allowMemberDrawing,
  }
}
export async function boardInviteRefresh(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = owner(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  const token = inviteToken()
  await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, sessionId, user, true)
    await boardRepository.setInvite(tx, sessionId, tokenHash(token))
  })
  return { inviteToken: token }
}
export async function boardInviteRevoke(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = owner(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, sessionId, user, true)
    await boardRepository.setInvite(tx, sessionId, null)
  })
  return { sessionId }
}
export async function boardLeave(deps: AppDeps, actor: Actor, body: unknown) {
  const user = member(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  await withTransaction(deps.db, async (tx) => {
    await activeSession(deps, tx, sessionId, true)
    await requireMember(tx, sessionId, user.userId)
    await boardRepository.deleteMember(tx, sessionId, user.userId)
    await boardRepository.removeRealtimeMembership(tx, sessionId, user.userId)
  })
  return { sessionId }
}
export async function boardClear(deps: AppDeps, actor: Actor, body: unknown) {
  const user = owner(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  const result = await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, sessionId, user, true)
    const row = await boardRepository.sessionVersion(tx, sessionId)
    const version = Number(row.version) + 1
    const operationId = randomUUID()
    await boardRepository.clearSession(
      tx,
      sessionId,
      version,
      deps.now().toISOString(),
    )
    await boardRepository.insertOperation(tx, {
      sessionId,
      operationId,
      version,
      authorId: user.userId,
      action: null,
    })
    await boardRepository.countClear(tx, sessionId)
    await boardRepository.resetMemberStacks(tx, sessionId)
    await writeAudit(tx, {
      category: 'boards',
      action: 'board_cleared',
      summary: 'Очищены рисунки доски',
      actor: auditPerson(user),
      target: { kind: 'board', id: sessionId },
    })
    return { sessionId, version, operationId }
  })
  await writeRealtime(deps, sessionId, 'clear', result)
  return result
}
async function removeSessionFiles(deps: AppDeps, sessionId: string) {
  for (let pass = 0; pass < 20; pass += 1) {
    const paths = await deps.storage.list(BUCKET, sessionId)
    if (paths.length === 0) {
      return
    }
    await deps.storage.remove(BUCKET, paths)
  }
  throw new Error('board_storage_folder_not_empty')
}
/** Account removal calls this before deleting the profile; a failed Storage
 * request leaves the session metadata in place so the deletion can be retried. */
export async function cleanupOwnedBoardSessions(
  deps: AppDeps,
  ownerId: string,
) {
  const rows = await boardRepository.ownerSessions(deps.db, ownerId)
  for (const row of rows) {
    await withTransaction(deps.db, async (tx) => {
      await boardRepository.markClosing(tx, row.id)
      await boardRepository.clearClosingData(tx, row.id)
    })
    await removeSessionFiles(deps, row.id)
    await boardRepository.deleteSession(deps.db, row.id)
  }
}
export async function boardFinish(deps: AppDeps, actor: Actor, body: unknown) {
  const user = owner(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, sessionId, user, true)
    await boardRepository.markClosing(tx, sessionId)
    await boardRepository.clearClosingData(tx, sessionId)
    await writeAudit(tx, {
      category: 'boards',
      action: 'board_finished',
      summary: 'Завершён сеанс доски',
      actor: auditPerson(user),
      target: { kind: 'board', id: sessionId },
    })
  })
  await writeRealtime(deps, sessionId, 'finished', { sessionId })
  await removeSessionFiles(deps, sessionId)
  await boardRepository.deleteSession(deps.db, sessionId)
  return { sessionId }
}
export async function boardHeartbeat(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = member(actor)
  const { sessionIds } = parseBody(boardHeartbeatSchema, body)
  await withTransaction(deps.db, async (tx) => {
    for (const id of sessionIds) {
      await boardRepository.heartbeat(
        tx,
        id,
        user.userId,
        deps.now().toISOString(),
      )
    }
  })
  return { ok: true }
}
export async function boardBackgroundStart(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = owner(actor)
  const input = parseBody(boardBackgroundStartSchema, body)
  const id = randomUUID()
  const extension =
    input.mimeType === 'image/png'
      ? 'png'
      : input.mimeType === 'image/jpeg'
        ? 'jpg'
        : 'webp'
  const path = `${input.sessionId}/${id}.${extension}`
  await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, input.sessionId, user, true)
    await boardRepository.insertPendingBackground(tx, {
      id,
      sessionId: input.sessionId,
      path,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      width: input.width,
      height: input.height,
    })
  })
  return { backgroundId: id, path }
}
export async function boardBackgroundComplete(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = owner(actor)
  const input = parseBody(boardBackgroundCompleteSchema, body)
  const pending = await boardRepository.backgroundById(
    deps.db,
    input.backgroundId,
  )
  if (
    !pending ||
    pending.session_id !== input.sessionId ||
    pending.status !== 'pending'
  ) {
    throw new ApiError('not_found')
  }
  await sessionOwner(deps, deps.db, input.sessionId, user)
  const file = await deps.storage.read(BUCKET, pending.path)
  try {
    if (
      !file?.bytes ||
      file.size !== pending.size_bytes ||
      file.size > 1_048_576
    ) {
      throw new Error('board_image_invalid')
    }
    const info = inspectBoardImage(file.bytes)
    assertBoardImageDimensions(info)
    if (
      info.mimeType !== pending.mime_type ||
      info.width !== pending.width ||
      info.height !== pending.height
    ) {
      throw new Error('board_image_invalid')
    }
  } catch {
    // Keep metadata if Storage deletion fails; the scheduled cleanup retries it.
    await deps.storage.remove(BUCKET, [pending.path])
    await boardRepository.deleteBackground(deps.db, pending.id)
    throw new ApiError('validation_failed')
  }
  const result = await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, input.sessionId, user, true)
    const lockedPending = await boardRepository.pendingBackground(
      tx,
      input.sessionId,
      input.backgroundId,
    )
    const current = await boardRepository.currentBackground(tx, input.sessionId)
    if (!lockedPending) {
      if (current?.id === input.backgroundId) {
        return { current, previous: null, changed: false }
      }
      throw new ApiError('not_found')
    }
    if (current) {
      await boardRepository.markBackground(tx, current.id, 'delete_pending')
    }
    await boardRepository.markBackground(tx, lockedPending.id, 'current')
    await boardRepository.touchSession(
      tx,
      input.sessionId,
      deps.now().toISOString(),
    )
    return { current: lockedPending, previous: current, changed: true }
  })
  const signedUrl = await deps.storage.signedUrl(
    BUCKET,
    result.current.path,
    300,
  )
  if (result.changed) {
    await writeRealtime(deps, input.sessionId, 'background', {
      background: {
        path: result.current.path,
        mimeType: result.current.mime_type,
        sizeBytes: result.current.size_bytes,
        width: result.current.width,
        height: result.current.height,
        signedUrl,
      },
    })
  }
  if (result.previous) {
    await deps.storage.remove(BUCKET, [result.previous.path])
    await boardRepository.deleteBackground(deps.db, result.previous.id)
  }
  return {
    background: {
      path: result.current.path,
      mimeType: result.current.mime_type,
      sizeBytes: result.current.size_bytes,
      width: result.current.width,
      height: result.current.height,
      signedUrl,
    },
  }
}
export async function boardBackgroundRemove(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = owner(actor)
  const { sessionId } = parseBody(boardBackgroundRemoveSchema, body)
  const current = await withTransaction(deps.db, async (tx) => {
    await sessionOwner(deps, tx, sessionId, user, true)
    const found = await boardRepository.currentBackground(tx, sessionId)
    if (found) {
      await boardRepository.markBackground(tx, found.id, 'delete_pending')
    }
    await boardRepository.touchSession(tx, sessionId, deps.now().toISOString())
    return found
  })
  await writeRealtime(deps, sessionId, 'background', { background: null })
  if (current) {
    await deps.storage.remove(BUCKET, [current.path])
    await boardRepository.deleteBackground(deps.db, current.id)
  }
  return { sessionId }
}
export async function boardCleanup(deps: AppDeps, secret: string | null) {
  if (!deps.cronSecret || secret !== deps.cronSecret) {
    throw new ApiError('forbidden')
  }
  const rows = await boardRepository.cleanupCandidates(
    deps.db,
    deps.now().toISOString(),
    new Date(deps.now().getTime() - 30 * 60_000).toISOString(),
  )
  let removed = 0
  const oldUploads = await boardRepository.cleanupBackgrounds(
    deps.db,
    new Date(deps.now().getTime() - 60 * 60_000).toISOString(),
  )
  for (const background of oldUploads) {
    try {
      await deps.storage.remove(BUCKET, [background.path])
      await boardRepository.deleteBackground(deps.db, background.id)
    } catch {
      /* Retry on the next scheduled run. */
    }
  }
  for (const row of rows) {
    try {
      if (row.status === 'active' && new Date(row.expires_at) > deps.now()) {
        const activeMember = await boardRepository.recentlyActiveMember(
          deps.db,
          row.id,
          new Date(deps.now().getTime() - 30 * 60_000).toISOString(),
        )
        if (activeMember) {
          continue
        }
      }
      if (row.status === 'active') {
        await withTransaction(deps.db, async (tx) => {
          await boardRepository.markClosing(tx, row.id)
          await boardRepository.clearClosingData(tx, row.id)
        })
        await writeRealtime(deps, row.id, 'finished', { sessionId: row.id })
      }
      await removeSessionFiles(deps, row.id)
      await boardRepository.deleteSession(deps.db, row.id)
      removed += 1
    } catch {
      await boardRepository
        .recordCleanupFailure(deps.db, row.id)
        .catch(() => undefined)
    }
  }
  return { removed }
}
