// Runs once a day (see vercel.json). Sends countdown reminders and change alerts
// (new releases, preorders opening, restocks, price drops, date changes) for what each device cares about.
import { releases } from "../src/allReleases.js";
import { events } from "../src/events.generated.js";
import { daysUntil, todayISO, formatDate, countdownText } from "../src/lib.js";
import { dbReady, redis, configurePush, sendTo, removeSub, notReady } from "./_lib.js";

const LEADS = [30, 7, 1];
const TRIGGER_FOR = { announced: "announced", preorder: "preorder", restock: "stock", price_drop: "stock", dateChange: "dateChange" };
const EVENT_WINDOW_DAYS = 3; // a missed day is picked up the next day; sent alerts are remembered so nothing repeats
const MAX_SEPARATE = 3; // more than this many alerts at once are sent as one summary

const money = (n) => (typeof n === "number" ? `A$${n}` : "");

export function eventMessage(e, release) {
  const name = release ? release.name : e.name || "Pokémon TCG";
  const what = [e.label, money(e.price)].filter(Boolean).join(" ");
  switch (e.type) {
    case "preorder":
      return { title: name, body: `Preorder open at ${e.retailer}: ${what}`, url: e.url };
    case "restock":
      return { title: name, body: `Back in stock at ${e.retailer}: ${what}`, url: e.url };
    case "price_drop":
      return { title: name, body: `Price drop at ${e.retailer}: ${e.label || "product"} ${money(e.prev)} to ${money(e.price)}`, url: e.url };
    case "announced":
      return { title: "New release", body: `${name} is now on the calendar${e.date ? ` (${formatDate(e.date)})` : ""}`, url: "/" };
    case "dateChange":
      return { title: name, body: `Release date changed: ${formatDate(e.prev)} to ${formatDate(e.date)}`, url: "/" };
    default:
      return null;
  }
}

// Events this device should hear about: announcements go to everyone who turned them on,
// the rest only for releases on the watchlist.
export function eventsFor(sub, list, today) {
  const prefs = sub.prefs || {};
  const watch = sub.watch || [];
  return list.filter((e) => {
    const trig = TRIGGER_FOR[e.type];
    if (!trig || (prefs.triggers && prefs.triggers[trig] === false)) return false;
    if (daysUntil(e.day, today) < -EVENT_WINDOW_DAYS) return false;
    return e.type === "announced" || watch.includes(e.releaseId);
  });
}

export default async function handler(req, res) {
  // Vercel sends this header automatically when a CRON_SECRET environment variable exists.
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ error: "Not allowed." });
  }
  if (!dbReady()) return notReady(res);

  try {
    await configurePush();
    const today = todayISO();
    const ids = await redis("SMEMBERS", "subs");
    let sent = 0;
    let removed = 0;

    for (const id of ids) {
      const raw = await redis("GET", `sub:${id}`);
      if (!raw) {
        await redis("SREM", "subs", id);
        continue;
      }
      const sub = JSON.parse(raw);
      const prefs = sub.prefs || {};
      let gone = false;

      // Claim an alert first so it can never be sent twice; returns the claim key, or null if already sent.
      const claim = async (key, days) => ((await redis("SET", key, "1", "NX", "EX", String(60 * 60 * 24 * days))) ? key : null);
      const deliver = async (payload, keys) => {
        const result = await sendTo(sub, payload);
        if (result.ok) sent++;
        else if (result.gone) {
          await removeSub(id);
          removed++;
          gone = true;
        } else for (const k of keys) await redis("DEL", k); // let tomorrow's run try again
      };

      if (!(prefs.triggers && prefs.triggers.countdown === false)) {
        for (const r of releases) {
          if (gone) break;
          if (!(sub.watch || []).includes(r.id)) continue;
          const n = daysUntil(r.date, today);
          if (!LEADS.includes(n) || !(prefs.lead && prefs.lead[String(n)])) continue;
          const key = await claim(`sent:${id}:${r.id}:${n}`, 90);
          if (!key) continue;
          await deliver({ title: r.name, body: `${countdownText(r.date, today)}: ${formatDate(r.date)}${r.confirmed ? "" : " (unconfirmed)"}`, url: "/" }, [key]);
        }
      }

      if (gone) continue;
      const fresh = [];
      for (const e of eventsFor(sub, events, today)) {
        const key = await claim(`sent:${id}:ev:${e.id}`, 30);
        if (key) fresh.push({ e, key });
      }
      if (fresh.length > MAX_SEPARATE) {
        await deliver({ title: "Release Radar", body: `${fresh.length} updates on releases you follow. Open the app to see them.`, url: "/" }, fresh.map((f) => f.key));
      } else {
        for (const { e, key } of fresh) {
          if (gone) break;
          const msg = eventMessage(e, releases.find((r) => r.id === e.releaseId));
          if (msg) await deliver(msg, [key]);
        }
      }
    }
    return res.status(200).json({ ok: true, devices: ids.length, sent, removed });
  } catch {
    return res.status(500).json({ error: "The reminder run failed." });
  }
}
