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

You enter the currency you have and pick your league. The app pulls the latest hour of exchange data and lists the flips you can start right now, best first. Click one to get the exact orders to place.

It only reads public market data. It never touches the game client, its files or its memory, and never sends input to the game. Every rate it shows is a starting point: check the real rate in-game before you place an order.

## Features

- **Loops.** Trades through 3 to 6 currencies (A → B → C → A) that end with more than you started with, priced at rates that actually traded last hour and sized to what you hold.
- **Quick two-way flips.** Buy low, sell high on busy markets only, with an estimate of how long each order takes to fill.
- **Gold per order.** Every step and every flip shows its gold cost, worked out from the fee you enter for each currency. Until a currency has a fee, gold shows as unknown; it never hides or reorders flips.
- **Step-by-step orders.** Ratios, amounts and icons for each order, a checkbox to tick it off, and how old the data is.
- **Ratio history.** A small chart for each pair in the selected flip.
- **Per-league data.** Each league keeps its own currency and history. If your league ends, the app tells you and asks you to pick another.
- **Fresh data, politely fetched.** Checks for new data a couple of minutes after each hour, with a Refresh button for checking straight away. It follows every rate limit.
- **Updates itself.** When a new version is out, the app asks if you want it and installs it for you.
- **Extras.** Optional poe.ninja prices, optional Windows notifications for big flips, and real in-game icons cached on your PC.

<table>
  <tr>
    <td width="34%"><img src="docs/screenshots/steps.png" alt="Steps for a 4-trade loop: each order with its ratio and gold, unknown where a fee is missing"></td>
    <td><img src="docs/screenshots/settings.png" alt="Settings: base currency, flip finding limits, gold fees, notifications"></td>
  </tr>
  <tr>
    <td align="center"><sub>Orders to place, with gold per step once its fee is entered</sub></td>
    <td align="center"><sub>Everything the math uses is adjustable</sub></td>
  </tr>
</table>

## Install

