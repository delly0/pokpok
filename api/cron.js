// Runs once a day (see vercel.json). Sends countdown reminders and change alerts
// (new releases, preorders opening, restocks, price drops, date changes) for what each device cares about.
import { releases } from "../src/allReleases.js";
import { events } from "../src/events.generated.js";
import { lowest } from "../src/lowest.generated.js";
import { usual } from "../src/usual.generated.js";
import { priceVsUsual, retailVs } from "../src/guide.js";
import { cardNames } from "../src/cards.generated.js";
import { matchNames } from "../src/fav.js";
import { health } from "../src/health.generated.js";
import { problemWith } from "../src/health.js";
import { daysUntil, todayISO, formatDate, countdownText } from "../src/lib.js";
import { dbReady, redis, configurePush, sendTo, removeSub, notReady, inQuietHours } from "./_lib.js";

const LEADS = [30, 7, 1];
const TRIGGER_FOR = { announced: "announced", preorder: "preorder", restock: "stock", price_drop: "stock", dateChange: "dateChange", firstAU: "firstAU" };
const EVENT_WINDOW_DAYS = 3; // a missed day is picked up the next day; sent alerts are remembered so nothing repeats
const MAX_SEPARATE = 3; // more than this many alerts at once are sent as one summary

const money = (n) => (typeof n === "number" ? `A$${n}` : "");

// " (cheaper than usual, about A$131)" for a standard product; empty when there is nothing to compare with.
function usualNote(e) {
  const vs = typeof e.price === "number" && e.label ? priceVsUsual(e.price, usual[`${e.releaseId}|${e.label}`]) : null;
  const rv = typeof e.price === "number" && e.label ? retailVs(e.price, e.label) : null;
  const store = rv && rv.state === "below" ? ` ${-rv.pct}% under the usual store price of A$${rv.ref}` : rv && (rv.state === "over" || rv.state === "far") ? ` ${rv.pct}% over the usual store price of A$${rv.ref}` : "";
  if (rv && rv.pct <= -30) return ` (${-rv.pct}% under the usual store price of A$${rv.ref}, which is unusually low: check the price at checkout)`;
  if (vs) return ` (${vs.text.toLowerCase()}, usually about A$${vs.median}${store ? "," + store : ""})`;
  return store ? ` (${store.trim()})` : "";
}

export function eventMessage(e, release) {
  const name = release ? release.name : e.name || "Pokémon TCG";
  const what = [e.label, money(e.price)].filter(Boolean).join(" ");
  switch (e.type) {
    case "preorder":
      return { title: name, body: `Preorder open at ${e.retailer}: ${what}${usualNote(e)}`, url: e.url };
    case "restock":
      return { title: name, body: `Back in stock at ${e.retailer}: ${what}${usualNote(e)}`, url: e.url };
    case "price_drop":
      return { title: name, body: `Price drop at ${e.retailer}: ${e.label || "product"} ${money(e.prev)} to ${money(e.price)}${usualNote(e)}`, url: e.url };
    case "announced":
      return { title: "New release", body: `${name} is now on the calendar${e.date ? ` (${formatDate(e.date)})` : ""}`, url: "/" };
    case "firstAU":
      return { title: name, body: `First Australian listing of this ${e.language || "non-English"} set at ${e.retailer}: ${what}`, url: e.url };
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
    return e.type === "announced" || e.type === "firstAU" || watch.includes(e.releaseId);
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
      // Paused, or inside quiet hours: send nothing now. Nothing is claimed, so alerts still go out on a later run (events stay valid for 3 days).
      if (prefs.paused || inQuietHours(prefs.quiet)) continue;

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

      // Price targets: alert when the cheapest in-stock price for that product is at or under the target.
      if (!(prefs.triggers && prefs.triggers.stock === false)) {
        for (const pa of sub.priceAlerts || []) {
          if (gone) break;
          const hit = lowest[`${pa.releaseId}|${pa.kind}`];
          if (!hit || hit.price > pa.max) continue;
          const key = await claim(`sent:${id}:pa:${pa.releaseId}:${pa.kind}:${pa.max}`, 14);
          if (!key) continue;
          const rel = releases.find((r) => r.id === pa.releaseId);
          await deliver({ title: rel ? rel.name : "Price target hit", body: `${pa.kind} is ${money(hit.price)} at ${hit.retailer} (your target ${money(pa.max)})`, url: hit.url }, [key]);
        }
      }

      // Favourite Pokémon: a set coming out soon (or out in the last 2 weeks) has cards of them.
      if (!gone && !(prefs.triggers && prefs.triggers.favourites === false) && (sub.favourites || []).length) {
        const hits = [];
        for (const r of releases) {
          const d = daysUntil(r.date, today);
          if (d < -14 || d > 60 || !cardNames[r.id]) continue;
          const found = matchNames(cardNames[r.id], sub.favourites);
          if (!found.length) continue;
          const key = await claim(`sent:${id}:fav:${r.id}`, 90);
          if (key) hits.push({ r, found, key });
        }
        if (hits.length > MAX_SEPARATE) {
          await deliver({ title: "pokpok", body: `${hits.length} sets have cards of your favourite Pokémon. Open the app to see them.`, url: "/" }, hits.map((h) => h.key));
        } else {
          for (const h of hits) {
            if (gone) break;
            await deliver({ title: h.r.name, body: `Has cards of your favourites: ${h.found.slice(0, 5).join(", ")}${h.found.length > 5 ? " and more" : ""}`, url: "/" }, [h.key]);
          }
        }
      }

      // Opt-in: tell whoever looks after the app when prices stopped updating. Once a day at most.
      if (!gone && prefs.triggers && prefs.triggers.health === true) {
        const problem = problemWith(health);
        if (problem) {
          const key = await claim(`sent:${id}:health:${today}`, 2);
          if (key) await deliver({ title: "pokpok needs a look", body: problem, url: "/" }, [key]);
        }
      }

      if (gone) continue;
      const fresh = [];
      for (const e of eventsFor(sub, events, today)) {
        const key = await claim(`sent:${id}:ev:${e.id}`, 30);
        if (key) fresh.push({ e, key });
      }
      if (fresh.length > MAX_SEPARATE) {
        await deliver({ title: "pokpok", body: `${fresh.length} updates on releases you follow. Open the app to see them.`, url: "/" }, fresh.map((f) => f.key));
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
