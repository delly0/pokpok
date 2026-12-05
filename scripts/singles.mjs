// Reads singles prices (US TCGplayer market prices via pokemontcg.io), converts to AUD and writes src/singles.json.
// Failures keep the previous file, so a flaky API never wipes the data.
import { readFile, writeFile } from "node:fs/promises";
import { USER_AGENT } from "./lib/scrape-lib.mjs";
import { matchSet, summariseCards } from "./lib/singles-lib.mjs";
import { releases } from "../src/allReleases.js";

const OUT = new URL("../src/singles.json", import.meta.url);
const today = new Date(Date.now() + 10 * 3600e3).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 3) {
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
      if (i < tries) await sleep(6000);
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
for (const r of releases) {
  if (r.region === "JP" || r.date > today) continue; // unreleased sets have no singles prices yet
  const setId = matchSet(r.name, sets.data);
  if (!setId) continue;
  const data = await getJson(`https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent("set.id:" + setId)}&pageSize=250&select=name,number,rarity,tcgplayer`);
  await sleep(3000);
  if (!data || !Array.isArray(data.data) || !data.data.length) continue;
  const s = summariseCards(data.data, fx);
  if (!s.priced) continue;
  byRelease[r.id] = { setId, ...s };
  done++;
  console.log(`singles ${r.id}: ${s.priced}/${s.cards} cards priced, top 10 worth A$${s.top10}`);
}

await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), fx, fxSource: fxData ? "frankfurter.app (ECB)" : "previous rate", byRelease }, null, 2) + "\n");
console.log(`singles: ${done} sets updated, USD to AUD ${fx}`);
