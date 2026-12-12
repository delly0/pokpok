// Offline tests for the scraper's parsing, robots.txt and listing logic. Run: npm run test:scrape
import { classify, matchRelease, parseCatalog, extractProducts, buildCatalogListings } from "./lib/catalog-lib.mjs";
import { tokenRequest, searchUrl, summariseListings } from "./lib/ebay-lib.mjs";
import { toISO, parseExpansionRows, compareDates } from "./lib/dates-lib.mjs";
import { diffListings, diffReleases, mergeEvents, lowestPrices } from "./lib/events-lib.mjs";
import { languageOf } from "./lib/catalog-lib.mjs";
import { matchSet, cardUsd, summariseCards } from "./lib/singles-lib.mjs";
import { matchNames, cleanFavourites, favouriteCards, DEFAULT_FAVOURITES, baseName, buildSuggestions, suggest } from "../src/fav.js";
import { dealFor, markupFor, verdictFor } from "../src/insights.js";
import { buildIcs, releaseEvents } from "../src/ics.js";
import { cleanPriceAlerts, inQuietHours } from "../api/_pure.js";
import { shopPoints, ebayPoints, mergeHistory, toSiteHistory, pruneObservations } from "./lib/history-lib.mjs";
import { buildDetails } from "./lib/details-lib.mjs";
import { parseContents, imageOf } from "./lib/catalog-lib.mjs";
import { parseRobots, rulesFor, isAllowed, parseJsonLd, parseProduct, parseShopifyJs, shopifyUrl, pageTitle, buildListings } from "./lib/scrape-lib.mjs";

let fails = 0;
const check = (name, ok, extra = "") => {
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " " + extra));
  if (!ok) fails++;
};
const ld = (obj) => `<html><head><title> Test  Page </title><script type="application/ld+json">${JSON.stringify(obj)}</script></head></html>`;

// robots.txt
const robots = `
User-agent: *
Disallow: /cart
Allow: /cart/public
Disallow: /*?sort=
Disallow: /private$
Crawl-delay: 10

User-agent: pokpokBot
Disallow: /blocked
`;
const g = parseRobots(robots);
const star = rulesFor(g, "someotherbot");
check("default group applies to other bots", !isAllowed(star.rules, "/cart/x") && isAllowed(star.rules, "/product/1"));
check("longer Allow beats shorter Disallow", isAllowed(star.rules, "/cart/public/page"));
check("wildcard rule blocks query", !isAllowed(star.rules, "/p?sort=price") && isAllowed(star.rules, "/p?colour=red"));
check("$ anchors the end", !isAllowed(star.rules, "/private") && isAllowed(star.rules, "/private/page"));
check("crawl-delay read", star.delay === 10);
const mine = rulesFor(g, "pokpokbot");
check("bot-specific group wins over *", !isAllowed(mine.rules, "/blocked/x") && isAllowed(mine.rules, "/cart/x"));
check("empty Disallow allows all", isAllowed(rulesFor(parseRobots("User-agent: *\nDisallow:\n")).rules, "/anything"));
check("no robots rules allows all", isAllowed([], "/x"));

// JSON-LD
let r = parseJsonLd(ld({ "@type": "Product", name: "Box", offers: { "@type": "Offer", price: "439.00", priceCurrency: "AUD", availability: "https://schema.org/PreOrder" } }));
check("json-ld preorder", r && r.price === 439 && r.currency === "AUD" && r.status === "preorder" && r.method === "json-ld", JSON.stringify(r));
r = parseJsonLd(ld({ "@graph": [{ "@type": "WebSite" }, { "@type": ["Product"], offers: [{ price: 1299.5, priceCurrency: "AUD", availability: "InStock" }] }] }));
check("json-ld @graph and array offers", r && r.price === 1299.5 && r.status === "selling", JSON.stringify(r));
r = parseJsonLd(ld({ "@type": "Product", offers: { "@type": "AggregateOffer", lowPrice: "20", offers: [{ price: "22", availability: "OutOfStock" }] } }));
check("json-ld nested aggregate offers", r && r.price === 22 && r.status === "out_of_stock", JSON.stringify(r));
r = parseJsonLd(ld({ "@type": "Product", offers: { price: "5", availability: "https://schema.org/SoldOut" } }));
check("json-ld sold out", r && r.status === "sold_out_final");
check("json-ld ignores non-products", parseJsonLd(ld({ "@type": "Organization", name: "x" })) === null);
check("json-ld survives bad json", parseJsonLd('<script type="application/ld+json">{oops</script>') === null);

// Shopify .js endpoint
let sp = parseShopifyJs(JSON.stringify({ title: "ETB", tags: [], variants: [{ price: 12999, available: false }] }), "AUD");
check("shopify sold out", sp && sp.price === 129.99 && sp.status === "out_of_stock" && sp.currency === "AUD" && sp.method === "shopify-js", JSON.stringify(sp));
sp = parseShopifyJs(JSON.stringify({ title: "ETB", variants: [{ price: 12999, available: false }, { price: 13999, available: true }] }), "AUD");
check("shopify uses cheapest in-stock variant", sp && sp.price === 139.99 && sp.status === "selling", JSON.stringify(sp));
sp = parseShopifyJs(JSON.stringify({ title: "Box", tags: ["Pre-Order"], variants: [{ price: "439.00", available: true }] }), "AUD");
check("shopify preorder from tags, decimal price string", sp && sp.price === 439 && sp.status === "preorder", JSON.stringify(sp));
check("shopify rejects non-product json", parseShopifyJs("{}") === null && parseShopifyJs("<html>") === null && parseShopifyJs(JSON.stringify({ variants: [{ price: 0, available: true }] })) === null);
check("shopify url gets .js, no query", shopifyUrl("https://x.com.au/products/a-b/?variant=1#top").href === "https://x.com.au/products/a-b.js" && shopifyUrl("https://x.com.au/products/a-b.js").pathname === "/products/a-b.js");

// page text is never used for status
r = parseProduct("<html><body><nav>Pre-orders</nav><button>Add to cart</button> $12.00</body></html>");
check("text-only page gives unknown, no guessed price", r.status === "unknown" && r.price === null && r.method === "none", JSON.stringify(r));
check("title is cleaned", pageTitle(ld({})) === "Test Page");

// listings
const targets = [
  { id: "a", releaseId: "rel1", retailer: "Shop A", label: "ETB", url: "https://a.example/p" },
  { id: "b", releaseId: "rel1", retailer: "Shop B", url: "https://b.example/p" },
  { id: "c", releaseId: "rel2", retailer: "Shop C", url: "https://c.example/p" },
  { id: "d", releaseId: "rel2", retailer: "Shop D", url: "https://d.example/p" },
];
const obs = [
  { t: "2026-12-01T00:00:00Z", id: "a", ok: true, price: 50, currency: "AUD", status: "preorder" },
  { t: "2026-12-02T20:00:00Z", id: "a", ok: true, price: 45, currency: "AUD", status: "selling" },
  { t: "2026-12-03T20:00:00Z", id: "a", ok: false, error: "Blocked or rate limited (429)" },
  { t: "2026-12-02T00:00:00Z", id: "b", ok: true, price: 60, currency: "USD", status: "selling" },
  { t: "2026-12-02T00:00:00Z", id: "c", ok: true, price: null, currency: null, status: "unknown" },
];
const out = buildListings(obs, targets);
check("latest successful observation wins, failures ignored", out.rel1[0].price === 45 && out.rel1[0].status === "selling", JSON.stringify(out));
check("product label carried through", out.rel1[0].label === "ETB");
check("date shown in Brisbane time (20:00Z is next day)", out.rel1[0].checked === "2026-12-03", out.rel1[0].checked);
check("non-AUD price hidden but status kept", out.rel1[1].price === null && out.rel1[1].status === "selling");
check("useless unknown rows skipped", !out.rel2);

