// The actual work of each scheduled run, as plain functions. The workflows wrap them in steps,
// and the API calls syncSetCards directly when you open a set whose cards are not loaded yet.
import { extractOffers, parseCatalog, type MatchSet, type Offer } from "../../shared/catalog";
import { shopById } from "../../shared/shops";
import { CATEGORY, parseGroups, parseProducts, type Lang } from "../../shared/tcgcsv";
import { parseExpansionRows } from "../../shared/serebii";
import { norm, round2, slug } from "../../shared/text";
import { api, convex, secret } from "./convex";
import { allowed, getJson, getText, parseRobots, wait } from "./http";
import { ntfyConfig, publish } from "./ntfy";

const TCGCSV = "https://tcgcsv.com/tcgplayer";

// US dollars to Australian dollars, European Central Bank daily rate.
export async function refreshFx(): Promise<number> {
  const data = await getJson("https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD");
  const usdAud = Number(data?.rates?.AUD);
  if (!(usdAud > 0.5 && usdAud < 5)) throw new Error("Exchange rate looks wrong");
  await convex().mutation(api.ingest.setFx, { secret: secret(), usdAud, date: String(data.date) });
  return usdAud;
}

export async function syncSets(lang: Lang): Promise<number> {
  const rows = parseGroups(await getJson(`${TCGCSV}/${CATEGORY[lang]}/groups`), lang);
  for (let i = 0; i < rows.length; i += 200) {
    await convex().mutation(api.ingest.upsertSets, { secret: secret(), rows: rows.slice(i, i + 200) });
  }
  return rows.length;
}

const SEREBII = { en: "https://www.serebii.net/card/english.shtml", ja: "https://www.serebii.net/card/japanese.shtml" };

// Sets announced on Serebii with a date ahead (or in the last month) that TCGCSV does not list yet.
export async function syncAnnounced(lang: Lang): Promise<number> {
  const robots = await getText("https://www.serebii.net/robots.txt").catch(() => ({ status: 0, text: "" }));
  const path = new URL(SEREBII[lang]).pathname;
  if (robots.status === 200 && !allowed(path, parseRobots(robots.text))) return 0;
  const { status, text } = await getText(SEREBII[lang], { Accept: "text/html" });
  if (status !== 200) throw new Error(`Serebii answered ${status}`);
  const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const seen = new Set<string>();
  const rows = parseExpansionRows(text)
    .filter((r) => r.date >= from)
    .map((r) => ({ name: r.name.replace(/\s+/g, " ").trim(), date: r.date, key: norm(r.name) }))
    .filter((r) => r.key.length >= 4 && !seen.has(r.key) && seen.add(r.key));
  const res = await convex().mutation(api.ingest.upsertAnnounced, { secret: secret(), lang, rows });
  return res.added;
}

export async function syncSetCards(setKey: string, usdAud: number): Promise<{ cards: number; sealed: number }> {
  const m = /^(en|ja):(\d+)$/.exec(setKey);
  if (!m) return { cards: 0, sealed: 0 }; // announced-only set: no card list yet
  const base = `${TCGCSV}/${CATEGORY[m[1] as Lang]}/${m[2]}`;
  const { cards, sealed } = parseProducts(await getJson(`${base}/products`), await getJson(`${base}/prices`));
  const toAud = (usd: number | null) => (usd === null ? undefined : round2(usd * usdAud));
  const cardRows = cards.map(({ usd, ...c }) => ({ ...c, ...(usd === null ? {} : { aud: toAud(usd) }) }));
  const sealedRows = sealed.map((s) => ({ kindSlug: slug(s.kind), standard: s.standard, image: s.image, aud: toAud(s.usd) }));
  const chunk = 120;
  for (let i = 0; i < Math.max(cardRows.length, 1); i += chunk) {
    const last = i + chunk >= cardRows.length;
    await convex().mutation(api.ingest.saveCards, {
      secret: secret(),
      setKey,
      cards: cardRows.slice(i, i + chunk),
      sealed: last ? sealedRows : [],
      total: cardRows.length,
      last,
    });
  }
  return { cards: cardRows.length, sealed: sealedRows.length };
}

export async function currentFx(): Promise<number> {
  const h = await convex().query(api.catalog.health, {});
  return h.fx?.usdAud ?? (await refreshFx());
}

