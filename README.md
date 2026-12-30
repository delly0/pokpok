# pokpok

Pokémon TCG release dates, Australian shop prices and your collection. All prices are in AUD.

Unofficial fan project, not affiliated with The Pokémon Company, Nintendo or any retailer.

## What it does

- **Upcoming**: release dates of English and Japanese sets, with a countdown and a bell to be reminded.
- **Sets**: sets Australian shops are selling. Inside a set:
  - **Shop**: every item you can buy (booster box, Elite Trainer Box, tins, collections), the lowest and average price across shops, a price chart, and each shop's listing. Set an alert on the whole set or on one item, with an optional price target.
  - **Cards**: every card in the set with its picture and market price. Tap to see its price history.
  - **Ripped value** (item panel, plain booster products only): what the cards in the packs are typically worth, the range 8 in 10 openings fall in, and the chance of beating the cheapest delivered shop price. Shown only for sets with sourced pull rates (`PULL_RATES` in `shared/rip.ts`, each with its source and sample size); currently Pitch Black. Promo cards and selling costs are not included.
  - **Per pack**: the price of one pack in each product, cheapest first, and what the extras in a box (sleeves, promo, dice) cost you on top. Pack counts come from each listing's title (`shared/value.ts`).
- **Collection**: open a set and tap the cards you own (Quick add makes it one tap each). Shows progress per set and what the collection is worth. Sealed items can be added from their item panel.
- **Search**: find a card by name; results show the picture, card name, set name, number and price.
- **Alerts**: restocks, preorders opening, price drops, price targets, new sets, date changes and release countdowns, sent to your phone through [ntfy](https://ntfy.sh).

## How it is built

```
Vercel                                             Convex
┌──────────────────────────────────────────┐       ┌───────────────────────┐
│ React app (Vite)  ── live queries ───────┼──────►│ sets, cards, items,   │
│                                          │       │ offers, price history │
│ /api  Hono + Zod  ── writes with secret ─┼──────►│ watches, collection,  │
│   /cron/shops, /cron/catalog             │       │ events                │
│        │ start()                         │       └───────────────────────┘
│ Vercel Workflows (workflows/)            │
│   scrapeShops, syncCatalog ── ntfy ──────┼──► your phone
└──────────────────────────────────────────┘
```

| Folder | What is in it |
| --- | --- |
| `src/` | The site. `views/` has one file per screen, `ui.tsx` the shared pieces, `store.ts` your watchlist and collection. |
| `server/app.ts` | The whole API: one Hono app at `/api`, inputs checked with Zod. |
| `server/lib/` | The work each run does (`sync.ts`), polite fetching and robots.txt (`http.ts`), ntfy (`ntfy.ts`). |
| `workflows/` | Two Vercel Workflows. Each shop and each set is its own step, retried on its own. |
| `convex/` | Database schema and functions. `catalog.ts` is public and read-only, `ingest.ts` and `user.ts` need the server's secret. |
| `shared/` | Pure logic used on both sides: matching shop titles to sets, parsing TCGCSV and Serebii. Tested in `tests/`. |

### Schedules (`vercel.json`)

- `/api/cron/shops` daily at 6am Brisbane, after the catalogue: reads each shop, saves listings, rebuilds lowest and average prices, adds today's point to each price chart, sends alerts.
- `/api/cron/catalog` daily at 5am Brisbane: exchange rate, set lists and release dates, then cards and card prices for upcoming, recent, watched and collected sets.

The cron only starts a workflow and returns; the workflow does the work in steps with pauses between shops.

## Where the data comes from

| Data | Source | Notes |
| --- | --- | --- |
| Sets, release dates, cards, card pictures, card prices (English and Japanese) | [TCGCSV](https://tcgcsv.com), a free daily mirror of TCGplayer's catalogue | US dollar market prices, converted to AUD. |
| Announced sets not yet catalogued | Serebii's English and Japanese set lists | Used only for sets TCGCSV does not list yet; replaced when it does. |
| US dollar to AUD | [Frankfurter](https://frankfurter.dev) (European Central Bank daily rate) | Shown in Alerts → Data health. |
| Australian shop prices and stock | Each shop's own Shopify catalogue JSON (`/collections/<name>/products.json`) | Already in AUD. The list of shops is `shared/shops.ts`. |

Card prices are what a card sells for on the US market in AUD, not an Australian shop price; there is no free Australian source for single card prices. Sealed items use real Australian shop prices.

### No Browserless

Every shop in `shared/shops.ts` publishes its catalogue as JSON, so a plain request is enough and a whole shop is two or three requests. The scraper identifies itself as `pokpokBot`, obeys each shop's robots.txt, and pauses between requests.

EB Games, Zing, Kmart, Big W and Pokémon Center put a bot challenge in front of every page. They are left out on purpose: getting past a challenge means disguising the scraper, which this project does not do.

Add a shop: append it to `shared/shops.ts` (it must be a Shopify shop whose collection answers at `/collections/<name>/products.json`). Its first run only sets a baseline, so it does not trigger alerts.

## No sign-in

There are no accounts. The watchlist and collection are one shared profile in Convex, reachable only through `/api`, which holds a secret Convex checks. To keep the site to yourself, turn on **Deployment Protection → Vercel Authentication** for the project in Vercel (protecting the production domain needs a plan that allows it). Without it, anyone with the link can see and change the watchlist and collection.

## Run it locally

```bash
npm install
npx convex dev        # terminal 1: creates/links a Convex project, writes VITE_CONVEX_URL to .env.local
npm run dev           # terminal 2: http://localhost:5173
```

Add to `.env.local` (see `.env.example`), and give Convex the same secret:

```bash
npx convex env set INGEST_SECRET <the same long random value as in .env.local>
```

Fill the database the first time:

```bash
curl localhost:5173/api/cron/catalog
curl localhost:5173/api/cron/shops
```

`npx workflow inspect runs` shows the runs. `npm test` runs the unit tests, `npm run typecheck` the type check.

## Deploy, or hand over to another account

Follow [SETUP.md](SETUP.md). It covers creating the Convex project, the shared secret, the Vercel settings, ntfy, and how to check each step worked. It is written so Claude can do the setup on someone else's Convex and Vercel accounts.

## Not carried over from the old version

The old price history in `data/` is not imported; charts start from the first run. The eBay prices, buying guide, favourite Pokémon, calendar feed and offline mode were removed with the old code and can be rebuilt on the new data if wanted.
