import { DatabaseSync } from 'node:sqlite'
import type { GoldRecord, Holdings, ItemId, Quote, Snapshot, SourceId } from '../core'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS holdings (
  league TEXT NOT NULL, item TEXT NOT NULL, amount REAL NOT NULL,
  PRIMARY KEY (league, item)
);
CREATE TABLE IF NOT EXISTS gold (league TEXT PRIMARY KEY, amount REAL NOT NULL);
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL, league TEXT NOT NULL,
  window_start INTEGER NOT NULL, window_end INTEGER NOT NULL, fetched_at INTEGER NOT NULL,
  UNIQUE (source, league, window_start)
);
CREATE TABLE IF NOT EXISTS quotes (
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  a TEXT NOT NULL, b TEXT NOT NULL,
  low REAL NOT NULL, high REAL NOT NULL,
  volume_a REAL NOT NULL, volume_b REAL NOT NULL,
  stock_a REAL NOT NULL, stock_b REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS quotes_batch ON quotes (batch_id);
CREATE INDEX IF NOT EXISTS quotes_pair ON quotes (a, b);
CREATE TABLE IF NOT EXISTS gold_fees (
  id INTEGER PRIMARY KEY,
  league TEXT NOT NULL, item TEXT NOT NULL, amount REAL NOT NULL,
  value_divine REAL NOT NULL, gold REAL NOT NULL, recorded_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS icons (
  url TEXT PRIMARY KEY, content_type TEXT NOT NULL, data BLOB NOT NULL, fetched_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS notified (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
`

export interface HistoryPoint {
  time: number
  low: number
  high: number
}

export class Store {
  private db: DatabaseSync

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    this.db.exec(SCHEMA)
  }

  close() {
    this.db.close()
  }

  // settings and cache ------------------------------------------------------

  getSetting<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
    return row ? (JSON.parse(row.value) as T) : undefined
  }

  setSetting(key: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value))
  }

  getCache<T>(key: string): { value: T; fetchedAt: number } | undefined {
    const row = this.db.prepare('SELECT value, fetched_at FROM cache WHERE key = ?').get(key) as
      | { value: string; fetched_at: number }
      | undefined
    return row ? { value: JSON.parse(row.value) as T, fetchedAt: row.fetched_at } : undefined
  }

  setCache(key: string, value: unknown, fetchedAt = Date.now()) {
    this.db
      .prepare('INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)')
      .run(key, JSON.stringify(value), fetchedAt)
  }

  // holdings and gold -------------------------------------------------------

  holdings(league: string): Holdings {
    const rows = this.db.prepare('SELECT item, amount FROM holdings WHERE league = ?').all(league) as {
      item: string
      amount: number
    }[]
    return Object.fromEntries(rows.map((r) => [r.item, r.amount]))
  }

  setHolding(league: string, item: ItemId, amount: number | null) {
    if (amount === null) {
      this.db.prepare('DELETE FROM holdings WHERE league = ? AND item = ?').run(league, item)
    } else {
      this.db
        .prepare('INSERT OR REPLACE INTO holdings (league, item, amount) VALUES (?, ?, ?)')
        .run(league, item, amount)
    }
  }

  gold(league: string): number {
    const row = this.db.prepare('SELECT amount FROM gold WHERE league = ?').get(league) as { amount: number } | undefined
    return row?.amount ?? 0
  }

  setGold(league: string, amount: number) {
    this.db.prepare('INSERT OR REPLACE INTO gold (league, amount) VALUES (?, ?)').run(league, amount)
  }

  // market batches ----------------------------------------------------------

  hasBatch(source: SourceId, league: string, windowStart: number): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM batches WHERE source = ? AND league = ? AND window_start = ?')
      .get(source, league, windowStart)
  }

  saveSnapshot(s: Snapshot) {
    this.db.exec('BEGIN')
    try {
      this.db
        .prepare('DELETE FROM batches WHERE source = ? AND league = ? AND window_start = ?')
        .run(s.source, s.league, s.windowStart)
      const r = this.db
        .prepare('INSERT INTO batches (source, league, window_start, window_end, fetched_at) VALUES (?, ?, ?, ?, ?)')
        .run(s.source, s.league, s.windowStart, s.windowEnd, s.fetchedAt)
      const id = Number(r.lastInsertRowid)
      const ins = this.db.prepare(
        'INSERT INTO quotes (batch_id, a, b, low, high, volume_a, volume_b, stock_a, stock_b) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      for (const q of s.quotes) ins.run(id, q.a, q.b, q.low, q.high, q.volumeA, q.volumeB, q.stockA, q.stockB)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  latestSnapshot(source: SourceId, league: string): Snapshot | undefined {
    const b = this.db
      .prepare(
        'SELECT id, window_start, window_end, fetched_at FROM batches WHERE source = ? AND league = ? ORDER BY window_start DESC LIMIT 1',
      )
      .get(source, league) as { id: number; window_start: number; window_end: number; fetched_at: number } | undefined
    if (!b) return undefined
    const rows = this.db
      .prepare('SELECT a, b, low, high, volume_a, volume_b, stock_a, stock_b FROM quotes WHERE batch_id = ?')
      .all(b.id) as Record<string, number | string>[]
    const quotes: Quote[] = rows.map((r) => ({
      a: r.a as string,
      b: r.b as string,
      low: r.low as number,
      high: r.high as number,
      volumeA: r.volume_a as number,
      volumeB: r.volume_b as number,
      stockA: r.stock_a as number,
      stockB: r.stock_b as number,
      source,
    }))
    return { source, league, windowStart: b.window_start, windowEnd: b.window_end, fetchedAt: b.fetched_at, quotes }
  }

  /** Leagues that have stored GGG data, newest first. */
  gggLeagues(): string[] {
    const rows = this.db
      .prepare("SELECT league, MAX(window_end) AS t FROM batches WHERE source = 'ggg' GROUP BY league ORDER BY t DESC")
      .all() as { league: string }[]
    return rows.map((r) => r.league)
  }

  /** Most recent window end for a source across all leagues. */
  latestWindowEnd(source: SourceId): number {
    const row = this.db.prepare('SELECT MAX(window_end) AS t FROM batches WHERE source = ?').get(source) as {
      t: number | null
    }
    return row.t ?? 0
  }

  /** Ratio history for a pair, as `b` per `a`, oldest first. */
  pairHistory(league: string, a: ItemId, b: ItemId, since: number): HistoryPoint[] {
    const rows = this.db
      .prepare(
        `SELECT bt.window_end AS time, q.a AS a, q.low AS low, q.high AS high
         FROM quotes q JOIN batches bt ON bt.id = q.batch_id
         WHERE bt.source = 'ggg' AND bt.league = ? AND bt.window_end >= ?
           AND ((q.a = ? AND q.b = ?) OR (q.a = ? AND q.b = ?))
         ORDER BY bt.window_end`,
      )
      .all(league, since, a, b, b, a) as { time: number; a: string; low: number; high: number }[]
    return rows.map((r) =>
      r.a === a ? { time: r.time, low: r.low, high: r.high } : { time: r.time, low: 1 / r.high, high: 1 / r.low },
    )
  }

  pruneBatches(olderThan: number) {
    this.db.prepare('DELETE FROM batches WHERE window_end < ?').run(olderThan)
  }

  // gold fees ---------------------------------------------------------------

  goldFees(league: string): GoldRecord[] {
    const rows = this.db
      .prepare('SELECT item, amount, value_divine, gold FROM gold_fees WHERE league = ? ORDER BY recorded_at')
      .all(league) as { item: string; amount: number; value_divine: number; gold: number }[]
    return rows.map((r) => ({ item: r.item, amount: r.amount, valueDivine: r.value_divine, gold: r.gold }))
  }

  addGoldFee(league: string, r: GoldRecord) {
    this.db
      .prepare(
        'INSERT INTO gold_fees (league, item, amount, value_divine, gold, recorded_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(league, r.item, r.amount, r.valueDivine, r.gold, Date.now())
  }

  clearGoldFees(league: string) {
    this.db.prepare('DELETE FROM gold_fees WHERE league = ?').run(league)
  }

  // icons -------------------------------------------------------------------

  icon(url: string): { contentType: string; data: Uint8Array } | undefined {
    const row = this.db.prepare('SELECT content_type, data FROM icons WHERE url = ?').get(url) as
      | { content_type: string; data: Uint8Array }
      | undefined
    return row ? { contentType: row.content_type, data: row.data } : undefined
  }

  saveIcon(url: string, contentType: string, data: Uint8Array) {
    this.db
      .prepare('INSERT OR REPLACE INTO icons (url, content_type, data, fetched_at) VALUES (?, ?, ?, ?)')
      .run(url, contentType, data, Date.now())
  }

  // notifications -----------------------------------------------------------

  wasNotified(key: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM notified WHERE key = ?').get(key)
  }

  markNotified(key: string) {
    this.db.prepare('INSERT OR REPLACE INTO notified (key, at) VALUES (?, ?)').run(key, Date.now())
    this.db.prepare('DELETE FROM notified WHERE at < ?').run(Date.now() - 7 * 86_400_000)
  }
}
