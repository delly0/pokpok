// Reads eBay Australia listings for each release and writes src/market.json (latest) and
// data/market-history.jsonl (one line per release per day, for price trends later).
// Needs EBAY_CLIENT_ID and EBAY_CLIENT_SECRET (a free eBay developer keyset). Without them it does nothing.
import { readFile, writeFile, appendFile, mkdir } from "node:fs/promises";
import { releases } from "../src/allReleases.js";
import { USER_AGENT } from "./lib/scrape-lib.mjs";
import { tokenRequest, searchUrl, summariseListings, EBAY_MARKETPLACE } from "./lib/ebay-lib.mjs";

const OUT = new URL("../src/market.json", import.meta.url);
const HIST = new URL("../data/market-history.jsonl", import.meta.url);
const id = process.env.EBAY_CLIENT_ID;
const secret = process.env.EBAY_CLIENT_SECRET;
if (!id || !secret) {
  console.log("eBay: no keys set, skipping");
  process.exit(0);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const t = tokenRequest(id, secret);
  const tr = await fetch(t.url, { ...t.init, headers: { ...t.init.headers, "User-Agent": USER_AGENT } });
  if (!tr.ok) {
    let why = "";
    try {
      const j = await tr.json();
      why = [j.error, j.error_description].filter(Boolean).join(": ");
    } catch {
      /* no body */
    }
    // Hints use only the shape of the keys, never their values.
    const hints = [];
    if (/SBX/i.test(id)) hints.push("the Client ID contains SBX, which is a Sandbox key (use the Production keyset)");
    if (!/PRD/i.test(id)) hints.push("the Client ID has no PRD in it, so it may not be a Production key");
    if (id !== id.trim() || secret !== secret.trim()) hints.push("a key has spaces or a line break around it");
    if (/^PRD-/i.test(secret) || /^[A-Za-z0-9]+-[A-Za-z0-9]+-PRD-/.test(secret) === false && /-PRD-/.test(secret)) hints.push("the secret looks like it contains PRD- like an ID, so the two may be swapped");
    throw new Error(`token request failed (${tr.status})${why ? ` - eBay says: ${why}` : ""}${hints.length ? ` - check: ${hints.join("; ")}` : ""}`);
  }
  const { access_token: token } = await tr.json();

  let prev = { byRelease: {} };
  try {
    prev = JSON.parse(await readFile(OUT, "utf8"));
  } catch {
    /* first run */
  }
  const byRelease = {};
  const lines = [];
  const now = new Date().toISOString();
  let ok = 0;
  const today = releases.filter((r) => r.keywords && r.keywords.length && Date.parse(r.date) < Date.now() + 120 * 864e5);
  for (const r of today) {
    const q = `pokemon ${r.keywords[0]}`;
    const res = await fetch(searchUrl(q), {
      headers: { Authorization: `Bearer ${token}`, "X-EBAY-C-MARKETPLACE-ID": EBAY_MARKETPLACE, "User-Agent": USER_AGENT },
    });
    if (!res.ok) {
      console.log(`eBay ${r.id}: HTTP ${res.status}`);
      if (prev.byRelease[r.id]) byRelease[r.id] = prev.byRelease[r.id]; // keep the last good result
    } else {
      const data = await res.json();
      const kinds = summariseListings(data.itemSummaries, r.id, releases);
      byRelease[r.id] = { checked: now, query: q, kinds };
      for (const [kind, s] of Object.entries(kinds)) lines.push(JSON.stringify({ t: now, releaseId: r.id, kind, count: s.count, min: s.min, median: s.median }));
      ok++;
      console.log(`eBay ${r.id}: ${Object.keys(kinds).length} product kinds`);
    }
    await sleep(1500);
  }
  await mkdir(new URL("../data/", import.meta.url), { recursive: true });
  if (lines.length) await appendFile(HIST, lines.join("\n") + "\n");
  await writeFile(OUT, JSON.stringify({ updated: now, byRelease }, null, 2) + "\n");
  console.log(`eBay: ${ok} of ${today.length} releases read`);
  if (today.length && ok === 0) process.exit(1);
} catch (e) {
  console.error("eBay failed:", e.message);
  process.exit(1);
}