1. Download `PoE2-Flip-Finder-Setup-<version>.exe` from the [latest release](https://github.com/MzBytes/PoE2-currency-flipping-app/releases/latest).
2. Run it. The installer isn't code-signed, so Windows SmartScreen may warn you the first time. Click **More info**, then **Run anyway**.
3. Open Settings and add a contact (an email address or Discord name). GGG asks every app to include one in its requests.
4. Pick your league and enter your currency. Gold shows as unknown until you enter fees; see [Gold](#gold).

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

### Loops

The app looks for loops: trade A for B, B for C, and so on, until you're back to A with more than you started with. That happens when markets disagree. For example, Chaos may buy a Perfect Iron Rune cheaper than the Exalted Orbs that rune sells for imply.

- Every step is priced at the **average rate from the latest hour** by default: everything traded in that market divided by everything given. Settings can switch to the worst rate traded instead (what an order placed now should get straight away, so fewer loops), and can require a loop's markets to have held up over several hours. Testing on stored data showed that only about 4 in 10 loops from a single hour still made money an hour later, which is why checking the rates in-game first matters.
- **Up to N trades** in the filter bar is an upper limit: "up to 5" lists two-way flips and loops of 3, 4 and 5 trades. Allowing more trades usually finds more loops, at the cost of more orders.
- A step is skipped if its market traded less than 20 Divine worth that hour, if its rate swung more than 60% within it, or if its rate is more than 15% away from what the rest of the market implies. Those are almost always one odd trade, not a real chance.
- Every currency you hold is tried as a starting point, and each one gets its own version of a loop, sized to that stack. Hold Chaos and Exalted and you'll see a loop's Chaos version and its Exalted version.

### Check the rates before you trade

The data is at least an hour old by the time you see it, and thin markets move. Every step in the steps panel has a rate box, filled in with the app's rate. Before placing the first order of a loop, type the rate at the top of **Available Trades** into each one, the way the exchange shows it (give : get, for example `10 : 1`). For two-way flips, the rate box is the order you place, so compare it with the top of **Competing Trades**. The app reruns the flip from the same start at those rates, updates every amount, and tells you whether it still makes money. If it doesn't, skip it before you've spent anything.

Loop orders should fill straight away. If one sits there, the rate has moved: cancel it rather than wait.

### How the search works

The app checks every route that starts and ends at a currency you hold, through any of the ~700 traded items, up to the trade limit. Doing that naively blows up: most items trade against Divine, Exalted and Chaos, so a 6-trade search walks hundreds of millions of routes. It stays fast (a few milliseconds) because of three things:

1. **Logs instead of products.** A route's result is the product of its rates. In logs that's a sum, and a route makes money exactly when the sum is above zero (or above your minimum profit).
2. **An exact bound.** Before searching from a currency, a backward pass works out, for every item and every number of trades left, the best possible return to that currency. A partial route that can't reach the minimum profit even with the best possible ending is dropped with everything after it. The bound can only overestimate, so no profitable route is ever skipped; the tests check this against a brute-force search on random markets.
3. **Only trustworthy markets.** Market directions that fail the volume, range or distance checks above are left out before the search. On the raw data, one-off trades at absurd ratios produce millions of fake "profitable" loops; after the checks, a real hour has a few dozen.

Only routes that pass are sized for whole-unit rounding, then sorted by profit and given their gold cost.

### Two-way flips

Sell A for B near the good end of last hour's range, then buy A back near the other end. Your orders wait in the book until someone fills them, so the app only lists these where they should fill fast:

- Both markets must trade at least 100 Divine worth an hour.
- Each order's fill time is estimated as its size divided by half the market's hourly volume (roughly half of a market's trades come from the other side). Orders are sized to fill within 15 minutes, and the estimate is shown on the flip and on every step.
- The target rate is set part of the way from the average to the best rate on each side ("Share of the range to aim for", default 50%).

All three numbers are in Settings, and two-way flips can be turned off there. The **Show** filter switches the list between all flips, loops only and two-way only.

### Size

Each order is capped at:

- what you hold (for the first order),
- 25% of the currency that market traded last hour, and
- 25% of the currency on offer on the other side.

Amounts are whole numbers, and loops through expensive items lose a lot to rounding at some sizes. So the app tries many start amounts up to the cap and keeps the one that makes the most. When two amounts make the same profit, it picks the smaller one. Loops that rounding turns into a loss at every size are dropped, which is why small stacks see fewer loops.

### Profit

Profit is shown in the currency you start and end with, as a percentage, and as an approximate value in your base currency (Divine by default, changeable in Settings) so flips from different currencies can be compared.

### Gold

The exchange charges gold for each unit of the currency you receive, the "I want" side of the order. If 1 Divine Orb costs 800 gold, 3 cost 2,400. The app uses exactly that:

```
gold for an order = fee per unit of the currency received × amount received
```

You enter the fee per unit for each currency, and it applies to every trade into that currency in every league:

- **In the Gold fees tab:** every currency on the exchange is listed with a fee box. Type the fee for one unit; leave it empty while you don't know it. Search and a with/without-fee filter help find the ones you need.
- **From a step:** click **set fee** on a step and type the total gold the game shows for that order. The app divides by the amount received and saves the per-unit fee. **edit fee** corrects one.

Until a currency has a fee, steps that receive it show **gold unknown**, and so does the flip's total. The steps panel lists which currencies are missing. Most loops pass through Divine, Exalted or Chaos, so entering those three covers a lot.

Gold only describes a flip. It doesn't filter or sort anything.

### Ranking

1. Drop flips below the minimum profit or above the maximum number of trades.
2. Sort by profit in your base currency, with fewer trades first on a tie.

You can also sort by profit % or fewest trades.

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

- The data is hourly and always at least an hour old. Many loops are gone by the time you look, even with the multi-hour check, so treat every loop as a lead and check its rates in-game first.
- Low and high come from actual trades, which can include one-off panic sells. The settings above filter most of these, but not all.
- Liquidity is estimated from last hour's volume and stock. Your order can still sit unfilled.

## Data storage

Everything is kept in a SQLite file in the app's data folder (`%APPDATA%\PoE2 Flip Finder`): fetched market data per league (7 days by default), your currency, settings including gold fees, and cached icons.

## Project layout

- `src/core`: flip finding, gold fees, ranking, schedule and parsing. Plain TypeScript with no Electron or Node dependencies, covered by the tests in `test/` (fixtures are trimmed real API responses).
- `src/main`: Electron main process: fetching, rate limiting, SQLite, scheduling, icon cache, notifications and updates.
- `src/preload`: the small API the window is allowed to call.
- `src/renderer`: the React UI.

## Notice

This product isn't affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile, its currency names and its icons belong to Grinding Gear Games.
