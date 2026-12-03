// Pure helpers for the scraper. No network here, so everything can be tested offline.

export const USER_AGENT = "ReleaseRadarBot/0.1 (+https://pokpok-murex.vercel.app)";
const BOT_TOKEN = "releaseradarbot";

// ---------- robots.txt ----------

export function parseRobots(text) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const field = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (field === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [], delay: null };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (field === "allow" || field === "disallow") {
      if (value !== "") cur.rules.push({ allow: field === "allow", pattern: value }); // empty Disallow = allow all
    } else if (field === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) cur.delay = n;
    }
  }
  return groups;
}

export function rulesFor(groups, token = BOT_TOKEN) {
  const specific = groups.filter((g) => g.agents.includes(token));
  const pick = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  return {
    rules: pick.flatMap((g) => g.rules),
    delay: pick.reduce((max, g) => (g.delay == null ? max : Math.max(max ?? 0, g.delay)), null),
  };
}

function patternToRegex(pattern) {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp("^" + source + (anchored ? "$" : ""));
}

// Longest matching rule wins; on a tie, Allow wins. No matching rule means allowed.
export function isAllowed(rules, pathWithQuery) {
  let best = null;
  for (const r of rules) {
    if (!patternToRegex(r.pattern).test(pathWithQuery)) continue;
    const len = r.pattern.replace(/\*/g, "").length;
    if (!best || len > best.len || (len === best.len && r.allow && !best.allow)) best = { len, allow: r.allow };
  }
  return best ? best.allow : true;
}

// ---------- reading a product page ----------

function mapAvailability(value) {
  const v = String(value || "").toLowerCase().replace(/[^a-z]/g, "");
  if (/preorder|presale/.test(v)) return "preorder";
  if (/soldout|discontinued/.test(v)) return "sold_out_final";
  if (/outofstock/.test(v)) return "out_of_stock";
  if (/instock|limitedavailability|onlineonly|instoreonly/.test(v)) return "selling";
  return "unknown";
}

function collect(node, out) {
  if (Array.isArray(node)) {
    node.forEach((n) => collect(n, out));
  } else if (node && typeof node === "object") {
    out.push(node);
    if (node["@graph"]) collect(node["@graph"], out);
  }
}

// schema.org Product markup: the most reliable source for price and availability.
export function parseJsonLd(html) {
  const nodes = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      collect(JSON.parse(m[1].trim()), nodes);
    } catch {
      /* ignore a malformed block */
    }
  }
  for (const node of nodes) {
    const types = [].concat(node["@type"] || []).map(String);
    if (!types.some((t) => /^product$/i.test(t))) continue;
    const offers = [].concat(node.offers || []).flatMap((o) => (o && o.offers ? [].concat(o.offers) : [o]));
    for (const o of offers) {
      if (!o) continue;
      const price = Number(String(o.price ?? o.lowPrice ?? "").replace(/,/g, ""));
      const status = mapAvailability(o.availability);
      const base = { currency: o.priceCurrency || null, status, name: node.name || null, method: "json-ld" };
      if (Number.isFinite(price) && price > 0) return { ...base, price };
      if (status !== "unknown") return { ...base, price: null };
    }
  }
  return null;
}

// Page text and meta tags are deliberately not used: menus and banners say "pre-order" on every page,
// and one shop's meta price disagreed with the price on its own page.
export function parseProduct(html) {
  return parseJsonLd(html) || { price: null, currency: null, status: "unknown", method: "none" };
}

// ---------- Shopify shops: /products/<handle>.js is the same data their own themes read ----------

export function shopifyUrl(url) {
  const u = new URL(url);
  u.hash = "";
  u.search = "";
  u.pathname = u.pathname.replace(/\/+$/, "").replace(/\.js$/, "") + ".js";
  return u;
}

function toDollars(v) {
  if (typeof v === "number") return Number.isInteger(v) ? v / 100 : v; // .js gives whole cents
  const s = String(v ?? "").trim();
  if (!s) return NaN;
  return s.includes(".") ? Number(s) : Number(s) / 100;
}

// The currency is not in the data, so the target file states it (the shops are .com.au).
export function parseShopifyJs(text, currency = null) {
  let p;
  try {
    p = JSON.parse(text);
  } catch {
    return null;
  }
  const variants = Array.isArray(p && p.variants) ? p.variants : [];
  const priced = variants
    .map((v) => ({ price: toDollars(v.price), available: v.available === true }))
    .filter((v) => Number.isFinite(v.price) && v.price > 0);
  if (!priced.length) return null;
  const inStock = priced.filter((v) => v.available);
  const pool = inStock.length ? inStock : priced;
  const price = Math.round(Math.min(...pool.map((v) => v.price)) * 100) / 100;
  const preorder = /pre-?order/i.test(`${[].concat(p.tags || []).join(" ")} ${p.title || ""}`);
  const status = inStock.length ? (preorder ? "preorder" : "selling") : "out_of_stock";
  return { price, currency, status, name: p.title || null, method: "shopify-js" };
}

export function pageTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 120) : null;
}

// ---------- turning observations into what the site shows ----------

export const brisbaneDate = (iso) => new Date(Date.parse(iso) + 10 * 3600 * 1000).toISOString().slice(0, 10);

export function buildListings(observations, targets) {
  const latest = new Map();
  for (const o of observations) if (o.ok) latest.set(o.id, o); // later lines win
  const byRelease = {};
  for (const t of targets) {
    const o = latest.get(t.id);
    if (!o) continue;
    const price = o.currency && o.currency !== "AUD" ? null : o.price;
    if (price == null && o.status === "unknown") continue; // nothing useful to show
    (byRelease[t.releaseId] ||= []).push({
      retailer: t.retailer,
      label: t.label || null,
      price,
      status: o.status,
      checked: brisbaneDate(o.t),
      url: t.url,
    });
  }
  return byRelease;
}
