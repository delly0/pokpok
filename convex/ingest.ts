// Writes from the scheduled runs. Every function needs the shared secret (see lib.guard).
import { ConvexError, v } from "convex/values";
import { deriveItemFacts } from "../shared/facts";
import { SHOPS } from "../shared/shops";
import { typicalPrice } from "../shared/text";
import { mutation, query } from "./_generated/server";
import { shouldSell } from "../shared/advice";
import { addDays, aud, emit, getMeta, guard, setMeta, todayAU } from "./lib";

const HISTORY_DAYS = 730;
const TRACK_CARD_FROM_AUD = 2; // cheaper cards get no price history: thousands of rows that never move

export const setFx = mutation({
  args: { secret: v.string(), usdAud: v.number(), date: v.string() },
  handler: async (ctx, { secret, usdAud, date }) => {
    guard(secret);
    await setMeta(ctx, "fx", { usdAud, date });
  },
});

export const upsertSets = mutation({
  args: { secret: v.string(), rows: v.array(v.any()) },
  handler: async (ctx, { secret, rows }) => {
    guard(secret);
    let added = 0;
    for (const r of rows) {
      const cur = await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", r.key)).unique();
      if (!cur) {
        await ctx.db.insert("sets", r);
        added++;
        // The same set may already be listed from an announcement; the real entry takes over its watchers.
        const twinKey = `${r.lang}:s:${String(r.keywords[0] ?? "").replace(/ /g, "-")}`;
        const twin = await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", twinKey)).unique();
        if (twin) {
          for (const w of await ctx.db.query("watches").withIndex("by_key", (q) => q.eq("kind", "set").eq("key", twinKey)).collect()) {
            await ctx.db.patch(w._id, { key: r.key });
          }
          // Shop items found under the announcement move too, with their listings, price history, alerts and owned copies.
          for (const it of await ctx.db.query("items").withIndex("by_set", (q) => q.eq("setKey", twinKey)).collect()) {
            const newKey = r.key + it.key.slice(twinKey.length);
            await ctx.db.patch(it._id, { key: newKey, setKey: r.key });
            for (const o of await ctx.db.query("offers").withIndex("by_item", (q) => q.eq("itemKey", it.key)).collect()) {
              await ctx.db.patch(o._id, { itemKey: newKey, setKey: r.key });
            }
            for (const h of await ctx.db.query("itemHistory").withIndex("by_item", (q) => q.eq("itemKey", it.key)).collect()) {
              await ctx.db.patch(h._id, { itemKey: newKey });
            }
            for (const w of await ctx.db.query("watches").withIndex("by_key", (q) => q.eq("kind", "item").eq("key", it.key)).collect()) {
              await ctx.db.patch(w._id, { key: newKey });
            }
            for (const c of await ctx.db.query("collection").withIndex("by_key", (q) => q.eq("kind", "item").eq("key", it.key)).collect()) {
              await ctx.db.patch(c._id, { key: newKey, setKey: r.key });
            }
          }
          await ctx.db.patch((await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", r.key)).unique())!._id, { items: twin.items, inStock: twin.inStock, fromAud: twin.fromAud });
          await ctx.db.delete(twin._id);
          continue;
        }
        // A set appearing for the first time, with a date ahead, is an announcement.
        if (r.kind !== "promo" && r.releaseDate >= todayAU() && (await getMeta(ctx, "catalogAt"))) {
          await emit(ctx, {
            type: "announced",
            setKey: r.key,
            title: `New set: ${r.name}`,
            body: `${r.lang === "ja" ? "Japanese" : "English"} release on ${r.releaseDate}.`,
            dedupe: `announced:${r.key}`,
          });
        }
      } else {
        if (cur.releaseDate !== r.releaseDate && r.releaseDate >= todayAU()) {
          await emit(ctx, {
            type: "dateChange",
            setKey: r.key,
            title: `${r.name}: release date moved`,
            body: `Now ${r.releaseDate} (was ${cur.releaseDate}).`,
            dedupe: `date:${r.key}:${r.releaseDate}`,
          });
        }
        await ctx.db.patch(cur._id, { name: r.name, code: r.code, releaseDate: r.releaseDate, keywords: r.keywords, weak: r.weak, kind: r.kind });
      }
    }
    await setMeta(ctx, "catalogAt", Date.now());
    return { added };
  },
});

// Announced sets (from Serebii) that card databases do not list yet. They get a key of their own
// ("en:s:<name>") until the real entry arrives and replaces them.
export const upsertAnnounced = mutation({
  args: { secret: v.string(), lang: v.union(v.literal("en"), v.literal("ja")), rows: v.array(v.object({ name: v.string(), date: v.string(), key: v.string() })) },
  handler: async (ctx, { secret, lang, rows }) => {
    guard(secret);
    const known = await ctx.db.query("sets").withIndex("by_date", (q) => q.gte("releaseDate", addDays(todayAU(), -400))).collect();
    const names = new Set(known.filter((s) => s.lang === lang && !s.key.includes(":s:")).flatMap((s) => s.keywords));
    const first = !(await getMeta(ctx, `announcedAt:${lang}`));
    let added = 0;
    for (const r of rows) {
      if (names.has(r.key)) continue;
      const key = `${lang}:s:${r.key.replace(/ /g, "-")}`;
      const cur = await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", key)).unique();
      if (cur) {
        if (cur.releaseDate !== r.date) {
          await emit(ctx, { type: "dateChange", setKey: key, title: `${r.name}: release date moved`, body: `Now ${r.date} (was ${cur.releaseDate}).`, dedupe: `date:${key}:${r.date}` });
          await ctx.db.patch(cur._id, { releaseDate: r.date });
        }
        continue;
      }
      await ctx.db.insert("sets", { key, lang, groupId: 0, name: r.name, code: "", releaseDate: r.date, keywords: [r.key], weak: false, kind: "main" });
      added++;
      if (!first && r.date >= todayAU()) {
        await emit(ctx, { type: "announced", setKey: key, title: `New set: ${r.name}`, body: `${lang === "ja" ? "Japanese" : "English"} release on ${r.date}.`, dedupe: `announced:${key}` });
      }
    }
    await setMeta(ctx, `announcedAt:${lang}`, Date.now());
    return { added };
  },
});

// Which sets get their cards refreshed every day: upcoming, recent, and anything you collect or watch.
export const setsToSync = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    guard(secret);
    const now = todayAU();
    const rows = await ctx.db.query("sets").withIndex("by_date", (q) => q.gte("releaseDate", addDays(now, -540))).collect();
    const keys = new Set(rows.filter((s) => s.kind !== "promo" && s.releaseDate <= addDays(now, 60)).map((s) => s.key));
    for (const c of await ctx.db.query("collection").collect()) keys.add(c.setKey);
    for (const w of await ctx.db.query("watches").collect()) if (w.kind === "set") keys.add(w.key);
    return [...keys].filter((k) => !k.includes(":s:")); // announced-only sets have no card list yet
  },
});

