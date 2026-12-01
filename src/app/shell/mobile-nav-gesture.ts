export type GestureAxis = 'pending' | 'horizontal' | 'vertical'

const TOUCH_SLOP = 8
const HORIZONTAL_BIAS = 1.2
const FLICK_VELOCITY = 0.5

export function classifyGestureAxis(
  deltaX: number,
  deltaY: number,
): GestureAxis {
  const horizontal = Math.abs(deltaX)
  const vertical = Math.abs(deltaY)
  if (Math.max(horizontal, vertical) < TOUCH_SLOP) {
    return 'pending'
  }
  return horizontal > vertical * HORIZONTAL_BIAS ? 'horizontal' : 'vertical'
}

export function shouldOpenDrawer(progress: number, velocityX: number) {
  if (velocityX > FLICK_VELOCITY) {
    return true
  }
  if (velocityX < -FLICK_VELOCITY) {
    return false
  }
  return progress > 0.5
}

export function resolveDrawerDuration(
  distanceRemaining: number,
  velocityX: number,
) {
  const estimated = Math.round(
    Math.max(0, distanceRemaining) / Math.max(Math.abs(velocityX), 0.8),
  )
  return Math.min(280, Math.max(120, estimated))
}
