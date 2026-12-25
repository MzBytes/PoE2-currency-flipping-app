import { waitAfterResponse } from '../core'

export class RateLimitedError extends Error {
  constructor(readonly retryAt: number) {
    super('Rate limited')
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`HTTP ${status} from ${new URL(url).host}`)
  }
}

interface HostGate {
  readyAt: number
  queue: Promise<unknown>
}

/**
 * Fetch wrapper that sends the User-Agent GGG asks for, runs one request at a
 * time per host, keeps a minimum gap between requests, and follows the
 * X-Rate-Limit-* and Retry-After headers.
 */
export class Http {
  private gates = new Map<string, HostGate>()

  constructor(
    private userAgent: () => string,
    private minGapMs: (host: string) => number,
  ) {}

  /** When the host will accept the next request, unix ms. */
  readyAt(host: string): number {
    return this.gates.get(host)?.readyAt ?? 0
  }

  get(url: string): Promise<Response> {
    const host = new URL(url).host
    const gate = this.gates.get(host) ?? { readyAt: 0, queue: Promise.resolve() }
    this.gates.set(host, gate)
    const run = async () => {
      const wait = gate.readyAt - Date.now()
      if (wait > 0) {
        // Too long to sit on; report it so the caller can show a countdown.
        if (wait > 15_000) throw new RateLimitedError(gate.readyAt)
        await new Promise((r) => setTimeout(r, wait))
      }
      let res: Response
      try {
        res = await fetch(url, { headers: { 'User-Agent': this.userAgent(), Accept: 'application/json' } })
      } finally {
        gate.readyAt = Date.now() + this.minGapMs(host)
      }
      const backoff = waitAfterResponse(res.status, (n) => res.headers.get(n))
      if (backoff > 0) gate.readyAt = Math.max(gate.readyAt, Date.now() + backoff)
      if (res.status === 429) throw new RateLimitedError(gate.readyAt)
      if (!res.ok) throw new HttpError(res.status, url)
      return res
    }
    const p = gate.queue.then(run, run)
    gate.queue = p.catch(() => undefined)
    return p
  }

  async json<T>(url: string): Promise<T> {
    const res = await this.get(url)
    return (await res.json()) as T
  }
}
