// Fetches a couple of product pages per shop (politely, as the scraper does) and writes data/price-check.json.
import { readFile, writeFile } from "node:fs/promises";
import { USER_AGENT, parseRobots, rulesFor, isAllowed, parseJsonLd } from "./lib/scrape-lib.mjs";
import { pickSamples, summariseCheck } from "./lib/pricecheck-lib.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listings = JSON.parse(await readFile(new URL("../src/listings.json", import.meta.url), "utf8"));
const samples = pickSamples(listings.byRelease, 2);
const robots = new Map();
let last = 0;

async function get(url, accept) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    return await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en-AU,en;q=0.8", Cookie: "cart_currency=AUD; localization=AU" }, signal: ctl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}
async function polite(url, accept) {
  const u = new URL(url);
  if (!robots.has(u.origin)) {
    try {
      const res = await get(`${u.origin}/robots.txt`, "text/plain");
      robots.set(u.origin, res.ok ? rulesFor(parseRobots(await res.text())) : null);
    } catch {
      robots.set(u.origin, null);
    }
  }
  const r = robots.get(u.origin);
  if (!r || !isAllowed(r.rules, u.pathname + u.search)) return null;
  const wait = 8000 - (Date.now() - last);
  if (wait > 0) await sleep(wait);
  last = Date.now();
  return get(url, "text/html");
}

const results = [];
for (const s of samples) {
  const out = { ...s, page: null };
  try {
    const res = await polite(s.url, "text/html");
    if (res && res.ok) {
      const p = parseJsonLd(await res.text());
      if (p && typeof p.price === "number") out.page = p.price;
    }
  } catch (e) {
    out.error = e.name;
  }
  results.push(out);
  console.log(JSON.stringify({ shop: s.retailer, label: s.label, feed: s.feed, page: out.page }));
}
const shops = summariseCheck(results);
await writeFile(new URL("../data/price-check.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), shops }, null, 1) + "\n");
const bad = Object.entries(shops).filter(([, s]) => s.state === "wrong").map(([n]) => n);
console.log(`Price check: ${Object.keys(shops).length} shops, ${bad.length ? "wrong: " + bad.join(", ") : "none wrong"}`);