// catalogue reader
const rels = [
  { id: "main", keywords: ["30th celebration"] },
  { id: "upc", keywords: ["30th celebration ultra premium collection", "30th celebration upc"] },
  { id: "pb", keywords: ["pitch black"] },
];
check("classify kinds", classify("Pokemon TCG: 30th Celebration Elite Trainer Box") === "Elite Trainer Box" && classify("Mega Evolution Pitch Black Booster Bundle") === "Booster Bundle" && classify("30th Celebration Mini Tin - Pikachu") === "Mini Tin" && classify("30th Celebration Booster Box Case (6 Displays)") === "Case");
check("classify rejects singles, graded, accessories, other languages", classify("Pikachu PSA 10 30th Celebration") === null && classify("30th Celebration Card Sleeves") === null && classify("Pitch Black Booster Box Japanese") === null && classify("30th Celebration Pikachu single card") === null);
check("longest keyword wins", matchRelease("30th Celebration Ultra Premium Collection", rels) === "upc" && matchRelease("30th Celebration Elite Trainer Box", rels) === "main");
check("no match returns null", matchRelease("Scarlet & Violet Booster Box", rels) === null);
const shop = { id: "s", retailer: "Shop S", origin: "https://s.example", currency: "AUD" };
const cat = JSON.stringify({ products: [
  { handle: "etb", title: "Pokemon TCG 30th Celebration Elite Trainer Box", tags: [], variants: [{ price: "129.99", available: false }] },
  { handle: "etb2", title: "Pokemon TCG 30th Celebration Elite Trainer Box (Pre-Order)", tags: ["pre-order"], variants: [{ price: "119.00", available: true }] },
  { handle: "pb", title: "Pitch Black Booster Bundle", tags: "tcg, sealed", variants: [{ price: "59.95", available: true }, { price: "64.95", available: true }] },
  { handle: "sleeves", title: "30th Celebration Card Sleeves", variants: [{ price: "9.00", available: true }] },
  { handle: "other", title: "Lorcana Booster Box", variants: [{ price: "200.00", available: true }] },
  { handle: "free", title: "30th Celebration Booster Bundle", variants: [{ price: "0.00", available: true }] },
] });
check("catalogue parse", parseCatalog(cat).length === 6 && parseCatalog("<html>") === null && parseCatalog("{}") === null);
const rows = extractProducts(parseCatalog(cat), { shop, releases: rels });
check("only sealed, matched, priced products kept", rows.length === 3 && !rows.some((x) => /sleeves|other|free/.test(x.id)), JSON.stringify(rows.map((x) => x.id)));
check("non-standard kinds keep own label, standard use kind", rows[0].label === "Elite Trainer Box" && extractProducts([{ handle: "c", title: "Pokemon TCG: 30th Celebration Pikachu Collection", variants: [{ price: "40.00", available: true }] }], { shop, releases: rels })[0].label === "30th Celebration Pikachu Collection");
const wasRows = extractProducts([{ handle: "w", title: "Pokemon TCG: 30th Celebration Elite Trainer Box", variants: [{ price: "129.95", compare_at_price: "150.00", available: true }] }, { handle: "x", title: "Pokemon TCG: 30th Celebration Booster Bundle", variants: [{ price: "40.00", compare_at_price: null, available: true }] }], { shop: { ...shop, rrp: true }, releases: rels });
check("a crossed-out price is kept on the listing, none when absent", wasRows[0].was === 150 && wasRows[1].was === undefined, JSON.stringify(wasRows.map((r) => r.was)));
check("displays and cases skipped", extractProducts([{ handle: "d", title: "30th Celebration Mini Tin Display", variants: [{ price: "300", available: true }] }, { handle: "e", title: "30th Celebration Booster Box Case", variants: [{ price: "900", available: true }] }], { shop, releases: rels }).length === 0);
check("catalogue price, status, url", rows[0].price === 129.99 && rows[0].status === "out_of_stock" && rows[0].url === "https://s.example/products/etb" && rows[1].status === "preorder" && rows[2].price === 59.95 && rows[2].releaseId === "pb");
const cobs = [
  { source: "catalog-run", ok: true, shopId: "s", run: "r1" },
  ...rows.map((x) => ({ source: "catalog", ok: true, shopId: "s", run: "r1", t: "2026-12-02T20:00:00Z", ...x })),
  { source: "catalog", ok: true, shopId: "s", run: "r0", t: "2026-12-01T20:00:00Z", ...rows[2], id: "cat:s:old", price: 1 },
  { source: "catalog-run", ok: false, shopId: "gone", run: "r2", error: "HTTP 404" },
];
const cl = buildCatalogListings(cobs);
check("one row per shop, release and kind; in-stock beats sold out", cl.length === 2 && cl.find((x) => x.label === "Elite Trainer Box").status === "preorder", JSON.stringify(cl.map((x) => [x.label, x.status])));
check("rows from older runs dropped", !cl.some((x) => x.id === "cat:s:old"));
check("failed shop run adds nothing", !cl.some((x) => x.shopId === "gone"));

// eBay
const tr = tokenRequest("id", "sec");
check("ebay token request", tr.init.headers.Authorization === "Basic " + Buffer.from("id:sec").toString("base64") && /grant_type=client_credentials/.test(tr.init.body));
check("ebay search url is AU new Buy-It-Now", /q=pokemon%20x/.test(searchUrl("pokemon x")) && /AUD/.test(decodeURIComponent(searchUrl("q"))) && /FIXED_PRICE/.test(decodeURIComponent(searchUrl("q"))));
const em = summariseListings([
  { title: "Pokemon 30th Celebration Elite Trainer Box SEALED", price: { value: "200.00", currency: "AUD" }, itemWebUrl: "https://ebay.example/1" },
  { title: "Pokemon 30th Celebration Elite Trainer Box", price: { value: "180.50", currency: "AUD" }, itemWebUrl: "https://ebay.example/2" },
  { title: "30th Celebration Elite Trainer Box", price: { value: "150.00", currency: "USD" } },
  { title: "30th Celebration Elite Trainer Box PSA 10", price: { value: "999", currency: "AUD" } },
  { title: "30th Celebration Pikachu card", price: { value: "5", currency: "AUD" } },
  { title: "Pitch Black Elite Trainer Box", price: { value: "99", currency: "AUD" } },
  { title: "30th Celebration Booster Bundle", price: { value: "abc", currency: "AUD" } },
], "main", rels);
check("ebay summary keeps only matching sealed AUD items", Object.keys(em).join() === "Elite Trainer Box" && em["Elite Trainer Box"].count === 2, JSON.stringify(em));
check("ebay min, median, cheapest sorted", em["Elite Trainer Box"].min === 180.5 && em["Elite Trainer Box"].median === 190.25 && em["Elite Trainer Box"].cheapest[0].url === "https://ebay.example/2");
check("ebay empty input", Object.keys(summariseListings(undefined, "main", rels)).length === 0);

