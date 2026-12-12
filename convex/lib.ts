import type { MutationCtx, QueryCtx } from "./_generated/server";

// The server (Hono on Vercel) is the only caller allowed to write or to read your own lists.
// It proves itself with a secret both sides hold; there are no user accounts.
export function guard(secret: string) {
  const want = process.env.INGEST_SECRET;
  if (!want) throw new Error("INGEST_SECRET is not set in Convex (npx convex env set INGEST_SECRET <value>)");
  if (secret !== want) throw new Error("Not allowed");
}

// Dates are Australian (Brisbane, UTC+10, no daylight saving).
export const todayAU = (now = Date.now()): string => new Date(now + 10 * 36e5).toISOString().slice(0, 10);

export const addDays = (isoDate: string, days: number): string =>
  new Date(Date.parse(isoDate) + days * 864e5).toISOString().slice(0, 10);

export async function getMeta(ctx: QueryCtx, key: string): Promise<any> {
  return (await ctx.db.query("meta").withIndex("by_key", (q) => q.eq("key", key)).unique())?.value ?? null;
}

export async function setMeta(ctx: MutationCtx, key: string, value: unknown) {
  const row = await ctx.db.query("meta").withIndex("by_key", (q) => q.eq("key", key)).unique();
  if (row) await ctx.db.patch(row._id, { value });
  else await ctx.db.insert("meta", { key, value });
}

// Records an event once; the dedupe key stops a repeat run from telling you twice.
export async function emit(
  ctx: MutationCtx,
  e: { type: string; setKey: string; itemKey?: string; cardId?: number; title: string; body: string; url?: string; dedupe: string },
) {
  const seen = await ctx.db.query("events").withIndex("by_dedupe", (q) => q.eq("dedupe", e.dedupe)).first();
  if (seen) return false;
  await ctx.db.insert("events", { ...e, at: Date.now(), sent: false });
  return true;
}

export const aud = (n: number): string => `A$${n.toFixed(2)}`;
