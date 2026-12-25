<p align="center">
  <img src="docs/logo.png" width="112" alt="PoE2 Flip Finder logo">
</p>

<h1 align="center">PoE2 Flip Finder</h1>

<p align="center">
  Find profitable currency flips on the Path of Exile 2 Currency Exchange,<br>
  sized to what you own, with every order and its gold cost spelled out.
</p>

<p align="center">
  <a href="https://github.com/MzBytes/PoE2-currency-flipping-app/releases/latest"><img src="https://img.shields.io/github/v/release/MzBytes/PoE2-currency-flipping-app?style=flat-square&color=e2c48a&labelColor=18181b" alt="Latest release"></a>
  <a href="https://github.com/MzBytes/PoE2-currency-flipping-app/releases"><img src="https://img.shields.io/github/downloads/MzBytes/PoE2-currency-flipping-app/total?style=flat-square&color=e2c48a&labelColor=18181b" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/platform-Windows-e2c48a?style=flat-square&labelColor=18181b" alt="Windows">
  <img src="https://img.shields.io/badge/data-GGG%20Currency%20Exchange%20API-e2c48a?style=flat-square&labelColor=18181b" alt="Data source">
</p>

<p align="center">
  <a href="https://github.com/MzBytes/PoE2-currency-flipping-app/releases/latest"><b>Download for Windows</b></a>
</p>

![Main window: your currency on the left, ranked flips in the middle, the steps for the selected flip on the right](docs/screenshots/main.png)

You enter the currency and gold you have and pick your league. The app pulls the latest hour of exchange data and lists the flips you can start right now, best first. Click one to get the exact orders to place.

It only reads public market data. It never touches the game client, its files or its memory, and never sends input to the game. Every rate it shows is a starting point: check the real rate in-game before you place an order.

## Features

- **Two kinds of flips.** Two-way flips (A → B → A) and loops through 3 or more currencies (A → B → C → A), sized to what you hold and to how much the market actually traded.
- **Gold on everything.** Every flip and every step shows its estimated gold cost. Flips you can't afford are hidden, and among flips with similar profit the cheaper one in gold comes first. Record the real fee after a trade and the estimate learns from it.
- **Step-by-step orders.** Ratios, amounts and icons for each order, a checkbox to tick it off, and how old the data is.
- **Ratio history.** A small chart for each pair in the selected flip.
- **Per-league data.** Each league keeps its own currency, gold, history and recorded fees. If your league ends, the app tells you and asks you to pick another.
- **Fresh data, politely fetched.** Checks for new data a couple of minutes after each hour, with a Refresh button for checking straight away. It follows every rate limit.
- **Updates itself.** When a new version is out, the app asks if you want it and installs it for you.
- **Extras.** Optional poe.ninja prices, optional Windows notifications for big flips, and real in-game icons cached on your PC.

<table>
  <tr>
    <td width="34%"><img src="docs/screenshots/steps.png" alt="Steps for a flip with ratios, gold per order and a ratio history chart"></td>
    <td><img src="docs/screenshots/settings.png" alt="Settings: base currency, flip finding limits, gold estimate, notifications"></td>
  </tr>
  <tr>
    <td align="center"><sub>Orders to place, with gold per step</sub></td>
    <td align="center"><sub>Everything the math uses is adjustable</sub></td>
  </tr>
</table>

## Install

