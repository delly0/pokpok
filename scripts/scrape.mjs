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
} from "./lib/scrape-lib.mjs";

const TARGETS = new URL("../data/targets.json", import.meta.url);
const OBS = new URL("../data/observations.jsonl", import.meta.url);
const OUT = new URL("../src/listings.json", import.meta.url);
const MIN_DELAY_MS = 8000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, accept) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    return await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en-AU,en;q=0.8" },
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
await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), byRelease: buildListings(all, targets) }, null, 2) + "\n");

const okCount = observations.filter((o) => o.ok).length;
console.log(`${okCount} of ${observations.length} pages read`);
// A failed run makes GitHub email you, which is how you hear that a shop changed its page.
if (observations.length && okCount === 0) process.exit(1);
