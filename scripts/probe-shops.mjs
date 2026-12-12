// One-off helper: checks which candidate AU shops can be read the polite way (public catalogue feeds).
// Run from the "Probe shops" workflow. It only prints; it changes nothing.
import { USER_AGENT } from "./lib/scrape-lib.mjs";

const candidates = (process.env.DOMAINS || "").split(/[\s,]+/).filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, extra = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json,text/plain,*/*", ...extra }, signal: ctl.signal, redirect: "follow" });
    return { status: res.status, type: res.headers.get("content-type") || "", text: (await res.text()).slice(0, 3_000_000), url: res.url };
  } catch (e) {
    return { status: 0, type: "", text: "", error: e.name };
  } finally {
    clearTimeout(t);
  }
}
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const pokey = (t) => /pok[eé]mon|pok[eé]/i.test(t || "");

// "ship:shop.example" prints the shipping wording from the shop's policy pages.
for (const d of candidates.filter((c) => c.startsWith("ship:"))) {
  const origin = `https://${d.slice(5)}`;
  for (const path of ["/policies/shipping-policy", "/pages/shipping", "/pages/shipping-policy", "/pages/shipping-information", "/pages/delivery"]) {
    const r = await get(origin + path, {});
    if (r.status === 200 && r.text.length > 500) {
      const text = r.text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#\d+;/g, " ").replace(/\s+/g, " ");
      const bits = text.match(/[^.]{0,120}(free|flat|\$\s?\d)[^.]{0,160}\./gi) || [];
      console.log(JSON.stringify({ ship: d.slice(5), path, bits: bits.slice(0, 9).map((b) => b.trim()) }));
      break;
    }
    await sleep(2500);
  }
  await sleep(3000);
}
for (const d of candidates.filter((c) => c.startsWith("http"))) {
  // A full product address: print the raw variants so prices can be checked by eye.
  const base = d.replace(/\/?(\.json)?$/, ".json");
  for (const [name, url, hdr] of [
    ["plain", base, {}],
    ["query", `${base}?currency=AUD&country=AU`, {}],
    ["cookie", base, { Cookie: "cart_currency=AUD; localization=AU" }],
    ["both", `${base}?currency=AUD&country=AU`, { Cookie: "cart_currency=AUD; localization=AU" }],
    ["lang", base, { "Accept-Language": "en-AU,en;q=0.9", Cookie: "localization=AU" }],
  ]) {
    const x = await get(url, hdr);
    const pj = json(x.text);
    console.log(JSON.stringify({ variantTest: name, d, prices: pj && pj.product ? pj.product.variants.map((v) => v.price) : x.status }));
    await sleep(3000);
  }
  const r = await get(base);
  const j = json(r.text);
  const p = j && j.product;
  console.log(JSON.stringify(p ? { url: d, title: p.title, tags: p.tags, variants: (p.variants || []).map((v) => ({ title: v.title, price: v.price, compare: v.compare_at_price, available: v.available, qty: v.inventory_quantity, policy: v.inventory_policy })) } : { url: d, status: r.status }));
  await sleep(3000);
}
for (const d of candidates.filter((c) => !c.startsWith("http"))) {
  const o = `https://${d}`;
  const out = { domain: d };
  const rb = await get(`${o}/robots.txt`);
  out.robots = rb.status || rb.error;
  out.robotsBlocksJson = /Disallow:\s*\/(\*|products\.json|collections)/i.test(rb.text) ? "check" : "no";
  await sleep(3000);
  for (const path of ["/collections/pokemon", "/collections/pokemon-tcg", "/collections/pokemon-cards", "/collections/trading-cards", "/collections/all"]) {
    const r = await get(`${o}${path}/products.json?limit=250`);
    const j = json(r.text);
    if (j && Array.isArray(j.products)) {
      const p = j.products;
      out.shopify = out.shopify || [];
      out.shopify.push({ path, products: p.length, pokemon: p.filter((x) => pokey(x.title) || pokey(x.product_type) || (x.tags || []).some?.(pokey)).length, sample: p.slice(0, 2).map((x) => x.title) });
      if (p.length > 0 && path !== "/collections/all") break;
    } else if (r.status && r.status !== 404) {
      out.shopify = out.shopify || [];
      out.shopify.push({ path, status: r.status });
    }
    await sleep(3000);
  }
  const w = await get(`${o}/wp-json/wc/store/v1/products?search=pokemon&per_page=20`);
  const wj = json(w.text);
  if (Array.isArray(wj)) out.woo = { count: wj.length, sample: wj.slice(0, 3).map((x) => ({ name: x.name, price: x.prices?.price, minor: x.prices?.currency_minor_unit, inStock: x.is_in_stock })) };
  else out.woo = w.status || w.error;
  console.log(JSON.stringify(out));
  await sleep(3000);
}
