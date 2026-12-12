# pokpok

Pokémon TCG release calendar, shop prices and alerts for Australia.

React + Vite site: release calendar, timeline and list views, pack illustrations, links, watchlist, three themes.

```bash
npm install
npm run validate   # checks src/data.js
npm run dev
npm run build
```

## Data

Edit `src/data.js`. Each release can have `products`, `links`, `listings` and an optional `image` URL (use an image you have the right to use; otherwise a generated pack illustration is drawn). Status badges are computed in `src/lib.js`.

## Notes

- Watchlist and theme are saved in the browser (localStorage) for now.
- Retailer "search" links are web searches limited to a shop, not product links.
- Unofficial fan project, not affiliated with The Pokémon Company, Nintendo or any retailer.

## Push alerts (no sign-in)

Each device that turns alerts on gets reminders for releases starred on the Watchlist.

- `public/sw.js` shows notifications; `src/push.js` handles permission and subscribing.
- `api/subscribe.js`, `api/unsubscribe.js`, `api/test.js`, `api/vapid.js` store devices and send test alerts.
- `api/cron.js` runs daily at 21:00 UTC (7am Brisbane, see `vercel.json`) and sends 30, 7 and 1 day countdown reminders. Each reminder is claimed in the database first, so it can never send twice.

### One-time setup

