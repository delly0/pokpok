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

`data/shops.json` lists Shopify shops. For each one the scraper reads `<shop>/collections/<name>/products.json` (first path that works), keeps sealed Pokémon products whose title matches a release's `keywords` in `src/data.js`, and shows the cheapest in-stock row per shop, release and product type. Same politeness rules as above. Each run records which path worked and how many products matched (`source: "catalog-run"` lines in `data/observations.jsonl`). Add a shop: append to `data/shops.json`, then `npm run validate`. Add `keywords` (lowercase) to a new release so products can find it.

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
- **Verdict** (release page, under Price history): Buy now, Wait, Likely to sell out or No strong signal. It stays on "Collecting data" until there are 56 days (about 8 weeks) of readings. Signals: price direction over 4 weeks and how many shops have sold out. Logic and thresholds are in `src/insights.js` and tested.

## Alerts added
- Pause all and quiet hours (Settings). The alert job runs once a day at 7am Brisbane, so quiet hours only matter if they cover that time; alerts wait up to 3 days.
- Price targets per product (release page, "Price alert"). Checked against `src/lowest.generated.js`, written by the scraper.
- First Australian listing of a Japanese set (needs the scraper to have run once with language tracking before it starts alerting).

## Collection, calendar feed, install
- Collection tab: boxes you preordered or own, quantity, price paid, arrival banner, total spent. Stored on the device only.
- `/calendar.ics` is a live calendar feed (`?watch=id1,id2` for chosen releases). Subscribe from the Collection tab.
- Install prompt in Settings, and home-screen shortcuts for Calendar, Preorders and Collection.

## Roadmap
Waiting on eBay approval:
1. Sealed-product value check: a first version is live as "What the cards are worth" (see below). A real expected-value figure needs pull rates per set.
2. eBay sold prices (the Browse API only gives asking prices), for a better deal score and verdict.
3. Reseller markup: eBay asking price against shop price per release.

Later:
- Landed cost (shop price plus postage) in the Preorders ranking, once shipping rules are read per shop.
- Restock pattern hints from the observation log once there are a few weeks of history.
- Shareable watchlist link.
- Chinese and Korean sets, only if a reliable English-language set list for them is found.

### eBay account deletion notice
eBay asks for a notification endpoint before it enables production keys. `api/ebay-deletion.js` answers it (pokpok stores no eBay user data). In the eBay portal use endpoint `https://pokpok-murex.vercel.app/api/ebay-deletion` and verification token `pokpok-ebay-verification-token-2026-x7k2q9m4v8` (or set `EBAY_VERIFICATION_TOKEN` in Vercel and use that).

## Singles value ("What the cards are worth")
`scripts/singles.mjs` reads card prices from pokemontcg.io (US TCGplayer market prices), converts them to AUD with the ECB rate from frankfurter.app, and writes `src/singles.json`. The release page shows the priciest cards, how many are worth A$10 or more, and the total of the top 10, next to the cheapest Elite Trainer Box and Booster Box. It is a guide to how big the prizes are, not an expected-value calculation, because pull rates are not published per set.
