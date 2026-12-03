// Offline tests for the scraper's parsing, robots.txt and listing logic. Run: npm run test:scrape
import { classify, matchRelease, parseCatalog, extractProducts, buildCatalogListings } from "./lib/catalog-lib.mjs";
import { tokenRequest, searchUrl, summariseListings } from "./lib/ebay-lib.mjs";
import { toISO, parseExpansionRows, compareDates } from "./lib/dates-lib.mjs";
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

// release date cross-check
const wiki = `<table><tr><th>Set no.</th><th>Name</th><th>Release date</th></tr>
<tr><td>ME3</td><td><a>Mega Evolution—Perfect Order</a></td><td>Main Series Expansion</td><td>March 27<sup>[1]</sup>, 2026</td></tr>
<tr><td>ME2.5</td><td>Mega Evolution&#8212;Ascended Heroes</td><td>Special Expansion</td><td>January 30, 2026</td></tr>
<tr><td>ME9</td><td>Mega Evolution—Brand New Set</td><td>December 11, 2026</td></tr>
<tr><td>X</td><td>No date here</td><td>TBA</td></tr></table>`;
check("toISO", toISO("January 5, 2026") === "2026-01-05" && toISO("September 2025") === null);
const wrows = parseExpansionRows(wiki);
check("expansion rows parsed", wrows.length === 3 && wrows[0].date === "2026-03-27" && /Perfect Order/.test(wrows[0].name), JSON.stringify(wrows));
const cmp = compareDates(wrows, [{ id: "po", date: "2026-03-20", keywords: ["perfect order"] }, { id: "ah", date: "2026-01-30", keywords: ["ascended heroes"] }], "2026-12-03");
check("date mismatch reported, match not", cmp.mismatches.length === 1 && cmp.mismatches[0].id === "po" && cmp.mismatches[0].theirs === "2026-03-27", JSON.stringify(cmp));
check("upcoming unknown sets reported", cmp.unknown.length === 1 && cmp.unknown[0].date === "2026-12-11");

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
