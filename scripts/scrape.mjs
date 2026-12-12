// Reads each product page in data/targets.json and records price and status.
// Run by the daily GitHub job (.github/workflows/scrape.yml), or locally with: npm run scrape
import { readFile, writeFile, appendFile, mkdir } from "node:fs/promises";
import {
  USER_AGENT,
  parseRobots,
  rulesFor,
  isAllowed,
  parseProduct,
  parseShopifyJs,
  shopifyUrl,
  pageTitle,
  buildListings,
  brisbaneDate,
} from "./lib/scrape-lib.mjs";
import { parseCatalog, extractProducts, extractCandidates, buildCatalogListings } from "./lib/catalog-lib.mjs";
import { releases } from "../src/allReleases.js";
import { usualTable, usualSource, rrpTable, rrpSource } from "../src/guide.js";
import { diffListings, mergeEvents, readEvents, eventsSource, lowestPrices, lowestSource } from "./lib/events-lib.mjs";

const TARGETS = new URL("../data/targets.json", import.meta.url);
const OBS = new URL("../data/observations.jsonl", import.meta.url);
const SHOPS = new URL("../data/shops.json", import.meta.url);
const OUT = new URL("../src/listings.json", import.meta.url);
const MIN_DELAY_MS = 8000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, accept) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    // The GitHub runner is in the US, so shops that sell in several currencies would otherwise answer in US dollars.
    return await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en-AU,en;q=0.8", Cookie: "cart_currency=AUD; localization=AU" },
      signal: ctl.signal,
      redirect: "follow",
    });
  } finally {
    clearTimeout(timer);
  }
}

// If a shop's robots.txt cannot be read properly, that shop is skipped for the day.
async function loadRobots(origin) {
  try {
    const res = await get(`${origin}/robots.txt`, "text/plain");
    if (res.status === 404 || res.status === 410) return { ok: true, rules: [], delay: null };
    if (!res.ok) return { ok: false, reason: `robots.txt returned ${res.status}` };
    return { ok: true, ...rulesFor(parseRobots(await res.text())) };
  } catch (e) {
    return { ok: false, reason: `robots.txt unreachable (${e.name})` };
  }
}

const targets = JSON.parse(await readFile(TARGETS, "utf8"));
const robotsCache = new Map();
const observations = [];
let lastFetchAt = 0;

// Fetches a URL only if the shop's robots.txt allows it, at least 8 seconds after the previous request.
// Returns { res } or { error }.
async function politeGet(url, accept) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    robotsCache.set(u.origin, await loadRobots(u.origin));
    lastFetchAt = Date.now();
  }
  const robots = robotsCache.get(u.origin);
  if (!robots.ok) return { error: robots.reason };
  if (!isAllowed(robots.rules, u.pathname + u.search)) return { error: "Disallowed by robots.txt" };
  const gap = Math.max(MIN_DELAY_MS, Math.min((robots.delay || 0) * 1000, 30000));
  const wait = gap - (Date.now() - lastFetchAt);
  if (wait > 0) await sleep(wait);
  lastFetchAt = Date.now();
  return { res: await get(url, accept) };
}

for (const t of targets) {
  const u = new URL(t.url);
  const shopify = t.adapter === "shopify";
  const target = shopify ? shopifyUrl(t.url) : u;
  const obs = { t: new Date().toISOString(), id: t.id, releaseId: t.releaseId, retailer: t.retailer, url: t.url, ok: false };
  try {
    if (!robotsCache.has(u.origin)) {
      robotsCache.set(u.origin, await loadRobots(u.origin));
      lastFetchAt = Date.now();
    }
    const robots = robotsCache.get(u.origin);
    if (!robots.ok) {
      obs.error = robots.reason;
    } else if (!isAllowed(robots.rules, target.pathname + target.search)) {
      obs.error = "Disallowed by robots.txt";
    } else {
      const gap = Math.max(MIN_DELAY_MS, Math.min((robots.delay || 0) * 1000, 30000));
      const wait = gap - (Date.now() - lastFetchAt);
      if (wait > 0) await sleep(wait);
      lastFetchAt = Date.now();
      const res = await get(target.href, shopify ? "application/json" : "text/html,application/xhtml+xml");
      obs.http = res.status;
      if (!res.ok) {
        obs.error = res.status === 403 || res.status === 429 ? `Blocked or rate limited (${res.status})` : `HTTP ${res.status}`;
      } else {
        const body = (await res.text()).slice(0, 2_000_000);
        if (shopify) {
          const parsed = parseShopifyJs(body, t.currency || null);
          if (parsed) Object.assign(obs, parsed, { ok: true });
          else obs.error = "Not readable as a Shopify product";
        } else {
          Object.assign(obs, parseProduct(body), { ok: true, title: pageTitle(body) });
        }
      }
    }
  } catch (e) {
    obs.error = `Request failed (${e.name})`;
  }
  observations.push(obs);
  console.log(JSON.stringify({ id: obs.id, ok: obs.ok, http: obs.http, status: obs.status, price: obs.price, method: obs.method, error: obs.error }));
}


