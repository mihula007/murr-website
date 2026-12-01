import { describe, expect, it } from 'vitest'
import {
  classifyGestureAxis,
  resolveDrawerDuration,
  shouldOpenDrawer,
} from './mobile-nav-gesture'

describe('classifyGestureAxis', () => {
  it('waits for movement beyond the touch slop', () => {
    expect(classifyGestureAxis(5, 6)).toBe('pending')
  })

  it('locks to the dominant direction', () => {
    expect(classifyGestureAxis(18, 8)).toBe('horizontal')
    expect(classifyGestureAxis(8, 18)).toBe('vertical')
  })
})

describe('shouldOpenDrawer', () => {
  it('uses more than half of the distance for a slow gesture', () => {
    expect(shouldOpenDrawer(0.5, 0)).toBe(false)
    expect(shouldOpenDrawer(0.501, 0)).toBe(true)
  })

  it('uses the direction of a fast gesture regardless of distance', () => {
    expect(shouldOpenDrawer(0.1, 0.6)).toBe(true)
    expect(shouldOpenDrawer(0.9, -0.6)).toBe(false)
  })
})

describe('resolveDrawerDuration', () => {
  it('shortens the settling time for a faster release', () => {
    expect(resolveDrawerDuration(200, 1)).toBeGreaterThan(
      resolveDrawerDuration(200, 2),
    )
  })

  it('keeps the settling time within the allowed range', () => {
    expect(resolveDrawerDuration(1000, 0)).toBe(280)
    expect(resolveDrawerDuration(1, 10)).toBe(120)
  })
})
