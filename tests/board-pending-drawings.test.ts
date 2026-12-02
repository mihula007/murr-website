import { describe, expect, it } from 'vitest'
import { removeConfirmedPendingDrawings } from '../src/features/board/pending-drawings.ts'

describe('pending board drawings', () => {
  it('keeps a local drawing visible until its operation is in the refreshed state', () => {
    const pending = new Map([
      [
        'op-1',
        {
          type: 'line' as const,
          from: { x: 10, y: 20 },
          to: { x: 40, y: 60 },
          color: '#e84b3c',
          width: 4,
        },
      ],
    ])

    expect(removeConfirmedPendingDrawings(pending, [])).toEqual(pending)
    expect(
      removeConfirmedPendingDrawings(pending, [{ operationId: 'op-1' }]),
    ).toEqual(new Map())
  })
})