// ---------- shop catalogues: one request covers many products ----------
let shops = [];
try {
  shops = JSON.parse(await readFile(SHOPS, "utf8"));
} catch {
  /* no shops file */
}
const run = new Date().toISOString();
let catalogOk = false;
for (const shop of shops) {
  const rec = { t: run, run, id: `shop:${shop.id}`, shopId: shop.id, source: "catalog-run", retailer: shop.retailer, ok: false };
  try {
    // Try each candidate collection until one reads as a catalogue with products in it.
    for (const path of shop.paths) {
      const products = [];
      let failed = null;
      for (let page = 1; page <= (shop.maxPages || 4); page++) {
        const url = `${shop.origin}${path}/products.json?limit=250&page=${page}`;
        const r = await politeGet(url, "application/json");
        if (r.error) {
          failed = r.error;
          break;
        }
        rec.http = r.res.status;
        if (!r.res.ok) {
          failed = `HTTP ${r.res.status}`;
          break;
        }
        const list = parseCatalog((await r.res.text()).slice(0, 8_000_000));
        if (!list) {
          failed = "Not readable as a Shopify catalogue";
          break;
        }
        products.push(...list);
        if (list.length < 250) break;
      }
      if (failed && !products.length) {
        rec.error = failed;
        if (/robots/i.test(failed) && !/Disallowed/.test(failed)) break; // robots.txt unreadable: skip the shop
        continue;
      }
      if (!products.length) continue;
      const rows = extractProducts(products, { shop, releases });
      rec.ok = true;
      rec.path = path;
      rec.products = products.length;
      rec.matched = rows.length;
      delete rec.error;
      const today = brisbaneDate(run);
      for (const c of extractCandidates(products, { shop, releases: releases.filter((r) => !r.product), today, path })) observations.push({ t: run, run, shopId: shop.id, source: "catalog-candidate", ok: true, ...c });
      for (const row of rows) observations.push({ t: run, run, shopId: shop.id, source: "catalog", ok: true, method: "shopify-catalog", ...row });
      break;
    }
  } catch (e) {
    rec.error = `Request failed (${e.name})`;
  }
  if (rec.ok) catalogOk = true;
  observations.push(rec);
  console.log(JSON.stringify({ shop: shop.id, ok: rec.ok, path: rec.path, products: rec.products, matched: rec.matched, error: rec.error }));
}

await mkdir(new URL("../data/", import.meta.url), { recursive: true });
if (observations.length) await appendFile(OBS, observations.map((o) => JSON.stringify(o)).join("\n") + "\n");

let all = [];
try {
  all = (await readFile(OBS, "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
} catch {
  /* no history yet */
}
const byRelease = buildListings(all, targets);
const pinned = new Set(targets.map((t) => t.url));
for (const o of buildCatalogListings(all)) {
  if (pinned.has(o.url)) continue; // a hand-picked target for the same page wins
  (byRelease[o.releaseId] ||= []).push({
    retailer: o.retailer,
    label: o.label,
    price: o.price,
    status: o.status,
    checked: brisbaneDate(o.t),
    url: o.url,
    ...(o.was ? { was: o.was } : {}),
    ...(o.language ? { language: o.language } : {}),
  });
}
// What changed since the last run becomes alert events (a shop's very first run is only a baseline).
let prevListings = {};
try {
  prevListings = JSON.parse(await readFile(OUT, "utf8")).byRelease || {};
} catch {
  /* first run */
}
const EVENTS = new URL("../src/events.generated.js", import.meta.url);
const day = brisbaneDate(new Date().toISOString());
let prevTracked = false; // firstAU alerts only start once a run has already recorded languages (otherwise the first run would flag everything)
try {
  prevTracked = JSON.parse(await readFile(OUT, "utf8")).languageTracking === true;
} catch {
  /* first run */
}
const changes = Object.keys(prevListings).length ? diffListings(prevListings, byRelease, day, { languageTracking: prevTracked }) : [];
await writeFile(EVENTS, eventsSource(mergeEvents(await readEvents(EVENTS), changes, day)));
console.log(`${changes.length} changes since last run`);
await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), languageTracking: true, byRelease }, null, 2) + "\n");
// The cheapest in-stock price per release and product type, as a small module the alert job can import (used for your price targets).
await writeFile(new URL("../src/lowest.generated.js", import.meta.url), lowestSource(lowestPrices(byRelease)));
await writeFile(new URL("../src/rrp.generated.js", import.meta.url), rrpSource(rrpTable(releases.map((r) => ({ ...r, listings: byRelease[r.id] || [] })), { forced: shops.filter((x) => x.rrp).map((x) => x.retailer), overrides: JSON.parse(await readFile(new URL("../data/rrp-overrides.json", import.meta.url), "utf8").catch(() => "{}")) })));
await writeFile(new URL("../src/usual.generated.js", import.meta.url), usualSource(usualTable(releases.map((r) => ({ ...r, listings: byRelease[r.id] || [] })), brisbaneDate(run))));

const okCount = observations.filter((o) => o.ok).length;
console.log(`${okCount} of ${observations.length} pages read`);
// A failed run makes GitHub email you, which is how you hear that a shop changed its page.
if (observations.length && okCount === 0 && !catalogOk) process.exit(1);
