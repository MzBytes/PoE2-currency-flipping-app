import { useEffect, useState } from 'react'
import { feePerUnit, formatAge, formatAmount, formatGold, formatPct, formatRatio, formatWait, parseRatio, simulateRoute, type Flip, type ItemId, type Step } from '../../core'
import type { HistoryPointView } from '../../shared/types'
import { GoldIcon, ItemIcon, readLocal, useItemName, writeLocal } from './ui'

/** "under a minute" or "about 8 min"; the times are rough estimates. */
function fillTime(minutes: number): string {
  const text = formatWait(minutes)
  return minutes < 1 ? text : `about ${text}`
}

export function FlipRow({ flip, selected, onSelect, baseId, now }: { flip: Flip; selected: boolean; onSelect: () => void; baseId: ItemId; now: number }) {
  const name = useItemName()
  return (
    <button className={selected ? 'flip on' : 'flip'} onClick={onSelect} title={flip.route.map(name).join(' → ')}>
      <div className="route">
        {flip.route.map((id, i) => (
          <span key={i} className="route">
            {i > 0 && <span className="arrow">▶</span>}
            <ItemIcon id={id} />
          </span>
        ))}
        <span className="kind">
          {flip.kind === 'two-way' ? `two-way · both orders fill in ${fillTime(flip.waitMinutes ?? 0)}` : `loop · ${flip.steps.length} trades`}
        </span>
      </div>
      <div className="profit">
        +{formatAmount(flip.profit)} <ItemIcon id={flip.start} small />
        <small>
          {formatPct(flip.profitPct)}
          {flip.start !== baseId && <> · ≈{formatAmount(flip.profitBase)} <ItemIcon id={baseId} small /></>}
        </small>
      </div>
      <div className={flip.gold === null ? 'gold unknown' : 'gold'}>
        <GoldIcon /> {flip.gold === null ? 'unknown' : formatGold(flip.gold)}
        <small>{formatAge(now - flip.dataTime)}</small>
      </div>
    </button>
  )
}

/**
 * Saves the fee for the currency an order receives. You type the total gold
 * the game shows for this order and the app turns it into a per-unit fee.
 */
function FeeForm({ step, onDone }: { step: Step; onDone: () => void }) {
  const name = useItemName()
  const [gold, setGold] = useState(step.gold === null ? '' : String(step.gold))
  const total = Number(gold.replace(/[,\s]/g, ''))
  const valid = gold.trim() !== '' && Number.isFinite(total) && total >= 0
  const perUnit = valid ? feePerUnit(total, step.get) : null
  const save = () => {
    if (perUnit !== null) void window.api.setGoldFee(step.to, perUnit).then(onDone)
  }
  return (
    <div className="fee-form">
      <label>
        Gold the game shows for getting {formatAmount(step.get)} <ItemIcon id={step.to} small />
        <input
          autoFocus
          inputMode="numeric"
          value={gold}
          onChange={(e) => setGold(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
            if (e.key === 'Escape') onDone()
          }}
        />
      </label>
      {perUnit !== null && (
        <span className="hint">
          = {formatAmount(perUnit)} gold per {name(step.to)}, used for every trade into it
        </span>
      )}
      <span className="fee-actions">
        <button className="btn primary" disabled={perUnit === null} onClick={save}>
          Save
        </button>
        <button className="btn" onClick={onDone}>
          Cancel
        </button>
      </span>
    </div>
  )
}