// release dates: Serebii-style rows, API rows, merge, AU dates
import { parseApiSets, mergeSets, mergeJpSets, slugify } from "./lib/dates-lib.mjs";
import { parseReleaseDate, shopDates, cleanProductName, extractCandidates, discoverProducts } from "./lib/catalog-lib.mjs";
import { buildReleases } from "../src/allReleases.js";
const wiki = `<table><tr><th>Logo</th><th>Set Name</th><th>Cards</th><th>Release Date</th></tr>
<tr><td><img src="x"></td><td><a>Flowing Fists</a></td><td>145</td><td>February 6th 2027</td></tr>
<tr><td></td><td>Perfect Order</td><td>124</td><td>March 27th 2026</td></tr>
<tr><td></td><td>Ancient Set</td><td>1</td><td>January 1st 2020</td></tr>
<tr><td></td><td>No date here</td><td>TBA</td></tr></table>`;
check("toISO handles ordinals", toISO("February 6th 2027") === "2027-02-06" && toISO("January 5, 2026") === "2026-01-05" && toISO("September 2025") === null);
const wrows = parseExpansionRows(wiki);
check("set rows parsed", wrows.length === 3 && wrows[0].name === "Flowing Fists" && wrows[0].date === "2027-02-06", JSON.stringify(wrows));
const api = parseApiSets({ data: [{ name: "Perfect Order", releaseDate: "2026/03/27", series: "Mega Evolution" }, { name: "Bad", releaseDate: "soon" }] });
check("api rows parsed", api.length === 1 && api[0].date === "2026-03-27");
const ms = mergeSets(wrows, [{ name: "Perfect Order", date: "2026-03-27" }, { name: "Delta Reign", date: "2026-11-06" }, { name: "Flowing Fists", date: "2027-02-05" }], { today: "2026-12-03" });
const byId = Object.fromEntries(ms.map((x) => [x.id, x]));
check("both agree is confirmed; old sets dropped", byId["perfect-order"].confirmed === true && !byId["ancient-set"] && ms.length === 3, JSON.stringify(ms));
check("one source only, future: unconfirmed; past: confirmed", byId["delta-reign"].confirmed === true && mergeSets([{ name: "Soon", date: "2027-05-01" }], [], { today: "2026-12-03" })[0].confirmed === false);
check("disagreement keeps Serebii date, unconfirmed, flagged", byId["flowing-fists"].date === "2027-02-06" && byId["flowing-fists"].confirmed === false && byId["flowing-fists"].conflict.pokemontcgio === "2027-02-05");
check("slugify", slugify("30th Celebration: Classic Collection") === "30th-celebration-classic-collection");
check("shop release date text", parseReleaseDate("<p>Pre-order Product Release Date : 06-February-2027 Strive</p>") === "2027-02-06" && parseReleaseDate("Release Date: 6/2/2027") === "2027-02-06" && parseReleaseDate("no date") === null && parseReleaseDate("Release date: 31-Foo-2027") === null);
const aobs = [
  { source: "catalog-run", ok: true, shopId: "a", run: "1" }, { source: "catalog-run", ok: true, shopId: "b", run: "1" }, { source: "catalog-run", ok: true, shopId: "c", run: "1" },
  { source: "catalog", shopId: "a", run: "1", releaseId: "ff", releaseDate: "2027-02-06" },
  { source: "catalog", shopId: "b", run: "1", releaseId: "ff", releaseDate: "2027-02-06" },
  { source: "catalog", shopId: "c", run: "1", releaseId: "ff", releaseDate: "2027-02-05" },
  { source: "catalog", shopId: "c", run: "0", releaseId: "zz", releaseDate: "2020-01-01" },
];
check("shop dates count shops per date, latest run only", JSON.stringify(shopDates(aobs).ff) === JSON.stringify({ "2027-02-06": 2, "2027-02-05": 1 }) && !shopDates(aobs).zz, JSON.stringify(shopDates(aobs)));
const built = buildReleases(
  [{ id: "fx", name: "Hand", type: "main", date: "1999-01-01", confirmed: true, links: [{ label: "x", url: "https://x" }], listings: [], notes: "Hand note." }, { id: "one-off", date: "2027-03-01", confirmed: false }, { id: "solo", date: "2027-03-01", confirmed: false }],
  [{ id: "fx", name: "Flowing Fists", type: "main", date: "2027-02-06", confirmed: false, conflict: null }, { id: "mega-evolution", name: "Mega Evolution", type: "main", date: "2025-09-26", confirmed: true }],
  { fx: { "2027-02-06": 1 }, "one-off": { "2027-03-05": 2, "2027-03-09": 1 }, solo: { "2027-03-09": 1 } }
);
check("generated date wins, hand notes kept, shop date confirms it", built[0].date === "2027-02-06" && built[0].confirmed === true && /Hand note/.test(built[0].notes) && built[0].keywords[0] === "flowing fists");
check("one-off products take the shops' date; two shops confirm", built.find((r) => r.id === "one-off").date === "2027-03-05" && built.find((r) => r.id === "one-off").confirmed === true && built.find((r) => r.id === "solo").confirmed === false);
check("base set keyword is weak", built[1].weakKeywords && !built[1].keywords);
check("weak keyword only used when nothing else matches", matchRelease("Mega Evolution Pitch Black Booster", [{ id: "a", weakKeywords: ["mega evolution"] }, { id: "b", keywords: ["pitch black"] }]) === "b" && matchRelease("Mega Evolution Elite Trainer Box", [{ id: "a", weakKeywords: ["mega evolution"] }, { id: "b", keywords: ["pitch black"] }]) === "a");

// one-off product discovery
check("product names are cleaned", cleanProductName("Pokemon TCG: Valentine’s Box (Pre-Order)") === "Valentine’s Box" && cleanProductName("Pokemon TCG Pokemon Day 2027 Collection - Pre-order") === "Pokemon Day 2027 Collection");
const cshop = { id: "g", retailer: "G", origin: "https://g.example", currency: "AUD" };
const cprods = [
  { handle: "vb", title: "Pokemon TCG Valentine’s Box (Pre-Order)", tags: ["preorder"], body_html: "<p>Release Date : 22-January-2027</p>", variants: [{ price: "29.00", available: true }] },
  { handle: "old", title: "Pokemon TCG Spring Collection", body_html: "Release Date : 01-January-2026", variants: [{ price: "29.00", available: true }] },
  { handle: "nodate", title: "Pokemon TCG Mystery Box", body_html: "soon", variants: [{ price: "29.00", available: true }] },
  { handle: "set", title: "30th Celebration Mini Tin", body_html: "Release Date : 22-January-2027", variants: [{ price: "29.00", available: true }] },
  { handle: "sleeves", title: "Valentine Card Sleeves", body_html: "Release Date : 22-January-2027", variants: [{ price: "9.00", available: true }] },
  { handle: "lego", title: "Lego Valentine Box", vendor: "Lego", body_html: "Release Date : 22-January-2027", variants: [{ price: "29.00", available: true }] },
];
const cc = extractCandidates(cprods, { shop: cshop, releases: rels, today: "2026-12-03" });
check("candidates: only undated-set, sealed, dated, recent", cc.length === 2 && cc[0].name === "Valentine’s Box" && cc[0].preorder === true, JSON.stringify(cc.map((x) => x.name)));
check("candidates skip non-Pokemon in /collections/all", extractCandidates(cprods, { shop: cshop, releases: rels, today: "2026-12-03", path: "/collections/all" }).length === 1);
const dobs = [
  { source: "catalog-run", ok: true, shopId: "a", run: "1" }, { source: "catalog-run", ok: true, shopId: "b", run: "1" },
  { source: "catalog-candidate", shopId: "a", run: "1", name: "Valentine’s Box", releaseDate: "2027-01-22", preorder: true, url: "https://a/p" },
  { source: "catalog-candidate", shopId: "b", run: "1", name: "Valentine’s box", releaseDate: "2027-01-27", preorder: false, url: "https://b/p" },
  { source: "catalog-candidate", shopId: "a", run: "1", name: "Lone Tin", releaseDate: "2027-01-22", preorder: false, url: "https://a/q" },
  { source: "catalog-candidate", shopId: "a", run: "1", name: "Lone Preorder Tin", releaseDate: "2027-01-22", preorder: true, url: "https://a/r" },
  { source: "catalog-candidate", shopId: "a", run: "0", name: "Old Run", releaseDate: "2027-01-22", preorder: true, url: "https://a/s" },
  { source: "catalog-candidate", shopId: "a", run: "1", name: "Long Gone", releaseDate: "2026-10-01", preorder: true, url: "https://a/t" },
];
const found = discoverProducts(dobs, "2026-12-03");
check("products grouped across shops, tie goes to earliest date", found.find((x) => x.name === "Valentine’s Box").shops === 2 && found.find((x) => x.name === "Valentine’s Box").date === "2027-01-22", JSON.stringify(found));
check("old runs and long-gone products dropped, single-shop products kept but unconfirmed", found.length === 3 && !found.some((x) => /Old Run|Long Gone/.test(x.name)) && found.find((x) => x.name === "Lone Tin").shops === 1, JSON.stringify(found.map((x) => x.name)));
const withP = buildReleases([{ id: "hand-vb", name: "Hand VB", keywords: ["valentine s box"], notes: "Hand.", links: [{ label: "x", url: "https://x" }], date: "2020-01-01", confirmed: false }], [], {}, found);
check("discovered product reuses hand entry's id and notes, takes shop date", withP.filter((r) => r.id === "hand-vb").length === 1 && withP.find((r) => r.id === "hand-vb").date === "2027-01-22" && withP.find((r) => r.id === "hand-vb").notes === "Hand." && withP.find((r) => r.id === "hand-vb").confirmed === true);
check("new product gets AU region, special type, shop link", withP.find((r) => r.name === "Lone Preorder Tin").region === "AU" && withP.find((r) => r.name === "Lone Preorder Tin").links[0].url === "https://a/r");

