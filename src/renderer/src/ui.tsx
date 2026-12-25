import { createContext, useContext, useEffect, useState } from 'react'
import { GOLD_ICON, type ItemId } from '../../core'
import type { ItemView } from '../../shared/types'

export const ItemsContext = createContext<Map<ItemId, ItemView>>(new Map())

export function useItem(id: ItemId): ItemView | undefined {
  return useContext(ItemsContext).get(id)
}

export function useItemName(): (id: ItemId) => string {
  const items = useContext(ItemsContext)
  return (id) => items.get(id)?.name ?? id.split('/').pop() ?? id
}

const TIER_MARK: Record<number, string> = { 2: 'II', 3: 'III' }

export function Icon({ src, tier = 1, title, small }: { src?: string; tier?: number; title?: string; small?: boolean }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className={small ? 'ico sm' : 'ico'} title={title}>
      {src && !broken ? <img src={src} alt={title ?? ''} onError={() => setBroken(true)} draggable={false} /> : <span className="missing" />}
      {TIER_MARK[tier] && <span className="tier">{TIER_MARK[tier]}</span>}
    </span>
  )
}

export function ItemIcon({ id, small }: { id: ItemId; small?: boolean }) {
  const item = useItem(id)
  return <Icon src={item?.icon} tier={item?.tier} title={item?.name} small={small} />
}

export const goldIconUrl = `icon://cache/${encodeURIComponent(GOLD_ICON)}`

export function GoldIcon({ small = true }: { small?: boolean }) {
  return <Icon src={goldIconUrl} title="Gold" small={small} />
}

/** Re-renders every `ms` so ages and countdowns stay current. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Ticked steps are a convenience; losing them is fine.
  }
}
