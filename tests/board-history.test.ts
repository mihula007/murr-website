import { describe, expect, it } from 'vitest'
import {
  applyAction,
  createBoardState,
  redoOwnAction,
  undoOwnAction,
} from '../src/features/board/history.ts'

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

  it('can undo and redo an erase without changing the background layer', () => {
    const drawn = applyAction(
      createBoardState(),
      stroke(0),
      'author-a',
      'operation-a',
    )
    const erased = applyAction(
      drawn,
      { type: 'erase', targetIds: ['operation-a'] },
      'author-a',
      'erase-a',
    )
    expect(erased.elements[0]?.erasedBy).toEqual(['erase-a'])
    const undone = undoOwnAction(erased, 'author-a', 'undo-a')
    expect(undone.elements[0]?.erasedBy).toEqual([])
    const redone = redoOwnAction(undone, 'author-a', 'redo-a')
    expect(redone.elements[0]?.erasedBy).toEqual(['erase-a'])
  })
})