// Sets shop titles are matched against: the last three years plus everything upcoming.
export const matchSets = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    guard(secret);
    const rows = await ctx.db.query("sets").withIndex("by_date", (q) => q.gte("releaseDate", addDays(todayAU(), -1100))).collect();
    return rows.filter((s) => s.kind !== "promo" && s.keywords.length).map((s) => ({ key: s.key, lang: s.lang, keywords: s.keywords, weak: s.weak }));
  },
});

// Cards (in chunks) and sealed reference prices for one set. Prices arrive already converted to AUD.
export const saveCards = mutation({
  args: { secret: v.string(), setKey: v.string(), cards: v.array(v.any()), sealed: v.array(v.any()), total: v.number(), last: v.boolean() },
  handler: async (ctx, { secret, setKey, cards, sealed, total, last }) => {
    guard(secret);
    const set = await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", setKey)).unique();
    if (!set) throw new Error(`Unknown set ${setKey}`);
    const d = todayAU();
    for (const c of cards) {
      const cur = await ctx.db.query("cards").withIndex("by_product", (q) => q.eq("productId", c.productId)).first();
      // aud is always written, so a card that lost its market price has the old one cleared.
      const row = { ...c, aud: typeof c.aud === "number" ? c.aud : undefined, setKey, setName: set.name, lang: set.lang };
      if (cur) await ctx.db.patch(cur._id, row);
      else await ctx.db.insert("cards", row);
      if (typeof c.aud === "number" && c.aud >= TRACK_CARD_FROM_AUD) {
        const h = await ctx.db.query("cardHistory").withIndex("by_product", (q) => q.eq("productId", c.productId)).first();
        const points = (h?.points ?? []).filter((p) => p.d !== d);
        points.push({ d, aud: c.aud });
        if (h) await ctx.db.patch(h._id, { points: points.slice(-HISTORY_DAYS) });
        else await ctx.db.insert("cardHistory", { productId: c.productId, points });
        // Price target on a watched card.
        const w = await ctx.db.query("watches").withIndex("by_key", (q) => q.eq("kind", "card").eq("key", String(c.productId))).first();
        if (w?.targetAud && c.aud <= w.targetAud) {
          await emit(ctx, {
            type: "target",
            setKey,
            cardId: c.productId,
            title: `${c.name} is ${aud(c.aud)}`,
            body: `At or under your ${aud(w.targetAud)} target (${set.name} ${c.number}).`,
            url: c.url,
            dedupe: `target:card:${c.productId}:${w.targetAud}:${d.slice(0, 7)}`,
          });
        }
      }
    }
    // TCGplayer's sealed prices are kept on the matching item as a reference line ("US market").
    for (const s of sealed) {
      if (!s.standard || typeof s.aud !== "number") continue;
      const key = `${setKey}|${s.kindSlug}`;
      const it = await ctx.db.query("items").withIndex("by_key", (q) => q.eq("key", key)).unique();
      if (it) await ctx.db.patch(it._id, { usAud: s.aud, image: it.image ?? s.image });
    }
    if (last) {
      const all = await ctx.db.query("cards").withIndex("by_set", (q) => q.eq("setKey", setKey)).collect();
      const top = all.filter((c) => c.aud).sort((a, b) => (b.aud ?? 0) - (a.aud ?? 0)).slice(0, 3).map((c) => c.image);
      await ctx.db.patch(set._id, { cardCount: total, cardsSyncedAt: Date.now(), topCards: top });
    }
  },
});

