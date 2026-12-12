// The whole server API: one Hono app mounted at /api. Inputs are checked with Zod.
// There is no sign-in: the deployment itself is gated with Vercel Deployment Protection,
// and Convex only accepts writes that carry the secret this server holds.
import { zValidator as zv } from "@hono/zod-validator";
import { Hono } from "hono";
import { start } from "workflow/api";
import { z } from "zod";
import { syncCatalog } from "../workflows/catalog";
import { scrapeShops } from "../workflows/shops";
import { api, convex, secret } from "./lib/convex";
import { ntfyConfig, publish } from "./lib/ntfy";
import { currentFx, syncSetCards } from "./lib/sync";

// Bad input gets a short, readable answer instead of a raw validation dump.
const zValidator = <T extends z.ZodType>(target: "json" | "param", schema: T) =>
  zv(target, schema, (result, c) => {
    if (!result.success) {
      const first = result.error.issues[0];
      return c.json({ error: `Invalid ${first?.path.join(".") || "input"}: ${first?.message ?? "not accepted"}` }, 400);
    }
  });

const setKey = z.string().regex(/^(en|ja):(\d{1,9}|s:[a-z0-9-]{1,80})$/);

const watchBody = z.object({
  kind: z.enum(["set", "item", "card"]),
  key: z.string().min(1).max(160),
  name: z.string().min(1).max(160),
  on: z.boolean(),
  targetAud: z.number().positive().max(100000).optional(),
});

const ownedBody = z.object({
  kind: z.enum(["card", "item"]),
  key: z.string().min(1).max(160),
  setKey,
  qty: z.number().int().min(0).max(999),
  paidAud: z.number().min(0).max(100000).optional(),
});

const app = new Hono().basePath("/api");

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message || "Something went wrong" }, 500);
});

app.get("/health", (c) => c.json({ ok: true }));

// Your watchlist and collection.
app.get("/me", async (c) => c.json(await convex().query(api.user.state, { secret: secret() })));

app.post("/watch", zValidator("json", watchBody), async (c) => {
  await convex().mutation(api.user.setWatch, { secret: secret(), ...c.req.valid("json") });
  return c.json({ ok: true });
});

app.post("/collection", zValidator("json", ownedBody), async (c) => {
  await convex().mutation(api.user.setOwned, { secret: secret(), ...c.req.valid("json") });
  return c.json({ ok: true });
});

// Loads a set's cards and prices on demand (older sets are not refreshed daily until you collect them).
app.post("/sets/:key/sync", zValidator("param", z.object({ key: setKey })), async (c) => {
  const { key } = c.req.valid("param");
  return c.json(await syncSetCards(key, await currentFx()));
});

app.get("/alerts", (c) => {
  const { url, topic } = ntfyConfig();
  return c.json({ ready: Boolean(topic), topic, subscribe: topic ? `${url}/${topic}` : null });
});

app.post("/alerts/test", async (c) =>
  c.json(await publish({ title: "pokpok test alert", message: "Alerts are working. You will hear about restocks, preorders, price drops and release countdowns.", tags: ["white_check_mark"] })),
);

// Scheduled runs. Vercel's cron sends "Authorization: Bearer <CRON_SECRET>" when that variable is set.
const cron = new Hono();
cron.use(async (c, next) => {
  const want = process.env.CRON_SECRET;
  if (want && c.req.header("authorization") !== `Bearer ${want}`) return c.json({ error: "Not allowed" }, 401);
  await next();
});
cron.get("/shops", async (c) => c.json({ started: "shops", runId: (await start(scrapeShops, [])).runId }));
cron.get("/catalog", async (c) => c.json({ started: "catalog", runId: (await start(syncCatalog, [])).runId }));
app.route("/cron", cron);

export default app;
