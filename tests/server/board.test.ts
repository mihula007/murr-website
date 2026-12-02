import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  createRoutes,
  type AppDeps,
} from '../../supabase/functions/_shared/app.ts'
import {
  GUEST,
  type Actor,
} from '../../supabase/functions/_shared/auth/actor.ts'
import type { AccessRole } from '../../supabase/functions/_shared/contracts/account.ts'
import {
  actorOf,
  createProfiledUser,
  resetAppData,
  testDb,
  testDeps,
} from './support.ts'

const db = testDb()
const deps: AppDeps = testDeps(db)
const routes = createRoutes(deps)

beforeEach(() => resetAppData(db))
afterAll(() => db.destroy())

function callBoard(
  operation: string,
  actor: Actor,
  body: unknown = {},
  headers = new Headers(),
) {
  const route = routes[operation]
  expect(route, `${operation} is registered`).toBeTypeOf('function')
  return route!({ actor, body, headers })
}

async function roleActor(
  role: AccessRole,
  options: { officerPermissions?: readonly string[] } = {},
) {
  const user = await createProfiledUser(db, role, options)
  return { user, actor: await actorOf(db, user.id) }
}

describe('board API routes', () => {
  it('registers the private session lifecycle operations on the existing api', () => {
    const routes = createRoutes(deps)

    for (const operation of [
      'board/sessions',
      'board/create',
      'board/join',
      'board/leave',
      'board/invite-refresh',
      'board/invite-revoke',
      'board/state',
      'board/operation',
      'board/drawing-permission',
      'board/camera',
      'board/chat-list',
      'board/chat-send',
      'board/clear',
      'board/finish',
      'board/heartbeat',
      'board/cleanup',
      'board/background-start',
      'board/background-complete',
      'board/background-remove',
    ]) {
      expect(routes[operation], `${operation} is registered`).toBeTypeOf(
        'function',
      )
    }
  })

  it('allows only managers and officers with the board permission to create sessions', async () => {
    await expect(
      callBoard('board/create', GUEST, { title: 'Осада' }),
    ).rejects.toMatchObject({
      code: 'not_authenticated',
    })
    for (const role of ['applicant', 'reader', 'member'] as const) {
      const { actor } = await roleActor(role)
      await expect(
        callBoard('board/create', actor, { title: 'Осада' }),
      ).rejects.toMatchObject({
        code: 'forbidden',
      })
    }

    const { user, actor } = await roleActor('officer', {
      officerPermissions: [],
    })
    await expect(
      callBoard('board/create', actor, { title: '  Осада  ' }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const { actor: master } = await roleActor('master')
    await callBoard('officer-permissions/save', master, {
      officerId: user.id,
      permissions: ['board.create'],
    })
    await expect(
      callBoard('board/create', actor, { title: '  Осада  ' }),
    ).resolves.toMatchObject({
      session: { title: 'Осада' },
      inviteToken: expect.any(String),
    })
    const result = (await callBoard('board/create', actor, {
      title: 'Крепость',
    })) as { session: { id: string }; inviteToken: string }
    const stored = await sql<{ invite_hash: string }>`
      select invite_hash from app.board_sessions where id = ${result.session.id}
    `.execute(db)
    expect(stored.rows[0]?.invite_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(stored.rows[0]?.invite_hash).not.toBe(result.inviteToken)
  })

  it('requires an officer permission to create boards while members can still join invited boards', async () => {
    const { user: officer, actor: officerActor } = await roleActor('officer', {
      officerPermissions: [],
    })
    const { actor: master } = await roleActor('master')
    const { actor: member } = await roleActor('member')

    await expect(
      callBoard('board/create', officerActor, { title: 'Без права' }),
    ).rejects.toMatchObject({ code: 'forbidden' })

    await expect(
      callBoard('officer-permissions/save', master, {
        officerId: officer.id,
        permissions: ['board.create'],
      }),
    ).resolves.toMatchObject({ permissions: ['board.create'] })

    const created = (await callBoard('board/create', officerActor, {
      title: 'Доска офицера',
    })) as { session: { id: string }; inviteToken: string }
    await expect(
      callBoard('board/join', member, {
        sessionId: created.session.id,
        inviteToken: created.inviteToken,
      }),
    ).resolves.toMatchObject({ sessionId: created.session.id })
    await callBoard('board/finish', officerActor, {
      sessionId: created.session.id,
    })
  })

  it('shares camera and lets read-only members use the temporary room chat', async () => {
    const { actor: owner } = await roleActor('admin')
    const { actor: participant } = await roleActor('member')
    const { actor: outsider } = await roleActor('member')
    const created = (await callBoard('board/create', owner, {
      title: 'Тактика',
      allowMemberDrawing: false,
    })) as { session: { id: string }; inviteToken: string }
    const sessionId = created.session.id
    await callBoard('board/join', participant, {
      sessionId,
      inviteToken: created.inviteToken,
    })
    const camera = { sessionId, zoom: 1.75, x: -220, y: 135 }
    await expect(
      callBoard('board/camera', participant, camera),
    ).resolves.toMatchObject({
      camera: { zoom: 1.75, x: -220, y: 135 },
    })
    await expect(
      callBoard('board/state', participant, { sessionId }),
    ).resolves.toMatchObject({ camera: { zoom: 1.75, x: -220, y: 135 } })
    await expect(
      callBoard('board/camera', outsider, camera),
    ).rejects.toMatchObject({ code: 'not_found' })

    await expect(
      callBoard('board/chat-send', participant, {
        sessionId,
        message: 'Идём через южный проход',
      }),
    ).resolves.toMatchObject({
      message: {
        authorNickname: expect.any(String),
        message: 'Идём через южный проход',
      },
    })
    await expect(
      callBoard('board/chat-list', owner, { sessionId }),
    ).resolves.toMatchObject({
      items: [{ message: 'Идём через южный проход' }],
    })
    await expect(
      callBoard('board/chat-list', outsider, { sessionId }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })

  it('creates a pending private background only for the owner and verifies actual bytes before making it current', async () => {
    const stored: string[] = []
    const files = new Set<string>()
    const imageBytes = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0x07, 0x80, 0, 0, 0x04, 0x38,
    ])
    const backgroundDeps: AppDeps = {
      ...deps,
      storage: {
        ...deps.storage,
        read: async () => ({
          size: imageBytes.length,
          head: imageBytes.slice(0, 32),
          bytes: imageBytes,
        }),
        signedUrl: async () => 'https://storage.example/signed',
        list: async (_bucket, folder) =>
          [...files].filter((path) => path.startsWith(`${folder}/`)),
        remove: async (_bucket, paths) => {
          stored.push(...paths)
          for (const path of paths) {
            files.delete(path)
          }
        },
      },
    }
    const backgroundRoutes = createRoutes(backgroundDeps)
    const { user, actor } = await roleActor('admin')
    const { actor: member } = await roleActor('member')
    const created = (await backgroundRoutes['board/create']!({
      actor,
      body: { title: 'Карта' },
      headers: new Headers(),
    })) as { session: { id: string } }
    const input = {
      sessionId: created.session.id,
      mimeType: 'image/png',
      sizeBytes: imageBytes.length,
      width: 1920,
      height: 1080,
    }
    await expect(
      backgroundRoutes['board/background-start']!({
        actor: member,
        body: input,
        headers: new Headers(),
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const upload = (await backgroundRoutes['board/background-start']!({
      actor,
      body: input,
      headers: new Headers(),
    })) as { backgroundId: string; path: string }
    await expect(
      backgroundRoutes['board/background-complete']!({
        actor,
        body: {
          sessionId: created.session.id,
          backgroundId: upload.backgroundId,
        },
        headers: new Headers(),
      }),
    ).resolves.toMatchObject({
      background: { path: upload.path, mimeType: 'image/png' },
    })
    files.add(upload.path)
    const result = (await backgroundRoutes['board/state']!({
      actor,
      body: { sessionId: created.session.id },
      headers: new Headers(),
    })) as { background: { path: string } }
    expect(result.background.path).toBe(upload.path)
    const replacement = (await backgroundRoutes['board/background-start']!({
      actor,
      body: input,
      headers: new Headers(),
    })) as { backgroundId: string; path: string }
    files.add(replacement.path)
    await expect(
      backgroundRoutes['board/background-complete']!({
        actor,
        body: {
          sessionId: created.session.id,
          backgroundId: replacement.backgroundId,
        },
        headers: new Headers(),
      }),
    ).resolves.toMatchObject({
      background: { path: replacement.path, mimeType: 'image/png' },
    })
    expect(stored).toEqual([upload.path])
    const replaced = (await backgroundRoutes['board/state']!({
      actor,
      body: { sessionId: created.session.id },
      headers: new Headers(),
    })) as { background: { path: string } }
    expect(replaced.background.path).toBe(replacement.path)
    await expect(
      backgroundRoutes['board/finish']!({
        actor,
        body: { sessionId: created.session.id },
        headers: new Headers(),
      }),
    ).resolves.toBeTruthy()
    expect(stored).toEqual([upload.path, replacement.path])
    const closed = await sql<{ id: string }>`
      select id
      from app.board_sessions where id = ${created.session.id}
    `.execute(db)
    expect(closed.rows).toEqual([])
    await expect(
      backgroundRoutes['board/state']!({
        actor,
        body: { sessionId: created.session.id },
        headers: new Headers(),
      }),
    ).rejects.toMatchObject({ code: 'not_found' })
    expect(user.id).toBeTruthy()
  })

  it('admits internal users by invite and hides the session list from members', async () => {
    const { actor: owner } = await roleActor('admin')
    const { actor: member } = await roleActor('member')
    const { actor: outsider } = await roleActor('member')
    const created = (await callBoard('board/create', owner, {
      title: 'Атака',
    })) as { session: { id: string }; inviteToken: string }

    await expect(
      callBoard('board/join', outsider, {
        sessionId: created.session.id,
        inviteToken: 'x'.repeat(48),
      }),
    ).rejects.toMatchObject({ code: 'not_found' })
    const joined = await callBoard('board/join', member, {
      sessionId: created.session.id,
      inviteToken: created.inviteToken,
    })
    expect(joined).toMatchObject({ sessionId: created.session.id })
    await expect(callBoard('board/sessions', member)).rejects.toMatchObject({
      code: 'forbidden',
    })
    await expect(callBoard('board/sessions', outsider)).rejects.toMatchObject({
      code: 'forbidden',
    })
  })

  it('rotates invites without removing existing members', async () => {
    const { actor: owner } = await roleActor('admin')
    const { actor: member } = await roleActor('member')
    const { actor: newcomer } = await roleActor('member')
    const created = (await callBoard('board/create', owner, {
      title: 'Оборона',
    })) as { session: { id: string }; inviteToken: string }
    await callBoard('board/join', member, {
      sessionId: created.session.id,
      inviteToken: created.inviteToken,
    })
    const rotated = (await callBoard('board/invite-refresh', owner, {
      sessionId: created.session.id,
    })) as { inviteToken: string }
    expect(rotated.inviteToken).not.toBe(created.inviteToken)
    await expect(
      callBoard('board/join', newcomer, {
        sessionId: created.session.id,
        inviteToken: created.inviteToken,
      }),
    ).rejects.toMatchObject({ code: 'not_found' })
    await expect(
      callBoard('board/state', member, { sessionId: created.session.id }),
    ).resolves.toMatchObject({ sessionId: created.session.id })
  })

  it('stores completed operations once and restores the current state from PostgreSQL', async () => {
    const { actor: owner } = await roleActor('admin')
    const created = (await callBoard('board/create', owner, {
      title: 'Мост',
    })) as { session: { id: string } }
    const operationId = randomUUID()
    const operation = {
      sessionId: created.session.id,
      operationId,
      action: {
        type: 'stroke',
        points: [
          { x: 10, y: 20 },
          { x: 30, y: 40 },
        ],
        color: '#ff0000',
        width: 4,
      },
    }
    const first = await callBoard('board/operation', owner, operation)
    const duplicate = await callBoard('board/operation', owner, operation)
    expect(duplicate).toEqual(first)
    expect(first).toMatchObject({ version: 1, operationId })
    await expect(
      callBoard('board/state', owner, { sessionId: created.session.id }),
    ).resolves.toMatchObject({
      version: 1,
      state: { elements: [{ id: operationId, action: { type: 'stroke' } }] },
    })
  })

  it('defaults new sessions to view-only, lets only the owner enable drawing, and enforces the setting on the server', async () => {
    const { actor: owner } = await roleActor('admin')
    const { actor: participant } = await roleActor('member')
    const created = (await callBoard('board/create', owner, {
      title: 'План обороны',
    })) as { session: { id: string }; inviteToken: string }
    await callBoard('board/join', participant, {
      sessionId: created.session.id,
      inviteToken: created.inviteToken,
    })
    await expect(
      callBoard('board/state', participant, { sessionId: created.session.id }),
    ).resolves.toMatchObject({ allowMemberDrawing: false })

    const action = {
      sessionId: created.session.id,
      operationId: randomUUID(),
      action: {
        type: 'line',
        from: { x: 10, y: 10 },
        to: { x: 100, y: 100 },
        color: '#e84b3c',
        width: 4,
      },
    }
    await expect(
      callBoard('board/operation', participant, action),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await expect(
      callBoard('board/drawing-permission', participant, {
        sessionId: created.session.id,
        allowMemberDrawing: true,
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })

    await expect(
      callBoard('board/drawing-permission', owner, {
        sessionId: created.session.id,
        allowMemberDrawing: true,
      }),
    ).resolves.toMatchObject({ allowMemberDrawing: true })
    await expect(
      callBoard('board/operation', participant, action),
    ).resolves.toMatchObject({ operationId: action.operationId, version: 1 })

    await callBoard('board/drawing-permission', owner, {
      sessionId: created.session.id,
      allowMemberDrawing: false,
    })
    await expect(
      callBoard('board/operation', participant, {
        ...action,
        operationId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('retries closed-session Storage cleanup after a partial failure', async () => {
    const { actor: owner } = await roleActor('admin')
    const created = (await callBoard('board/create', owner, {
      title: 'Временная карта',
    })) as { session: { id: string } }
    await sql`
      update app.board_sessions
      set status = 'closing', invite_hash = null
      where id = ${created.session.id}
    `.execute(db)

    let objectExists = true
    let failedOnce = false
    const cleanupDeps: AppDeps = {
      ...deps,
      cronSecret: 'board-cron-test',
      storage: {
        ...deps.storage,
        list: async () => (objectExists ? ['map/file.png'] : []),
        remove: async () => {
          if (!failedOnce) {
            failedOnce = true
            throw new Error('temporary_storage_failure')
          }
          objectExists = false
        },
      },
    }
    const cleanup = createRoutes(cleanupDeps)['board/cleanup']!
    const first = (await cleanup({
      headers: new Headers({ 'x-cron-secret': 'board-cron-test' }),
      body: {},
      actor: GUEST,
    })) as { removed: number }
    expect(first.removed).toBe(0)
    await expect(
      db
        .selectFrom('app.board_sessions')
        .select('id')
        .where('id', '=', created.session.id)
        .executeTakeFirst(),
    ).resolves.toBeTruthy()

    const second = (await cleanup({
      headers: new Headers({ 'x-cron-secret': 'board-cron-test' }),
      body: {},
      actor: GUEST,
    })) as { removed: number }
    expect(second.removed).toBe(1)
    await expect(
      db
        .selectFrom('app.board_sessions')
        .select('id')
        .where('id', '=', created.session.id)
        .executeTakeFirst(),
    ).resolves.toBeUndefined()
  })
})
