import { describe, expect, it } from 'vitest'
import {
  applyAction,
  createBoardState,
  redoOwnAction,
  undoOwnAction,
} from '../src/features/board/history.ts'
import { boardDrawActionSchema } from '../supabase/functions/_shared/contracts/board.ts'

const stroke = (offset: number) => ({
  type: 'stroke' as const,
  points: [
    { x: offset, y: 1 },
    { x: offset + 10, y: 5 },
  ],
  color: '#ff0000',
  width: 4,
})

describe('board history', () => {
  it('deduplicates operation ids and orders accepted elements', () => {
    const first = applyAction(
      createBoardState(),
      stroke(0),
      'author-a',
      'operation-a',
    )
    const duplicate = applyAction(first, stroke(0), 'author-a', 'operation-a')
    const second = applyAction(duplicate, stroke(20), 'author-b', 'operation-b')
    expect(duplicate).toBe(first)
    expect(second.elements.map((element) => element.id)).toEqual([
      'operation-a',
      'operation-b',
    ])
  })

  it('undoes and redoes only the current author’s actions', () => {
    const one = applyAction(
      createBoardState(),
      stroke(0),
      'author-a',
      'operation-a',
    )
    const two = applyAction(one, stroke(20), 'author-b', 'operation-b')
    const undone = undoOwnAction(two, 'author-a', 'undo-a')
    expect(undone.elements[0]?.erasedBy).toEqual(['undo-a'])
    expect(undone.elements[1]?.erasedBy).toEqual([])
    const redone = redoOwnAction(undone, 'author-a', 'redo-a')
    expect(redone.elements[0]?.erasedBy).toEqual([])
    expect(redone.elements[1]?.erasedBy).toEqual([])
  })

  it('stores a local eraser path and undoes only its mask', () => {
    const drawn = applyAction(
      createBoardState(),
      stroke(0),
      'author-a',
      'operation-a',
    )
    const erase = boardDrawActionSchema.parse({
      type: 'erase',
      points: [
        { x: 5, y: 3 },
        { x: 8, y: 3 },
      ],
      width: 18,
    })
    const erased = applyAction(drawn, erase, 'author-a', 'erase-a')
    expect(erased.elements[0]?.erasedBy).toEqual([])
    expect(erased.elements[1]).toMatchObject({
      id: 'erase-a',
      action: erase,
      erasedBy: [],
    })
    const undone = undoOwnAction(erased, 'author-a', 'undo-a')
    expect(undone.elements[0]?.erasedBy).toEqual([])
    expect(undone.elements[1]?.erasedBy).toEqual(['undo-a'])
    const redone = redoOwnAction(undone, 'author-a', 'redo-a')
    expect(redone.elements[0]?.erasedBy).toEqual([])
    expect(redone.elements[1]?.erasedBy).toEqual([])
  })
})