// One shop's catalogue after a run. Compares with what the shop listed before and records what changed.
export const saveShopRun = mutation({
  args: {
    secret: v.string(),
    shopId: v.string(),
    retailer: v.string(),
    ok: v.boolean(),
    products: v.number(),
    error: v.optional(v.string()),
    offers: v.array(v.any()),
  },
  handler: async (ctx, { secret, shopId, retailer, ok, products, error, offers }) => {
    guard(secret);
    const now = Date.now();
    const run = await ctx.db.query("shopRuns").withIndex("by_shop", (q) => q.eq("shopId", shopId)).unique();
    const baseline = !run?.lastOkAt; // a shop's first good run only sets a baseline: no alerts
    const runRow = { shopId, retailer, at: now, ok, products, matched: offers.length, ...(error ? { error } : {}), lastOkAt: ok ? now : run?.lastOkAt };
    if (run) await ctx.db.replace(run._id, runRow);
    else await ctx.db.insert("shopRuns", runRow);
    if (!ok) return { changed: 0 };

    const before = new Map((await ctx.db.query("offers").withIndex("by_shop", (q) => q.eq("shopId", shopId)).collect()).map((o) => [o.offerId, o]));
    const d = todayAU();
    let changed = 0;
    const say = async (type: string, o: any, title: string, body: string) => {
      if (baseline) return;
      if (await emit(ctx, { type, setKey: o.setKey, itemKey: o.itemKey, title, body, url: o.url, dedupe: `${type}:${o.id}:${d}` })) changed++;
    };
    for (const o of offers) {
      const { id, ...fields } = o;
      const row = { ...fields, offerId: id, seenAt: now, gone: false };
      const was = before.get(id);
      before.delete(id);
      if (!was) {
        await ctx.db.insert("offers", row);
        if (o.status === "preorder") await say("preorder", o, `Preorder open: ${o.title}`, `${aud(o.price)} at ${retailer}.`);
        else if (o.status === "selling") await say("stock", o, `Now listed: ${o.title}`, `${aud(o.price)} at ${retailer}.`);
        continue;
      }
      const wasOut = was.gone || was.status === "out_of_stock";
      if (wasOut && o.status === "selling") await say("stock", o, `Back in stock: ${o.title}`, `${aud(o.price)} at ${retailer}.`);
      else if (wasOut && o.status === "preorder") await say("preorder", o, `Preorder open: ${o.title}`, `${aud(o.price)} at ${retailer}.`);
      else if (o.status !== "out_of_stock" && o.price <= was.price * 0.95 && was.price - o.price >= 2) {
        await say("priceDrop", o, `Price drop: ${o.title}`, `${aud(o.price)} at ${retailer}, was ${aud(was.price)}.`);
      }
      await ctx.db.replace(was._id, row);
    }
    // Listings the shop no longer shows.
    for (const o of before.values()) if (!o.gone) await ctx.db.patch(o._id, { gone: true, status: "out_of_stock" });
    return { changed };
  },
});

