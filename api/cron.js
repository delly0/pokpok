// Runs once a day (see vercel.json) and sends countdown reminders for watched releases.
import { releases } from "../src/allReleases.js";
import { daysUntil, todayISO, formatDate, countdownText } from "../src/lib.js";
import { dbReady, redis, configurePush, sendTo, removeSub, notReady } from "./_lib.js";

const LEADS = [30, 7, 1];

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
      if (prefs.triggers && prefs.triggers.countdown === false) continue;

      for (const r of releases) {
        if (!(sub.watch || []).includes(r.id)) continue;
        const n = daysUntil(r.date, today);
        if (!LEADS.includes(n) || !(prefs.lead && prefs.lead[String(n)])) continue;

        // Claim this reminder first so it can never be sent twice.
        const key = `sent:${id}:${r.id}:${n}`;
        const claimed = await redis("SET", key, "1", "NX", "EX", String(60 * 60 * 24 * 90));
        if (!claimed) continue;

        const result = await sendTo(sub, {
          title: r.name,
          body: `${countdownText(r.date, today)}: ${formatDate(r.date)}${r.confirmed ? "" : " (unconfirmed)"}`,
          url: "/",
        });
        if (result.ok) {
          sent++;
        } else if (result.gone) {
          await removeSub(id);
          removed++;
          break;
        } else {
          await redis("DEL", key); // let tomorrow's run try again
        }
      }
    }
    return res.status(200).json({ ok: true, devices: ids.length, sent, removed });
  } catch {
    return res.status(500).json({ error: "The reminder run failed." });
  }
}
