# Pokémon TCG Release Radar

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