// After all shops are read: rebuild each item's price summary, add today's point to its history,
// refresh the per-set summary and check price targets.
export const finishShopRun = mutation({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    guard(secret);
    const now = Date.now();
    const d = todayAU();
    const live = await ctx.db.query("offers").withIndex("by_gone", (q) => q.eq("gone", false)).collect();
    const byItem = new Map<string, typeof live>();
    for (const o of live) byItem.set(o.itemKey, [...(byItem.get(o.itemKey) ?? []), o]);

    const perSet = new Map<string, { items: number; inStock: number; from: number }>();
    const itemWatch = new Map((await ctx.db.query("watches").collect()).filter((w) => w.kind === "item").map((w) => [w.key, w]));
    const existing = new Map((await ctx.db.query("items").collect()).map((i) => [i.key, i]));
    const setRows = new Map((await ctx.db.query("sets").collect()).map((s) => [s.key, s]));
    for (const [key, offers] of byItem) {
      // One price per shop: its cheapest in-stock listing, otherwise its cheapest listing.
      const perShop = new Map<string, { price: number; open: boolean }>();
      for (const o of offers) {
        const open = o.status !== "out_of_stock";
        const cur = perShop.get(o.shopId);
        if (!cur || (open && !cur.open) || (open === cur.open && o.price < cur.price)) perShop.set(o.shopId, { price: o.price, open });
      }
      const shops = [...perShop.values()];
      const open = shops.filter((s) => s.open);
      const pool = (open.length ? open : shops).map((s) => s.price);
      const low = Math.min(...pool);
      const avg = typicalPrice(pool);
      const first = offers[0];
      const status = offers.some((o) => o.status === "selling") ? "selling" : offers.some((o) => o.status === "preorder") ? "preorder" : "out_of_stock";
      const cur = existing.get(key);
      existing.delete(key);
      const row = {
        key,
        setKey: first.setKey,
        kind: first.kind,
        name: first.name,
        standard: first.name === first.kind, // standard kinds are named after their kind
        image: offers.find((o) => o.image)?.image ?? cur?.image,
        lowAud: low,
        avgAud: avg,
        usAud: cur?.usAud,
        inStock: open.length,
        shops: shops.length,
        status: status as "selling" | "preorder" | "out_of_stock",
        updatedAt: now,
      };
      if (cur) await ctx.db.replace(cur._id, row);
      else await ctx.db.insert("items", row);

      const h = await ctx.db.query("itemHistory").withIndex("by_item", (q) => q.eq("itemKey", key)).first();
      const points = (h?.points ?? []).filter((p) => p.d !== d);
      points.push({ d, avg, low, shops: open.length });
      if (h) await ctx.db.patch(h._id, { points: points.slice(-HISTORY_DAYS) });
      else await ctx.db.insert("itemHistory", { itemKey: key, points });

      // Facts for the forecasting model. A failure here must never stop the price rebuild.
      try {
        const prev = await ctx.db.query("itemFacts").withIndex("by_item", (q) => q.eq("itemKey", key)).first();
        const set = setRows.get(first.setKey);
        const facts = deriveItemFacts({
          today: d,
          name: first.name,
          kind: first.kind,
          titles: offers.map((o) => o.title),
          offers: offers.map((o) => ({ shopId: o.shopId, price: o.price, releaseDate: o.releaseDate })),
          history: points.slice(-90),
          setReleaseDate: set?.releaseDate,
          setKind: set?.kind,
          shopsTracked: SHOPS.length,
          previous: prev,
        });
        const factsRow = { itemKey: key, setKey: first.setKey, ...facts, updatedAt: now };
        if (prev) await ctx.db.replace(prev._id, factsRow);
        else await ctx.db.insert("itemFacts", factsRow);
      } catch (e) {
        console.error("itemFacts failed for", key, e);
      }

      const s = perSet.get(first.setKey) ?? { items: 0, inStock: 0, from: Infinity };
      s.items++;
      if (open.length) {
        s.inStock++;
        s.from = Math.min(s.from, low);
      }
      perSet.set(first.setKey, s);

      const w = itemWatch.get(key);
      if (w?.targetAud && open.length && low <= w.targetAud) {
        const best = offers.filter((o) => o.status !== "out_of_stock").sort((a, b) => a.price - b.price)[0];
        await emit(ctx, {
          type: "target",
          setKey: first.setKey,
          itemKey: key,
          title: `${best.title} is ${aud(low)}`,
          body: `At or under your ${aud(w.targetAud)} target, at ${best.retailer}.`,
          url: best.url,
          dedupe: `target:item:${key}:${w.targetAud}:${d}`,
        });
      }
    }
    // Items no shop lists any more stay, marked sold out, so their price history remains visible.
    // The exception: one seen for under three days that nobody watches or owns (usually a listing a shop retitled) is removed.
    const owned = new Set((await ctx.db.query("collection").collect()).filter((c) => c.kind === "item").map((c) => c.key));
    for (const it of existing.values()) {
      const h = await ctx.db.query("itemHistory").withIndex("by_item", (q) => q.eq("itemKey", it.key)).first();
      if ((h?.points.length ?? 0) < 3 && !itemWatch.has(it.key) && !owned.has(it.key)) {
        if (h) await ctx.db.delete(h._id);
        await ctx.db.delete(it._id);
      } else if (it.shops !== 0) await ctx.db.patch(it._id, { inStock: 0, shops: 0, status: "out_of_stock", updatedAt: now });
    }

    for (const set of await ctx.db.query("sets").collect()) {
      const s = perSet.get(set.key);
      if (!s && set.items === undefined) continue;
      await ctx.db.patch(set._id, { items: s?.items ?? 0, inStock: s?.inStock ?? 0, fromAud: s && Number.isFinite(s.from) ? s.from : undefined });
    }
    await setMeta(ctx, "shopsAt", now);
    return { items: byItem.size };
  },
});

