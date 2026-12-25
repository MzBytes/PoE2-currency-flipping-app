import { useEffect, useMemo, useRef, useState } from 'react'
import type { Holdings, ItemId } from '../../core'
import type { ItemView } from '../../shared/types'
import { GoldIcon, ItemIcon } from './ui'

const show = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })

function AmountInput({ value, onSave, label }: { value: number; onSave: (n: number) => void; label: string }) {
  const [text, setText] = useState(show(value))
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(show(value))
  }, [value])
  const commit = () => {
    const n = Number(text.replace(/[,\s]/g, ''))
    if (Number.isFinite(n) && n >= 0) {
      onSave(n)
      setText(show(n))
    } else setText(show(value))
  }
  return (
    <input
      ref={ref}
      aria-label={label}
      inputMode="numeric"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          setText(show(value))
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

interface Props {
  holdings: Holdings
  gold: number
  items: ItemView[]
  disabled: boolean
}

export function CurrencyPanel({ holdings, gold, items, disabled }: Props) {
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])
  const held = Object.keys(holdings).sort((a, b) => (byId.get(a)?.name ?? a).localeCompare(byId.get(b)?.name ?? b))
  const choices = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(
      (i) => !(i.id in holdings) && (!q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)),
    )
  }, [items, holdings, query])
  const shown = choices.slice(0, 150)

  const add = (id: ItemId) => {
    void window.api.setHolding(id, 0)
    setPicking(false)
    setQuery('')
    // Focus the new row's amount once it renders.
    setTimeout(() => document.querySelector<HTMLInputElement>(`[data-item="${CSS.escape(id)}"] input`)?.focus(), 50)
  }

  return (
    <div className="panel side">
      <h4>Your currency</h4>
      {held.length === 0 && <p className="hint">Add what you have in your stash to see flips you can start.</p>}
      {held.map((id) => (
        <div className="inv-row" key={id} data-item={id}>
          <ItemIcon id={id} />
          <span className="label" title={byId.get(id)?.name}>
            {byId.get(id)?.name ?? 'Unknown item'}
          </span>
          <AmountInput label={`${byId.get(id)?.name} amount`} value={holdings[id]} onSave={(n) => void window.api.setHolding(id, n)} />
          <button className="remove" title="Remove" onClick={() => void window.api.setHolding(id, null)}>
            ×
          </button>
        </div>
      ))}
      <div className="inv-row gold-row">
        <GoldIcon small={false} />
        <span className="label">Gold</span>
        <AmountInput label="Gold" value={gold} onSave={(n) => void window.api.setGold(n)} />
        <span className="remove" />
      </div>
      {!disabled && (
        <button className="add" onClick={() => setPicking((p) => !p)}>
          {picking ? 'Close' : '+ Add currency'}
        </button>
      )}
      {picking && (
        <div className="picker">
          <input
            autoFocus
            placeholder={`Search ${items.length} items`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul>
            {shown.map((i) => (
              <li key={i.id}>
                <button onClick={() => add(i.id)}>
                  <ItemIcon id={i.id} small />
                  <span className="name">{i.name}</span>
                  <span className="cat">{i.category}</span>
                </button>
              </li>
            ))}
            {choices.length === 0 && <li className="hint">Nothing matches.</li>}
          </ul>
          {choices.length > shown.length && (
            <p className="hint">
              Showing the {shown.length} busiest of {choices.length}. Type to narrow it down.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
