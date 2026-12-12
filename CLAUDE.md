# pokpok

Pokémon TCG release dates, Australian shop prices (AUD) and a card collection. React + Vite site, Hono + Zod
API, Vercel Workflows for the scheduled runs, Convex for all data, ntfy for alerts.

- **Setting this up on a new Convex or Vercel account: follow `SETUP.md` step by step.** It says which steps only the account owner may do.
- How it is built and where data comes from: `README.md`.
- Before finishing a change: `npm test`, `npm run typecheck`, `npm run build`.
- Never commit `.env.local` or any secret, and never print one.
- `convex/_generated/` is committed on purpose.
- Do not add scraping that gets past bot challenges; shops must answer a plain request and their robots.txt is obeyed.