// Japanese sets and the Ultra Premium Collection
const jps = mergeJpSets([{ name: "Mega X Mega Parade", date: "2027-02-19" }, { name: "Pitch Black", date: "2026-07-17" }, { name: "Old JP Set", date: "2026-01-01" }, { name: "Mega X Mega Parade", date: "2027-02-19" }], ["Pitch Black"], { today: "2026-12-03" });
check("Japanese sets: future only, no English duplicates, no repeats", jps.length === 1 && jps[0].id === "jp-mega-x-mega-parade" && jps[0].confirmed === false, JSON.stringify(jps));
const upcProds = [{ handle: "upc", title: "Pokemon TCG 30th Celebration Ultra Premium Collection", body_html: "Release Date : 06-November-2026", variants: [{ price: "399.00", available: false }] }];
const upc = extractCandidates(upcProds, { shop: cshop, releases: rels, today: "2026-12-03" });
check("Ultra Premium Collection is its own release even though it names a set", upc.length === 1 && upc[0].releaseDate === "2026-11-06", JSON.stringify(upc));
const jpBuilt = buildReleases([], [], {}, [], jps);
check("Japanese set becomes a JP release without keywords", jpBuilt[0].region === "JP" && !jpBuilt[0].keywords && jpBuilt[0].links.length === 1);

// imports are not Australian product; discovered products must stay discoverable
check("imports are skipped", classify("USA Import 30th Celebration Ultra Premium Collection") === null);
const noProd = extractCandidates(cprods, { shop: cshop, releases: [...rels, { id: "valentine-s-box", product: true, keywords: ["valentine s box"] }].filter((r) => !r.product), today: "2026-12-03" });
check("a product that already became a release is still a candidate", noProd.some((x) => x.name === "Valentine’s Box"));
check("buildReleases marks discovered products", buildReleases([], [], {}, found)[0].product === true);

check("variant and date suffixes are cleaned so shops group together", cleanProductName("Pokemon TCG 30th Celebration Ultra Premium Collection - Night - Release Date 13 Nov 2026") === "30th Celebration Ultra Premium Collection" && cleanProductName("Pokemon TCG 30th Celebration Ultra Premium Collection Day Night (Random Select)") === "30th Celebration Ultra Premium Collection");
const upcT = extractCandidates([{ handle: "u", title: "Pokemon TCG 30th Celebration Ultra Premium Collection - Day - Release Date 13-Nov-2026", variants: [{ price: "399.00", available: true }] }], { shop: cshop, releases: rels, today: "2026-12-03" });
check("release date can come from the title", upcT.length === 1 && upcT[0].releaseDate === "2026-11-13" && upcT[0].name === "30th Celebration Ultra Premium Collection", JSON.stringify(upcT));

check("absurd shop dates (year 3019) are ignored", extractCandidates([{ handle: "t", title: "Pokemon TCG Typo Box", body_html: "Release Date : 03-May-3019", variants: [{ price: "9.00", available: true }] }], { shop: cshop, releases: rels, today: "2026-12-03" }).length === 0 && discoverProducts([{ source: "catalog-run", ok: true, shopId: "a", run: "1" }, { source: "catalog-candidate", shopId: "a", run: "1", name: "Typo Box", releaseDate: "3019-05-03", url: "https://a" }], "2026-12-03").length === 0);

// change events for alerts
const L = (o) => ({ retailer: "A", releaseId: "r", label: "Elite Trainer Box", url: "https://a/1", price: 100, status: "selling", ...o });
const prevL = { r: [L({ status: "out_of_stock" }), L({ label: "Booster Bundle", url: "https://a/2", status: "selling", price: 60 }), L({ label: "Tin", url: "https://a/3", status: "selling", price: 40 }), L({ retailer: "Old", url: "https://o/1", status: "selling" })] };
const nextL = { r: [L({ status: "selling" }), L({ label: "Booster Bundle", url: "https://a/2", status: "selling", price: 50 }), L({ label: "Tin", url: "https://a/3", status: "selling", price: 39 }), L({ label: "New Box", url: "https://a/4", status: "preorder", price: 70 }), L({ retailer: "Brand New Shop", url: "https://n/1", status: "preorder", price: 70 }), L({ retailer: "Old", url: "https://o/1", status: "preorder" })] };
const evs = diffListings(prevL, nextL, "2026-12-04");
const types = evs.map((e) => e.type).sort().join();
check("restock, price drop, new preorder, status to preorder detected", types === "preorder,preorder,price_drop,restock", types);
check("tiny price change (A$1) is not a drop", !evs.some((e) => e.label === "Tin"));
check("a brand new shop is a baseline, no alerts", !evs.some((e) => e.retailer === "Brand New Shop"));
check("price drop carries old and new price", evs.find((e) => e.type === "price_drop").prev === 60 && evs.find((e) => e.type === "price_drop").price === 50);
check("same data gives no events", diffListings(nextL, nextL, "2026-12-04").length === 0);
const rv = diffReleases([{ id: "a", name: "A", date: "2027-01-01" }, { id: "b", name: "B", date: "2027-02-01" }], [{ id: "a", name: "A", date: "2027-01-08" }, { id: "b", name: "B", date: "2027-02-01" }, { id: "c", name: "C", date: "2027-03-01" }], "2026-12-04");
check("new release and date change detected", rv.map((e) => e.type).sort().join() === "announced,dateChange" && rv.find((e) => e.type === "dateChange").prev === "2027-01-01");
check("empty previous list is a baseline", diffReleases([], [{ id: "a", name: "A", date: "2027-01-01" }], "2026-12-04").length === 0);
const me = mergeEvents([{ id: "x", day: "2026-11-01" }, { id: "y", day: "2026-12-01" }], [{ id: "y", day: "2026-12-04" }, { id: "z", day: "2026-12-04" }], "2026-12-04");
check("events merge: no duplicates, old ones pruned", me.map((e) => e.id).join() === "y,z", JSON.stringify(me));