// Countdown reminders (30, 7, 1 days and release day) for watched sets.
export const countdowns = mutation({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    guard(secret);
    const d = todayAU();
    for (const w of await ctx.db.query("watches").collect()) {
      if (w.kind !== "set") continue;
      const set = await ctx.db.query("sets").withIndex("by_key", (q) => q.eq("key", w.key)).unique();
      if (!set) continue;
      const days = Math.round((Date.parse(set.releaseDate) - Date.parse(d)) / 864e5);
      if (![30, 7, 1, 0].includes(days)) continue;
      await emit(ctx, {
        type: "countdown",
        setKey: set.key,
        title: days === 0 ? `${set.name} is out today` : `${set.name} in ${days} day${days === 1 ? "" : "s"}`,
        body: `${set.lang === "ja" ? "Japanese" : "English"} release on ${set.releaseDate}.`,
        dedupe: `countdown:${set.key}:${days}`,
      });
    }
  },
});

// Unsent events, split into the ones you asked to hear about and the rest. Nothing is marked here:
// the server marks them (markAlerts) only after ntfy has accepted them.
export const pendingAlerts = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    guard(secret);
    const pending = await ctx.db.query("events").withIndex("by_sent", (q) => q.eq("sent", false)).take(200);
    const watches = await ctx.db.query("watches").collect();
    const sets = new Set(watches.filter((w) => w.kind === "set").map((w) => w.key));
    const items = new Set(watches.filter((w) => w.kind === "item").map((w) => w.key));
    const wanted = [];
    const other: string[] = [];
    for (const e of pending) {
      const want = e.type === "announced" || e.type === "target" || sets.has(e.setKey) || (e.itemKey !== undefined && items.has(e.itemKey));
      if (want) wanted.push({ id: e._id as string, type: e.type, title: e.title, body: e.body, url: e.url });
      else other.push(e._id);
    }
    return { wanted, other };
  },
});

