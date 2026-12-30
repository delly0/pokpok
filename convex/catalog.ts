// Public, read-only queries the site subscribes to. Nothing personal is exposed here.
import { v } from "convex/values";
import { query } from "./_generated/server";
import { addDays, getMeta, todayAU } from "./lib";

// Upcoming and just-released sets, English and Japanese, soonest first.
export const upcoming = query({
  args: {},
  handler: async (ctx) => {
    const from = addDays(todayAU(), -21);
    const rows = await ctx.db.query("sets").withIndex("by_date", (q) => q.gte("releaseDate", from)).collect();
    return rows.filter((s) => s.kind !== "promo").map(({ keywords, weak, ...s }) => s);
  },
});

// Sets you can buy from now: anything Australian shops list, plus sets from the last 18 months.
export const activeSets = query({
  args: {},
  handler: async (ctx) => {
    const now = todayAU();
    const from = addDays(now, -1100); // the same window ingest.matchSets uses, so every set with shop items shows
    const rows = await ctx.db.query("sets").withIndex("by_date", (q) => q.gte("releaseDate", from)).order("desc").collect();
    const recent = addDays(now, -540);
    return rows
      .filter((s) => (s.items ?? 0) > 0 || (s.kind !== "promo" && s.kind !== "deck" && s.releaseDate >= recent && s.releaseDate <= now))
      .map(({ keywords, weak, ...s }) => s);
  },
});

// Every set, for browsing cards and the collection (light rows only).
export const allSets = query({
  args: { lang: v.union(v.literal("en"), v.literal("ja")) },
  handler: async (ctx, { lang }) => {
    const rows = await ctx.db.query("sets").withIndex("by_date").order("desc").collect();
    return rows
      .filter((s) => s.lang === lang && s.kind !== "promo")
      .map((s) => ({ key: s.key, name: s.name, code: s.code, lang: s.lang, releaseDate: s.releaseDate, cardCount: s.cardCount, kind: s.kind, topCards: s.topCards }));
  },
});

export const set = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const s = await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (!s) return null;
    const { keywords, weak, ...rest } = s;
    return rest;
  },
});

export const cards = query({
  args: { setKey: v.string() },
  handler: async (ctx, { setKey }) =>
    (await ctx.db.query("cards").withIndex("by_set", (q) => q.eq("setKey", setKey)).collect()).map((c) => ({
      productId: c.productId,
      name: c.name,
      number: c.number,
      rarity: c.rarity,
      image: c.image,
      aud: c.aud,
    })),
});

export const card = query({
  args: { productId: v.number() },
  handler: async (ctx, { productId }) => {
    const c = await ctx.db.query("cards").withIndex("by_product", (q) => q.eq("productId", productId)).first();
    if (!c) return null;
    const h = await ctx.db.query("cardHistory").withIndex("by_product", (q) => q.eq("productId", productId)).first();
    return { ...c, history: h?.points ?? [] };
  },
});

export const items = query({
  args: { setKey: v.string() },
  handler: async (ctx, { setKey }) => {
    const rows = await ctx.db.query("items").withIndex("by_set", (q) => q.eq("setKey", setKey)).collect();
    const out = [];
    for (const it of rows) {
      const h = await ctx.db.query("itemHistory").withIndex("by_item", (q) => q.eq("itemKey", it.key)).first();
      out.push({ ...it, spark: (h?.points ?? []).slice(-30).map((p) => p.avg) });
    }
    return out;
  },
});

export const item = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const it = await ctx.db.query("items").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (!it) return null;
    const offers = (await ctx.db.query("offers").withIndex("by_item", (q) => q.eq("itemKey", key)).collect()).filter((o) => !o.gone);
    const h = await ctx.db.query("itemHistory").withIndex("by_item", (q) => q.eq("itemKey", key)).first();
    const rank = (s: string) => (s === "selling" ? 0 : s === "preorder" ? 1 : 2);
    offers.sort((a, b) => rank(a.status) - rank(b.status) || a.price - b.price);
    const set = await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", it.setKey)).unique();
    // Packs in the product as the shops state it (shared/facts.ts), for the ripped value.
    const facts = await ctx.db.query("itemFacts").withIndex("by_item", (q) => q.eq("itemKey", key)).first();
    return {
      ...it,
      setName: set?.name ?? "",
      offers,
      history: h?.points ?? [],
      packs: facts ? { packs: facts.packs, sure: facts.packsSure, special: facts.special } : null,
    };
  },
});