// price history
const hrow = (o) => ({ source: "catalog", ok: true, currency: "AUD", releaseId: "r", kind: "Elite Trainer Box", ...o });
const hobs = [
  hrow({ shopId: "a", run: "1", t: "2026-12-03T01:00:00Z", price: 100, status: "selling" }),
  hrow({ shopId: "a", run: "2", t: "2026-12-03T05:00:00Z", price: 95, status: "selling" }), // later read the same day wins
  hrow({ shopId: "b", run: "2", t: "2026-12-03T05:00:00Z", price: 80, status: "out_of_stock" }),
  hrow({ shopId: "a", run: "3", t: "2026-12-04T05:00:00Z", price: 90, status: "out_of_stock" }),
  hrow({ shopId: "b", run: "3", t: "2026-12-04T05:00:00Z", price: 85, status: "out_of_stock" }),
  hrow({ shopId: "a", run: "3", t: "2026-12-04T05:00:00Z", price: 20, kind: "Tin", status: "selling" }), // not like-for-like
  hrow({ shopId: "a", run: "3", t: "2026-12-04T05:00:00Z", price: 50, currency: "USD", status: "selling" }),
];
const hsp = shopPoints(hobs);
check("history: cheapest in stock vs cheapest listed, latest read per day", JSON.stringify(hsp["r|Elite Trainer Box"]) === JSON.stringify({ "2026-12-03": [95, 80], "2026-12-04": [null, 85] }) && !hsp["r|Tin"], JSON.stringify(hsp));
check("history: ebay median per day", JSON.stringify(ebayPoints([{ t: "2026-12-03T05:00:00Z", releaseId: "r", kind: "Elite Trainer Box", median: 150 }, { t: "2026-12-03T06:00:00Z", releaseId: "r", kind: "Elite Trainer Box", median: 155 }])) === JSON.stringify({ "r|Elite Trainer Box": { "2026-12-03": 155 } }));
const store = mergeHistory({ "r|Elite Trainer Box": { shop: { "2026-11-30": [110, 110], "2026-12-03": [1, 1] } } }, hsp, {});
const site = toSiteHistory(store);
check("history: merge keeps old days, new reading replaces same day, sorted", JSON.stringify(site.r["Elite Trainer Box"].shop.map((p) => p[0])) === JSON.stringify(["2026-11-30", "2026-12-03", "2026-12-04"]) && site.r["Elite Trainer Box"].shop[1][1] === 95);
const pr = pruneObservations([{ t: "2026-11-01T00:00:00Z" }, { t: "2026-12-03T00:00:00Z" }, {}], "2026-12-04");
check("old observations pruned after 14 days", pr.length === 2 && pr[0].t.startsWith("2026-12"));

// pictures, contents and product type
const pc = parseContents("<ul><li>9 Pokémon TCG booster packs</li><li>1 full-art promo card</li><li>65 card sleeves</li><li>Official rules</li></ul>");
check("contents from bullet list", pc.packs === 9 && pc.items.length === 3 && pc.items[1] === "1 full-art promo card", JSON.stringify(pc));
const pc2 = parseContents("<p>This box includes: 36 booster packs and a collector pin + 1 coin.</p>");
check("contents from an includes sentence", pc2.packs === 36 && pc2.items.includes("A collector pin") && pc2.items.includes("1 coin"), JSON.stringify(pc2));
check("no contents when the text lists none", parseContents("<p>Fun for all ages</p>").items.length === 0 && parseContents(null).packs === null);
check("product photo resized on the Shopify CDN, others untouched, junk ignored", imageOf({ images: [{ src: "https://cdn.shopify.com/s/x.jpg?v=1" }] }) === "https://cdn.shopify.com/s/x.jpg?v=1&width=480" && imageOf({ images: [{ src: "http://insecure/x.jpg" }] }) === null && imageOf({}) === null);
const dobs2 = [
  { source: "catalog-run", ok: true, shopId: "a", run: "1" }, { source: "catalog-run", ok: true, shopId: "b", run: "1" },
  { source: "catalog", ok: true, shopId: "a", run: "1", releaseId: "r", kind: "Booster Box", image: "https://i/box.jpg", packs: 36, contents: ["36 booster packs"], status: "selling" },
  { source: "catalog", ok: true, shopId: "b", run: "1", releaseId: "r", kind: "Booster Box", packs: 36, contents: ["36 booster packs"], status: "selling" },
  { source: "catalog", ok: true, shopId: "a", run: "1", releaseId: "r", kind: "Elite Trainer Box", image: "https://i/etb.jpg", packs: 9, contents: ["9 booster packs", "65 sleeves"], status: "out_of_stock" },
  { source: "catalog", ok: true, shopId: "a", run: "1", releaseId: "r", kind: "Tin", image: "https://i/tin.jpg", packs: 4, contents: ["4 packs"], status: "selling" },
  { source: "catalog", ok: true, shopId: "a", run: "0", releaseId: "old", kind: "Booster Box", image: "https://i/old.jpg", status: "selling" },
  { source: "catalog-candidate", ok: true, shopId: "a", run: "1", name: "Valentine’s Box", kind: "Collection", image: "https://i/vb.jpg", packs: 3, contents: ["3 booster packs", "1 coin"] },
];
const dt = buildDetails(dobs2);
check("details: image prefers the Elite Trainer Box photo", dt.r.image === "https://i/etb.jpg");
check("details: standard kinds with packs and contents, a set's tin dropped", dt.r.kinds["Booster Box"].packs === 36 && dt.r.kinds["Booster Box"].shops === 2 && dt.r.kinds["Elite Trainer Box"].contents[1] === "65 sleeves" && !dt.r.kinds.Tin, JSON.stringify(dt.r));
check("details: old runs ignored", !dt.old);
check("details: one-off product filed under its future id, keeps its own kind", dt["valentine-s-box"].kind === "Collection" && dt["valentine-s-box"].kinds.Collection.packs === 3 && dt["valentine-s-box"].image === "https://i/vb.jpg", JSON.stringify(dt["valentine-s-box"]));
const rb = buildReleases([], [{ id: "r", name: "Set R", type: "main", date: "2027-01-01", confirmed: true }], {}, [{ id: "valentine-s-box", name: "Valentine’s Box", date: "2027-01-22", shops: 1, url: "https://x" }], [], dt);
check("releases carry picture, product type and contents", rb[0].image === "https://i/etb.jpg" && rb[0].kind === "Expansion" && rb[0].contents["Booster Box"].packs === 36 && rb[1].kind === "Collection" && rb[1].image === "https://i/vb.jpg");

const pn = parseContents("<ul><li>Over 290 cards</li><li>115+ cards in the expansion</li><li>10 cards per pack</li><li>6 × Delta Reign Booster Packs</li></ul><p>giving you six chances at the set's headline card</p>");
check("set-level marketing lines are dropped from contents", pn.items.join("|") === "10 cards per pack|6 × Delta Reign Booster Packs", JSON.stringify(pn));
check("sentence-style contents are tidied and capitalised", parseContents("<p>Includes: four foil promo cards featuring Zekrom ex, plus a jumbo promo of Kyurem ex and 12 booster packs.</p>").items.join("|") === "Four foil promo cards featuring Zekrom ex|A jumbo promo of Kyurem ex|12 booster packs");
check("TCG prefix is cleaned from product names", cleanProductName("TCG 30th Celebration Ultra Premium Collection") === "30th Celebration Ultra Premium Collection" && cleanProductName("Pokemon TCG: Deck Crafter’s Collection") === "Deck Crafter’s Collection");

