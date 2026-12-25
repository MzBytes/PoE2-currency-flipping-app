import { useState } from 'react'
import { BASE_CHOICES } from '../../core'
import type { AppView, Settings } from '../../shared/types'
import { ItemIcon, useItemName } from './ui'

type Draft = Settings

function NumberField({
  label,
  hint,
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  scale = 1,
}: {
  label: string
  hint?: string
  value: number
  onChange: (n: number) => void
  step?: number
  min?: number
  max?: number
  scale?: number
}) {
  return (
    <label className="field">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number((value * scale).toFixed(4))}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (Number.isFinite(n)) onChange(n / scale)
        }}
      />
    </label>
  )
}

export function SettingsDialog({ view, onClose }: { view: AppView; onClose: () => void }) {
  const [d, setD] = useState<Draft>(view.settings)
  const name = useItemName()
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }))
  const setFinder = (patch: Partial<Draft['finder']>) => setD((prev) => ({ ...prev, finder: { ...prev.finder, ...patch } }))
  const save = () => {
    // Fees are saved as you edit them below, so leave them out here.
    const { goldFees: _fees, ...rest } = d
    void window.api.updateSettings(rest).then(onClose)
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Settings">
        <h3>Settings</h3>

        <h5>General</h5>
        <label className="field">
          <span>
            Value profit in
            <small>Used for comparing flips that start from different currencies.</small>
          </span>
          <select value={d.baseCurrency} onChange={(e) => set({ baseCurrency: e.target.value })}>
            {BASE_CHOICES.map((id) => (
              <option key={id} value={id}>
                {name(id)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>
            Contact for the User-Agent
            <small>GGG asks every app to say how to reach its user, such as an email or Discord name.</small>
          </span>
          <input value={d.contact} onChange={(e) => set({ contact: e.target.value })} placeholder="you@example.com" />
        </label>
        <label className="field">
          <span>
            Also use poe.ninja
            <small>Unofficial. Adds loops through Divine and Exalted. Checked once an hour.</small>
          </span>
          <input type="checkbox" checked={d.ninjaEnabled} onChange={(e) => set({ ninjaEnabled: e.target.checked })} />
        </label>

        <h5>Flip finding</h5>
        <label className="field">
          <span>
            Price loops at
            <small>Average: the rate the hour's trades averaged out to. Worst rate: what an order placed now should get straight away, fewer loops.</small>
          </span>
          <select value={d.finder.loopRate} onChange={(e) => setFinder({ loopRate: e.target.value as 'instant' | 'average' })}>
            <option value="average">Average rate</option>
            <option value="instant">Worst rate</option>
          </select>
        </label>
        <NumberField
          label="Hours a loop must hold up"
          hint="1 uses only the latest hour. More hours means a loop's markets must also have traded, without big swings, in the hours before: fewer loops, but more of them still work when you try. With worst-rate pricing, each step uses its worst rate across those hours."
          value={d.finder.loopHours}
          min={1}
          max={4}
          onChange={(n) => setFinder({ loopHours: Math.round(Math.min(4, Math.max(1, n))) })}
        />
        <label className="field">
          <span>
            Show two-way flips
            <small>Sell high, buy back low. Your orders wait for someone to fill them, so only busy markets are used.</small>
          </span>
          <input type="checkbox" checked={d.finder.includeTwoWay} onChange={(e) => setFinder({ includeTwoWay: e.target.checked })} />
        </label>
        <NumberField
          label="Longest wait per two-way order (minutes)"
          hint="Estimated from last hour's volume. Orders are sized to fill within this."
          value={d.finder.twoWayMaxWaitMinutes}
          min={1}
          onChange={(n) => setFinder({ twoWayMaxWaitMinutes: Math.max(1, n) })}
        />
        <NumberField
          label="Two-way markets must trade at least (Divine per hour)"
          value={d.finder.twoWayMinVolumeDivine}
          step={10}
          onChange={(twoWayMinVolumeDivine) => setFinder({ twoWayMinVolumeDivine })}
        />
        <NumberField
          label="Share of the range to aim for (%)"
          hint="Two-way flips only: 0 is the middle rate, 100 is last hour's best rates."
          value={d.finder.capture}
          scale={100}
          max={100}
          onChange={(capture) => setFinder({ capture: Math.min(1, Math.max(0, capture)) })}
        />
        <NumberField
          label="Widest range to trust (%)"
          hint="Markets whose rates moved more than this in an hour are skipped; that's usually one odd trade."
          value={d.finder.maxSpread - 1}
          scale={100}
          onChange={(n) => setFinder({ maxSpread: 1 + Math.max(0, n) })}
        />
        <NumberField
          label="Share of hourly volume per order (%)"
          value={d.finder.volumeShare}
          scale={100}
          max={100}
          onChange={(volumeShare) => setFinder({ volumeShare })}
        />
        <NumberField
          label="Share of stock on offer per order (%)"
          value={d.finder.stockShare}
          scale={100}
          max={100}
          onChange={(stockShare) => setFinder({ stockShare })}
        />
        <NumberField
          label="Minimum hourly volume (Divine)"
          hint="Steps in markets quieter than this are skipped."
          value={d.finder.minLiquidityDivine}
          step={0.5}
          onChange={(minLiquidityDivine) => setFinder({ minLiquidityDivine })}
        />

        <h5>Gold fees</h5>
        <GoldFees view={view} />

        <h5>Notifications</h5>
        <label className="field">
          <span>Notify me about new flips</span>
          <input
            type="checkbox"
            checked={d.notify.enabled}
            onChange={(e) => set({ notify: { ...d.notify, enabled: e.target.checked } })}
          />
        </label>
        <NumberField
          label="Only above this profit (%)"
          value={d.notify.minProfitPct}
          scale={100}
          step={0.5}
          onChange={(minProfitPct) => set({ notify: { ...d.notify, minProfitPct } })}
        />

        <h5>History</h5>
        <NumberField
          label="Keep history (days)"
          value={d.historyDays}
          min={1}
          max={60}
          onChange={(n) => set({ historyDays: Math.round(Math.max(1, n)) })}
        />
        <NumberField
          label="Hours to fill in on start"
          hint="Past hours fetched slowly in the background for the charts."
          value={d.backfillHours}
          max={48}
          onChange={(n) => set({ backfillHours: Math.round(Math.min(48, Math.max(0, n))) })}
        />

        <p className="hint">This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</p>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

/** The gold fee per unit of each currency, as entered. Changes save straight away. */
function GoldFees({ view }: { view: AppView }) {
  const name = useItemName()
  const fees = view.settings.goldFees
  const [adding, setAdding] = useState('')
  const [addFee, setAddFee] = useState('')
  const entered = Object.keys(fees).sort((a, b) => name(a).localeCompare(name(b)))
  const match = view.items.find((i) => i.name.toLowerCase() === adding.trim().toLowerCase())
  const add = () => {
    const n = Number(addFee.replace(/[,\s]/g, ''))
    if (!match || !Number.isFinite(n) || n < 0) return
    void window.api.setGoldFee(match.id, n)
    setAdding('')
    setAddFee('')
  }
  return (
    <div className="fees">
      <p className="hint">
        The exchange charges gold for each unit of the currency you receive (the "I want" side). Enter the fee for one unit, for
        example 800 for a Divine Orb. The quickest way is <b>set fee</b> on a step in the steps panel, which works it out from the total
        the game shows.
      </p>
      {entered.length === 0 && <p className="hint">No fees entered yet, so every flip shows its gold as unknown.</p>}
      {entered.map((id) => (
        <div className="field" key={id}>
          <span className="fee-name">
            <ItemIcon id={id} small /> {name(id)}
          </span>
          <span className="fee-edit">
            <input
              type="number"
              min={0}
              defaultValue={Number(fees[id].toFixed(4))}
              aria-label={`Gold per ${name(id)}`}
              onBlur={(e) => {
                const n = Number(e.target.value)
                if (Number.isFinite(n) && n >= 0 && n !== fees[id]) void window.api.setGoldFee(id, n)
              }}
            />
            <button className="btn" title="Remove" onClick={() => void window.api.setGoldFee(id, null)}>
              ×
            </button>
          </span>
        </div>
      ))}
      <div className="field">
        <span>
          <input list="fee-items" placeholder="Add a currency" value={adding} onChange={(e) => setAdding(e.target.value)} />
          <datalist id="fee-items">
            {view.items.filter((i) => !(i.id in fees)).map((i) => (
              <option key={i.id} value={i.name} />
            ))}
          </datalist>
        </span>
        <span className="fee-edit">
          <input type="number" min={0} placeholder="Gold per 1" value={addFee} onChange={(e) => setAddFee(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <button className="btn" disabled={!match || addFee.trim() === ''} onClick={add}>
            Add
          </button>
        </span>
      </div>
      {entered.length > 0 && <p className="hint">{entered.length} fee{entered.length === 1 ? '' : 's'} entered. They apply to every league.</p>}
    </div>
  )
}
