import { sql } from 'kysely'
import type { BoardAction, BoardState } from '../contracts/board.ts'
import type { Executor } from '../db/client.ts'
import type { Json } from '../db/database.types.ts'
type JsonValue = Exclude<Json, null>

/** All board database queries live here; service.ts owns rules and transactions. */
export const boardRepository = {
  async activeSession(db: Executor, id: string, now: string, lock = false) {
    let query = db
      .selectFrom('app.board_sessions')
      .selectAll()
      .where('id', '=', id)
      .where('status', '=', 'active')
      .where('expires_at', '>', now)
    if (lock) {
      query = query.forUpdate() as typeof query
    }
    return query.executeTakeFirst()
  },
  hasMember(db: Executor, id: string, userId: string) {
    return db
      .selectFrom('app.board_members')
      .select('user_id')
      .where('session_id', '=', id)
      .where('user_id', '=', userId)
      .executeTakeFirst()
  },
  addMember(tx: Executor, sessionId: string, userId: string) {
    return tx
      .insertInto('app.board_members')
      .values({ session_id: sessionId, user_id: userId })
      .onConflict((c) => c.columns(['session_id', 'user_id']).doNothing())
      .execute()
  },
  addRealtimeMembership(tx: Executor, sessionId: string, userId: string) {
    return sql`
      insert into public.board_realtime_memberships (session_id, user_id)
      values (${sessionId}::uuid, ${userId}::uuid)
      on conflict do nothing
    `.execute(tx)
  },
  removeRealtimeMembership(tx: Executor, sessionId: string, userId: string) {
    return sql`
      delete from public.board_realtime_memberships
      where session_id = ${sessionId}::uuid and user_id = ${userId}::uuid
    `.execute(tx)
  },
  listSessions(db: Executor, userId: string, now: string) {
    return db
      .selectFrom('app.board_sessions as s')
      .innerJoin('app.board_members as m', (j) =>
        j.onRef('m.session_id', '=', 's.id').on('m.user_id', '=', userId),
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
      .where('s.expires_at', '>', now)
      .orderBy('s.last_activity_at', 'desc')
      .limit(50)
      .execute()
  },
  ownedActiveSessions(db: Executor, userId: string, now: string) {
    return db
      .selectFrom('app.board_sessions')
      .select('id')
      .where('owner_id', '=', userId)
      .where('status', '=', 'active')
      .where('expires_at', '>', now)
      .execute()
  },
  createSession(
    tx: Executor,
    input: {
      id: string
      ownerId: string
      title: string
      inviteHash: string
      allowMemberDrawing: boolean
    },
  ) {
    return tx
      .insertInto('app.board_sessions')
      .values({
        id: input.id,
        owner_id: input.ownerId,
        title: input.title,
        invite_hash: input.inviteHash,
        allow_member_drawing: input.allowMemberDrawing,
      })
      .returning(['id', 'title', 'created_at', 'expires_at'])
      .executeTakeFirstOrThrow()
  },
  setMemberDrawing(tx: Executor, sessionId: string, allowed: boolean) {
    return tx
      .updateTable('app.board_sessions')
      .set({ allow_member_drawing: allowed })
      .where('id', '=', sessionId)
      .returning('allow_member_drawing')
      .executeTakeFirstOrThrow()
  },
  saveCamera(
    tx: Executor,
    sessionId: string,
    camera: { zoom: number; x: number; y: number },
  ) {
    return tx
      .updateTable('app.board_sessions')
      .set({ camera_zoom: camera.zoom, camera_x: camera.x, camera_y: camera.y })
      .where('id', '=', sessionId)
      .execute()
  },
  chatMessages(db: Executor, sessionId: string) {
    return db
      .selectFrom('app.board_chat_messages')
      .select(['id', 'author_id', 'author_nickname', 'message', 'created_at'])
      .where('session_id', '=', sessionId)
      .orderBy('created_at', 'desc')
      .limit(100)
      .execute()
  },
  recentChatCount(
    db: Executor,
    sessionId: string,
    authorId: string,
    after: string,
  ) {
    return db
      .selectFrom('app.board_chat_messages')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('session_id', '=', sessionId)
      .where('author_id', '=', authorId)
      .where('created_at', '>', after)
      .executeTakeFirstOrThrow()
  },
  insertChatMessage(
    tx: Executor,
    input: {
      id: string
      sessionId: string
      authorId: string
      authorNickname: string
      message: string
      createdAt: string
    },
  ) {
    return tx
      .insertInto('app.board_chat_messages')
      .values({
        id: input.id,
        session_id: input.sessionId,
        author_id: input.authorId,
        author_nickname: input.authorNickname,
        message: input.message,
        created_at: input.createdAt,
      })
      .returning([
        'id',
        'author_id',
        'author_nickname',
        'message',
        'created_at',
      ])
      .executeTakeFirstOrThrow()
  },
  trimChatMessages(tx: Executor, sessionId: string) {
    return sql`delete from app.board_chat_messages where session_id = ${sessionId}::uuid and id not in (select id from app.board_chat_messages where session_id = ${sessionId}::uuid order by created_at desc limit 100)`.execute(
      tx,
    )
  },
  countMembers(db: Executor, sessionId: string) {
    return db
      .selectFrom('app.board_members')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('session_id', '=', sessionId)
      .executeTakeFirstOrThrow()
  },
  touchSession(db: Executor, sessionId: string, now: string) {
    return db
      .updateTable('app.board_sessions')
      .set({ last_activity_at: now })
      .where('id', '=', sessionId)
      .execute()
  },
  currentBackground(db: Executor, sessionId: string) {
    return db
      .selectFrom('app.board_backgrounds')
      .selectAll()
      .where('session_id', '=', sessionId)
      .where('status', '=', 'current')
      .executeTakeFirst()
  },
  insertPendingBackground(
    tx: Executor,
    input: {
      id: string
      sessionId: string
      path: string
      mimeType: string
      sizeBytes: number
      width: number
      height: number
    },
  ) {
    return tx
      .insertInto('app.board_backgrounds')
      .values({
        id: input.id,
        session_id: input.sessionId,
        path: input.path,
        mime_type: input.mimeType,
        size_bytes: input.sizeBytes,
        width: input.width,
        height: input.height,
        status: 'pending',
      })
      .execute()
  },
  pendingBackground(tx: Executor, sessionId: string, id: string) {
    return tx
      .selectFrom('app.board_backgrounds')
      .selectAll()
      .where('session_id', '=', sessionId)
      .where('id', '=', id)
      .where('status', '=', 'pending')
      .forUpdate()
      .executeTakeFirst()
  },
  backgroundById(db: Executor, id: string) {
    return db
      .selectFrom('app.board_backgrounds')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst()
  },
  markBackground(
    tx: Executor,
    id: string,
    status: 'current' | 'delete_pending',
  ) {
    return tx
      .updateTable('app.board_backgrounds')
      .set({ status })
      .where('id', '=', id)
      .execute()
  },
  deleteBackground(db: Executor, id: string) {
    return db.deleteFrom('app.board_backgrounds').where('id', '=', id).execute()
  },
  cleanupBackgrounds(db: Executor, pendingBefore: string) {
    return db
      .selectFrom('app.board_backgrounds')
      .selectAll()
      .where((eb) =>
        eb.or([
          eb('status', '=', 'delete_pending'),
          eb.and([
            eb('status', '=', 'pending'),
            eb('created_at', '<=', pendingBefore),
          ]),
        ]),
      )
      .limit(100)
      .execute()
  },
  members(db: Executor, sessionId: string) {
    return db
      .selectFrom('app.board_members as m')
      .innerJoin('app.profiles as p', 'p.id', 'm.user_id')
      .select(['m.user_id', 'p.game_nickname'])
      .where('m.session_id', '=', sessionId)
      .orderBy('m.joined_at')
      .execute()
  },
  operations(db: Executor, sessionId: string, afterVersion: number) {
    return db
      .selectFrom('app.board_operations')
      .select(['operation_id', 'version', 'author_id', 'action'])
      .where('session_id', '=', sessionId)
      .where('version', '>', afterVersion)
      .where('action', 'is not', null)
      .orderBy('version')
      .execute()
  },
  operation(db: Executor, sessionId: string, operationId: string) {
    return db
      .selectFrom('app.board_operations')
      .select(['operation_id', 'version'])
      .where('session_id', '=', sessionId)
      .where('operation_id', '=', operationId)
      .executeTakeFirst()
  },
  memberStacks(tx: Executor, sessionId: string, userId: string) {
    return tx
      .selectFrom('app.board_members')
      .select(['undo_stack', 'redo_stack'])
      .where('session_id', '=', sessionId)
      .where('user_id', '=', userId)
      .forUpdate()
      .executeTakeFirstOrThrow()
  },
  saveState(
    tx: Executor,
    sessionId: string,
    state: BoardState,
    version: number,
    actionCount: number,
    now: string,
  ) {
    return tx
      .updateTable('app.board_sessions')
      .set({
        state: state as JsonValue,
        version,
        action_count: actionCount,
        last_activity_at: now,
      })
      .where('id', '=', sessionId)
      .execute()
  },
  saveMemberStacks(
    tx: Executor,
    sessionId: string,
    userId: string,
    undo: string[],
    redo: string[],
    now: string,
  ) {
    return tx
      .updateTable('app.board_members')
      .set({
        undo_stack: undo as JsonValue,
        redo_stack: redo as JsonValue,
        last_seen_at: now,
      })
      .where('session_id', '=', sessionId)
      .where('user_id', '=', userId)
      .execute()
  },
  insertOperation(
    tx: Executor,
    input: {
      sessionId: string
      operationId: string
      version: number
      authorId: string
      action: BoardAction | null
    },
  ) {
    return tx
      .insertInto('app.board_operations')
      .values({
        session_id: input.sessionId,
        operation_id: input.operationId,
        version: input.version,
        author_id: input.authorId,
        action: input.action as Json | null,
      })
      .execute()
  },
  oldOperations(tx: Executor, sessionId: string, offset: number) {
    return tx
      .selectFrom('app.board_operations')
      .select('operation_id')
      .where('session_id', '=', sessionId)
      .orderBy('version', 'desc')
      .offset(offset)
      .execute()
  },
  compactOperations(tx: Executor, sessionId: string, operationIds: string[]) {
    return tx
      .updateTable('app.board_operations')
      .set({ action: null })
      .where('session_id', '=', sessionId)
      .where('operation_id', 'in', operationIds)
      .execute()
  },
  setInvite(tx: Executor, sessionId: string, hash: string | null) {
    return tx
      .updateTable('app.board_sessions')
      .set({ invite_hash: hash })
      .where('id', '=', sessionId)
      .execute()
  },
  deleteMember(tx: Executor, sessionId: string, userId: string) {
    return tx
      .deleteFrom('app.board_members')
      .where('session_id', '=', sessionId)
      .where('user_id', '=', userId)
      .execute()
  },
  sessionVersion(tx: Executor, sessionId: string) {
    return tx
      .selectFrom('app.board_sessions')
      .select('version')
      .where('id', '=', sessionId)
      .executeTakeFirstOrThrow()
  },
  clearSession(tx: Executor, sessionId: string, version: number, now: string) {
    return tx
      .updateTable('app.board_sessions')
      .set({
        state: { elements: [], history: {} } as JsonValue,
        version,
        last_activity_at: now,
      })
      .where('id', '=', sessionId)
      .execute()
  },
  countClear(tx: Executor, sessionId: string) {
    return tx
      .updateTable('app.board_sessions')
      .set((eb) => ({ action_count: eb('action_count', '+', 1) }))
      .where('id', '=', sessionId)
      .execute()
  },
  resetMemberStacks(tx: Executor, sessionId: string) {
    return tx
      .updateTable('app.board_members')
      .set({ undo_stack: [], redo_stack: [] })
      .where('session_id', '=', sessionId)
      .execute()
  },
  ownerSessions(db: Executor, ownerId: string) {
    return db
      .selectFrom('app.board_sessions')
      .select('id')
      .where('owner_id', '=', ownerId)
      .execute()
  },
  markClosing(db: Executor, sessionId: string) {
    return sql`
      update app.board_sessions
      set status = 'closing', invite_hash = null,
          state = '{"elements":[],"history":{}}'::jsonb
      where id = ${sessionId}::uuid
    `.execute(db)
  },
  clearClosingData(db: Executor, sessionId: string) {
    return (async () => {
      await sql`delete from app.board_operations where session_id = ${sessionId}::uuid`.execute(
        db,
      )
      await sql`delete from app.board_members where session_id = ${sessionId}::uuid`.execute(
        db,
      )
      await sql`delete from public.board_realtime_memberships where session_id = ${sessionId}::uuid`.execute(
        db,
      )
    })()
  },
  deleteSession(db: Executor, sessionId: string) {
    return db
      .deleteFrom('app.board_sessions')
      .where('id', '=', sessionId)
      .execute()
  },
  heartbeat(tx: Executor, sessionId: string, userId: string, now: string) {
    return tx
      .updateTable('app.board_members')
      .set({ last_seen_at: now })
      .where('session_id', '=', sessionId)
      .where('user_id', '=', userId)
      .execute()
  },
  cleanupCandidates(db: Executor, now: string, inactiveAt: string) {
    return db
      .selectFrom('app.board_sessions')
      .select(['id', 'status', 'owner_id', 'expires_at'])
      .where((eb) =>
        eb.or([
          eb('status', '=', 'closing'),
          eb('expires_at', '<=', now),
          eb('last_activity_at', '<=', inactiveAt),
        ]),
      )
      .limit(50)
      .execute()
  },
  recentlyActiveMember(db: Executor, sessionId: string, since: string) {
    return db
      .selectFrom('app.board_members')
      .select('user_id')
      .where('session_id', '=', sessionId)
      .where('last_seen_at', '>', since)
      .executeTakeFirst()
  },
  recordCleanupFailure(db: Executor, sessionId: string) {
    return db
      .updateTable('app.board_sessions')
      .set((eb) => ({
        cleanup_attempts: eb('cleanup_attempts', '+', 1),
        cleanup_error: 'storage_cleanup_failed',
      }))
      .where('id', '=', sessionId)
      .execute()
  },
}
