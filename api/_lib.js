// Shared server helpers. The leading underscore keeps Vercel from exposing this file as a route.
import { createHash } from "node:crypto";
import webpush from "web-push";
import { cleanQuiet } from "./_pure.js";
export { cleanPriceAlerts, inQuietHours } from "./_pure.js";

const DB_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const DB_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

export const dbReady = () => Boolean(DB_URL && DB_TOKEN);

// Upstash Redis over plain HTTP: POST the command as a JSON array.
export async function redis(...cmd) {
  const res = await fetch(DB_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${DB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `Database error ${res.status}`);
  return data.result;
}

export const subId = (endpoint) => createHash("sha256").update(endpoint).digest("hex").slice(0, 32);

// The signing keys are created on first use and kept in your own database,
// so no secret has to be pasted anywhere.
async function getVapid() {
  const existing = await redis("GET", "vapid");
  if (existing) return JSON.parse(existing);
  const keys = webpush.generateVAPIDKeys();
  const stored = await redis("SET", "vapid", JSON.stringify(keys), "NX");
  return stored ? keys : JSON.parse(await redis("GET", "vapid"));
}

export async function configurePush() {
  const keys = await getVapid();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://pokpok-murex.vercel.app", keys.publicKey, keys.privateKey);
  return keys;
}

// Only real browser push services are accepted, so nobody can make the server call an arbitrary URL.
const PUSH_HOSTS = [
  /(^|\.)googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function validSubscription(s) {
  if (!s || typeof s.endpoint !== "string" || s.endpoint.length > 1000) return false;
  let host;
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== "https:") return false;
    host = u.hostname;
  } catch {
    return false;
  }
  if (!PUSH_HOSTS.some((re) => re.test(host))) return false;
  return Boolean(s.keys && typeof s.keys.p256dh === "string" && typeof s.keys.auth === "string");
}

const bool = (v, fallback) => (typeof v === "boolean" ? v : fallback);

export function cleanPrefs(p = {}) {
  const t = p.triggers || {};
  const l = p.lead || {};
  return {
    triggers: {
      announced: bool(t.announced, true),
      countdown: bool(t.countdown, true),
      preorder: bool(t.preorder, true),
      stock: bool(t.stock, true),
      dateChange: bool(t.dateChange, true),
      firstAU: bool(t.firstAU, true),
      favourites: bool(t.favourites, true),
      health: bool(t.health, false),
    },
    lead: { 30: bool(l["30"], true), 7: bool(l["7"], true), 1: bool(l["1"], true) },
    paused: bool(p.paused, false),
    quiet: cleanQuiet(p.quiet),
  };
}

export function cleanWatch(w) {
  if (!Array.isArray(w)) return [];
  return w.filter((x) => typeof x === "string" && x.length <= 64).slice(0, 200);
}

export async function sendTo(sub, payload) {
  try {
    await webpush.sendNotification(sub.subscription, JSON.stringify(payload), { TTL: 60 * 60 * 12 });
    return { ok: true };
  } catch (e) {
    return { ok: false, gone: e.statusCode === 404 || e.statusCode === 410 };
  }
}

export async function removeSub(id) {
  await redis("DEL", `sub:${id}`);
  await redis("SREM", "subs", id);
}

export const notReady = (res) =>
  res.status(503).json({ error: "Alerts are not set up on the server yet (no database connected)." });
