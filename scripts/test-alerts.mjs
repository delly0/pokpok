// Logic test for the alert endpoints using an in-memory fake database and a fake push service.
import { mkdirSync, cpSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";

import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const FIX_RELEASES = [
  { id: "flowing-fists", name: "Flowing Fists", date: "2027-02-05", confirmed: true },
  { id: "pokemon-day", name: "Pokemon Day Collection", date: "2027-01-29", confirmed: true },
  { id: "valentines", name: "Valentine's Box", date: "2027-01-27", confirmed: false },
];
const FIX_EVENTS = [
  { id: "preorder|S|ff|d1", type: "preorder", releaseId: "flowing-fists", retailer: "Shop", label: "Booster Box", url: "https://shop.example/ff", price: 212, day: "2027-01-28" },
  { id: "restock|S|pd|d1", type: "restock", releaseId: "pokemon-day", retailer: "Shop", label: "Collection", url: "https://shop.example/pd", price: 50, day: "2027-01-27" },
  { id: "announced|new", type: "announced", releaseId: "brand-new", name: "Brand New Set", date: "2027-05-01", day: "2027-01-28" },
  { id: "dateChange|ff|2027-02-05", type: "dateChange", releaseId: "flowing-fists", name: "Flowing Fists", prev: "2027-02-12", date: "2027-02-05", day: "2027-01-28" },
  { id: "price_drop|S|vb|old", type: "price_drop", releaseId: "valentines", retailer: "Shop", label: "Box", url: "https://shop.example/vb", price: 20, prev: 30, day: "2027-01-20" },
];
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = join(tmpdir(), "rr-alerttest");
rmSync(base, { recursive: true, force: true });
mkdirSync(`${base}/node_modules/web-push`, { recursive: true });
cpSync(join(root, "api"), `${base}/api`, { recursive: true });
cpSync(join(root, "src"), `${base}/src`, { recursive: true });
// Fixed fixtures so the test does not depend on live data.
writeFileSync(`${base}/src/allReleases.js`, `export const releases = ${JSON.stringify(FIX_RELEASES)};`);
writeFileSync(`${base}/src/events.generated.js`, `export const events = ${JSON.stringify(FIX_EVENTS)};`);
writeFileSync(`${base}/package.json`, '{"type":"module"}');
writeFileSync(`${base}/node_modules/web-push/package.json`, '{"name":"web-push","type":"module","main":"index.js"}');
writeFileSync(
  `${base}/node_modules/web-push/index.js`,
  `export const sent = [];
export let failNext = null;
export function failWith(code) { failNext = code; }
export default {
  generateVAPIDKeys: () => ({ publicKey: "PUB", privateKey: "PRIV" }),
  setVapidDetails: () => {},
  sendNotification: async (sub, payload) => {
    if (failNext) { const e = new Error("push failed"); e.statusCode = failNext; failNext = null; throw e; }
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
  },
};
`
);
writeFileSync(
  `${base}/run.mjs`,
  `
process.env.UPSTASH_REDIS_REST_URL = "https://fake.upstash.io";
process.env.UPSTASH_REDIS_REST_TOKEN = "t";

// in-memory Upstash
const store = new Map(); const sets = new Map();
globalThis.fetch = async (url, init) => {
  const [cmd, ...a] = JSON.parse(init.body);
  let result = null;
  switch (cmd) {
    case "GET": result = store.has(a[0]) ? store.get(a[0]) : null; break;
    case "SET": { const nx = a.includes("NX"); if (nx && store.has(a[0])) { result = null; } else { store.set(a[0], a[1]); result = "OK"; } break; }
    case "DEL": result = store.delete(a[0]) ? 1 : 0; break;
    case "SADD": { const s = sets.get(a[0]) || new Set(); s.add(a[1]); sets.set(a[0], s); result = 1; break; }
    case "SREM": { (sets.get(a[0]) || new Set()).delete(a[1]); result = 1; break; }
    case "SMEMBERS": result = [...(sets.get(a[0]) || [])]; break;
    default: throw new Error("unsupported " + cmd);
  }
  return { ok: true, status: 200, json: async () => ({ result }) };
};

// fixed clock
const RealDate = Date; let NOW = RealDate.parse("2027-01-28T21:00:00Z");
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } };

const wp = await import("web-push");
const subscribe = (await import("./api/subscribe.js")).default;
const test = (await import("./api/test.js")).default;
const cron = (await import("./api/cron.js")).default;
const unsub = (await import("./api/unsubscribe.js")).default;
const vapid = (await import("./api/vapid.js")).default;

const mkRes = () => { const r = { code: 200, body: null, headers: {} }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; }; return r; };
const call = async (h, body, method = "POST", headers = {}) => { const res = mkRes(); await h({ method, body, headers }, res); return res; };
let fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " " + extra)); if (!ok) fails++; };

const good = { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", keys: { p256dh: "k", auth: "a" } };
const prefs = { triggers: { countdown: true, announced: false, preorder: false, stock: false, dateChange: false }, lead: { "30": true, "7": true, "1": true } };

let r = await call(vapid, null, "GET");
check("vapid returns public key", r.code === 200 && r.body.publicKey === "PUB", JSON.stringify(r.body));

r = await call(subscribe, { subscription: { endpoint: "https://evil.example.com/x", keys: { p256dh: "k", auth: "a" } } });
check("subscribe rejects non-push host", r.code === 400);
r = await call(subscribe, { subscription: { endpoint: "http://fcm.googleapis.com/x", keys: { p256dh: "k", auth: "a" } } });
check("subscribe rejects http", r.code === 400);
r = await call(subscribe, null, "GET");
check("subscribe rejects GET", r.code === 405);

r = await call(subscribe, { subscription: good, prefs, watch: ["flowing-fists", "pokemon-day", "valentines"] });
check("subscribe accepts valid", r.code === 200, JSON.stringify(r.body));

// 2027-01-29: pokemon-day is 0 days, flowing-fists is 7, valentines is -2  -> only flowing-fists
r = await call(cron, null, "GET");
check("cron sends 7-day reminder only", r.code === 200 && r.body.sent === 1 && wp.sent.length === 1 && wp.sent[0].payload.title.includes("Flowing Fists"), JSON.stringify(r.body) + JSON.stringify(wp.sent));
r = await call(cron, null, "GET");
check("cron does not send twice", r.body.sent === 0 && wp.sent.length === 1, JSON.stringify(r.body));

NOW = RealDate.parse("2027-01-04T21:00:00Z"); // 2027-01-05 Brisbane -> pokemon-day 24d, valentines 22d: none
r = await call(cron, null, "GET");
check("cron sends nothing on a non-lead day", wp.sent.length === 1, JSON.stringify(r.body));

NOW = RealDate.parse("2026-12-27T21:00:00Z"); // 2026-12-28 Brisbane -> valentines 30 days
r = await call(cron, null, "GET");
check("cron sends 30-day reminder", wp.sent.length === 2 && wp.sent[1].payload.title.includes("Valentine"), JSON.stringify(wp.sent.map((s) => s.payload.title)));

// lead preference off
await call(subscribe, { subscription: good, prefs: { triggers: { countdown: true, announced: false, preorder: false, stock: false, dateChange: false }, lead: { "30": false, "7": false, "1": false } }, watch: ["flowing-fists"] });
NOW = RealDate.parse("2027-01-28T21:00:00Z");
store.forEach((v, k) => { if (k.startsWith("sent:")) store.delete(k); });
const before = wp.sent.length;
r = await call(cron, null, "GET");
check("cron respects lead preferences off", wp.sent.length === before, JSON.stringify(r.body));

// countdown trigger off
await call(subscribe, { subscription: good, prefs: { triggers: { countdown: false, announced: false, preorder: false, stock: false, dateChange: false }, lead: { "7": true } }, watch: ["flowing-fists"] });
r = await call(cron, null, "GET");
check("cron respects countdown trigger off", wp.sent.length === before);

// not watched
await call(subscribe, { subscription: good, prefs, watch: [] });
r = await call(cron, null, "GET");
check("cron skips unwatched releases", wp.sent.length === before);

// failed send releases the claim; gone removes subscription
await call(subscribe, { subscription: good, prefs, watch: ["flowing-fists"] });
wp.failWith(500);
r = await call(cron, null, "GET");
check("transient failure sends nothing and frees claim", wp.sent.length === before && ![...store.keys()].some((k) => k.startsWith("sent:")), JSON.stringify([...store.keys()]));
r = await call(cron, null, "GET");
check("retry after failure succeeds", wp.sent.length === before + 1);
store.forEach((v, k) => { if (k.startsWith("sent:")) store.delete(k); });
wp.failWith(410);
r = await call(cron, null, "GET");
check("gone subscription is removed", r.body.removed === 1 && !store.has("sub:" + [...store.keys()].find(() => false)) && (sets.get("subs") || new Set()).size === 0, JSON.stringify(r.body));

// test endpoint
await call(subscribe, { subscription: good, prefs, watch: [] });
r = await call(test, { endpoint: good.endpoint });
check("test alert sends", r.code === 200 && wp.sent.at(-1).payload.body.startsWith("Test alert"), JSON.stringify(r.body));
r = await call(test, { endpoint: good.endpoint });
check("test alert is rate limited", r.code === 429);
r = await call(test, { endpoint: "https://fcm.googleapis.com/fcm/send/unknown" });
check("test for unknown device is 404", r.code === 404);

// unsubscribe
r = await call(unsub, { endpoint: good.endpoint });
check("unsubscribe removes device", r.code === 200 && (sets.get("subs") || new Set()).size === 0);


// change alerts
const ep = (n) => ({ endpoint: "https://fcm.googleapis.com/fcm/send/dev" + n, keys: { p256dh: "k", auth: "a" } });
const lead0 = { "30": false, "7": false, "1": false };
const all = { countdown: false, announced: true, preorder: true, stock: true, dateChange: true };
NOW = RealDate.parse("2027-01-28T21:00:00Z"); // 2027-01-29 Brisbane
store.forEach((v, k) => { if (k.startsWith("sent:") || k.startsWith("sub:")) store.delete(k); });
sets.set("subs", new Set());
await call(subscribe, { subscription: ep(1), prefs: { triggers: all, lead: lead0 }, watch: ["flowing-fists", "pokemon-day"] });
let n0 = wp.sent.length;
r = await call(cron, null, "GET");
let got = wp.sent.slice(n0);
check("more than 3 alerts are sent as one summary", got.length === 1 && got[0].payload.title === "Release Radar" && /4 updates/.test(got[0].payload.body), JSON.stringify(got.map((g) => g.payload)));
n0 = wp.sent.length;
r = await call(cron, null, "GET");
check("change alerts are never sent twice", wp.sent.length === n0, JSON.stringify(r.body));

sets.set("subs", new Set());
store.forEach((v, k) => { if (k.startsWith("sent:") || k.startsWith("sub:")) store.delete(k); });
await call(subscribe, { subscription: ep(2), prefs: { triggers: { ...all, announced: false, stock: false, dateChange: false }, lead: lead0 }, watch: ["flowing-fists", "pokemon-day"] });
n0 = wp.sent.length;
r = await call(cron, null, "GET");
got = wp.sent.slice(n0);
check("only the chosen alert types arrive, with shop link and price", got.length === 1 && got[0].payload.url === "https://shop.example/ff" && /Preorder open at Shop: Booster Box A\\$212/.test(got[0].payload.body) && got[0].payload.title === "Flowing Fists", JSON.stringify(got.map((g) => g.payload)));

sets.set("subs", new Set());
store.forEach((v, k) => { if (k.startsWith("sent:") || k.startsWith("sub:")) store.delete(k); });
await call(subscribe, { subscription: ep(3), prefs: { triggers: all, lead: lead0 }, watch: [] });
n0 = wp.sent.length;
r = await call(cron, null, "GET");
got = wp.sent.slice(n0);
check("unwatched releases only give new-release announcements", got.length === 1 && /Brand New Set/.test(got[0].payload.body), JSON.stringify(got.map((g) => g.payload)));

sets.set("subs", new Set());
store.forEach((v, k) => { if (k.startsWith("sent:") || k.startsWith("sub:")) store.delete(k); });
await call(subscribe, { subscription: ep(4), prefs: { triggers: all, lead: lead0 }, watch: ["valentines"] });
n0 = wp.sent.length;
NOW = RealDate.parse("2027-02-03T21:00:00Z"); // 2027-02-04: every fixture event is older than 3 days
r = await call(cron, null, "GET");
check("old events are not sent", wp.sent.length === n0, JSON.stringify(r.body));

// cron secret
process.env.CRON_SECRET = "s3cret";
r = await call(cron, null, "GET", {});
check("cron rejects without secret", r.code === 401);
r = await call(cron, null, "GET", { authorization: "Bearer s3cret" });
check("cron accepts correct secret", r.code === 200);
delete process.env.CRON_SECRET;

// no database
delete process.env.UPSTASH_REDIS_REST_URL;
const lib = await import("./api/_lib.js?x=1");
console.log("done, failures:", fails);
process.exit(fails ? 1 : 0);
`
);
try {
  console.log(execFileSync("node", [`${base}/run.mjs`], { cwd: base, encoding: "utf8" }));
} catch (e) {
  console.log(e.stdout || "");
  console.log(e.stderr || "");
  process.exit(1);
}
