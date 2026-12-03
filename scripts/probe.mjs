// One-off: checks which release-date sources a GitHub runner can read, and saves short samples to data/probe.json.
import { writeFile, mkdir } from "node:fs/promises";
import { USER_AGENT, parseRobots, rulesFor, isAllowed } from "./lib/scrape-lib.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sources = [
  { id: "pokemontcg-io", url: "https://api.pokemontcg.io/v2/sets?orderBy=-releaseDate&pageSize=12&select=id,name,series,releaseDate,updatedAt", api: true },
  { id: "tcgdex", url: "https://api.tcgdex.net/v2/en/sets", api: true, tail: true },
  { id: "pokemon-com", url: "https://www.pokemon.com/us/pokemon-tcg/trading-card-expansions" },
  { id: "press-pokemon", url: "https://press.pokemon.com/en/releases" },
  { id: "serebii-sets", url: "https://www.serebii.net/card/english.shtml" },
  { id: "gameology-flowing-fists-js", url: "https://www.gameology.com.au/products/pokemon-tcg-mega-evolution-flowing-fists-booster-box.js", api: true },
];
const out = [];
for (const s of sources) {
  const rec = { id: s.id, url: s.url };
  try {
    const u = new URL(s.url);
    if (!s.api) {
      const rr = await fetch(`${u.origin}/robots.txt`, { headers: { "User-Agent": USER_AGENT } });
      if (rr.ok && !isAllowed(rulesFor(parseRobots(await rr.text())).rules, u.pathname)) {
        rec.error = "Disallowed by robots.txt";
        out.push(rec);
        continue;
      }
      await sleep(3000);
    }
    const res = await fetch(s.url, { headers: { "User-Agent": USER_AGENT, Accept: s.api ? "application/json" : "text/html" } });
    rec.http = res.status;
    rec.type = res.headers.get("content-type");
    const body = await res.text();
    rec.length = body.length;
    if (res.ok) {
      if (s.tail) {
        try {
          const j = JSON.parse(body);
          rec.sample = j.slice(-8);
          rec.count = j.length;
        } catch {
          rec.sample = body.slice(0, 500);
        }
      } else if (s.id === "gameology-flowing-fists-js") {
        const j = JSON.parse(body);
        rec.sample = { title: j.title, tags: j.tags, description: String(j.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 1200), published_at: j.published_at };
      } else if (/json/.test(rec.type || "")) {
        rec.sample = body.slice(0, 2500);
      } else {
        const text = body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
        const i = text.search(/2026/);
        rec.sample = text.slice(Math.max(0, i - 300), i + 1500);
      }
    } else rec.sample = body.slice(0, 200);
  } catch (e) {
    rec.error = `${e.name}: ${e.message}`.slice(0, 200);
  }
  out.push(rec);
}
await mkdir(new URL("../data/", import.meta.url), { recursive: true });
await writeFile(new URL("../data/probe.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), out }, null, 2) + "\n");
console.log(out.map((o) => `${o.id}: ${o.http || o.error}`).join("\n"));
