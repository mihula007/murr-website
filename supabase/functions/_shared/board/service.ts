import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'
import { sql } from 'kysely'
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
  boardHeartbeatSchema,
  boardJoinSchema,
  boardOperationSchema,
  boardSessionIdSchema,
  boardStateSchema,
  BOARD_MAX_ELEMENTS,
  BOARD_MAX_OPERATIONS,
  BOARD_OPERATION_LOG_SIZE,
  type BoardAction,
  type BoardElement,
  type BoardState,
} from '../contracts/board.ts'
import { withTransaction, type Executor } from '../db/client.ts'
import { ApiError } from '../http/errors.ts'
import { parseBody } from '../http/validation.ts'

const BUCKET = 'board-backgrounds'
const OWNER_ROLES = ['officer', 'master', 'admin'] as const
type SessionRow = {
  id: string
  owner_id: string
  title: string
  invite_hash: string | null
  status: string
  state: unknown
  version: number
  action_count: number
  created_at: string
  expires_at: string
}
const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex')
const matchesInvite = (token: string, expected: string | null) => {
  if (!expected || !/^[a-f0-9]{64}$/i.test(expected)) return false
  return timingSafeEqual(
    Buffer.from(tokenHash(token), 'hex'),
    Buffer.from(expected, 'hex'),
  )
}
const inviteToken = () => randomBytes(32).toString('base64url')
const asState = (value: unknown): BoardState => boardStateSchema.parse(value)

