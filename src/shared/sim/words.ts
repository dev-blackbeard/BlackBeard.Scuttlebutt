// Numbers in plain words for the findings.

/** "14 L/min", "2.5 L/min", "0.3 L/min". */
export function flowWords(lMin: number): string {
  const a = Math.abs(lMin)
  const text = a >= 10 ? String(Math.round(a)) : String(Math.round(a * 10) / 10)
  return `${text} L/min`
}

/** "2 h 50 min", "45 min", "3 h", "less than a minute". */
export function durationWords(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 1) return 'less than a minute'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

/** "A", "A and B", "A, B and C". */
export function listWords(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
