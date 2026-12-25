import { ICON_HOST } from './items'
import type { ItemId } from './types'

/** Shape of https://www.pathofexile.com/api/trade2/data/static */
export interface TradeStatic {
  result: { id: string; label?: string | null; entries: { id: string; text: string; image?: string }[] }[]
}

/** Item names keyed by exchange id, with the art path (no extension) when known. */
export type ItemNames = Record<ItemId, { name: string; art?: string }>

export interface CatalogItem {
  id: ItemId
  /** Trade site slug, empty when the trade site doesn't list the item. */
  tradeId: string
  name: string
  /** Icon url, empty when none is known. */
  icon: string
  /** 1 = base, 2 = Greater, 3 = Perfect. The game draws II / III over the shared icon. */
  tier: number
  category: string
}

/** Where art for items missing from the trade site is loaded from. */
export const COMMUNITY_ART_HOST = 'https://repoe-fork.github.io/poe2/'

/**
 * Used only when an id has no known name: exchange ids whose art file name
 * differs from the id. Each one was checked against the item export.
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

const FOLDER_CATEGORY: Record<string, string> = {
  Currency: 'Currency',
  Gems: 'Gems',
  Gem: 'Gems',
  SoulCores: 'Soul Cores',
  MapFragments: 'Fragments',
  Pinnacle: 'Fragments',
  Expedition: 'Expedition',
  Ultimatum: 'Ultimatum',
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

/** Lower-case, accents and punctuation removed, so "Mórrigan's" matches "Morrigans". */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

/** "SupportGemUncut5" -> "Support Gem Uncut 5", for ids nothing else can name. */
export function readableId(id: ItemId): string {
  const last = id.split('/').pop() ?? id
  return last
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
}

function categoryOf(id: ItemId): string {
  const folder = id.split('/')[2] ?? ''
  return FOLDER_CATEGORY[folder] ?? 'Other'
}

/**
 * Gives every exchange id a name, icon and category.
 *
 * The exchange API only has internal ids. Names come from `names` (RePoE's
 * item export, keyed by the same ids). Icons and trade slugs come from the
 * trade site's static data, matched on the name. Items the trade site doesn't
 * list use the export's art. Ids missing from `names` fall back to matching
 * the trade site's art file names, and if that fails too, to a name made from
 * the id, so no traded item is ever left out.
 */
export function buildCatalog(
  data: TradeStatic | null,
  exchangeIds: Iterable<ItemId>,
  names: ItemNames = {},
): Map<ItemId, CatalogItem> {
  type Entry = { id: string; text: string; image: string; category: string; art: string }
  const byArt = new Map<string, Entry[]>()
  const byTradeId = new Map<string, Entry>()
  const byName = new Map<string, Entry>()
  for (const group of data?.result ?? []) {
    for (const e of group.entries) {
      if (!e.image || !e.text || e.id === 'sep') continue
      const key = (artPath(e.image) ?? '').split('/').pop() ?? ''
      const entry = { id: e.id, text: e.text, image: e.image, category: group.label || group.id, art: key }
      byTradeId.set(e.id, entry)
      if (!byName.has(nameKey(e.text))) byName.set(nameKey(e.text), entry)
      if (!key) continue
      const list = byArt.get(key) ?? []
      list.push(entry)
      byArt.set(key, list)
    }
  }
  const tierOf = (e: Entry) => ((byArt.get(e.art)?.length ?? 0) > 1 ? tierFromText(e.text) : 1)

  const byArtName = (id: ItemId): Entry | undefined => {
    const last = id.split('/').pop() ?? id
    const manual = MANUAL_MATCHES[last]
    if (manual && byTradeId.has(manual)) return byTradeId.get(manual)
    const exact = byArt.get(last)
    if (exact?.length === 1) return exact[0]
    if (exact && exact.length > 1) return exact.find((e) => tierFromText(e.text) === 1)
    const m = last.match(/^(.*\D)([23])$/)
    const shared = m ? byArt.get(m[1]) : undefined
    return m && shared ? shared.find((e) => tierFromText(e.text) === Number(m[2])) : undefined
  }

  const out = new Map<ItemId, CatalogItem>()
  for (const id of exchangeIds) {
    if (out.has(id)) continue
    const known = names[id]
    const entry = known ? byName.get(nameKey(known.name)) : byArtName(id)
    if (entry) {
      out.set(id, {
        id,
        tradeId: entry.id,
        name: known?.name ?? entry.text,
        icon: iconUrl(entry.image),
        tier: tierOf(entry),
        category: entry.category,
      })
    } else {
      const name = known?.name ?? readableId(id)
      out.set(id, {
        id,
        tradeId: '',
        name,
        icon: known?.art ? `${COMMUNITY_ART_HOST}${known.art}.png` : '',
        tier: 1,
        category: categoryOf(id),
      })
    }
  }
  return out
}

/** Reduces RePoE's base_items export to names and art paths. */
export function namesFromRepoe(base: Record<string, { name?: string; visual_identity?: { dds_file?: string } }>): ItemNames {
  const out: ItemNames = {}
  for (const [id, b] of Object.entries(base)) {
    if (!b?.name) continue
    out[id] = { name: b.name, art: b.visual_identity?.dds_file?.replace(/\.dds$/, '') }
  }
  return out
}
