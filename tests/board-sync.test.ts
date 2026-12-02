import { describe, expect, it } from 'vitest'
import { reconcileBoardEvents } from '../src/features/board/sync.ts'
import { resolveBoardPresence } from '../src/features/board/presence.ts'
import type {
  BoardSessionState,
  BoardOperationRecord,
} from '../supabase/functions/_shared/contracts/board.ts'

const authorId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const makeSnapshot = (sessionId: string, version = 0): BoardSessionState => ({
  sessionId,
  title: 'Осада',
  ownerId: authorId,
  expiresAt: '2026-12-03T00:00:00.000Z',
  allowMemberDrawing: true,
  camera: { zoom: 1, x: 0, y: 0 },
  version,
  state: { elements: [], history: {} },
  members: [{ userId: authorId, nickname: 'Мурр', color: '#d86b5d' }],
  background: null,
  operations: [],
})
const operation = (version: number, suffix: string): BoardOperationRecord => ({
  operationId: `bbbbbbbb-bbbb-4bbb-8bbb-${suffix.repeat(12)}`,
  version,
  authorId,
  action: {
    type: 'stroke',
    points: [
      { x: version, y: 1 },
      { x: version + 10, y: 5 },
    ],
    color: '#ff0000',
    width: 4,
  },
})

describe('board sync', () => {
  it('replays events buffered while the initial snapshot is loading and ignores duplicates', () => {
    const first = operation(1, '1')
    const second = operation(2, '2')
    const result = reconcileBoardEvents(makeSnapshot('session-a'), [
      first,
      second,
      second,
    ])
    expect(result.state.version).toBe(2)
    expect(result.state.state.elements.map((item) => item.id)).toEqual([
      first.operationId,
      second.operationId,
    ])
    expect(result.needsResync).toBe(false)
  })

  it('requests a fresh snapshot after a version gap and ignores old events on reconnect', () => {
    const gap = reconcileBoardEvents(makeSnapshot('session-a'), [
      operation(2, '2'),
    ])
    expect(gap.needsResync).toBe(true)
    const alreadyApplied = reconcileBoardEvents(makeSnapshot('session-a', 2), [
      operation(1, '1'),
      operation(2, '2'),
    ])
    expect(alreadyApplied.state.version).toBe(2)
    expect(alreadyApplied.state.state.elements).toHaveLength(0)
  })

  it('keeps state for different sessions isolated', () => {
    const a = reconcileBoardEvents(makeSnapshot('session-a'), [
      operation(1, '1'),
    ])
    const b = reconcileBoardEvents(makeSnapshot('session-b'), [])
    expect(a.state.state.elements).toHaveLength(1)
    expect(b.state.state.elements).toHaveLength(0)
    expect(b.state.sessionId).toBe('session-b')
  })

  it('uses server names/colors for presence and ignores unknown participant keys', () => {
    const members = makeSnapshot('session-a').members
    expect(
      resolveBoardPresence(
        {
          [authorId]: [{ nickname: 'подделка', status: 'drawing' }],
          'cccccccc-cccc-4ccc-8ccc-cccccccccccc': [{ status: 'online' }],
        },
        members,
      ),
    ).toEqual([{ ...members[0], status: 'drawing' }])
  })
})
