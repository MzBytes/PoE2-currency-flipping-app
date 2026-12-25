import { useEffect, useMemo, useRef, useState } from 'react'
import type { ItemId } from '../../core'
import type { AppView } from '../../shared/types'
import { GoldIcon, ItemIcon } from './ui'

type Filter = 'all' | 'set' | 'missing'

/** One currency's fee box. Saves on Enter or when you leave the box; empty clears the fee. */
function FeeInput({ id, value, label }: { id: ItemId; value: number | undefined; label: string }) {
  const shown = value === undefined ? '' : String(Number(value.toFixed(4)))
  const [text, setText] = useState(shown)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(shown)
  }, [shown])
  const commit = () => {
    const raw = text.replace(/[,\s]/g, '')
    if (raw === '') {
      if (value !== undefined) void window.api.setGoldFee(id, null)
      return
    }
    const n = Number(raw)
    if (Number.isFinite(n) && n >= 0) {
      if (n !== value) void window.api.setGoldFee(id, n)
    } else setText(shown)
  }
  return (
    <input
      ref={ref}
      inputMode="decimal"
      placeholder="unknown"
      aria-label={`Gold per ${label}`}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          setText(shown)
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

/**
 * Every currency on the exchange with its gold fee per unit. The exchange
 * charges that fee for each unit you receive, so an empty box means trades
 * into that currency show their gold as unknown.
 */
export function FeesPage({ view }: { view: AppView }) {
  const fees = view.settings.goldFees
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const count = Object.keys(fees).length

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return view.items.filter((i) => {
      if (filter === 'set' && !(i.id in fees)) return false
      if (filter === 'missing' && i.id in fees) return false
      return !q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)
    })
  }, [view.items, fees, query, filter])

  return (
    <div className="panel fees-page">
      <div className="fees-head">
        <div>
          <h4>Gold fees</h4>
          <p className="hint">
            The exchange charges gold for each unit of the currency you receive (the "I want" side). Enter the fee for one unit, for
            example 800 for a Divine Orb, and every trade into that currency shows its gold. Leave a box empty while you don't know it.
            Fees apply to every league. You can also use <b>set fee</b> on a step, which works it out from the total the game shows.
          </p>
        </div>
        <div className="fees-tools">
          <input placeholder={`Search ${view.items.length} currencies`} value={query} onChange={(e) => setQuery(e.target.value)} />
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="all">All currencies</option>
            <option value="set">With a fee ({count})</option>
            <option value="missing">Without a fee ({view.items.length - count})</option>
          </select>
        </div>
      </div>
      {view.items.length === 0 && <p className="hint">Currencies appear here once market data has loaded.</p>}
      <div className="fees-list">
        {rows.map((i) => (
          <div className="fee-row" key={i.id}>
            <ItemIcon id={i.id} />
            <span className="fee-row-name">
              {i.name}
              <small>{i.category}</small>
            </span>
            <span className="fee-row-input">
              <GoldIcon />
              <FeeInput id={i.id} value={fees[i.id]} label={i.name} />
              <span className="hint">per 1</span>
            </span>
          </div>
        ))}
        {view.items.length > 0 && rows.length === 0 && <p className="hint">Nothing matches.</p>}
      </div>
      {count > 0 && (
        <p className="hint">
          {count} fee{count === 1 ? '' : 's'} entered.
        </p>
      )}
    </div>
  )
}
