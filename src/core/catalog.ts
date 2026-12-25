import { ICON_HOST } from './items'
import type { ItemId } from './types'

/** Shape of https://www.pathofexile.com/api/trade2/data/static */
export interface TradeStatic {
  result: { id: string; label?: string | null; entries: { id: string; text: string; image?: string }[] }[]
}

export interface CatalogItem {
  id: ItemId
  tradeId: string
  name: string
  icon: string
  /** 1 = base, 2 = Greater, 3 = Perfect. The game draws II / III over the shared icon. */
  tier: number
  category: string
}

/**
 * Exchange ids whose art file name doesn't match the item's id. Each one was
 * checked against prices on poe.ninja before being added here.
 */
export const MANUAL_MATCHES: Record<string, string> = {
  CurrencyCorrupt: 'vaal',
  CurrencyRemoveMod: 'annul',
  CurrencyFractureRare: 'fracturing-orb',
  CurrencyHinekorasLock: 'hinekoras-lock',
  CurrencyAddSkillGemSocket3: 'lesser-jewellers-orb',
  CurrencyAddSkillGemSocket4: 'greater-jewellers-orb',
  CurrencyAddSkillGemSocket5: 'perfect-jewellers-orb',
}

/** Reads the art path out of a `/gen/image/<base64 json>/...` url. */
export function artPath(image: string): string | null {
  const m = image.match(/\/gen\/image\/([^/]+)\//)
  if (m) {
    try {
      const raw = m[1].replace(/-/g, '+').replace(/_/g, '/')
      const decoded = JSON.parse(atob(raw)) as unknown[]
      const meta = decoded[2] as { f?: string } | undefined
      if (meta?.f) return meta.f
    } catch {
      // fall through to the file name
    }
  }
  const file = image.split('/').pop()
  return file ? file.replace(/\.(png|webp)$/i, '') : null
}

function tierFromText(text: string): number {
  if (text.startsWith('Greater ')) return 2
  if (text.startsWith('Perfect ')) return 3
  return 1
}

function iconUrl(image: string): string {
  return image.startsWith('http') ? image : ICON_HOST + image
}

/**
 * Builds a lookup from exchange item ids to names and icons.
 *
 * The exchange API only gives internal ids, while the trade data gives names,
 * slugs and icons. They are joined on the icon's art file name, which matches
 * the last part of the id for most items. Greater and Perfect tiers share
 * their base item's art and use a 2 or 3 suffix on the id.
 */
export function buildCatalog(data: TradeStatic, exchangeIds: Iterable<ItemId>): Map<ItemId, CatalogItem> {
  type Entry = { id: string; text: string; image: string; category: string; art: string }
  const byArt = new Map<string, Entry[]>()
  const byTradeId = new Map<string, Entry>()
  for (const group of data.result) {
    for (const e of group.entries) {
      if (!e.image) continue
      const key = (artPath(e.image) ?? '').split('/').pop() ?? ''
      const entry = { id: e.id, text: e.text, image: e.image, category: group.id, art: key }
      byTradeId.set(e.id, entry)
      if (!key) continue
      const list = byArt.get(key) ?? []
      list.push(entry)
      byArt.set(key, list)
    }
  }

  const out = new Map<ItemId, CatalogItem>()
  for (const id of exchangeIds) {
    if (out.has(id)) continue
    const last = id.split('/').pop() ?? id
    let pick: Entry | undefined
    const manual = MANUAL_MATCHES[last]
    if (manual) pick = byTradeId.get(manual)
    if (!pick) {
      const exact = byArt.get(last)
      if (exact?.length === 1) pick = exact[0]
      else if (exact && exact.length > 1) pick = exact.find((e) => tierFromText(e.text) === 1)
    }
    if (!pick) {
      const m = last.match(/^(.*\D)([23])$/)
      const shared = m ? byArt.get(m[1]) : undefined
      if (m && shared) pick = shared.find((e) => tierFromText(e.text) === Number(m[2]))
    }
    if (!pick) continue
    out.set(id, {
      id,
      tradeId: pick.id,
      name: pick.text,
      icon: iconUrl(pick.image),
      // Only tiers that share one picture get a numeral drawn over it.
      tier: (byArt.get(pick.art)?.length ?? 0) > 1 ? tierFromText(pick.text) : 1,
      category: pick.category,
    })
  }
  return out
}
