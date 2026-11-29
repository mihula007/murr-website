/** Разбирает десятичный курс голды; неверный или неположительный ввод — null. */
export function parseYuanRate(value: string): number | null {
  const normalized = value
    .trim()
    .replace(/[ \u00a0\u202f]/g, '')
    .replace(',', '.')
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    return null
  }

  const rate = Number(normalized)
  return Number.isFinite(rate) && rate > 0 ? rate : null
}

/** Стоимость 1 млн игровых юаней в рублях по заданному курсу и бонусу. */
export function calculateYuanPrice(goldRate: number, bonus: 30 | 40): number {
  return 13_800_000 / (goldRate * 0.98 * (1 + bonus / 100))
}