async function activeSession(
  db: Executor,
  id: string,
  lock = false,
): Promise<SessionRow> {
  let query = db
    .selectFrom('app.board_sessions')
    .selectAll()
    .where('id', '=', id)
    .where('status', '=', 'active')
    .where('expires_at', '>', new Date().toISOString())
  if (lock) query = query.forUpdate() as typeof query
  const row = await query.executeTakeFirst()
  if (!row) throw new ApiError('not_found')
  return row as SessionRow
}
async function requireMember(db: Executor, id: string, userId: string) {
  const row = await db
    .selectFrom('app.board_members')
    .select('user_id')
    .where('session_id', '=', id)
    .where('user_id', '=', userId)
    .executeTakeFirst()
  if (!row) throw new ApiError('not_found')
}
async function addMembership(tx: Executor, sessionId: string, userId: string) {
  await tx
    .insertInto('app.board_members')
    .values({ session_id: sessionId, user_id: userId })
    .onConflict((c) => c.columns(['session_id', 'user_id']).doNothing())
    .execute()
  await sql`insert into public.board_realtime_memberships (session_id, user_id) values (${sessionId}::uuid, ${userId}::uuid) on conflict do nothing`.execute(
    tx,
  )
}
function member(actor: Actor): ProfiledActor {
  const user = requireProfile(actor)
  if (!['member', ...OWNER_ROLES].includes(user.profile.access_role as never))
    throw new ApiError('forbidden')
  return user
}
function owner(actor: Actor) {
  return requireRole(actor, OWNER_ROLES)
}
async function sessionOwner(
  db: Executor,
  id: string,
  actor: ProfiledActor,
  lock = false,
) {
  const row = await activeSession(db, id, lock)
  if (row.owner_id !== actor.userId) throw new ApiError('forbidden')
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
        if (target.action.type === 'erase') {
          for (const id of target.targetIds ?? []) {
            const affected = elements.find((item) => item.id === id)
            if (!affected) continue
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
  if (action.type === 'erase') {
    const eligible = action.targetIds.filter((id) =>
      elements.some((el) => el.id === id && !el.erasedBy.includes(operationId)),
    )
    for (const id of eligible) {
      const el = elements.find((item) => item.id === id)
      if (el) el.erasedBy.push(operationId)
    }
    history[operationId] = { authorId, action, targetIds: eligible, version }
  } else {
    if (elements.length >= BOARD_MAX_ELEMENTS)
      throw new ApiError('state_conflict')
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
  if (undo.length > 100) undo.shift()
  redo.length = 0
  return { state: { elements, history }, undo, redo }
}

export async function boardSessions(deps: AppDeps, actor: Actor) {
  const user = member(actor)
  const rows = await deps.db
    .selectFrom('app.board_sessions as s')
    .innerJoin('app.board_members as m', (j) =>
      j.onRef('m.session_id', '=', 's.id').on('m.user_id', '=', user.userId),
    )
    .innerJoin('app.profiles as p', 'p.id', 's.owner_id')
    .select([
      's.id',
      's.title',
      's.created_at',
      's.expires_at',
      's.owner_id',
      'p.game_nickname',
    ])
    .where('s.status', '=', 'active')
    .where('s.expires_at', '>', deps.now().toISOString())
    .orderBy('s.last_activity_at', 'desc')
    .limit(50)
    .execute()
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
  const user = owner(actor)
  const input = parseBody(boardCreateSchema, body)
  const token = inviteToken()
  const id = randomUUID()
  const result = await withTransaction(deps.db, async (tx) => {
    const current = await tx
      .selectFrom('app.board_sessions')
      .select('id')
      .where('owner_id', '=', user.userId)
      .where('status', '=', 'active')
      .where('expires_at', '>', deps.now().toISOString())
      .execute()
    if (current.length >= 50) throw new ApiError('state_conflict')
    const row = await tx
      .insertInto('app.board_sessions')
      .values({
        id,
        owner_id: user.userId,
        title: input.title,
        invite_hash: tokenHash(token),
      })
      .returning(['id', 'title', 'created_at', 'expires_at'])
      .executeTakeFirstOrThrow()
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
    const session = await activeSession(tx, input.sessionId, true)
    if (!matchesInvite(input.inviteToken, session.invite_hash))
      throw new ApiError('not_found')
    await addMembership(tx, session.id, user.userId)
    await tx
      .updateTable('app.board_sessions')
      .set({ last_activity_at: deps.now().toISOString() })
      .where('id', '=', session.id)
      .execute()
    return { sessionId: session.id }
  })
}
export async function boardState(deps: AppDeps, actor: Actor, body: unknown) {
  const user = member(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  const session = await activeSession(deps.db, sessionId)
  await requireMember(deps.db, sessionId, user.userId)
  const background = await deps.db
    .selectFrom('app.board_backgrounds')
    .selectAll()
    .where('session_id', '=', sessionId)
    .where('status', '=', 'current')
    .executeTakeFirst()
  const signedUrl = background
    ? await deps.storage.signedUrl(BUCKET, background.path, 300)
    : null
  return {
    sessionId,
    title: session.title,
    ownerId: session.owner_id,
    expiresAt: session.expires_at,
    version: Number(session.version),
    state: asState(session.state),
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
    operations: await deps.db
      .selectFrom('app.board_operations')
      .select(['operation_id', 'version', 'author_id', 'action'])
      .where('session_id', '=', sessionId)
      .where(
        'version',
        '>',
        Math.max(0, Number(session.version) - BOARD_OPERATION_LOG_SIZE),
      )
      .where('action', 'is not', null)
      .orderBy('version')
      .execute()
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
export async function boardOperation(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
) {
  const user = member(actor)
  const input = parseBody(boardOperationSchema, body)
  if (Buffer.byteLength(JSON.stringify(input.action)) > 8192)
    throw new ApiError('validation_failed')
  const result = await withTransaction(deps.db, async (tx) => {
    await requireMember(tx, input.sessionId, user.userId)
    const session = await activeSession(tx, input.sessionId, true)
    const prior = await tx
      .selectFrom('app.board_operations')
      .select(['operation_id', 'version'])
      .where('session_id', '=', input.sessionId)
      .where('operation_id', '=', input.operationId)
      .executeTakeFirst()
    if (prior)
      return {
        operationId: input.operationId,
        version: Number(prior.version),
        duplicate: true,
      }
    if (Number(session.action_count) >= BOARD_MAX_OPERATIONS)
      throw new ApiError('state_conflict')
    const memberRow = await tx
      .selectFrom('app.board_members')
      .select(['undo_stack', 'redo_stack'])
      .where('session_id', '=', input.sessionId)
      .where('user_id', '=', user.userId)
      .forUpdate()
      .executeTakeFirstOrThrow()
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
    if (Buffer.byteLength(stateJson) > 1_048_576)
      throw new ApiError('state_conflict')
    await tx
      .updateTable('app.board_sessions')
      .set({
        state: JSON.parse(stateJson),
        version,
        action_count: Number(session.action_count) + 1,
        last_activity_at: deps.now().toISOString(),
      })
      .where('id', '=', input.sessionId)
      .execute()
    await tx
      .updateTable('app.board_members')
      .set({
        undo_stack: changed.undo,
        redo_stack: changed.redo,
        last_seen_at: deps.now().toISOString(),
      })
      .where('session_id', '=', input.sessionId)
      .where('user_id', '=', user.userId)
      .execute()
    await tx
      .insertInto('app.board_operations')
      .values({
        session_id: input.sessionId,
        operation_id: input.operationId,
        version,
        author_id: user.userId,
        action: input.action,
      })
      .execute()
    const old = await tx
      .selectFrom('app.board_operations')
      .select('operation_id')
      .where('session_id', '=', input.sessionId)
      .orderBy('version', 'desc')
      .offset(BOARD_OPERATION_LOG_SIZE)
      .execute()
    if (old.length)
      await tx
        .updateTable('app.board_operations')
        .set({ action: null })
        .where('session_id', '=', input.sessionId)
        .where(
          'operation_id',
          'in',
          old.map((r) => r.operation_id),
        )
        .execute()
    return { operationId: input.operationId, version, duplicate: false }
  })
  if (!result.duplicate)
    await writeRealtime(deps, input.sessionId, 'operation', {
      ...result,
      authorId: user.userId,
      action: input.action,
    })
  return { operationId: result.operationId, version: result.version }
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
    await sessionOwner(tx, sessionId, user, true)
    await tx
      .updateTable('app.board_sessions')
      .set({ invite_hash: tokenHash(token) })
      .where('id', '=', sessionId)
      .execute()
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
    await sessionOwner(tx, sessionId, user, true)
    await tx
      .updateTable('app.board_sessions')
      .set({ invite_hash: null })
      .where('id', '=', sessionId)
      .execute()
  })
  return { sessionId }
}
export async function boardLeave(deps: AppDeps, actor: Actor, body: unknown) {
  const user = member(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  await withTransaction(deps.db, async (tx) => {
    await requireMember(tx, sessionId, user.userId)
    await tx
      .deleteFrom('app.board_members')
      .where('session_id', '=', sessionId)
      .where('user_id', '=', user.userId)
      .execute()
    await sql`delete from public.board_realtime_memberships where session_id = ${sessionId}::uuid and user_id = ${user.userId}::uuid`.execute(
      tx,
    )
  })
  return { sessionId }
}
export async function boardClear(deps: AppDeps, actor: Actor, body: unknown) {
  const user = owner(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  const result = await withTransaction(deps.db, async (tx) => {
    await sessionOwner(tx, sessionId, user, true)
    const row = await tx
      .selectFrom('app.board_sessions')
      .select('version')
      .where('id', '=', sessionId)
      .executeTakeFirstOrThrow()
    const version = Number(row.version) + 1
    const operationId = randomUUID()
    await tx
      .updateTable('app.board_sessions')
      .set({
        state: { elements: [], history: {} },
        version,
        last_activity_at: deps.now().toISOString(),
      })
      .where('id', '=', sessionId)
      .execute()
    await tx
      .insertInto('app.board_operations')
      .values({
        session_id: sessionId,
        operation_id: operationId,
        version,
        author_id: user.userId,
        action: null,
      })
      .execute()
    await tx
      .updateTable('app.board_sessions')
      .set((eb) => ({ action_count: eb('action_count', '+', 1) }))
      .where('id', '=', sessionId)
      .execute()
    await tx
      .updateTable('app.board_members')
      .set({ undo_stack: [], redo_stack: [] })
      .where('session_id', '=', sessionId)
      .execute()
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
  const rows = await deps.db
    .selectFrom('app.board_backgrounds')
    .select('path')
    .where('session_id', '=', sessionId)
    .execute()
  if (rows.length)
    await deps.storage.remove(
      BUCKET,
      rows.map((r) => r.path),
    )
}
/** Account removal calls this before deleting the profile; a failed Storage
 * request leaves the session metadata in place so the deletion can be retried. */
export async function cleanupOwnedBoardSessions(
  deps: AppDeps,
  ownerId: string,
) {
  const rows = await deps.db
    .selectFrom('app.board_sessions')
    .select('id')
    .where('owner_id', '=', ownerId)
    .execute()
  for (const row of rows) {
    await deps.db
      .updateTable('app.board_sessions')
      .set({ status: 'closing', invite_hash: null })
      .where('id', '=', row.id)
      .execute()
    await removeSessionFiles(deps, row.id)
    await deps.db
      .deleteFrom('app.board_sessions')
      .where('id', '=', row.id)
      .execute()
  }
}
export async function boardFinish(deps: AppDeps, actor: Actor, body: unknown) {
  const user = owner(actor)
  const { sessionId } = parseBody(boardSessionIdSchema, body)
  const row = await withTransaction(deps.db, async (tx) => {
    const session = await sessionOwner(tx, sessionId, user, true)
    await tx
      .updateTable('app.board_sessions')
      .set({
        status: 'closing',
        invite_hash: null,
      })
      .where('id', '=', sessionId)
      .execute()
    return session
  })
  await writeRealtime(deps, sessionId, 'finished', { sessionId })
  await removeSessionFiles(deps, sessionId)
  await withTransaction(deps.db, async (tx) => {
    await writeAudit(tx, {
      category: 'boards',
      action: 'board_finished',
      summary: 'Завершён сеанс доски',
      actor: auditPerson(user),
      target: { kind: 'board', id: sessionId },
    })
    await tx
      .deleteFrom('app.board_sessions')
      .where('id', '=', sessionId)
      .execute()
  })
  void row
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
      await tx
        .updateTable('app.board_members')
        .set({ last_seen_at: deps.now().toISOString() })
        .where('session_id', '=', id)
        .where('user_id', '=', user.userId)
        .execute()
    }
  })
  return { ok: true }
}
export async function boardCleanup(deps: AppDeps, secret: string | null) {
  if (!deps.cronSecret || secret !== deps.cronSecret)
    throw new ApiError('forbidden')
  const rows = await deps.db
    .selectFrom('app.board_sessions')
    .select(['id', 'status', 'owner_id', 'expires_at'])
    .where((eb) =>
      eb.or([
        eb('status', '=', 'closing'),
        eb('expires_at', '<=', deps.now().toISOString()),
        eb(
          'last_activity_at',
          '<=',
          new Date(deps.now().getTime() - 30 * 60_000).toISOString(),
        ),
      ]),
    )
    .limit(50)
    .execute()
  let removed = 0
  for (const row of rows) {
    try {
      if (row.status === 'active' && new Date(row.expires_at) > deps.now()) {
        const activeMember = await deps.db
          .selectFrom('app.board_members')
          .select('user_id')
          .where('session_id', '=', row.id)
          .where(
            'last_seen_at',
            '>',
            new Date(deps.now().getTime() - 30 * 60_000).toISOString(),
          )
          .executeTakeFirst()
        if (activeMember) continue
      }
      await withTransaction(deps.db, async (tx) => {
        await tx
          .updateTable('app.board_sessions')
          .set({ status: 'closing', invite_hash: null })
          .where('id', '=', row.id)
          .execute()
      })
      await removeSessionFiles(deps, row.id)
      await deps.db
        .deleteFrom('app.board_sessions')
        .where('id', '=', row.id)
        .execute()
      removed += 1
    } catch {
      await deps.db
        .updateTable('app.board_sessions')
        .set((eb) => ({
          cleanup_attempts: eb('cleanup_attempts', '+', 1),
          cleanup_error: 'storage_cleanup_failed',
        }))
        .where('id', '=', row.id)
        .execute()
        .catch(() => undefined)
    }
  }
  return { removed }
}
