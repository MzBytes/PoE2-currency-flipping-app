function trim(n: number): string {
  const digits = n >= 100 ? 0 : n >= 10 ? 1 : n >= 1 ? 2 : 3
  return n.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
}

/** "1 : 2.1" when you get more than you give, "2 : 1" when you give more. */
export function formatRatio(rate: number): string {
  if (!(rate > 0)) return '-'
  return rate >= 1 ? `1 : ${trim(rate)}` : `${trim(1 / rate)} : 1`
}

export function formatAmount(n: number): string {
  if (Math.abs(n) >= 1000) return Math.round(n).toLocaleString('en-US')
  if (Number.isInteger(n)) return String(n)
  return trim(Math.abs(n)) === '0' ? n.toPrecision(2) : (n < 0 ? '-' : '') + trim(Math.abs(n))
}

export function formatGold(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}

export function formatPct(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`
}

export function formatAge(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000))
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  const rest = min % 60
  return rest ? `${h} h ${rest} min ago` : `${h} h ago`
}

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  if (s < 60) return `${s} s`
  const min = Math.ceil(s / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`
}

/** "under a minute", "8 min", "1 h 10 min" */
export function formatWait(minutes: number): string {
  if (!Number.isFinite(minutes)) return 'unknown time'
  if (minutes < 1) return 'under a minute'
  const m = Math.round(minutes)
  if (m < 60) return `${m} min`
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`
}

/**
 * Reads a ratio typed the way the exchange shows it, "10 : 1" or "1 : 2.1",
 * where the first number is what you give and the second what you get.
 * Returns the rate (get per give), or null if it isn't a ratio.
 */
export function parseRatio(text: string): number | null {
  const m = text.replace(/,/g, '').match(/^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/)
  if (!m) return null
  const give = Number(m[1])
  const get = Number(m[2])
  return give > 0 && get > 0 ? get / give : null
}
