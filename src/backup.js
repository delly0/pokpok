// Backup and restore of everything kept on this device. Used by the site (export, import, sync code) and by /api/backup.
import { cleanPriceAlerts } from "../api/_pure.js";
import { cleanFavourites } from "./fav.js";

const str = (v, n) => String(v ?? "").slice(0, n);
const KINDS = new Set(["Elite Trainer Box", "Booster Box", "Booster Bundle", "Booster Pack", "Ultra Premium Collection"]);

// Keeps only the fields we know about, with sane sizes, so a bad or hostile file cannot put junk in the app.
export function cleanBackup(d) {
  if (!d || typeof d !== "object") return null;
  const watch = Array.isArray(d.watch) ? [...new Set(d.watch.filter((x) => typeof x === "string" && x.length <= 80))].slice(0, 200) : [];
  const collection = (Array.isArray(d.collection) ? d.collection : [])
    .filter((i) => i && typeof i.releaseId === "string" && KINDS.has(i.kind))
    .slice(0, 300)
    .map((i) => ({
      id: str(i.id, 120) || `${i.releaseId}|${i.kind}|${Math.random().toString(36).slice(2)}`,
      releaseId: str(i.releaseId, 80),
      kind: i.kind,
      qty: Math.max(1, Math.min(99, Number(i.qty) || 1)),
      paid: Number.isFinite(Number(i.paid)) && i.paid !== null && i.paid !== "" ? Math.max(0, Math.min(99999, Number(i.paid))) : null,
      shop: str(i.shop, 40),
      status: i.status === "owned" ? "owned" : "preordered",
      added: /^\d{4}-\d{2}-\d{2}$/.test(i.added || "") ? i.added : new Date().toISOString().slice(0, 10),
    }));
  const p = d.prefs && typeof d.prefs === "object" ? d.prefs : null;
  const prefs = p
    ? {
        triggers: Object.fromEntries(Object.entries(p.triggers || {}).filter(([k, v]) => /^[a-zA-Z]{1,20}$/.test(k) && typeof v === "boolean").slice(0, 20)),
        lead: Object.fromEntries(Object.entries(p.lead || {}).filter(([k, v]) => /^\d{1,3}$/.test(k) && typeof v === "boolean").slice(0, 10)),
        paused: p.paused === true,
        quiet: { on: !!(p.quiet && p.quiet.on === true), from: /^([01]\d|2[0-3]):[0-5]\d$/.test((p.quiet || {}).from) ? p.quiet.from : "22:00", to: /^([01]\d|2[0-3]):[0-5]\d$/.test((p.quiet || {}).to) ? p.quiet.to : "07:00" },
      }
    : null;
  return { v: 1, watch, collection, targets: cleanPriceAlerts(d.targets), prefs, favs: Array.isArray(d.favs) ? cleanFavourites(d.favs) : null };
}
