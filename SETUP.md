# Setting up pokpok on a new account

This guide is written for Claude (or any agent) taking over the hosting of pokpok for someone else. The
person who built it does not host the database. **The new owner's own Convex and Vercel accounts are used
for everything**: no data, keys or deployments are shared with the original author.

Read all of it once before running anything. The README explains what the app does and how it is built.

## Who does what

Only the account owner can do these. Ask them; do not try to do them yourself:

| Step | Why it needs the owner |
| --- | --- |
| `npx convex login` | Opens a browser sign-in for their Convex account. |
| Creating the Convex production deploy key (Convex dashboard → project → Settings → Deploy keys) | It is a credential. They paste it straight into Vercel, never into chat. |
| Adding environment variables in Vercel | Same: secrets go from them into Vercel's settings. |
| Turning on Vercel Authentication (Deployment Protection) | An account security setting. |
| Subscribing to the ntfy topic on their phone | Their device. |

You can do everything else: install, run the dev deployment, generate the shared secret, deploy functions,
start the first data runs, and verify.

Rules while doing it:

- Never print, echo or commit a secret. Generate `INGEST_SECRET` straight into `.env.local` and Convex (step 3 shows how) and tell the owner where it is rather than what it is.
- `.env.local` is git-ignored. Check `git status` shows no env file before any commit.
- Creating a Convex project and a Vercel project creates resources in the owner's accounts. Confirm the project name and team with them first.

## What you need

- Node 22 or newer (`node -v`).
- The repository cloned, on `main`.
- The owner available for the steps in the table above.
- A Convex account (free tier is enough to start) and a Vercel account with this repository connected.

## 1. Install and check the code

```bash
npm install
```

```bash
npm test
```

```bash
npm run typecheck
```

All three must pass before going further. If they do not, stop and report; do not "fix" by deleting tests.

## 2. Create the Convex project (development deployment)

Ask the owner to run the sign-in, then create the project:

```bash
npx convex login
```

```bash
npx convex dev --once --configure new
```

It asks for a team and a project name (suggest `pokpok`). It writes `CONVEX_DEPLOYMENT` and
`VITE_CONVEX_URL` to `.env.local` and pushes the schema and functions in `convex/`.

If it asks "Set up Convex AI files?", answer no (the repo already sets `aiFiles.enabled: false` in `convex.json`).

To try it without any account first, `CONVEX_AGENT_MODE=anonymous npx convex dev` runs a throwaway local
database. Nothing from it carries over.

## 3. Create the shared secret

The server (Hono, on Vercel) is the only thing allowed to write to Convex. It proves itself with a secret
both sides hold. Generate one without showing it:

```bash
S=$(openssl rand -hex 24) && printf 'INGEST_SECRET=%s\n' "$S" >> .env.local && npx convex env set INGEST_SECRET "$S" >/dev/null && echo "secret set"
```

Development and production use **different** secrets. Step 6 covers production.

## 4. Run it locally and load data

Two terminals:

```bash
npx convex dev
```

```bash
npm run dev
```

Then start the two runs (each returns at once with a run id; the work happens in a workflow):

```bash
curl localhost:5173/api/cron/catalog
```

```bash
curl localhost:5173/api/cron/shops
```

Watch them with:

```bash
npx workflow inspect runs
```

Both should reach status `C` (completed): the catalogue in about a minute, the shops in three to four.
Run the catalogue first: shop listings are matched against the set list it loads.

### What "working" looks like

- `http://localhost:5173/#/` lists at least one upcoming or just-released set.
- `#/sets` shows sets under "In Australian shops" with "from A$…" prices.
- Opening a set shows shop items with lowest and average prices, and the Cards tab shows a grid of card pictures with prices.
- `#/alerts` → Data health lists every shop in `shared/shops.ts` with a green dot. One or two red is tolerable (a shop can be down); most red means requests are being blocked from this network.
- `curl localhost:5173/api/me` returns `{"collection":[],"watches":[]}`. An error mentioning `INGEST_SECRET` means step 3 was not applied to this deployment.

## 5. Phone alerts (ntfy)

Pick a long random topic name; anyone who knows it can read the alerts and post to it.

```bash
printf 'NTFY_TOPIC=pokpok-%s\n' "$(openssl rand -hex 8)" >> .env.local
```

Restart `npm run dev`. The owner installs the ntfy app and subscribes to that topic (the Alerts page shows
it and has a **Send a test** button). Without a topic, alerts are still recorded in the Alerts feed; they
are just not sent anywhere.

## 6. Production

### Convex

```bash
npx convex deploy
```

