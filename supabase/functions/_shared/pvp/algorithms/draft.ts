export function snakePickOrder(captainCount: number, round: number) {
  const count = Math.max(0, Math.floor(captainCount))
  if (count === 0 || !Number.isInteger(round) || round < 1) {
    return []
  }
  const order = Array.from({ length: count }, (_, index) => index)
  return round % 2 === 0 ? order.reverse() : order
}
