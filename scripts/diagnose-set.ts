// Read-only diagnostic: why is a set (or any product name) missing from pokpok?
// Usage: npx tsx scripts/diagnose-set.ts "paldean fates"
// It runs the app's own code (set parsing, shop catalogue reading, classify and matchSet) and prints what each step
// decided. It writes nothing anywhere and only makes the same polite requests the scraper makes.
import { allowed, getJson, getText, parseRobots, wait } from "../server/lib/http";
import { classify, languageOf, matchSet, parseCatalog, type MatchSet } from "../shared/catalog";
import { SHOPS } from "../shared/shops";
import { parseGroups } from "../shared/tcgcsv";

const needle = (process.argv[2] ?? "").toLowerCase().trim();
if (!needle) throw new Error('give a name to look for, e.g. "paldean fates"');

const groups = await getJson("https://tcgcsv.com/tcgplayer/3/groups");
const rows = parseGroups(groups, "en");
const found = rows.filter((r) => r.name.toLowerCase().includes(needle) || r.keywords.some((k) => k.includes(needle)));
console.log(`\n== TCGCSV groups matching "${needle}": ${found.length}`);
for (const r of found) console.log(`  key=${r.key} name="${r.name}" released=${r.releaseDate} kind=${r.kind} keywords=${JSON.stringify(r.keywords)} weak=${r.weak}`);
const raw = (groups.results ?? []).filter((g: any) => String(g.name).toLowerCase().includes(needle));
for (const g of raw) console.log(`  raw group: ${JSON.stringify({ groupId: g.groupId, name: g.name, abbreviation: g.abbreviation, publishedOn: g.publishedOn })}`);

const cutoff = new Date(Date.now() - 1100 * 864e5).toISOString().slice(0, 10);
for (const r of found) console.log(`  in the shop-matching window (after ${cutoff})? ${r.releaseDate >= cutoff ? "yes" : "NO: too old, never matched against shops"}`);

const sets: MatchSet[] = rows.filter((s) => s.kind !== "promo" && s.keywords.length && s.releaseDate >= cutoff).map((s) => ({ key: s.key, lang: s.lang, keywords: s.keywords, weak: s.weak }));
console.log(`\n== Shops (${SHOPS.length}): products whose title contains "${needle}"`);
for (const shop of SHOPS) {
  let hits = 0;
  let scanned = 0;
  let lastPage = 0;
  try {
    const robots = await getText(`${shop.origin}/robots.txt`).catch(() => ({ status: 0, text: "" }));
    const disallow = robots.status === 200 ? parseRobots(robots.text) : [];
    const headers = { Cookie: "localization=AU; cart_currency=AUD" };
    for (const path of shop.paths) {
      const file = `${path}/products.json`;
      if (!allowed(file, disallow)) continue;
      let ok = false;
      for (let page = 1; page <= (shop.maxPages ?? 4); page++) {
        if (page > 1) await wait(2500);
        const { status, text } = await getText(`${shop.origin}${file}?limit=250&page=${page}`, headers);
        const list = status === 200 ? parseCatalog(text) : null;
        if (!list) break;
        ok = true;
        lastPage = page;
        scanned += list.length;
        for (const p of list) {
          if (!String(p.title).toLowerCase().includes(needle)) continue;
          hits++;
          const tags = Array.isArray(p.tags) ? p.tags : String(p.tags ?? "").split(",");
          console.log(`  ${shop.id}: "${p.title}" -> kind=${classify(p.title, tags, p.product_type)} set=${matchSet(p.title, sets, languageOf(p.title, tags) === "ja" ? "ja" : "en")}`);
        }
        if (list.length < 250) break;
      }
      if (ok) break;
    }
    console.log(`  ${shop.id}: scanned ${scanned} products over ${lastPage} page(s), ${hits} title match(es)${scanned >= 250 * (shop.maxPages ?? 4) ? "  <-- hit the page limit, older products may be cut off" : ""}`);
  } catch (e) {
    console.log(`  ${shop.id}: error ${e instanceof Error ? e.message : e}`);
  }
  await wait(1500);
}
