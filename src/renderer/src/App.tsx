import { useEffect, useMemo, useState } from 'react'
import { formatAge, formatCountdown, type SortKey } from '../../core'
import type { AppView, SourceStatus } from '../../shared/types'
import { CurrencyPanel } from './CurrencyPanel'
import { FeesPage } from './FeesPage'
import { FlipRow, StepsPanel } from './Flips'
import { SettingsDialog } from './SettingsDialog'
import { ItemsContext, useNow } from './ui'

function useView(): AppView | null {
  const [view, setView] = useState<AppView | null>(null)
  useEffect(() => {
    void window.api.getView().then(setView)
    return window.api.onView(setView)
  }, [])
  return view
}

function statusLine(s: SourceStatus, now: number): string | null {
  if (s.state === 'rate-limited' && s.retryAt) return `Rate limited. Retrying in ${formatCountdown(s.retryAt - now)}.`
  if (s.state === 'error') return `${s.message ?? 'Request failed.'}${s.retryAt ? ` Retrying in ${formatCountdown(s.retryAt - now)}.` : ''}`
  return null
}

function FlipsPanel({ view, now, selected, onSelect }: { view: AppView; now: number; selected: string | null; onSelect: (k: string) => void }) {
  const s = view.settings
  const [minPct, setMinPct] = useState(String(+(s.minProfitPct * 100).toFixed(2)))
  useEffect(() => setMinPct(String(+(s.minProfitPct * 100).toFixed(2))), [s.minProfitPct])
  const hasData = !!view.ggg.dataTime
  const heldCount = Object.values(view.holdings).filter((n) => n >= 1).length

  let body: React.ReactNode
  if (!view.league) {
    body = (
      <div className="state">
        <strong>Pick a league</strong>
        {view.leagues.length ? 'Choose your league in the top bar.' : 'Loading the league list.'}
      </div>
    )
  } else if (!hasData && view.ggg.state === 'error') {
    body = (
      <div className="state error">
        <strong>Couldn't reach GGG's exchange data</strong>
        {statusLine(view.ggg, now)}
      </div>
    )
  } else if (!hasData && view.ggg.state === 'rate-limited') {
    body = (
      <div className="state error">
        <strong>Rate limited</strong>
        {statusLine(view.ggg, now)}
      </div>
    )
  } else if (!hasData && (view.ggg.state === 'loading' || view.ggg.state === 'idle')) {
    body = (
      <div className="state">
        <strong>Fetching market data</strong>
        Downloading the last hour of exchange trades.
      </div>
    )
  } else if (!hasData) {
    body = (
      <div className="state">
        <strong>No data for this league yet</strong>
        Nothing has been traded here in the newest hour GGG has published.
      </div>
    )
  } else if (heldCount === 0) {
    body = (
      <div className="state">
        <strong>Add your currency</strong>
        Enter what you own on the left and the flips you can start will show here.
      </div>
    )
  } else if (view.flips.length === 0) {
    body = (
      <div className="state">
        <strong>{s.show === 'two-way' ? 'No quick two-way flips right now' : "No loops in last hour's data"}</strong>
        {s.maxTrades < 6 ? 'Allowing more trades often finds some. ' : ''}A lower minimum profit or more currency can help too.
        New data arrives every hour.
      </div>
    )
  } else {
    body = view.flips.map((f) => (
      <FlipRow key={f.key} flip={f} selected={f.key === selected} onSelect={() => onSelect(f.key)} baseId={s.baseCurrency} now={now} />
    ))
  }

  return (
    <div className="panel">
      <h4>Best flips for you</h4>
      <div className="filters">
        <label>
          Min profit
          <input
            type="number"
            step="0.5"
            min="0"
            value={minPct}
            onChange={(e) => setMinPct(e.target.value)}
            onBlur={() => {
              const n = Number(minPct)
              if (Number.isFinite(n) && n >= 0) void window.api.updateSettings({ minProfitPct: n / 100 })
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          %
        </label>
        <label>
          Up to
          <select value={s.maxTrades} onChange={(e) => void window.api.updateSettings({ maxTrades: Number(e.target.value) })}>
            {(s.finder.includeTwoWay ? [2, 3, 4, 5, 6] : [3, 4, 5, 6]).map((n) => (
              <option key={n} value={n}>
                {n} trades
              </option>
            ))}
          </select>
        </label>
        {s.finder.includeTwoWay && (
          <label>
            Show
            <select value={s.show} onChange={(e) => void window.api.updateSettings({ show: e.target.value as AppView['settings']['show'] })}>
              <option value="all">All flips</option>
              <option value="loop">Loops only</option>
              <option value="two-way">Two-way only</option>
            </select>
          </label>
        )}
        <label>
          Sort
          <select value={s.sort} onChange={(e) => void window.api.updateSettings({ sort: e.target.value as SortKey })}>
            <option value="profit">Profit</option>
            <option value="percent">Profit %</option>
            <option value="trades">Fewest trades</option>
          </select>
        </label>
      </div>
      {body}
      {view.flips.some((f) => f.gold === null) && (
        <p className="note">
          Gold shows as unknown where a currency's fee hasn't been entered yet. Enter fees in the <b>Gold fees</b> tab, or use{' '}
          <b>set fee</b> on a step when you place that order.
        </p>
      )}
    </div>
  )
}

function UpdateBanner({ view }: { view: AppView }) {
  const u = view.update
  if (u.state === 'available') {
    return (
      <div className="banner update">
        <span>
          Version {u.version} is available (you have {view.version}).
        </span>
        <button className="btn primary" onClick={() => void window.api.installUpdate()}>
          Update now
        </button>
        <button className="btn" onClick={() => void window.api.dismissUpdate()}>
          Later
        </button>
      </div>
    )
  }
  if (u.state === 'downloading') {
    return (
      <div className="banner update">
        <span>Downloading version {u.version}…</span>
        <span className="progress">
          <span style={{ width: `${u.percent ?? 0}%` }} />
        </span>
        <span className="num">{u.percent ?? 0}%</span>
      </div>
    )
  }
  if (u.state === 'installing') {
    return <div className="banner update">Installing version {u.version}. The app will restart in a moment.</div>
  }
  if (u.state === 'error') {
    return (
      <div className="banner error">
        Couldn't download the update: {u.message}
        <button className="btn" onClick={() => void window.api.installUpdate()}>
          Try again
        </button>
        <button className="btn" onClick={() => void window.api.dismissUpdate()}>
          Later
        </button>
      </div>
    )
  }
  return null
}

export function App() {
  const view = useView()
  const now = useNow(1000)
  const [selected, setSelected] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tab, setTab] = useState<'flips' | 'fees'>('flips')
  const items = useMemo(() => new Map((view?.items ?? []).map((i) => [i.id, i])), [view?.items])

  useEffect(() => {
    if (!view) return
    if (!selected || !view.flips.some((f) => f.key === selected)) setSelected(view.flips[0]?.key ?? null)
  }, [view, selected])

  if (!view) return null
  const flip = view.flips.find((f) => f.key === selected) ?? null
  const next = view.ggg.state === 'rate-limited' ? view.ggg.retryAt : view.ggg.nextCheckAt
  const cooling = now < view.refreshReadyAt
  const leagueOptions = view.endedLeague ? [view.endedLeague, ...view.leagues] : view.leagues
  const problems = [statusLine(view.ggg, now), view.settings.ninjaEnabled ? statusLine(view.ninja, now)?.replace(/^/, 'poe.ninja: ') : null].filter(Boolean)

  return (
    <ItemsContext.Provider value={items}>
      <div className="app">
        <div className="topbar">
          <div className="brand">
            <div className="name">Flip Finder</div>
            <nav className="tabs">
              <button className={tab === 'flips' ? 'tab on' : 'tab'} onClick={() => setTab('flips')}>
                Flips
              </button>
              <button className={tab === 'fees' ? 'tab on' : 'tab'} onClick={() => setTab('fees')}>
                Gold fees
              </button>
            </nav>
          </div>
          <div className="meta">
            <select
              className="pill"
              aria-label="League"
              value={view.endedLeague ?? view.league ?? ''}
              onChange={(e) => void window.api.setLeague(e.target.value)}
            >
              {!view.league && !view.endedLeague && <option value="">Choose league</option>}
              {leagueOptions.map((l) => (
                <option key={l} value={l} disabled={l === view.endedLeague}>
                  League: {l}
                  {l === view.endedLeague ? ' (ended)' : ''}
                </option>
              ))}
            </select>
            <span>{view.ggg.dataTime ? `Data from ${formatAge(now - view.ggg.dataTime)}` : 'No data yet'}</span>
            {view.ggg.state === 'loading' ? (
              <span className="pill">Fetching…</span>
            ) : (
              next && <span className="pill">Next check in {formatCountdown(next - now)}</span>
            )}
            <button
              className="btn"
              disabled={cooling || view.ggg.state === 'loading'}
              onClick={() => void window.api.refresh()}
              title="Check for newer data now"
            >
              {cooling ? `Refresh (${formatCountdown(view.refreshReadyAt - now)})` : 'Refresh'}
            </button>
            <button className="btn" onClick={() => setSettingsOpen(true)}>
              Settings
            </button>
          </div>
        </div>
        <div className="banners">
          <UpdateBanner view={view} />
          {view.endedLeague && (
            <div className="banner warn">
              {view.endedLeague} is no longer listed, so it has probably ended. Pick another league in the top bar.
            </div>
          )}
          {!view.settings.contact.trim() && (
            <div className="banner">
              GGG asks apps to include a contact in their requests.
              <button className="btn link" onClick={() => setSettingsOpen(true)}>
                Add one in Settings
              </button>
            </div>
          )}
          {view.refreshMessage && <div className="banner">{view.refreshMessage}</div>}
          {view.ggg.state === 'waiting' && view.ggg.dataTime && <div className="banner">{view.ggg.message} Showing the hour before.</div>}
          {problems.length > 0 && view.ggg.dataTime && <div className="banner error">{problems.join(' ')}</div>}
        </div>
        {tab === 'fees' ? (
          <FeesPage view={view} />
        ) : (
          <>
            <CurrencyPanel holdings={view.holdings} items={view.items} disabled={!view.league} />
            <FlipsPanel view={view} now={now} selected={selected} onSelect={setSelected} />
            <StepsPanel flip={flip} now={now} loopRate={view.settings.finder.loopRate} loopHours={view.settings.finder.loopHours} />
          </>
        )}
        <div className="footer">
          <span>Hourly data from GGG's Currency Exchange API{view.settings.ninjaEnabled ? ' and poe.ninja' : ''}. Always confirm the rate in-game.</span>
          <span>This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</span>
        </div>
      </div>
      {settingsOpen && <SettingsDialog view={view} onClose={() => setSettingsOpen(false)} />}
    </ItemsContext.Provider>
  )
}
