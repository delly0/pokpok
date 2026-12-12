// Your own lists: what you watch and what you own. One shared profile, no accounts;
// only the server can call these (it holds the secret), and the site is gated by Vercel.
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { guard } from "./lib";

export const state = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    guard(secret);
    const watches = (await ctx.db.query("watches").collect()).map(({ _id, _creationTime, ...w }) => w);
    const rows = await ctx.db.query("collection").collect();
    // A set with many owned cards is read once as a whole, instead of one lookup per card
    // (a function may only make a few thousand separate reads).
    const perSet = new Map<string, number>();
    for (const r of rows) if (r.kind === "card") perSet.set(r.setKey, (perSet.get(r.setKey) ?? 0) + 1);
    const loaded = new Map<number, { name: string; image: string; aud?: number; number: string }>();
    for (const [setKey, n] of perSet) {
      if (n < 25) continue;
      for (const c of await ctx.db.query("cards").withIndex("by_set", (q) => q.eq("setKey", setKey)).collect()) loaded.set(c.productId, c);
    }
    const collection = [];
    for (const r of rows) {
      let name = r.key;
      let image: string | undefined;
      let aud: number | undefined;
      let number: string | undefined;
      if (r.kind === "card") {
        const c = loaded.get(Number(r.key)) ?? (await ctx.db.query("cards").withIndex("by_product", (q) => q.eq("productId", Number(r.key))).first());
        if (c) ({ name, image, aud, number } = c);
      } else {
        const it = await ctx.db.query("items").withIndex("by_key", (q) => q.eq("key", r.key)).unique();
        if (it) ({ name, image } = it), (aud = it.lowAud ?? it.avgAud);
      }
      collection.push({ kind: r.kind, key: r.key, setKey: r.setKey, qty: r.qty, paidAud: r.paidAud, name, image, aud, number });
    }
    return { watches, collection };
  },
});

export const setWatch = mutation({
  args: {
    secret: v.string(),
    kind: v.union(v.literal("set"), v.literal("item"), v.literal("card")),
    key: v.string(),
    name: v.string(),
    on: v.boolean(),
    targetAud: v.optional(v.number()),
  },
  handler: async (ctx, { secret, kind, key, name, on, targetAud }) => {
    guard(secret);
    const cur = await ctx.db.query("watches").withIndex("by_key", (q) => q.eq("kind", kind).eq("key", key)).first();
    if (!on) {
      if (cur) await ctx.db.delete(cur._id);
      return;
    }
    const row = { kind, key, name, ...(targetAud ? { targetAud } : {}), createdAt: cur?.createdAt ?? Date.now() };
    if (cur) await ctx.db.replace(cur._id, row);
    else await ctx.db.insert("watches", row);
  },
});

export const setOwned = mutation({
  args: {
    secret: v.string(),
    kind: v.union(v.literal("card"), v.literal("item")),
    key: v.string(),
    setKey: v.string(),
    qty: v.number(),
    paidAud: v.optional(v.number()),
  },
  handler: async (ctx, { secret, kind, key, setKey, qty, paidAud }) => {
    guard(secret);
    const cur = await ctx.db.query("collection").withIndex("by_key", (q) => q.eq("kind", kind).eq("key", key)).first();
    if (qty <= 0) {
      if (cur) await ctx.db.delete(cur._id);
      return;
    }
    const row = { kind, key, setKey, qty, ...(paidAud !== undefined ? { paidAud } : cur?.paidAud !== undefined ? { paidAud: cur.paidAud } : {}), addedAt: cur?.addedAt ?? Date.now() };
    if (cur) await ctx.db.replace(cur._id, row);
    else await ctx.db.insert("collection", row);
  },
});
