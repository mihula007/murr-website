import { describe, expect, it } from 'vitest'
import { snakePickOrder } from '../../supabase/functions/_shared/pvp/algorithms/draft.ts'

describe('snake draft order', () => {
  it('reverses captain order on alternating rounds', () => {
    expect(snakePickOrder(3, 1)).toEqual([0, 1, 2])
    expect(snakePickOrder(3, 2)).toEqual([2, 1, 0])
    expect(snakePickOrder(3, 3)).toEqual([0, 1, 2])
  })
})
