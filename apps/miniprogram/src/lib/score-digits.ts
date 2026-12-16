/**
 * 总分（0–100，一位小数）→ 三个独立滚轮位。
 *
 * 从「00.0」起滚动：十位始终保留（0–9），个位、十分位各一格。
 * 只有满分 100.0 才多露出百位；此时从「000.0」起。
 */
export interface ScoreDigits {
  hundred: number
  tens: number
  ones: number
  tenths: number
  showHundred: boolean
}

export function scoreDigitsOf(text: string | number | null | undefined): ScoreDigits {
  const n = Number(text)
  if (!Number.isFinite(n)) return { hundred: 0, tens: 0, ones: 0, tenths: 0, showHundred: false }
  const units = Math.max(0, Math.min(1000, Math.round(n * 10)))
  const integer = Math.floor(units / 10)
  return {
    hundred: Math.floor(integer / 100) % 10,
    tens: Math.floor(integer / 10) % 10,
    ones: integer % 10,
    tenths: units % 10,
    showHundred: integer >= 100,
  }
}