This creates the production deployment and pushes the functions. Then give it its own secret (generate a
fresh one the same way as step 3, but with `--prod`, and hand the value to the owner for Vercel through a
file they read themselves, not through chat):

```bash
S=$(openssl rand -hex 24) && npx convex env set INGEST_SECRET "$S" --prod >/dev/null && printf '%s\n' "$S" > .ingest-secret.prod && echo "written to .ingest-secret.prod; add it to Vercel, then delete the file"
```

`.ingest-secret.prod` must not be committed. Delete it once the owner has copied it into Vercel.

### Vercel

The owner sets these in the Vercel project → Settings → Environment Variables (Production):

| Variable | Value |
| --- | --- |
| `VITE_CONVEX_URL` | The production Convex URL (`npx convex dashboard` shows it; it ends in `.convex.cloud`). Used by the browser and the server. |
| `INGEST_SECRET` | The production secret from above. |
| `CONVEX_DEPLOY_KEY` | A production deploy key from the Convex dashboard. Lets each Vercel build push the Convex functions. |
| `NTFY_TOPIC` | The topic from step 5. |
| `CRON_SECRET` | Any long random value. **Required unless Vercel Authentication is on**: without it anyone can start scrape runs. Vercel's cron sends it automatically. |
| `NTFY_URL`, `NTFY_TOKEN` | Only for a self-hosted or access-controlled ntfy server. |

Also in Vercel:

- Settings → Build & Deployment → Build Command: `npx convex deploy --cmd 'npm run build'`. This deploys the Convex functions and the site together, so they can never be out of step.
- Settings → Environment Variables: keep **Enable access to System Environment Variables** ticked. Vercel Workflows need it; without it every run fails.
- Settings → Deployment Protection: turn on **Vercel Authentication** if the site should be private. There is no sign-in inside the app; without protection anyone with the link can change the watchlist and collection. Check after enabling it that the scheduled runs still start (Vercel → the project → Cron Jobs → last run); if they are blocked, add a protection bypass for automation and set `CRON_SECRET`.

The schedules are in `vercel.json`: the catalogue daily at 5am Brisbane, then the shops at 6am. On the Hobby plan
Vercel only allows cron jobs that run once a day (and may fire any time within the hour). On Pro the shops
can run more often, e.g. `30 0,4,8,12,16,20 * * *` for every four hours.

Deploy (push to `main`), then start the first runs once against production (send the header if `CRON_SECRET` is set):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/catalog
```

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/shops
```

Watch them in Vercel → the project → Observability → Workflows. Then go through "What working looks like"
on the production URL, and press **Send a test** on the Alerts page.

## Things to know before changing anything

- **The database starts empty.** Price charts begin on the day of the first run and gain one point a day. The old `data/` folder is history from the previous version and is not imported.
- **A shop's first good run sets a baseline** and sends no alerts. Alerts come from differences between runs.
- **`convex/_generated/` is committed on purpose**; the Vercel build needs it. Do not add it to `.gitignore`.
- **Schema changes**: edit `convex/schema.ts`, let `npx convex dev` push it, and it will refuse if existing rows do not fit. Make new fields `v.optional(...)` or migrate the rows first.
- **Adding a shop**: `shared/shops.ts`. It must be a Shopify shop whose `/collections/<name>/products.json` answers a plain request. Shops behind a bot challenge (EB Games, Kmart, Big W, Zing, Pokémon Center) are left out deliberately; do not add stealth browsers or challenge solvers to get past them.
- **Costs**: Convex usage is mostly the two scheduled runs. Card price history is only kept for cards worth A$2 or more, and only recent, upcoming, watched and collected sets are refreshed daily, to stay small. Check the Convex dashboard's usage page after the first week.

## If something fails

| Symptom | Likely cause |
| --- | --- |
| Site shows "The database is not connected yet" | `VITE_CONVEX_URL` missing at build time. Set it and rebuild. |
| `/api/me` says `INGEST_SECRET is not set in Convex` or `Not allowed` | The secret is missing in Convex, or differs between Vercel and Convex for that environment. |
| `Could not find public function for 'ingest:…'` | Convex functions were not deployed to this deployment. Run `npx convex dev` (development) or `npx convex deploy` (production). |
| Workflow runs fail immediately on Vercel | System environment variables are not exposed (see above). |
| Every shop is red in Data health | The host's network is blocked by the shops, or outbound requests are restricted. Read one shop's error text in Data health. |
| Sets load but have no cards | The catalogue run has not finished, or TCGCSV was unreachable; the run's result lists what failed under `failed`. Start it again. |
| Alerts appear in the feed but not on the phone | `NTFY_TOPIC` unset, or the phone is subscribed to a different topic or server. |