1. Download `PoE2-Flip-Finder-Setup-<version>.exe` from the [latest release](https://github.com/MzBytes/PoE2-currency-flipping-app/releases/latest).
2. Run it. The installer isn't code-signed, so Windows SmartScreen may warn you the first time. Click **More info**, then **Run anyway**.
3. Open Settings and add a contact (an email address or Discord name). GGG asks every app to include one in its requests.
4. Pick your league, enter your currency and gold, and you're set.

## Updates

The app checks the releases page when it starts and every 6 hours after. When a newer version is out, a bar at the top shows the new version number with two buttons:

- **Update now** downloads the new version, installs it and restarts the app. Your currency, settings and history stay as they are.
- **Later** hides the bar until the next time you open the app.

Nothing is downloaded until you choose to update.

## Building from source

You need Node.js 22 or newer.

```
npm install
npm run dev        # run the app with hot reload
npm test           # unit tests for the flip, gold and ranking logic
npm run typecheck
npm run dist       # build the installer into release/
```

## API access

You don't need an API key or a registered application. GGG's Currency Exchange endpoint has been public since the 3.29.0 API update and is served from their CDN:

```
GET https://web.poecdn.com/api/currency-exchange/poe2/<hour timestamp>
```

GGG's developer guidelines ask every app to send a User-Agent that says how to reach its user. Open Settings and fill in "Contact for the User-Agent" (an email address or Discord name). Requests then go out as:

```
User-Agent: OAuth poe2-flip-finder/<version> (contact: <what you entered>)
```

Other public data the app reads:

- League list: `https://www.pathofexile.com/api/trade2/data/leagues` (only `realm: poe2`), refreshed once a day.
- Icons and trade names: `https://www.pathofexile.com/api/trade2/data/static`, refreshed once a day. Icons come from `web.poecdn.com`.
- Item names for every exchange id: `https://repoe-fork.github.io/poe2/base_items.min.json`, refreshed once a day.
- poe.ninja (only if you turn it on): `https://poe.ninja/poe2/api/economy/exchange/current/...`

## When it fetches

GGG publishes one block of data per hour, covering every league, about a minute after the hour ends. The current hour is never available, so the newest data is always the hour that just finished.

- The app looks for the new hour at 2 minutes past each hour, and tries again at :05, :10 and :20 if it isn't out yet.
- After the first fetch it slowly fills in the past 12 hours (one request every few seconds) so the history chart has something to show.
- poe.ninja, if enabled, is checked once an hour at :10. Its per-item detail pages are fetched one at a time with a gap between each.
- The Refresh button checks straight away. If you already have the newest hour, it says so without sending a request. It has a one-minute cooldown, and poe.ninja is re-fetched at most every 10 minutes.
- Every response's `X-Rate-Limit-*` and `Retry-After` headers are followed. On a 429 the app stops, shows a countdown and retries when allowed.

## How the flip math works

### What the data contains

For each currency pair and each hour, GGG gives the amount of each side traded, the lowest and highest stock on offer, and the lowest and highest ratio trades happened at. There is no live order book and no separate buy and sell side, so the app works from that hourly range.

For each pair it uses:

- **Low and high**: the worst and best rate seen in the hour.
- **Average rate**: units of B traded divided by units of A traded. For example, 6,574,810 Chaos for 273,777 Divine is 24.0 Chaos per Divine. If that average falls outside the low–high range (which happens on thin markets), the middle of the range is used instead.

### Two-way flips

If A/B traded between a low and a high rate last hour, you can place an order to sell A near the good end of that range, then sell B back near the other end. Aiming for the very best rates rarely fills, so the target is set part of the way from the average to the best rate on each leg. "Share of the range to aim for" in Settings controls this (default 50%). With 50%, the profit per round trip is the square root of high ÷ low.

Pairs whose range is wider than "Widest range to trust" (default 30%) are skipped, because ranges that wide are usually one odd trade.

These flips depend on waiting: place the order at the stated ratio or better, and wait for it to fill.

### Loops

Loops use each market's average rate. If the rates around a cycle of 3 or more currencies multiply to more than 1, the markets disagree with each other and the loop shows a profit. To keep stray orders out, a step is dropped if its range is too wide, or if its rate is more than 15% away from what the rest of the market implies.

The search only goes through the 60 busiest currencies plus the ones you hold, and loops are capped at 4 trades by default.

### Size

Each order is capped at:

- what you hold (for the first order),
- 10% of the currency that market traded last hour, and
- 25% of the currency on offer on the other side.

The smallest cap through the route decides the size. Amounts are whole numbers, every step is rounded down, and the first order is trimmed so you don't give more than it needs. Flips that rounding turns into a loss are dropped.

### Profit

Profit is shown in the currency you start and end with, as a percentage, and as an approximate value in your base currency (Divine by default, changeable in Settings) so flips from different currencies can be compared.

### Gold

GGG doesn't publish the gold fee formula, so each order is estimated as:

```
gold = flat + per-Divine rate × value of what you're selling, in Divine
```

The starting numbers are 100 flat and 1,000 per Divine, both editable in Settings. They're a guess.

To make it accurate, click "record fee" on a step after trading and enter the gold the game actually charged. The app fits the per-Divine rate to your records (least squares). Once a currency has 3 or more records, it gets its own rate. Records are kept per league and can be cleared in Settings.

### Ranking

1. Drop flips below the minimum profit or above the maximum number of trades.
2. Hide flips that cost more gold than you have (the list says how many were hidden).
3. Sort by profit in your base currency. Flips within 5% of each other count as similar, and the one that costs less gold goes first.

You can also sort by profit %, lowest gold or fewest trades.

## Names and icons

Every item traded on the exchange shows up in the app: currency, omens, essences, runes, soul cores, catalysts, fragments, uncut and lineage gems and the rest. That's around 700 items per league.

The exchange data only identifies items by internal ids such as `Metadata/Items/Currency/CurrencyModValues` (Divine Orb), so the app builds names and icons from three sources:

1. **Names** come from [RePoE](https://repoe-fork.github.io/poe2/)'s PoE2 item export, which uses the same ids. The app downloads it once a day, and a snapshot of every currently traded item ships with the app in case the download fails. To refresh the snapshot, run `node scripts/update-item-names.mjs`.
2. **Icons** come from the trade site's static data, matched on the item name.
3. Items the trade site doesn't list, such as lineage support gems, use RePoE's copy of the item art instead.

Greater and Perfect tiers share their base item's icon, so like the game, the app draws II or III over it. If a brand-new item somehow isn't in either list yet, it still appears, under a name built from its id, until the next daily refresh.

## poe.ninja

poe.ninja prices each currency against Divine and Exalted only, with one rate per pair and no range. It can't produce two-way flips. It can fill in pairs GGG's data is missing and add loops through Divine and Exalted. When both sources have the same pair, GGG's data is used. poe.ninja is unofficial and may change or block heavy use, which is why it's off by default and polled gently.

## Limits

- The data is hourly and always at least a little old. Prices move, so treat every flip as a lead, not a promise.
- Low and high come from actual trades, which can include one-off panic sells. The settings above filter most of these, but not all.
- Liquidity is estimated from last hour's volume and stock. Your order can still sit unfilled.
- Gold estimates are only as good as the numbers you give them. Record a few real fees.

## Data storage

Everything is kept in a SQLite file in the app's data folder (`%APPDATA%\PoE2 Flip Finder`): fetched market data per league (7 days by default), your currency and gold, settings, recorded gold fees and cached icons.

## Project layout

- `src/core`: flip finding, gold estimate, ranking, schedule and parsing. Plain TypeScript with no Electron or Node dependencies, covered by the tests in `test/` (fixtures are trimmed real API responses).
- `src/main`: Electron main process: fetching, rate limiting, SQLite, scheduling, icon cache, notifications and updates.
- `src/preload`: the small API the window is allowed to call.
- `src/renderer`: the React UI.

## Notice

This product isn't affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile, its currency names and its icons belong to Grinding Gear Games.