// ---- language, Japanese sets, first AU listing, deals, verdicts, calendar, alert helpers ----
check("language detected from title", languageOf("Pokemon TCG Japanese Mega Brave Booster Box") === "Japanese" && languageOf("Pokemon Chinese Simplified Booster") === "Chinese" && languageOf("Perfect Order Elite Trainer Box") === "English");
const lshop = { id: "s", retailer: "Shop", origin: "https://shop.example", currency: "AUD" };
const mkP = (title, handle) => ({ title, handle, tags: [], variants: [{ price: "150.00", available: true }] });
const lrel = [{ id: "mega-brave", name: "Mega Brave", region: "JP", jpKeywords: ["mega brave"] }, { id: "perfect-order", name: "Perfect Order", keywords: ["perfect order"] }];
const lrows = extractProducts([mkP("Pokemon TCG Japanese Mega Brave Booster Box", "jp1"), mkP("Pokemon Japanese Import Mega Brave Booster Pack", "jp2"), mkP("Pokemon TCG Chinese Mega Brave Booster Box", "cn"), mkP("Pokemon Japanese Perfect Order Booster Box", "jp3"), mkP("Pokemon TCG Perfect Order Elite Trainer Box", "en")], { shop: lshop, releases: lrel });
check("Japanese box is matched to the Japanese set and tagged", lrows.some((x) => x.releaseId === "mega-brave" && x.language === "Japanese" && x.kind === "Booster Box"), JSON.stringify(lrows.map((x) => [x.releaseId, x.kind, x.language])));
check("Japanese import pack is kept for Japanese sets", lrows.some((x) => x.id.endsWith("jp2") && x.kind === "Booster Pack"));
check("Chinese product is dropped", !lrows.some((x) => x.id.endsWith("cn")));
check("Japanese title never attaches to an English set", !lrows.some((x) => x.id.endsWith("jp3")));
check("English product has no language field", lrows.find((x) => x.id.endsWith(":en")) && !lrows.find((x) => x.id.endsWith(":en")).language);
const jpPrev = { "perfect-order": [{ retailer: "Shop", label: "Elite Trainer Box", price: 130, status: "selling", url: "u" }] };
const jpNext = { "perfect-order": jpPrev["perfect-order"], "mega-brave": [{ retailer: "Shop", label: "Booster Box", price: 150, status: "selling", url: "j", language: "Japanese" }, { retailer: "Shop", label: "Booster Pack", price: 9, status: "selling", url: "k", language: "Japanese" }] };
const fa = diffListings(jpPrev, jpNext, "2027-01-01", { languageTracking: true });
check("first AU listing of a Japanese set gives exactly one event", fa.length === 1 && fa[0].type === "firstAU" && fa[0].id === "firstAU|mega-brave" && fa[0].language === "Japanese", JSON.stringify(fa));
check("no first-AU event on the first tracked run", diffListings(jpPrev, jpNext, "2027-01-01", { languageTracking: false }).length === 0);
check("no first-AU event when the set already had listings", diffListings(jpNext, jpNext, "2027-01-02", { languageTracking: true }).length === 0);
const low = lowestPrices({ a: [{ label: "Elite Trainer Box", price: 130, status: "selling", retailer: "X", url: "x" }, { label: "Elite Trainer Box", price: 120, status: "out_of_stock", retailer: "Y", url: "y" }, { label: "Elite Trainer Box", price: 125, status: "preorder", retailer: "Z", url: "z" }, { label: "Some Tin", price: 5, status: "selling", retailer: "Z", url: "z" }] });
check("lowest price ignores sold-out rows and non-standard products", low["a|Elite Trainer Box"].price === 125 && Object.keys(low).length === 1, JSON.stringify(low));
const ls = [{ label: "Elite Trainer Box", price: 100, status: "preorder" }, { label: "Elite Trainer Box", price: 130, status: "preorder" }, { label: "Elite Trainer Box", price: 140, status: "preorder" }, { label: "Elite Trainer Box", price: 150, status: "out_of_stock" }];
check("deal score compares with the middle price", dealFor(ls[0], ls).label === "Great price" && dealFor(ls[3], ls).pct < 0, JSON.stringify([dealFor(ls[0], ls), dealFor(ls[3], ls)]));
check("deal score needs 3 shops", dealFor(ls[0], ls.slice(0, 2)) === null);
const dayN = (n) => new Date(Date.parse("2027-01-01") + n * 864e5).toISOString().slice(0, 10);
const hist = (n, f) => Array.from({ length: n }, (_, i) => [dayN(i), f(i), f(i)]);
const vb = { listings: [{ label: "Elite Trainer Box", price: 100, status: "preorder" }, { label: "Elite Trainer Box", price: 105, status: "preorder" }], kind: "Elite Trainer Box", date: "2027-06-01", today: dayN(60) };
check("verdict: a short history is an early read, not blank", (() => { const v = verdictFor({ ...vb, shopHistory: hist(20, () => 100) }); return v.early === true && v.state !== "gathering"; })());
check("verdict: under two weeks never claims a trend", !/up \d+%|down \d+%/.test(verdictFor({ ...vb, shopHistory: hist(5, (i) => 100 + i * 10) }).reason));
check("verdict: sell-out signal works with almost no history", verdictFor({ ...vb, listings: [{ label: "Elite Trainer Box", price: 100, status: "out_of_stock" }, { label: "Elite Trainer Box", price: 105, status: "out_of_stock" }, { label: "Elite Trainer Box", price: 110, status: "preorder" }], shopHistory: hist(3, () => 100) }).state === "sellout");
check("verdict: rising price means buy now", verdictFor({ ...vb, shopHistory: hist(60, (i) => (i < 40 ? 100 : 100 + (i - 39))) }).state === "buy");
check("verdict: falling price means wait", verdictFor({ ...vb, shopHistory: hist(60, (i) => (i < 30 ? 120 : 120 - (i - 29))) }).state === "wait");
check("verdict: most shops sold out means likely to sell out", verdictFor({ ...vb, listings: [{ label: "Elite Trainer Box", price: 100, status: "out_of_stock" }, { label: "Elite Trainer Box", price: 105, status: "out_of_stock" }, { label: "Elite Trainer Box", price: 110, status: "preorder" }], shopHistory: hist(60, () => 100) }).state === "sellout");
check("verdict: flat prices close to release give no strong signal", verdictFor({ ...vb, date: dayN(70), shopHistory: hist(60, () => 100) }).state === "steady");
const ics = buildIcs(releaseEvents([{ id: "a", name: "A, B", date: "2027-02-05", confirmed: false, language: "Japanese" }, { id: "b", name: "Bad", date: "nope" }]), "t", new Date("2027-01-01T00:00:00Z"));
check("calendar feed has an all-day event with escaping and CRLF", /DTSTART;VALUE=DATE:20270205/.test(ics) && ics.includes("SUMMARY:A\\, B (Japanese)") && ics.includes("\r\n") && !ics.includes("Bad") && ics.startsWith("BEGIN:VCALENDAR"), ics);
check("price targets are cleaned", cleanPriceAlerts([{ releaseId: "r", kind: "Elite Trainer Box", max: "99.999" }, { releaseId: "r", kind: "Bogus", max: 5 }, { releaseId: "r", kind: "Booster Box", max: -1 }]).length === 1);
check("quiet hours handle ranges across midnight", inQuietHours({ on: true, from: "22:00", to: "07:00" }, new Date("2027-01-01T13:00:00Z")) && !inQuietHours({ on: true, from: "22:00", to: "07:00" }, new Date("2027-01-01T00:00:00Z")) && !inQuietHours({ on: false, from: "22:00", to: "07:00" }, new Date("2027-01-01T13:00:00Z")));

