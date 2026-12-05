import { cleanFavourites } from "../src/fav.js";
import { dbReady, redis, subId, validSubscription, cleanPrefs, cleanWatch, cleanPriceAlerts, notReady } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  if (!dbReady()) return notReady(res);

  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (JSON.stringify(body).length > 20000) return res.status(413).json({ error: "Request too large." });
  if (!validSubscription(body.subscription)) return res.status(400).json({ error: "That is not a valid push subscription." });

  try {
    const sub = body.subscription;
    const id = subId(sub.endpoint);
    const record = {
      subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
      prefs: cleanPrefs(body.prefs),
      watch: cleanWatch(body.watch),
      priceAlerts: cleanPriceAlerts(body.priceAlerts),
      favourites: cleanFavourites(body.favourites),
      updated: new Date().toISOString(),
    };
    await redis("SET", `sub:${id}`, JSON.stringify(record));
    await redis("SADD", "subs", id);
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(500).json({ error: "Could not save your alert settings." });
  }
}