function HistoryChart({ a, b }: { a: ItemId; b: ItemId }) {
  const [points, setPoints] = useState<HistoryPointView[] | null>(null)
  const name = useItemName()
  useEffect(() => {
    let live = true
    void window.api.pairHistory(a, b).then((p) => live && setPoints(p))
    return () => {
      live = false
    }
  }, [a, b])

  // Show the rate the way round that reads as a number above 1.
  const flip = points && points.length && Math.sqrt(points[points.length - 1].low * points[points.length - 1].high) < 1
  const [x, y] = flip ? [b, a] : [a, b]
  const data = (points ?? []).map((p) => (flip ? { time: p.time, low: 1 / p.high, high: 1 / p.low } : p))
  const W = 300
  const H = 64
  const pad = 6
  let body: React.ReactNode = null
  if (data.length >= 2) {
    const t0 = data[0].time
    const t1 = data[data.length - 1].time
    const lo = Math.min(...data.map((p) => p.low))
    const hi = Math.max(...data.map((p) => p.high))
    const span = hi - lo || hi * 0.01 || 1
    const sx = (t: number) => pad + ((t - t0) / (t1 - t0 || 1)) * (W - 2 * pad)
    const sy = (v: number) => H - pad - ((v - lo) / span) * (H - 2 * pad)
    const band =
      data.map((p, i) => `${i ? 'L' : 'M'}${sx(p.time).toFixed(1)},${sy(p.high).toFixed(1)}`).join(' ') +
      ' ' +
      [...data].reverse().map((p) => `L${sx(p.time).toFixed(1)},${sy(p.low).toFixed(1)}`).join(' ') +
      ' Z'
    const mid = data.map((p, i) => `${i ? 'L' : 'M'}${sx(p.time).toFixed(1)},${sy(Math.sqrt(p.low * p.high)).toFixed(1)}`).join(' ')
    body = (
      <>
        <path d={band} fill="rgb(226 196 138 / 0.16)" />
        <path d={mid} fill="none" stroke="#e2c48a" strokeWidth="1.5" />
      </>
    )
  }
  const last = data[data.length - 1]
  return (
    <div className="chart-row">
      <div className="chart-label">
        <ItemIcon id={x} small /> → <ItemIcon id={y} small />
        {name(y)} per {name(x)}
        {last && <span className="num"> · last hour {formatAmount(last.low)} to {formatAmount(last.high)}</span>}
      </div>
      {body ? (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${name(y)} per ${name(x)} over time`}>
          {body}
        </svg>
      ) : (
        <div className="chart-empty">{points ? 'History builds up as hours are fetched' : 'Loading'}</div>
      )}
    </div>
  )
}

export function StepsPanel({ flip, now, loopRate, loopHours }: { flip: Flip | null; now: number; loopRate: 'instant' | 'average'; loopHours: number }) {
  const name = useItemName()
  const storeKey = flip ? `steps:${flip.key}:${flip.dataTime}` : ''
  const [done, setDone] = useState<number[]>([])
  const [feeStep, setFeeStep] = useState<number | null>(null)
  const [entered, setEntered] = useState<string[]>([])
  useEffect(() => {
    setDone(flip ? readLocal<number[]>(storeKey, []) : [])
    setFeeStep(null)
    setEntered(flip ? flip.steps.map((s) => formatRatio(s.rate)) : [])
  }, [storeKey])

  if (!flip) {
    return (
      <div className="panel detail">
        <h4>Steps</h4>
        <p className="hint">Pick a flip to see the orders to place.</p>
      </div>
    )
  }

  const toggle = (i: number) => {
    const next = done.includes(i) ? done.filter((d) => d !== i) : [...done, i]
    setDone(next)
    writeLocal(storeKey, next)
  }
  const missing = [...new Set(flip.steps.filter((s) => s.gold === null).map((s) => s.to))]
  const isLoop = flip.kind === 'loop'
  // Right after switching flips the typed rates can still be the previous flip's.
  const rows = entered.length === flip.steps.length ? entered : flip.steps.map((st) => formatRatio(st.rate))
  const typedRates = rows.map(parseRatio)
  const allTyped = typedRates.every((r): r is number => r !== null)
  const recheck = allTyped ? simulateRoute(typedRates as number[], flip.startAmount) : null
  const edited = rows.some((x, i) => x !== formatRatio(flip.steps[i].rate))
  const pairs = flip.steps
    .map((s) => [s.from, s.to] as const)
    .filter((p, i, all) => all.findIndex((q) => (q[0] === p[0] && q[1] === p[1]) || (q[0] === p[1] && q[1] === p[0])) === i)

  return (
    <div className="panel detail">
      <h4>Steps</h4>
      <p className="steps-title">{flip.route.map(name).join(' → ')}</p>
      <p className="steps-sub">Check each rate in-game before placing the order.</p>
      <p className="steps-sub">
        Data from {formatAge(now - flip.dataTime)} ·{' '}
        {flip.kind === 'two-way'
          ? 'place each order and wait for it to fill; the times are estimates from last hour’s volume'
          : loopRate === 'instant'
            ? `each rate is the worst one traded ${loopHours > 1 ? `in the last ${loopHours} hours` : 'last hour'}, so it should fill straight away`
            : 'each rate is the average traded in the latest hour, so check it in-game first'}
        {flip.limitedBy === 'liquidity' && ' · sized to what the market traded'}
      </p>
      <div className="check-intro">
        {isLoop ? (
          <p>
            Before placing anything, type the rate at the top of <b>Available Trades</b> into each step below; the profit updates as you
            go. Loop orders should fill straight away; if one doesn't, the rate has moved, so cancel it rather than wait.
          </p>
        ) : (
          <p>
            Each step's rate is the order you place. Compare it with the top of <b>Competing Trades</b>; if you need a worse rate to get
            ahead of them, type it below and the profit updates.
          </p>
        )}
        {edited && (
          <button className="btn" onClick={() => setEntered(flip.steps.map((st) => formatRatio(st.rate)))}>
            Reset to the app's rates
          </button>
        )}
      </div>
      {flip.steps.map((s, i) => (
        <div className={done.includes(i) ? 'step done' : 'step'} key={i}>
          <button className="box" aria-label={`Step ${i + 1} done`} aria-pressed={done.includes(i)} onClick={() => toggle(i)}>
            {done.includes(i) ? '✓' : ''}
          </button>
          <div>
            <div className="trade">
              Sell {formatAmount(s.give)} <ItemIcon id={s.from} small /> → get {formatAmount(s.get)} <ItemIcon id={s.to} small />
            </div>
            <div className="ratio">
              at {formatRatio(s.rate)} or better · <GoldIcon />{' '}
              {s.gold === null ? <span className="unknown">gold unknown</span> : formatGold(s.gold)}
              {s.waitMinutes !== undefined && ` · fills in ${fillTime(s.waitMinutes)}`}
              {s.source === 'ninja' && ' · poe.ninja rate'}
              {feeStep !== i && (
                <>
                  {' · '}
                  <button className="btn link" onClick={() => setFeeStep(i)}>
                    {s.gold === null ? 'set fee' : 'edit fee'}
                  </button>
                </>
              )}
            </div>
            {feeStep === i && <FeeForm step={s} onDone={() => setFeeStep(null)} />}
              <div className="check-row">
                <label>
                  {isLoop ? 'Rate at the top of Available Trades' : 'Rate you place'}
                  <input
                    value={rows[i]}
                    className={typedRates[i] === null ? 'bad' : rows[i] !== formatRatio(s.rate) ? 'changed' : ''}
                    onChange={(e) => setEntered(rows.map((x, k) => (k === i ? e.target.value : x)))}
                    aria-label={`Rate for step ${i + 1}, give : get`}
                  />
                </label>
                {recheck && (
                  <span className="hint">
                    sell {formatAmount(recheck.amounts[i].give)} → get {formatAmount(recheck.amounts[i].get)}
                  </span>
                )}
              </div>
          </div>
        </div>
      ))}
        <div className={`verdict ${!allTyped ? '' : recheck && recheck.end > recheck.start ? 'good' : 'bad'}`}>
          {!allTyped && 'Type each rate the way the exchange shows it, give : get, for example 10 : 1 or 1 : 2.1.'}
          {allTyped && !recheck && 'At these rates one of the orders gets nothing. Skip this loop.'}
          {recheck && recheck.end > recheck.start && (
            <>
              Still worth it at these rates: {formatAmount(recheck.start)} → {formatAmount(recheck.end)} <ItemIcon id={flip.start} small /> (+
              {formatPct((recheck.end - recheck.start) / recheck.start)}). Use the amounts above.
            </>
          )}
          {recheck && recheck.end <= recheck.start && (
            <>
              Not worth it at these rates: {formatAmount(recheck.start)} → {formatAmount(recheck.end)} <ItemIcon id={flip.start} small /> (
              {formatPct((recheck.end - recheck.start) / recheck.start)}). Skip this loop.
            </>
          )}
        </div>
      <div className="summary">
        <span>
          +{formatAmount(flip.profit)} <ItemIcon id={flip.start} small /> profit ({formatPct(flip.profitPct)})
        </span>
        <span>
          <GoldIcon /> {flip.gold === null ? 'gold unknown' : `${formatGold(flip.gold)} gold`}
        </span>
      </div>
      {missing.length > 0 && (
        <p className="fee-missing">
          Gold is unknown until you enter the fee for{' '}
          {missing.map((id, k) => (
            <span key={id}>
              {k > 0 && (k === missing.length - 1 ? ' and ' : ', ')}
              <ItemIcon id={id} small /> {name(id)}
            </span>
          ))}
          . Enter them in the <b>Gold fees</b> tab, or use <b>set fee</b> on a step; one fee covers every trade into that currency.
        </p>
      )}
      <div className="chart">
        <h4>Ratio history</h4>
        {pairs.map(([a, b]) => (
          <HistoryChart key={`${a}|${b}`} a={a} b={b} />
        ))}
      </div>
    </div>
  )
}
