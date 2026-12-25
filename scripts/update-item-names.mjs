// Refreshes src/core/data/item-names.json, the item names shipped with the app.
//
// It takes every item traded on the Currency Exchange in the last few hours
// (all leagues) and looks up its name and art in RePoE's PoE2 base item
// export. The app downloads the full export at runtime too; this snapshot is
// the fallback for when that download fails.
//
//   node scripts/update-item-names.mjs

import { writeFileSync } from 'node:fs'

const UA = 'OAuth poe2-flip-finder/build (contact: https://github.com/MzBytes/PoE2-currency-flipping-app)'
const EXCHANGE = 'https://web.poecdn.com/api/currency-exchange/poe2'
const REPOE = 'https://repoe-fork.github.io/poe2/base_items.min.json'
const HOURS = 6

async function json(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`${res.status} from ${url}`)
  return res.json()
}

const ids = new Set()
const newest = Math.floor(Date.now() / 3_600_000) * 3600 - 3600
for (let i = 0; i < HOURS; i++) {
  const res = await json(`${EXCHANGE}/${newest - i * 3600}`)
  for (const m of res.markets) for (const id of m.market_pair ?? m.market_id.split('|')) ids.add(id)
  await new Promise((r) => setTimeout(r, 1500))
}

const base = await json(REPOE)
const items = {}
const missing = []
for (const id of [...ids].sort()) {
  const b = base[id]
  if (!b?.name) {
    missing.push(id)
    continue
  }
  items[id] = { name: b.name, art: b.visual_identity?.dds_file?.replace(/\.dds$/, '') }
}

writeFileSync(new URL('../src/core/data/item-names.json', import.meta.url), JSON.stringify(items, null, 1) + '\n')
console.log(`${Object.keys(items).length} items written, ${missing.length} without a name`)
if (missing.length) console.log(missing.join('\n'))