export const markAlerts = mutation({
  args: { secret: v.string(), ids: v.array(v.string()), notified: v.array(v.string()) },
  handler: async (ctx, { secret, ids, notified }) => {
    guard(secret);
    const told = new Set(notified);
    for (const raw of ids) {
      const id = ctx.db.normalizeId("events", raw);
      if (id) await ctx.db.patch(id, { sent: true, notified: told.has(raw) });
    }
  },
});

// Weekly prices as [date, price] pairs from the model; anything malformed is dropped rather than stored.
const cleanHistory = (h: unknown): { d: string; p: number }[] | undefined => {
  if (!Array.isArray(h)) return undefined;
  const out = h.filter((x) => Array.isArray(x) && /^\d{4}-\d{2}-\d{2}$/.test(String(x[0])) && Number.isFinite(Number(x[1])) && Number(x[1]) > 0).map((x) => ({ d: String(x[0]), p: Number(x[1]) }));
  return out.length >= 2 ? out : undefined;
};

// The daily price outlook from the model (model/forecast.py). The last chunk of a run removes outlooks from older runs.
export const saveForecasts = mutation({
  args: { secret: v.string(), asOf: v.string(), rows: v.array(v.any()), last: v.boolean() },
  handler: async (ctx, { secret, asOf, rows, last }) => {
    // Production hides ordinary error text behind "Server Error", so failures here are ConvexErrors the job can read.
    try {
      guard(secret);
      const now = Date.now();
      for (const r of rows) {
        const row = { itemKey: String(r.itemKey), asOf, basisAud: Number(r.basisAud), horizons: r.horizons, advice: r.advice, history: cleanHistory(r.hist), release: r.release ?? undefined, updatedAt: now };
        const cur = await ctx.db.query("forecasts").withIndex("by_item", (q) => q.eq("itemKey", row.itemKey)).first();
        if (cur) await ctx.db.replace(cur._id, row);
        else await ctx.db.insert("forecasts", row);
        const three = row.horizons.find((h: { months: number }) => h.months === 3);
        const owned = await ctx.db.query("collection").withIndex("by_key", (q) => q.eq("kind", "item").eq("key", row.itemKey)).first();
        if (owned && three && shouldSell(three.mid, row.advice.tone)) {
          const item = await ctx.db.query("items").withIndex("by_key", (q) => q.eq("key", row.itemKey)).first();
          await emit(ctx, { type: "sell", setKey: owned.setKey, itemKey: row.itemKey, title: `Consider selling: ${item?.name ?? row.itemKey}`, body: `Expected to do worse than similar products and than savings over 3 months. US market about ${aud(row.basisAud)}.`, dedupe: `sell:${row.itemKey}:${asOf.slice(0, 7)}` });
        }
      }
      if (last) for (const f of await ctx.db.query("forecasts").collect()) if (f.asOf < asOf) await ctx.db.delete(f._id);
      return rows.length;
    } catch (e) {
      throw new ConvexError(`saveForecasts: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
});
