import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const status = v.union(v.literal("selling"), v.literal("preorder"), v.literal("out_of_stock"));

export default defineSchema({
  // Every English and Japanese set, from TCGCSV. key = "<lang>:<TCGplayer group id>".
  sets: defineTable({
    key: v.string(),
    lang: v.union(v.literal("en"), v.literal("ja")),
    groupId: v.number(),
    name: v.string(),
    code: v.string(),
    releaseDate: v.string(),
    keywords: v.array(v.string()),
    weak: v.boolean(),
    kind: v.union(v.literal("main"), v.literal("special"), v.literal("promo"), v.literal("deck")),
    cardCount: v.optional(v.number()),
    cardsSyncedAt: v.optional(v.number()),
    topCards: v.optional(v.array(v.string())), // images of the dearest cards, for set tiles
    // Australian shop summary, rewritten after every shop run.
    items: v.optional(v.number()),
    inStock: v.optional(v.number()),
    fromAud: v.optional(v.number()),
  })
    .index("by_key", ["key"])
    .index("by_date", ["releaseDate"]),

  cards: defineTable({
    setKey: v.string(),
    setName: v.string(),
    lang: v.union(v.literal("en"), v.literal("ja")),
    productId: v.number(),
    name: v.string(),
    number: v.string(),
    sort: v.number(),
    rarity: v.string(),
    type: v.string(),
    image: v.string(),
    url: v.string(),
    variant: v.string(),
    aud: v.optional(v.number()),
  })
    .index("by_set", ["setKey", "sort"])
    .index("by_product", ["productId"])
    .searchIndex("search_name", { searchField: "name", filterFields: ["lang"] }),

  // Daily AUD price per card (only cards worth tracking, see ingest.saveCards).
  cardHistory: defineTable({
    productId: v.number(),
    points: v.array(v.object({ d: v.string(), aud: v.number() })),
  }).index("by_product", ["productId"]),

  // Something you can buy inside a set: an Elite Trainer Box, a tin, a collection box.
  items: defineTable({
    key: v.string(),
    setKey: v.string(),
    kind: v.string(),
    name: v.string(),
    standard: v.boolean(),
    image: v.optional(v.string()),
    lowAud: v.optional(v.number()), // cheapest in-stock Australian shop price
    avgAud: v.optional(v.number()), // average across shops (cheapest listing per shop)
    usAud: v.optional(v.number()), // TCGplayer market price converted to AUD, as a reference
    inStock: v.number(),
    shops: v.number(),
    status,
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_set", ["setKey"]),

  itemHistory: defineTable({
    itemKey: v.string(),
    points: v.array(v.object({ d: v.string(), avg: v.number(), low: v.number(), shops: v.number() })),
  }).index("by_item", ["itemKey"]),

  // What the forecasting model needs to know about an item, worked out by the scraper each day (shared/facts.ts).
  // Nothing here is typed in by hand.
  itemFacts: defineTable({
    itemKey: v.string(),
    setKey: v.string(),
    packs: v.union(v.number(), v.null()),
    packsSure: v.union(v.literal("high"), v.literal("low"), v.null()),
    rrp: v.union(v.number(), v.null()),
    rrpShops: v.number(),
    rrpSure: v.union(v.literal("high"), v.literal("low"), v.null()),
    firstPrices: v.array(v.object({ shopId: v.string(), price: v.number(), d: v.string() })),
    releaseDate: v.string(),
    releaseSure: v.union(v.literal("high"), v.literal("low")),
    special: v.boolean(),
    specialWhy: v.array(v.string()),
    oop: v.boolean(),
    oopSince: v.optional(v.string()),
    reprints: v.array(v.string()),
    firstSeen: v.string(),
    updatedAt: v.number(),
  }).index("by_item", ["itemKey"]),

  // The price outlook the model writes each day (model/forecast.py). Percent changes in the market price, as ratios.
  forecasts: defineTable({
    itemKey: v.string(),
    asOf: v.string(),
    basisAud: v.number(),
    horizons: v.array(v.object({ months: v.number(), lo: v.number(), mid: v.number(), hi: v.number(), method: v.string(), label: v.optional(v.string()), pUp: v.optional(v.number()), pFees: v.optional(v.number()) })),
    advice: v.object({ label: v.string(), tone: v.union(v.literal("up"), v.literal("down"), v.literal("flat"), v.literal("none")), reason: v.string() }),
    // One US market price a week in AUD (the series the forecast starts from), for the chart. Absent until the first run that sends it.
    history: v.optional(v.array(v.object({ d: v.string(), p: v.number() }))),
    // Preorders and the first 90 days after release only (model/newrelease.py): the same range in release time, plus the usual low point and rebound.
    release: v.optional(
      v.object({
        stage: v.union(v.literal("preorder"), v.literal("new")),
        daysToRelease: v.number(),
        releaseDate: v.string(),
        points: v.array(v.object({ offset: v.number(), lo: v.number(), mid: v.number(), hi: v.number(), pBelow: v.number(), n: v.number() })),
        soFar: v.optional(v.object({ mine: v.number(), typical: v.number(), lo: v.number(), hi: v.number(), n: v.number() })),
        dip: v.optional(v.object({ lo: v.number(), mid: v.number(), hi: v.number(), day: v.number(), n: v.number() })),
        rise: v.optional(v.object({ lo: v.number(), mid: v.number(), hi: v.number(), n: v.number(), pSpike: v.number() })),
      }),
    ),
    updatedAt: v.number(),
  }).index("by_item", ["itemKey"]),

  // One shop listing. Kept when it disappears from the shop (gone: true) so a return counts as a restock.
  offers: defineTable({
    offerId: v.string(),
    shopId: v.string(),
    retailer: v.string(),
    setKey: v.string(),
    itemKey: v.string(),
    kind: v.string(),
    name: v.string(),
    title: v.string(),
    url: v.string(),
    price: v.number(),
    was: v.optional(v.number()),
    status,
    image: v.optional(v.string()),
    releaseDate: v.optional(v.string()),
    seenAt: v.number(),
    gone: v.boolean(),
  })
    .index("by_offer", ["offerId"])
    .index("by_shop", ["shopId"])
    .index("by_item", ["itemKey"])
    .index("by_gone", ["gone"]),

  // Latest run per shop, for the data health panel.
  shopRuns: defineTable({
    shopId: v.string(),
    retailer: v.string(),
    at: v.number(),
    ok: v.boolean(),
    products: v.number(),
    matched: v.number(),
    error: v.optional(v.string()),
    lastOkAt: v.optional(v.number()),
  }).index("by_shop", ["shopId"]),

  // What you asked to be told about: a whole set, one item in it, or one card.
  watches: defineTable({
    kind: v.union(v.literal("set"), v.literal("item"), v.literal("card")),
    key: v.string(),
    name: v.string(),
    targetAud: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_key", ["kind", "key"]),

  collection: defineTable({
    kind: v.union(v.literal("card"), v.literal("item")),
    key: v.string(), // card product id, or item key
    setKey: v.string(),
    qty: v.number(),
    paidAud: v.optional(v.number()),
    addedAt: v.number(),
  })
    .index("by_key", ["kind", "key"])
    .index("by_set", ["setKey"]),

  // Things that happened (restock, price drop, ...). Sent to ntfy once, then kept as the activity feed.
  events: defineTable({
    type: v.string(),
    setKey: v.string(),
    itemKey: v.optional(v.string()),
    cardId: v.optional(v.number()),
    title: v.string(),
    body: v.string(),
    url: v.optional(v.string()),
    at: v.number(),
    dedupe: v.string(),
    sent: v.boolean(),
    notified: v.optional(v.boolean()),
  })
    .index("by_sent", ["sent", "at"])
    .index("by_dedupe", ["dedupe"])
    .index("by_at", ["at"]),

  meta: defineTable({ key: v.string(), value: v.any() }).index("by_key", ["key"]),
});
