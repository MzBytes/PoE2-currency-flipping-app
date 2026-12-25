const HOUR = 3_600_000
const MIN = 60_000

/** Minutes past the hour to look for the hour that just ended. GGG publishes about a minute after. */
export const GGG_ATTEMPTS_MIN = [2, 5, 10, 20]

/** Start (unix seconds) of the newest hour GGG can have published. */
export function lastCompleteHour(now: number): number {
  return Math.floor(now / HOUR) * 3600 - 3600
}

/**
 * When to look for new GGG data next.
 *
 * `haveUntil` is the window end of the newest hour already stored. If that is
 * the latest hour there can be, wait for the next hour's first attempt. If not,
 * use the next attempt slot in this hour, or retry in a few minutes once the
 * slots are used up.
 */
export function nextGggCheck(now: number, haveUntil: number): number {
  const hourStart = Math.floor(now / HOUR) * HOUR
  const newestPossibleEnd = hourStart
  if (haveUntil >= newestPossibleEnd) return hourStart + HOUR + GGG_ATTEMPTS_MIN[0] * MIN
  for (const m of GGG_ATTEMPTS_MIN) {
    const t = hourStart + m * MIN
    if (t > now) return t
  }
  return now + 10 * MIN
}

/** poe.ninja is checked once an hour at this minute. */
export const NINJA_MINUTE = 10

export function nextNinjaCheck(now: number, lastFetch: number): number {
  const hourStart = Math.floor(now / HOUR) * HOUR
  const slot = hourStart + NINJA_MINUTE * MIN
  if (lastFetch < slot && now < slot) return slot
  if (lastFetch < slot) return now
  return slot + HOUR
}
