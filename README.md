# Pokémon TCG Release Radar (MVP)

A small React + Vite site that lists Pokémon TCG releases with status badges, countdowns, a retailer price table and a calendar (.ics) export. Data is hand-seeded in `src/data.js`.

## Run it

```bash
npm install
npm run validate   # checks src/data.js for mistakes
npm run dev        # http://localhost:5173
npm run build      # output in dist/
```

## Update the data

1. Edit `src/data.js` (one object per release; `listings` holds retailer rows).
2. Set `confirmed: false` for anything not officially announced.
3. Run `npm run validate` before committing.

Release status (Announced, Preorder open, Selling, Selling but out of stock, Released) is worked out from the date and listings in `src/lib.js`.

## Next steps

1. Create the GitHub repo, push, and deploy on Vercel (import the repo; defaults work for Vite).
2. Confirm every seeded date and the AU release dates; add real retailer rows.
3. Add the first retailer scraper (one adapter, one retailer) that writes observations to a JSON file, then to a database.
4. Add reminders: email first, then web push (PWA).
5. Store price history for at least 8 weeks, then backtest a preorder score on past sets.

Full plan: see the site plan doc.