// The last saved rate, for a day the rate source is down.
export async function storedFx(): Promise<number> {
  const h = await convex().query(api.catalog.health, {});
  if (!h.fx?.usdAud) throw new Error("No exchange rate saved yet");
  return h.fx.usdAud;
}

// Reads one shop's catalogue and saves what it sells for the sets we track. Never throws: a shop that
// fails is recorded as failed so the health panel shows it.
export async function scrapeShop(shopId: string): Promise<{ ok: boolean; matched: number; error?: string }> {
  const shop = shopById(shopId);
  if (!shop) return { ok: false, matched: 0, error: "Unknown shop" };
  const sets = (await convex().query(api.ingest.matchSets, { secret: secret() })) as MatchSet[];
  const offers = new Map<string, Offer>();
  let products = 0;
  let error: string | undefined;
  try {
    const robots = await getText(`${shop.origin}/robots.txt`).catch(() => ({ status: 0, text: "" }));
    const disallow = robots.status === 200 ? parseRobots(robots.text) : [];
    // Shops with several currencies price by visitor country; ask for Australia so prices are always AUD.
    const headers = { Cookie: "localization=AU; cart_currency=AUD" };
    let worked = false;
    for (const path of shop.paths) {
      const file = `${path}/products.json`;
      if (!allowed(file, disallow)) continue;
      for (let page = 1; page <= (shop.maxPages ?? 4); page++) {
        if (page > 1) await wait(2500);
        const { status, text } = await getText(`${shop.origin}${file}?limit=250&page=${page}`, headers);
        const list = status === 200 ? parseCatalog(text) : null;
        if (!list || (page === 1 && !list.length)) {
          if (page === 1) {
            error = list ? `${file} is empty` : `${file} answered ${status}`;
            break; // an empty or missing collection: try the shop's next path
          }
          // Part of the catalogue is missing. Saving the rest would mark every unseen product as gone.
          throw new Error(`${file} page ${page} answered ${status}`);
        }
        worked = true;
        products += list.length;
        for (const o of extractOffers(list, shop, sets)) offers.set(o.id, o);
        if (list.length < 250) break;
      }
      if (worked) break;
      await wait(1500);
    }
    if (worked) error = undefined;
    else error ??= "No catalogue path allowed by robots.txt";
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const ok = !error;
  await convex().mutation(api.ingest.saveShopRun, {
    secret: secret(),
    shopId: shop.id,
    retailer: shop.retailer,
    ok,
    products,
    offers: ok ? [...offers.values()] : [],
    ...(error ? { error: error.slice(0, 200) } : {}),
  });
  return { ok, matched: offers.size, ...(error ? { error } : {}) };
}

export async function finishShopRun() {
  return convex().mutation(api.ingest.finishShopRun, { secret: secret() });
}

// Sends what is waiting to ntfy. More than four at once arrive as one summary.
export async function sendAlerts(): Promise<number> {
  await convex().mutation(api.ingest.countdowns, { secret: secret() });
  const { wanted, other } = await convex().query(api.ingest.pendingAlerts, { secret: secret() });
  const mark = (ids: string[], notified: string[]) => convex().mutation(api.ingest.markAlerts, { secret: secret(), ids, notified });
  // Without a topic there is nowhere to send: the events stay in the feed, not flagged as sent to the phone.
  if (!ntfyConfig().topic) {
    await mark([...other, ...wanted.map((a) => a.id)], []);
    return 0;
  }
  const delivered: string[] = [];
  if (wanted.length > 4) {
    const r = await publish({ title: `${wanted.length} updates on your watchlist`, message: wanted.slice(0, 8).map((a) => `• ${a.title}`).join("\n"), tags: ["bell"] });
    if (r.ok) delivered.push(...wanted.map((a) => a.id));
  } else {
    for (const a of wanted) {
      const r = await publish({ title: a.title, message: a.body, click: a.url, tags: [TAGS[a.type] ?? "bell"] });
      if (r.ok) delivered.push(a.id);
    }
  }
  // Anything ntfy did not accept stays pending and is tried again on the next run.
  await mark([...other, ...delivered], delivered);
  return delivered.length;
}

const TAGS: Record<string, string> = { stock: "package", preorder: "shopping_cart", priceDrop: "chart_with_downwards_trend", target: "dart", countdown: "calendar", announced: "sparkles", dateChange: "calendar" };
