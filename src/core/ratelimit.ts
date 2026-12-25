/**
 * Reads GGG's rate limit headers:
 *   X-Rate-Limit-Rules: ip,client
 *   X-Rate-Limit-Ip: 10:5:10,30:60:300          (max hits : period s : penalty s)
 *   X-Rate-Limit-Ip-State: 1:5:0,4:60:0         (hits : period s : active penalty s)
 *   Retry-After: 10
 * and works out how long to wait before the next request.
 */
export type HeaderGetter = (name: string) => string | null | undefined

export interface RuleWindow {
  rule: string
  max: number
  period: number
  hits: number
  restricted: number
}

function triples(value: string | null | undefined): number[][] {
  if (!value) return []
  return value
    .split(',')
    .map((part) => part.trim().split(':').map(Number))
    .filter((t) => t.length === 3 && t.every((n) => Number.isFinite(n)))
}

export function parseRateLimits(get: HeaderGetter): RuleWindow[] {
  const rules = (get('x-rate-limit-rules') ?? '')
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean)
  const out: RuleWindow[] = []
  for (const rule of rules) {
    const limits = triples(get(`x-rate-limit-${rule}`))
    const states = triples(get(`x-rate-limit-${rule}-state`))
    limits.forEach(([max, period], i) => {
      const state = states.find((s) => s[1] === period) ?? states[i]
      out.push({ rule, max, period, hits: state?.[0] ?? 0, restricted: state?.[2] ?? 0 })
    })
  }
  return out
}

/**
 * Milliseconds to wait before the next request. Waits out any active penalty
 * or Retry-After, and waits a full period when a window is one hit from full.
 */
export function waitAfterResponse(status: number, get: HeaderGetter): number {
  let wait = 0
  const retryAfter = Number(get('retry-after'))
  if (Number.isFinite(retryAfter) && retryAfter > 0) wait = retryAfter * 1000
  for (const w of parseRateLimits(get)) {
    if (w.restricted > 0) wait = Math.max(wait, w.restricted * 1000)
    if (w.max > 0 && w.hits >= w.max - 1) wait = Math.max(wait, w.period * 1000)
  }
  if (status === 429 && wait === 0) wait = 60_000
  return wait
}
