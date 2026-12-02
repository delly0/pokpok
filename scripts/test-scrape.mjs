// Offline tests for the scraper's parsing, robots.txt and listing logic. Run: npm run test:scrape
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

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