1. In Vercel: your project, Storage tab, create an **Upstash Redis** database and connect it to this project (it adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` variables).
2. Redeploy. The signing keys are created automatically on first use and kept in that database.
3. Optional: add a `CRON_SECRET` environment variable (any long random string) so only Vercel can trigger the daily run.
4. Open the site, go to Settings, tap **Turn on alerts**, then **Send test**. On iPhone, add the site to the Home Screen first.

Without the database, the API answers "Alerts are not set up on the server yet" and nothing else changes.

## Price scraper

`scripts/scrape.mjs` reads the product pages listed in `data/targets.json` once a day (GitHub job in `.github/workflows/scrape.yml`, 6:30am Brisbane) and records price and stock status.

- Every check is appended to `data/observations.jsonl` (the price history).
- `src/listings.json` holds the latest result per product; the site merges it into each card's retailer table.
- Before reading a shop, it fetches that shop's robots.txt and skips anything disallowed, waits at least 8 seconds between requests, and identifies itself as ReleaseRadarBot.
- Status comes from structured product data: schema.org markup on the page, or for Shopify-style shops (`"adapter": "shopify"` in targets) the shop's own `/products/<handle>.js` data. If neither is available the status stays "unknown" instead of guessing from page text or meta tags.
- If every page fails in a run, the job fails and GitHub emails you.

Add a product: append to `data/targets.json` (`id`, `releaseId` from `src/data.js`, `retailer`, `url`), then `npm run validate`.

```bash
npm run test:scrape   # offline tests
npm run scrape        # needs network access to the shop
```

### Shop catalogues

`data/shops.json` lists Shopify shops. For each one the scraper reads `<shop>/collections/<name>/products.json` (first path that works), keeps sealed Pokémon products whose title matches a release's `keywords` in `src/data.js`, and shows the cheapest in-stock row per shop, release and product type. Same politeness rules as above. Each run records which path worked and how many products matched (`source: "catalog-run"` lines in `data/observations.jsonl`). Add a shop: run the "Probe shops" workflow (Actions tab) with the domain to see if it can be read, append it to `data/shops.json`, then `npm run validate`. Add `keywords` (lowercase) to a new release so products can find it.

### eBay Australia

`scripts/ebay.mjs` uses eBay's Browse API (brand new, Buy It Now, AUD) and writes `src/market.json` plus `data/market-history.jsonl`. It needs a free eBay developer keyset stored as GitHub secrets `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`; without them it skips. These are asking prices, not sold prices.

### Change alerts

The daily job compares each run with the last one and writes `src/events.generated.js`: a preorder opening, a restock, a price drop (5% and at least A$2), a new release, or a changed release date. `api/cron.js` (7am Brisbane) sends them to devices that turned that alert type on in Settings. Everything except new-release announcements only goes out for releases on the Watchlist. A newly added shop only sets a baseline, so it does not trigger alerts. Each alert is claimed in the database first, so none is sent twice; more than three at once arrive as a single summary. `npm run test:alerts` runs the alert logic against a fake database and push service.

### Price history

`scripts/history.mjs` runs after each scrape. It keeps one reading per product type per day (cheapest in-stock Australian shop price, and cheapest listed price when sold out everywhere) in `data/history.json`, which is kept forever, and writes `src/history.generated.js` for the charts on each release card. Only like-for-like products (Elite Trainer Box, Booster Bundle, Booster Box, Booster Pack, Ultra Premium Collection) are charted. eBay median asking prices join as a dashed line once eBay is set up. `data/observations.jsonl` is trimmed to the last 14 days after each run; the history file is what lasts.

## Language tags
Every release carries a language (English from the English set list, Japanese for Japanese sets). The calendar can be filtered by language and each card shows a tag. Chinese, Korean, Thai and Indonesian boxes found in Australian shops are ignored on purpose. Japanese boxes are kept only when a shop title names a Japanese set (matched through `jpKeywords`), and then count as that set's Australian listings.

## Deal score and buy / wait verdict
- **Deal** (Preorders tab): how far a shop's price sits below the middle price for the same product type across shops. Needs 3 shops.
- **Verdict** (release page, under Price history): Buy now, Wait, Likely to sell out or No strong signal. Sell-out and eBay signals work from day one; the price trend needs 14 days and the verdict is marked "Early read" until there are 56 days (about 8 weeks) of readings. It is worked out per product type (ETB, bundle, box), and price tables never rank different product types against each other. Signals: price direction over 4 weeks and how many shops have sold out. Logic and thresholds are in `src/insights.js` and tested.

## Alerts added
- Pause all and quiet hours (Settings). The alert job runs once a day at 7am Brisbane, so quiet hours only matter if they cover that time; alerts wait up to 3 days.
- Price targets per product (release page, "Price alert"). Checked against `src/lowest.generated.js`, written by the scraper.
- First Australian listing of a Japanese set (needs the scraper to have run once with language tracking before it starts alerting).

## Collection, calendar feed, install
- Collection tab: boxes you preordered or own, quantity, price paid, arrival banner, total spent. Stored on the device only.
- `/calendar.ics` is a live calendar feed (`?watch=id1,id2` for chosen releases). Subscribe from the Collection tab.
- Install prompt in Settings, and home-screen shortcuts for Calendar, Preorders and Collection.

## Roadmap
Status key: done, in progress, planned. Everything here is free to run.

| # | Idea | Status |
|---|------|--------|
| 1 | Faster checks and alerts: shops read every 4 hours, alerts sent minutes after a change | done (see "Faster checks") |
| 2 | Favourite Pokémon: marks, card list, alerts | done, needs card lists to fill in (see "Favourite Pokémon") |
| 3 | Backup and sync: file and sync code | done |
| 4 | More shops: 15 Shopify shops now (added Good Games, Kollecter, Pushas, Ozzie Collectables, Cardbot; Hobbykitz dropped, it only sells model kits). WooCommerce not needed yet: no AU card shop checked uses it | done |
| 5 | Collection value: what your sealed boxes are worth now (eBay median) against what you paid | planned |
| 6 | Budget planner: "A$500 over 3 months" picks from upcoming releases at the cheapest in-stock prices | planned |
| 7 | Typical preorder timing: "preorders usually open about N weeks before release", from our event history | planned (needs a few weeks of data) |
| 8 | Data health panel: which shops and sources worked on the last run, and an alert if the scraper breaks | done (see "Data health") |
| 9 | Offline mode: open with the last data when there is no signal | planned |

Also planned, once there is enough history:
- Buy / wait verdict is live but waits for 8 weeks of prices.
- Restock pattern hints from the observation log.
- Landed cost (price plus postage) in the Prices ranking.
- Shareable watchlist link.
- Chinese and Korean sets, only if a reliable English-language set list is found.

Decided against: scraping Facebook Marketplace or Gumtree directly (against their terms, paid services needed). The search links stay.

## Singles value ("What the cards are worth")
`scripts/singles.mjs` reads card prices from pokemontcg.io (US TCGplayer market prices), converts them to AUD with the ECB rate from frankfurter.app, and writes `src/singles.json`. The release page shows the priciest cards, how many are worth A$10 or more, and the total of the top 10, next to the cheapest Elite Trainer Box and Booster Box. It is a guide to how big the prizes are, not an expected-value calculation, because pull rates are not published per set.

## Faster checks
`.github/workflows/scrape.yml` now runs shop prices and stock every 4 hours (00:30, 04:30, 08:30, 12:30, 16:30 UTC). The 20:30 UTC run also does release dates, eBay and singles, which change slowly and are rate limited. The final step waits three minutes for Vercel to rebuild, then calls `/api/cron` so alerts go out straight away. The endpoint is open (no `CRON_SECRET` is set in Vercel); sent alerts are remembered, so extra calls never repeat an alert. If you add `CRON_SECRET` in Vercel, add the same value to the workflow call.

## Favourite Pokémon
Settings has an editable list (it starts with your 16). `scripts/singles.mjs` stores every card name of each released set and of sets due within 45 days (`src/singles.json` for the site, `src/cards.generated.js` for the alert job). Matching is by whole word, so "Snom" does not match "Snorlax". The calendar shows ♥ N on sets that contain favourites, the release page lists them with prices, the Collection tab lists favourite cards across sets, and an alert is sent once per set that is within 60 days of release or released in the last 14 days. Card lists come from pokemontcg.io, which is sometimes down; missing sets fill in on later runs.

## Backup and sync
Settings, "Backup and sync": save to a file, restore from a file, or create a sync code (stored in your Redis, 180 days, renewed on use). The code is the only key, so keep it private. What is saved: watchlist, collection, price targets, favourites, alert settings (not your device's push registration).

## Data health

Settings has a "Data health" panel: every shop with whether it read fine on the last run, how many sealed products it matched, and when it last worked, plus the age of the release date, eBay and card price data. `scripts/health.mjs` writes it (`src/health.generated.js`) at the end of every run. If prices have not updated for 30 hours, or half the shops fail, the panel turns red, and anyone who ticked "The prices stop updating" in alerts gets one push a day until it is fixed (off by default; logic in `src/health.js`, tested).

## Buying guide (release page, "Is it worth buying?")

Written for people new to the hobby. All of it is estimated from data the app already has (logic in `src/guide.js`, tested):
- **Set highlights**: best cards, how top-heavy the set is (share of value in the top 3 cards), how many cards are worth A$10 or A$1 or more.
- **Worth opening?** Expected card value of a pack = typical modern pull rates (community estimates, set in `HIT_RATE`) times the average price of cards in each rarity, with cards under A$1 counted as nothing. Multiplied by packs in the product (ETB 9, bundle 6, box 36) and compared with the cheapest in-stock price. Needs card prices for the set, which fill in over the daily runs.
- **Usual price**: the middle of the cheapest in-stock price of the same product in other English sets released in the last 5 months or coming up (at least 3), so a price is judged against what this product normally costs rather than against old marked-up sets.
- **Open, keep or sell**: combines the above with eBay asking prices for sealed product (20% or more over the shop price suggests keeping it sealed or reselling). Fees and postage are not included.
- **RRP**: the Pokémon Company publishes no Australian RRP, so the app reads what shops print: the crossed-out "was" price. Many shops cross out their own old price instead, so a shop only counts when it is marked `"rrp": true` in `data/shops.json` (Gameology, which prints "7% off RRP") or when its crossed-out boxes and bundles agree to within 6% on a per-pack figure (3 or more of them). If a box, bundle or pack has none, the per-pack RRP of a trusted one is used for sets released on or after it. Elite Trainer Boxes and other products with no listed RRP get no comparison unless you enter one in `data/rrp-overrides.json` (`{"flowing-fists|Elite Trainer Box": 100}`, which wins over everything).
- **Buy now?** (also shown as a green chip on calendar cards, the Prices tab and release pages) A green flag when a product is 10% or more under its RRP, or the cards inside are expected to be worth the price or more. A deal at one shop counts. Cheapness against other sets is only mentioned as extra. Prices are always read in AUD: the scraper sends an Australian currency cookie, because shops with several currencies answered the US-based runner in US dollars (this made Gameology look about 30% cheaper than it was).
- **Shop spread and best case**: lowest, average and highest price across shops, and the chance of pulling each of the set's three best cards from that product (from the same rough pull rates).

## Offline mode, accuracy check

- **Offline**: `public/sw.js` keeps the app's own files (prices and dates are bundled in them), so the app opens with no signal and shows a notice with the date the prices were read. The newest version is always used when online; shop, alert and sync calls (`/api/`) are never cached. Tested in `scripts/test-sw.mjs`.
- **Price accuracy check**: once a day `scripts/verify-prices.mjs` opens two product pages per shop (politely, same rules as the scraper), reads the price the page shows, and compares it with the price the app has. A shop where every checked page disagrees shows in red in Settings, Data health, and turns the panel red (and sends the optional "prices stop updating" alert). Written to `data/price-check.json`.
- **Postage**: a "Include postage" tick on the Prices tab and release pages shows price plus standard postage to Brisbane and re-sorts by it. Rates are in `src/shipping.js`, read from each shop's own shipping page on 12 Dec 2026 (Pokébox, Gameology, Collectible Madness, Dropstore, Aus Sealed, Good Games, Cardbot). Shops whose page does not state a rate are shown as "postage not known" and keep their shelf price. Update the file when a shop changes its rates.

