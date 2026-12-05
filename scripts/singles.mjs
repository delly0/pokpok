// Reads singles prices (US TCGplayer market prices via pokemontcg.io), converts to AUD and writes src/singles.json.
// Failures keep the previous file, so a flaky API never wipes the data.
import { readFile, writeFile } from "node:fs/promises";
import { USER_AGENT } from "./lib/scrape-lib.mjs";
import { matchSet, summariseCards } from "./lib/singles-lib.mjs";
import { releases } from "../src/allReleases.js";

const OUT = new URL("../src/singles.json", import.meta.url);
const today = new Date(Date.now() + 10 * 3600e3).toISOString().slice(0, 10);
const soon = new Date(Date.now() + (10 * 24 + 45 * 24) * 3600e3).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 5) {
  for (let i = 1; i <= tries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 40000);
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: ctl.signal });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      console.log(`singles: ${url.slice(0, 70)} attempt ${i} failed: ${e.message}`);
      if (i < tries) await sleep(5000 * i);
    }
  }
  return null;
}

let prev = { byRelease: {} };
try {
  prev = JSON.parse(await readFile(OUT, "utf8"));
} catch {
  /* first run */
}

// Exchange rate: ECB reference rate via frankfurter.app. If it is unreachable, keep the last rate used.
const fxData = await getJson("https://api.frankfurter.app/latest?from=USD&to=AUD", 2);
const fx = (fxData && fxData.rates && fxData.rates.AUD) || prev.fx || null;
if (!fx) {
  console.log("singles: no exchange rate available, skipping");
  process.exit(0);
}

const sets = await getJson("https://api.pokemontcg.io/v2/sets?pageSize=250&select=id,name");
if (!sets || !Array.isArray(sets.data)) {
  console.log("singles: set list unavailable, keeping previous data");
  process.exit(0);
}

const byRelease = { ...(prev.byRelease || {}) };
let done = 0;
const started = Date.now();
// Sets with no data yet go first, then the stalest, so a flaky API still fills everything in over a few runs.
const queue = releases
  .filter((r) => r.region !== "JP" && r.date <= soon) // sets about to come out are included for their card lists (no prices yet)
  .sort((a, b) => (byRelease[a.id] ? 1 : 0) - (byRelease[b.id] ? 1 : 0) || a.date.localeCompare(b.date));
for (const r of queue) {
  if (Date.now() - started > 8 * 60 * 1000) {
    console.log("singles: time budget reached, remaining sets next run");
    break;
  }
  const setId = matchSet(r.name, sets.data);
  if (!setId) continue;
  // Smaller pages are far more likely to get through while the API is struggling.
  const cards = [];
  let ok = true;
  for (let page = 1; page <= 6; page++) {
    const data = await getJson(`https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent("set.id:" + setId)}&page=${page}&pageSize=60&select=name,number,rarity,tcgplayer`);
    await sleep(2000);
    if (!data || !Array.isArray(data.data)) { ok = false; break; }
    cards.push(...data.data);
    if (data.data.length < 60 || (data.totalCount && cards.length >= data.totalCount)) break;
  }
  if (!ok || !cards.length) continue;
  const s = summariseCards(cards, fx);
  if (!s.cards) continue;
  byRelease[r.id] = { setId, ...s, at: new Date().toISOString().slice(0, 10) };
  done++;
  console.log(`singles ${r.id}: ${s.priced}/${s.cards} cards priced, top 10 worth A$${s.top10}`);
}

await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), fx, fxSource: fxData ? "frankfurter.app (ECB)" : "previous rate", byRelease }, null, 2) + "\n");
// Card names per set as a small module, so the alert job can match favourite Pokémon without reading JSON.
const names = Object.fromEntries(Object.entries(byRelease).filter(([, v]) => v.list).map(([id, v]) => [id, [...new Set(v.list.map((c) => c[0]))]]));
await writeFile(new URL("../src/cards.generated.js", import.meta.url), `// Written by scripts/singles.mjs. Do not edit by hand.\nexport const cardNames = ${JSON.stringify(names)};\n`);
console.log(`singles: ${done} sets updated, USD to AUD ${fx}`);
