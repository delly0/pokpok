// Offline tests for the scraper's parsing, robots.txt and listing logic. Run: npm run test:scrape
import { classify, matchRelease, parseCatalog, extractProducts, buildCatalogListings } from "./lib/catalog-lib.mjs";
import { tokenRequest, searchUrl, summariseListings } from "./lib/ebay-lib.mjs";
import { toISO, parseExpansionRows, compareDates } from "./lib/dates-lib.mjs";
import { diffListings, diffReleases, mergeEvents } from "./lib/events-lib.mjs";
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

User-agent: ReleaseRadarBot
Disallow: /blocked
`;
const g = parseRobots(robots);
const star = rulesFor(g, "someotherbot");
check("default group applies to other bots", !isAllowed(star.rules, "/cart/x") && isAllowed(star.rules, "/product/1"));
check("longer Allow beats shorter Disallow", isAllowed(star.rules, "/cart/public/page"));
check("wildcard rule blocks query", !isAllowed(star.rules, "/p?sort=price") && isAllowed(star.rules, "/p?colour=red"));
check("$ anchors the end", !isAllowed(star.rules, "/private") && isAllowed(star.rules, "/private/page"));
check("crawl-delay read", star.delay === 10);
const mine = rulesFor(g, "releaseradarbot");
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

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
