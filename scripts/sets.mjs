// Finds every English expansion and its release date automatically and writes src/sets.generated.js.
// Sources: Serebii's English set list (announces early) and the pokemontcg.io API (independent check).
// Australian dates come from shop product descriptions (data/observations.jsonl) and are added when present.
// If a source fails, the previous file is kept.
import { readFile, writeFile } from "node:fs/promises";
import { USER_AGENT, parseRobots, rulesFor, isAllowed } from "./lib/scrape-lib.mjs";
import { parseExpansionRows, parseApiSets, mergeSets, mergeJpSets } from "./lib/dates-lib.mjs";
import { diffReleases, mergeEvents, readEvents, eventsSource } from "./lib/events-lib.mjs";
import { buildDetails } from "./lib/details-lib.mjs";
import { shopDates, discoverProducts } from "./lib/catalog-lib.mjs";

const OUT = new URL("../src/sets.generated.js", import.meta.url);
const OBS = new URL("../data/observations.jsonl", import.meta.url);
const SEREBII = "https://www.serebii.net/card/english.shtml";
const SEREBII_JP = "https://www.serebii.net/card/japanese.shtml";
const API = "https://api.pokemontcg.io/v2/sets?orderBy=-releaseDate&pageSize=15&select=id,name,series,releaseDate";
const today = new Date(Date.now() + 10 * 3600e3).toISOString().slice(0, 10);

async function get(url, accept) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    return await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept }, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

const status = { at: new Date().toISOString(), errors: [] };
let a = [];
let b = [];
try {
  const u = new URL(SEREBII);
  const rr = await get(`${u.origin}/robots.txt`, "text/plain");
  const allowed = !rr.ok || isAllowed(rulesFor(parseRobots(await rr.text())).rules, u.pathname);
  if (!allowed) { status.errors.push("Serebii disallowed by robots.txt"); console.log("sets: Serebii disallowed by robots.txt"); }
  else {
    const res = await get(SEREBII, "text/html");
    if (!res.ok) throw new Error(`Serebii HTTP ${res.status}`);
    a = parseExpansionRows(await res.text());
  }
} catch (e) {
  status.errors.push("Serebii: " + e.message);
  console.log("sets: Serebii failed:", e.message);
}
let jp = [];
try {
  const res = await get(SEREBII_JP, "text/html"); // same host and robots rules as above
  if (!res.ok) throw new Error(`Serebii Japanese HTTP ${res.status}`);
  jp = parseExpansionRows(await res.text());
} catch (e) {
  status.errors.push("Serebii JP: " + e.message);
  console.log("sets: Serebii Japanese failed:", e.message);
}
status.jpRows = jp.length;
status.jpSample = jp.slice(0, 3);

// pokemontcg.io is known to answer 500 now and then, so try a few times.
for (let attempt = 1; attempt <= 3 && !b.length; attempt++) {
  try {
    const res = await get(API, "application/json");
    if (!res.ok) throw new Error(`pokemontcg.io HTTP ${res.status}`);
    b = parseApiSets(await res.json());
    status.errors = status.errors.filter((x) => !x.startsWith("pokemontcg.io"));
  } catch (e) {
    status.errors = status.errors.filter((x) => !x.startsWith("pokemontcg.io"));
    status.errors.push("pokemontcg.io: " + e.message);
    console.log(`sets: pokemontcg.io attempt ${attempt} failed:`, e.message);
    if (attempt < 3) await new Promise((r) => setTimeout(r, 6000));
  }
}
console.log(`sets: Serebii ${a.length} rows, pokemontcg.io ${b.length} rows`);
Object.assign(status, { serebiiRows: a.length, apiRows: b.length });
const saveStatus = (extra) => writeFile(new URL("../data/sets-status.json", import.meta.url), JSON.stringify({ ...status, ...extra }, null, 2) + "\n");

const merged = mergeSets(a, b, { today });
const jpSets = mergeJpSets(jp, merged.map((m) => m.name), { today });
// If a source was down, keep sets we already knew that only it could supply.
if (status.errors.length) {
  try {
    const old = (await import(OUT.href + "?t=" + Date.now())).generatedSets;
    for (const o of old) if (!merged.some((m) => m.id === o.id)) merged.push(o);
    merged.sort((x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
  } catch {
    /* no previous file */
  }
}
// Safety: never replace a good list with an empty or tiny one.
if (merged.length < 5) {
  console.log("sets: too few sets found, keeping the existing file");
  await saveStatus({ wrote: false, merged: merged.length });
  process.exit(a.length || b.length ? 0 : 1);
}

let shop = {};
let products = [];
let details = {};
try {
  const obs = (await readFile(OBS, "utf8")).split("\n").filter(Boolean).map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  }).filter(Boolean);
  shop = shopDates(obs);
  products = discoverProducts(obs, today);
  details = buildDetails(obs);
} catch {
  /* no observations yet */
}
const sets = merged;
// New releases and changed dates become alert events (comparing with the file written last time).
const EVENTS = new URL("../src/events.generated.js", import.meta.url);
let prev = [];
try {
  const old = await import(OUT.href + "?t=" + Date.now());
  prev = [...(old.generatedSets || []), ...(old.generatedProducts || []), ...(old.generatedJpSets || [])].filter((x) => x.id && x.date);
} catch {
  /* no previous file */
}
const nowList = [...sets, ...products, ...jpSets];
if (prev.length) {
  const changes = diffReleases(prev, nowList, today);
  await writeFile(EVENTS, eventsSource(mergeEvents(await readEvents(EVENTS), changes, today)));
  console.log(`sets: ${changes.length} announcements or date changes`);
}
const file =
  "// Written by scripts/sets.mjs. Do not edit by hand.\n" +
  `export const generatedAt = ${JSON.stringify(new Date().toISOString())};\n` +
  `export const generatedSets = ${JSON.stringify(sets, null, 2)};\n` +
  `export const shopDates = ${JSON.stringify(shop, null, 2)};\n` +
  `export const generatedProducts = ${JSON.stringify(products, null, 2)};\n` +
  `export const generatedJpSets = ${JSON.stringify(jpSets, null, 2)};\n` +
  `export const details = ${JSON.stringify(details)};\n`;
await writeFile(OUT, file);
await saveStatus({ wrote: true, merged: sets.length });
console.log(`sets: wrote ${sets.length} sets, shop dates for ${Object.keys(shop).length} releases, ${products.length} one-off products, ${jpSets.length} Japanese sets, ${sets.filter((s) => s.conflict).length} conflicts`);
