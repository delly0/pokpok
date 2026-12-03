// Builds the price history: adds today's readings to data/history.json (kept forever),
// writes src/history.generated.js for the site, and trims data/observations.jsonl to the last 14 days.
import { readFile, writeFile } from "node:fs/promises";
import { shopPoints, ebayPoints, mergeHistory, toSiteHistory, pruneObservations, brisbaneDay } from "./lib/history-lib.mjs";

const OBS = new URL("../data/observations.jsonl", import.meta.url);
const MARKET = new URL("../data/market-history.jsonl", import.meta.url);
const STORE = new URL("../data/history.json", import.meta.url);
const SITE = new URL("../src/history.generated.js", import.meta.url);

const readLines = async (url) => {
  try {
    return (await readFile(url, "utf8")).split("\n").filter(Boolean).map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    }).filter(Boolean);
  } catch {
    return [];
  }
};

let store = {};
try {
  store = JSON.parse(await readFile(STORE, "utf8"));
} catch {
  /* first run */
}
const obs = await readLines(OBS);
const merged = mergeHistory(store, shopPoints(obs), ebayPoints(await readLines(MARKET)));
await writeFile(STORE, JSON.stringify(merged) + "\n");
await writeFile(SITE, `// Written by scripts/history.mjs. Do not edit by hand.\nexport const history = ${JSON.stringify(toSiteHistory(merged))};\n`);

const today = brisbaneDay(new Date().toISOString());
const kept = pruneObservations(obs, today);
if (kept.length !== obs.length) await writeFile(OBS, kept.map((o) => JSON.stringify(o)).join("\n") + "\n");
console.log(`history: ${Object.keys(merged).length} product series, observations ${obs.length} -> ${kept.length} lines`);
