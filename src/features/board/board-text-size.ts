export function boardTextSize(lineWidth: number) {
  return Math.min(96, Math.max(10, lineWidth * 6))
}