check("reseller markup compares eBay median with the cheapest in-stock shop", markupFor(vb.listings, "Elite Trainer Box", { median: 150, count: 5 }).pct === 50 && markupFor(vb.listings, "Booster Box", { median: 150, count: 5 }) === null && markupFor(vb.listings, "Elite Trainer Box", null) === null);
check("verdict: big eBay premium close to release means buy now", verdictFor({ ...vb, date: dayN(70), shopHistory: hist(60, () => 100), ebay: { median: 150, count: 6 } }).state === "buy");
const apiSets = [{ id: "me3", name: "Perfect Order" }, { id: "me1", name: "Mega Evolution" }, { id: "me2", name: "Mega Evolution Phantasmal Flames" }, { id: "x", name: "Mega Evolution Black Star Promos" }, { id: "sv8", name: "Surging Sparks" }];
check("set matching: exact name wins", matchSet("Perfect Order", apiSets) === "me3" && matchSet("Mega Evolution", apiSets) === "me1");
check("set matching: single containing name matches, ambiguous or short does not", matchSet("Surging", apiSets) === null && matchSet("Phantasmal Flames", apiSets) === "me2" && matchSet("Unknown Set", apiSets) === null);
check("card value is the highest market price across finishes", cardUsd({ tcgplayer: { prices: { normal: { market: 1.5 }, holofoil: { market: 12 }, reverseHolofoil: { market: null } } } }) === 12 && cardUsd({}) === null);
const sm = summariseCards([{ name: "A", number: "1", rarity: "Rare", tcgplayer: { prices: { holofoil: { market: 100 } } } }, { name: "B", number: "2", tcgplayer: { prices: { normal: { market: 2 } } } }, { name: "C", number: "3" }], 1.5);
check("singles summary converts to AUD and ignores unpriced cards", sm.cards === 3 && sm.priced === 2 && sm.top[0].aud === 150 && sm.top10 === 153 && sm.over10 === 1, JSON.stringify(sm));
check("favourites match whole words in card names", matchNames(["Team Rocket's Meowth ex", "Mega Sableye ex", "Snorlax", "Mr. Mime"], ["Meowth", "Sableye", "Snom", "Mr. Mime"]).join() === "Meowth,Sableye,Mr. Mime");
check("favourite list is cleaned and de-duplicated", cleanFavourites([" Aron ", "aron", "", "x".repeat(50), 5]).length === 3 && cleanFavourites("no").length === 0 && DEFAULT_FAVOURITES.length === 0);
check("favourite cards come from the full card list", favouriteCards([["Shuppet", "1", "Common", 0.5], ["Pikachu", "2", null, null]], ["Shuppet"]).length === 1);
check("card names reduce to the Pokémon name", baseName("Mega Sableye ex") === "Sableye" && baseName("Team Rocket's Meowth ex") === "Meowth" && baseName("Galarian Meowth V") === "Meowth" && baseName("Psyduck") === "Psyduck");
const sg = buildSuggestions(["Snom", "Spinda", "Shuppet"], [["Mega Sableye ex", "Spinda", "Basic Water Energy 1"]]);
check("suggestions merge the Pokémon list with card names, without duplicates or junk", sg.join() === "Mega Sableye ex".replace("Mega Sableye ex", "Sableye") + ",Shuppet,Snom,Spinda" && !sg.some((n) => /\d/.test(n)), sg.join());
check("search suggests prefix matches first and hides chosen ones", suggest("sn", sg, []).join() === "Snom" && suggest("s", sg, []).length === 0 && suggest("sp", sg, ["Spinda"]).length === 0 && suggest("ud", ["Spinda", "Audino"], []).join() === "Audino");
import { postageFor, withPostage } from "../src/shipping.js";
import { rrpTable, buyFlags, retailVs, shopSpread, chaseOdds, buyNow, packEV, worthOpening, setHighlights, usualPrice, priceVsUsual, openKeepSell } from "../src/guide.js";
import { groupedByKind } from "../src/lib.js";
import { summariseHealth, problemWith } from "../src/health.js";
const T = (h) => new Date(Date.now() - h * 3.6e6).toISOString();
const run = (shopId, ok, h, extra = {}) => ({ source: "catalog-run", shopId, retailer: shopId.toUpperCase(), ok, t: T(h), products: ok ? 100 : 0, matched: ok ? 10 : 0, error: ok ? undefined : "HTTP 403", ...extra });
const hs = summariseHealth([run("a", true, 9), run("a", false, 1), run("b", true, 1), run("c", true, 1), run("d", true, 1)], {});
check("health: newest read decides, last good time kept, broken shops listed first", hs.shops[0].id === "a" && !hs.shops[0].ok && hs.shops[0].lastOkAt && hs.shops[0].error === "HTTP 403" && hs.shops.length === 4, JSON.stringify(hs.shops[0]));
check("health: one broken shop of four is not a problem", problemWith(hs) === null);
const bad = summariseHealth(["a", "b", "c", "d"].map((i, n) => run(i, n > 1, 1)), {});
check("health: half the shops failing is a problem", /2 of 4 shops/.test(problemWith(bad) || ""), problemWith(bad));
const old = summariseHealth(["a", "b", "c", "d"].map((i) => run(i, true, 40)), {});
check("health: no new readings for over a day is a problem", /40 hours/.test(problemWith(old) || ""), problemWith(old));
check("health: no data yet is not a problem", problemWith({ at: null, shops: [] }) === null);
const mixed = groupedByKind([{ label: "Booster Pack", price: 7, status: "selling" }, { label: "Booster Box", price: 200, status: "selling" }, { label: "Elite Trainer Box", price: 90, status: "selling" }, { label: "Elite Trainer Box", price: 80, status: "preorder" }, { label: "Booster Bundle", price: 40, status: "selling" }]);
check("tables group by product type, cheapest first inside each", mixed.map((l) => l.label + l.price).join() === "Elite Trainer Box80,Elite Trainer Box90,Booster Bundle40,Booster Box200,Booster Pack7", mixed.map((l) => l.label + l.price).join());
const mk = (rar, n, price) => Array.from({ length: n }, (_, i) => [`${rar}${i}`, String(i), rar, price]);
const fakeSet = [...mk("Common", 40, 0.3), ...mk("Uncommon", 30, 0.5), ...mk("Rare", 10, 1), ...mk("Double Rare", 10, 2), ...mk("Illustration Rare", 10, 5), ...mk("Ultra Rare", 10, 4), ...mk("Special Illustration Rare", 5, 60), ...mk("Mega Hyper Rare", 1, 200)];
const ev1 = packEV(fakeSet);
check("pack value ignores cards under A$1 and adds hit chances", ev1 && Math.abs(ev1.perPack - (0.0 + 0.0 + (1 - 0.15 - 0.06 - 0.1 - 0.013 - 0.008) * 1 + 0.15 * 2 + 0.1 * 5 + 0.06 * 4 + 0.013 * 60 + 0.008 * 200)) < 0.001, JSON.stringify(ev1));
const wo = worthOpening(fakeSet, "Elite Trainer Box", 100);
check("worth opening scales with pack count and rates the result", wo && wo.packs === 9 && wo.pct === Math.round((ev1.perPack * 9) / 100 * 100) && ["good", "fair", "poor"].includes(wo.state), JSON.stringify(wo));
check("no estimate for sets without card prices or for non-pack products", packEV(fakeSet.map((c) => [c[0], c[1], c[2], null])) === null && worthOpening(fakeSet, "Ultra Premium Collection", 100) === null);
const hl = setHighlights(fakeSet);
check("highlights list the best cards and how top-heavy the set is", hl.top[0].name === "Mega Hyper Rare0" && hl.top.length === 5 && hl.worth10 === 6 && hl.share > 0, JSON.stringify(hl));
const rel = (id, price, lang = "English", date = "2026-10-01") => ({ id, language: lang, date, listings: price ? [{ label: "Elite Trainer Box", price, status: "selling" }] : [] });
const us = usualPrice([rel("a", 100), rel("b", 110), rel("c", 90), rel("d", 500, "Japanese"), rel("me", 130)], { id: "me" }, "Elite Trainer Box", "2026-12-10");
check("usual price is the middle of other recent English sets", us && us.median === 100 && us.sets === 3, JSON.stringify(us));
check("usual price needs at least 3 other sets", usualPrice([rel("a", 100), rel("b", 110)], { id: "me" }, "Elite Trainer Box", "2026-12-10") === null);
check("price vs usual bands", priceVsUsual(90, us).state === "cheap" && priceVsUsual(100, us).state === "normal" && priceVsUsual(110, us).state === "above" && priceVsUsual(125, us).state === "high");
check("open/keep/sell: eBay premium means keep sealed, poor value means singles", openKeepSell({ worth: { state: "poor", pct: 40 }, ebay: { median: 150, count: 5 }, price: 100 }).action === "keep" && openKeepSell({ worth: { state: "poor", pct: 40 }, ebay: null, price: 100 }).action === "singles" && openKeepSell({ worth: null, ebay: null, price: 100 }) === null);
const rvs = (p) => retailVs(p, { ref: 100, source: "Gameology" });
check("price vs RRP bands", rvs(85).state === "below" && rvs(85).pct === -15 && rvs(100).state === "at" && rvs(110).state === "over" && rvs(130).state === "far" && retailVs(5, undefined) === null && rvs(85).note === "listed by Gameology");
const lst = (label, price, was, retailer = "Gameology") => ({ label, price, was, status: "preorder", retailer });
const tbl = rrpTable([
  { id: "a", date: "2027-02-06", language: "English", listings: [lst("Booster Box", 299.95, 324), lst("Elite Trainer Box", 129.95)] },
  { id: "b", date: "2027-05-01", language: "English", listings: [lst("Booster Box", 250), lst("Booster Bundle", 40), lst("Elite Trainer Box", 99)] },
], { forced: ["Gameology"] });
check("RRP comes from the crossed-out price shops print", tbl["a|Booster Box"].ref === 324 && tbl["a|Booster Box"].source === "Gameology");
const early = rrpTable([{ id: "a", date: "2027-02-06", language: "English", listings: [lst("Booster Box", 299.95, 324)] }, { id: "old", date: "2026-03-01", language: "English", listings: [lst("Booster Box", 300)] }], { forced: ["Gameology"] });
check("earlier sets (priced lower) get no per-pack RRP", !early["old|Booster Box"], JSON.stringify(early));
check("boxes and bundles without a listed RRP use the per-pack RRP, ETBs get none", tbl["b|Booster Box"].ref === 324 && tbl["b|Booster Bundle"].ref === 54 && tbl["b|Booster Box"].source === "per pack" && !tbl["a|Elite Trainer Box"] && !tbl["b|Elite Trainer Box"], JSON.stringify(tbl));
const flags = buyFlags({ id: "a", listings: [lst("Booster Box", 280, 324), lst("Elite Trainer Box", 129.95)] }, { "a|Booster Box": { ref: 324, source: "Gameology" } }, null);
check("buy flags list the products that earn one", flags.length === 1 && flags[0].kind === "Booster Box" && flags[0].pct === -14, JSON.stringify(flags));
const spread = shopSpread([{ label: "Booster Box", price: 200, status: "selling" }, { label: "Booster Box", price: 240, status: "preorder" }, { label: "Booster Box", price: 999, status: "out_of_stock" }, { label: "Elite Trainer Box", price: 90, status: "selling" }], "Booster Box");
check("shop spread covers only shops that have it", spread.low === 200 && spread.high === 240 && spread.avg === 220 && spread.shops === 2);
const odds = chaseOdds(fakeSet, "Booster Box");
check("chase odds: rarer cards are less likely, a box beats a pack", odds[0].name === "Mega Hyper Rare0" && odds[0].chance > 20 && odds[0].chance < 30 && chaseOdds(fakeSet, "Booster Pack")[0].chance < 1.5 && chaseOdds(fakeSet, "Tin") === null, JSON.stringify(odds));
check("buy now: other sets alone are not enough", buyNow({ vsRetail: { pct: -5, ref: 100 }, vsUsual: { pct: -30 }, worth: { ratio: 0.5, pct: 50 } }) === null);
const bn = buyNow({ vsRetail: { pct: -15, ref: 100, note: "listed by X" }, vsUsual: null, worth: null, preorder: true });
check("buy now: a clear store-price discount counts, even at one shop, with a preorder warning", bn && bn.kind === "buy" && bn.text.includes("15% under the RRP (A$100, listed by X)") && bn.text.includes("Preorder prices can still change"), JSON.stringify(bn));
check("buy now: cards worth the price count", buyNow({ vsRetail: null, vsUsual: null, worth: { ratio: 1.1, pct: 110 } }).kind === "buy");
const priceChk = { at: "2026-12-12T00:00:00Z", shops: { A: { checked: 2, matched: 0, off: [{ feed: 208, page: 299.95 }], unread: 0, state: "wrong" } } };
const hc = summariseHealth([run("a", true, 1, { retailer: "A" }), run("b", true, 1), run("c", true, 1), run("d", true, 1)].map((o, i) => (i === 0 ? { ...o, retailer: "A" } : o)), { priceCheck: priceChk });
check("health: a shop whose price differs from its page is reported", /A shows a different price/.test(problemWith(hc) || "") && hc.shops.find((s) => s.retailer === "A").check.state === "wrong", problemWith(hc));
const mkRel = (id, shop, kind, price, was) => ({ id, date: "2027-02-06", language: "English", listings: [{ label: kind, price, was, retailer: shop, status: "selling" }] });
const consistent = ["a", "b", "c"].map((id) => mkRel(id, "Honest Shop", "Booster Box", 280, 324));
const messy = [mkRel("m1", "Messy Shop", "Booster Box", 200, 349.99), mkRel("m2", "Messy Shop", "Booster Bundle", 40, 304.99), mkRel("m3", "Messy Shop", "Booster Box", 250, 400)];
const auto = rrpTable([...consistent, ...messy]);
check("a shop whose crossed-out prices agree per pack is trusted automatically", auto["a|Booster Box"] && auto["a|Booster Box"].source === "Honest Shop" && auto["a|Booster Box"].ref === 324, JSON.stringify(auto));
check("a shop whose crossed-out prices are all over the place is not", !Object.values(auto).some((v) => v.source === "Messy Shop"), JSON.stringify(auto));
check("a hand-entered RRP wins", rrpTable(consistent, { overrides: { "a|Booster Box": 310, "a|Elite Trainer Box": 100 } })["a|Booster Box"].ref === 310 && rrpTable(consistent, { overrides: { "a|Elite Trainer Box": 100 } })["a|Elite Trainer Box"].source === "entered");
const SH = { A: { flat: 10, freeOver: 250 }, B: { flat: null, freeOver: 175 }, C: { flat: 9, freeOver: null } };
check("postage: flat under the limit, free over it, unknown when not stated", postageFor("A", 100, SH).cost === 10 && postageFor("A", 250, SH).cost === 0 && postageFor("B", 100, SH).cost === null && /free over A\$175/.test(postageFor("B", 100, SH).text) && postageFor("C", 500, SH).cost === 9 && postageFor("Z", 50, SH).cost === null);
const wp = withPostage([{ retailer: "A", price: 100, label: "x" }, { retailer: "A", price: 300, label: "x" }, { retailer: "Z", price: 80, label: "x" }], SH);
check("with postage: price becomes the delivered price, shelf price is kept", wp[0].price === 110 && wp[0].shelf === 100 && wp[1].price === 300 && wp[2].price === 80 && wp[2].post.cost === null);
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
