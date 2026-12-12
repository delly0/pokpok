// Offline mode test: runs public/sw.js against a fake browser and checks what it caches and serves.
import { readFileSync } from "node:fs";
import vm from "node:vm";

let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails++; };

const store = new Map(); // cache name -> Map(url -> response)
const net = new Map(); // url -> text, what the "server" has
let online = true;
class Res { constructor(body, ok = true) { this.body = body; this.ok = ok; this.type = "basic"; } clone() { return new Res(this.body, this.ok); } text() { return Promise.resolve(this.body); } }
const mk = (t) => new Res(t);
const keyOf = (r) => (typeof r === "string" ? r : r.url).replace("https://pokpok.test", "");
const cacheObj = (name) => {
  if (!store.has(name)) store.set(name, new Map());
  const m = store.get(name);
  return { addAll: async (urls) => { for (const u of urls) { if (!net.has(u)) throw new Error("404 " + u); m.set(u, mk(net.get(u))); } }, add: async (u) => { if (!net.has(u)) throw new Error("404"); m.set(u, mk(net.get(u))); }, put: async (r, res) => { m.set(keyOf(r), res); } };
};
const listeners = {};
const self_ = { location: { origin: "https://pokpok.test" }, addEventListener: (t, f) => (listeners[t] = f), skipWaiting: () => {}, clients: { claim: async () => {} }, registration: {} };
const ctx = {
  self: self_, URL, Response: { error: () => ({ error: true }) },
  caches: { open: async (n) => cacheObj(n), keys: async () => [...store.keys()], delete: async (k) => store.delete(k), match: async (r) => { for (const m of store.values()) if (m.has(keyOf(r))) return m.get(keyOf(r)); return undefined; } },
  fetch: async (r) => { const u = keyOf(r); if (!online || !net.has(u)) throw new Error("offline"); return mk(net.get(u)); },
};
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), ctx);

const reqOf = (path, extra = {}) => ({ url: "https://pokpok.test" + path, method: "GET", mode: "cors", ...extra });
const fetchEvent = (req) => { let resolved; const ev = { request: req, respondWith: (p) => (resolved = p) }; listeners.fetch(ev); return resolved; };

net.set("/", '<html><script type="module" src="/assets/index-abc.js"></script><link rel="stylesheet" href="/assets/index-abc.css"></html>');
net.set("/manifest.webmanifest", "{}"); net.set("/favicon.svg", "<svg/>"); net.set("/icon-192.png", "png");
net.set("/assets/index-abc.js", "console.log(1)"); net.set("/assets/index-abc.css", "body{}");

await new Promise((r) => listeners.install({ waitUntil: (p) => p.then(r) }));
const cached = store.get("pokpok-v1");
check("install saves the page, its script and style files", cached && cached.has("/") && cached.has("/assets/index-abc.js") && cached.has("/assets/index-abc.css") && cached.has("/icon-192.png"), [...(cached || new Map()).keys()].join());

online = false;
const nav = await fetchEvent(reqOf("/", { mode: "navigate" }));
check("offline: the saved page opens", nav && nav.body && nav.body.includes("/assets/index-abc.js"));
const js = await fetchEvent(reqOf("/assets/index-abc.js"));
check("offline: the saved script loads", js && js.body === "console.log(1)");
check("API calls are never answered from the cache", fetchEvent(reqOf("/api/backup")) === undefined);
check("other websites are left alone", fetchEvent({ url: "https://example.com/x", method: "GET", mode: "cors" }) === undefined);
check("only GET requests are handled", fetchEvent({ url: "https://pokpok.test/x", method: "POST", mode: "cors" }) === undefined);

online = true;
net.set("/", "<html>NEW /assets/index-def.js</html>");
const fresh = await fetchEvent(reqOf("/", { mode: "navigate" }));
check("online: the newest page is used and saved", fresh.body.includes("NEW") && store.get("pokpok-v1").get("/").body.includes("NEW"));

store.set("pokpok-old", new Map());
await new Promise((r) => listeners.activate({ waitUntil: (p) => p.then(r) }));
check("activate removes older caches", !store.has("pokpok-old") && store.has("pokpok-v1"));
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