// Every current listing in a set, for comparing the price per pack (shared/value.ts).
export const setOffers = query({
  args: { setKey: v.string() },
  handler: async (ctx, { setKey }) => {
    const items = await ctx.db.query("items").withIndex("by_set", (q) => q.eq("setKey", setKey)).collect();
    const out = [];
    for (const it of items) {
      const offers = await ctx.db.query("offers").withIndex("by_item", (q) => q.eq("itemKey", it.key)).collect();
      for (const o of offers) {
        if (o.gone) continue;
        const { itemKey, kind, name, title, shopId, retailer, url, price, status } = o;
        out.push({ itemKey, kind, name, title, shopId, retailer, url, price, status });
      }
    }
    return out;
  },
});

// Card search. Each hit carries what a result row needs: picture, card name, set name, number, price.
export const searchCards = query({
  args: { q: v.string(), lang: v.optional(v.union(v.literal("en"), v.literal("ja"))) },
  handler: async (ctx, { q, lang }) => {
    const text = q.trim();
    if (text.length < 2) return [];
    const rows = await ctx.db
      .query("cards")
      .withSearchIndex("search_name", (s) => (lang ? s.search("name", text).eq("lang", lang) : s.search("name", text)))
      .take(40);
    return rows.map((c) => ({
      productId: c.productId,
      name: c.name,
      number: c.number,
      rarity: c.rarity,
      image: c.image,
      aud: c.aud,
      setKey: c.setKey,
      setName: c.setName,
      lang: c.lang,
    }));
  },
});

export const health = query({
  args: {},
  handler: async (ctx) => ({
    shops: (await ctx.db.query("shopRuns").collect()).sort((a, b) => a.retailer.localeCompare(b.retailer)),
    fx: await getMeta(ctx, "fx"),
    catalogAt: await getMeta(ctx, "catalogAt"),
    shopsAt: await getMeta(ctx, "shopsAt"),
  }),
});

export const feed = query({
  args: {},
  handler: async (ctx) => (await ctx.db.query("events").withIndex("by_at").order("desc").take(40)).map(({ dedupe, ...e }) => e),
});

// What the forecasting model learns from: one light row per item, derived by the scraper (shared/facts.ts).
export const factsExport = query({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("itemFacts").collect()).map((f) => ({
      itemKey: f.itemKey,
      setKey: f.setKey,
      rrp: f.rrp,
      rrpSure: f.rrpSure,
      packs: f.packs,
      special: f.special,
      oop: f.oop,
      oopSince: f.oopSince ?? null,
      reprints: f.reprints.length,
      releaseDate: f.releaseDate,
      firstSeen: f.firstSeen,
    })),
});

// Australian shop prices, one light row per item, for the forecasting model's pass-through study (model/au.py). Paged: a page of
// items at a time, so no single call grows too large.
export const auHistoryExport = query({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("itemHistory").paginate({ numItems: 40, cursor });
    return { rows: page.page.map((h) => ({ itemKey: h.itemKey, points: h.points.map((p) => [p.d, p.avg, p.low, p.shops]) })), next: page.isDone ? null : page.continueCursor };
  },
});

// The model's price outlook for one item. Hidden once it is more than ten days old, so a stalled job never shows stale advice.
export const forecast = query({
  args: { itemKey: v.string() },
  handler: async (ctx, { itemKey }) => {
    const f = await ctx.db.query("forecasts").withIndex("by_item", (q) => q.eq("itemKey", itemKey)).first();
    if (!f || f.asOf < addDays(todayAU(), -10)) return null;
    const { _id, _creationTime, ...rest } = f;
    return rest;
  },
});
