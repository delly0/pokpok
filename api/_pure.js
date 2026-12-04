// Small pure helpers for the alert endpoints. Kept apart from _lib.js so tests can import them without the push library.
export const bool = (v, fallback) => (typeof v === "boolean" ? v : fallback);

const hhmm = (v, fallback) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fallback);
export function cleanQuiet(q = {}) {
  return { on: bool(q.on, false), from: hhmm(q.from, "22:00"), to: hhmm(q.to, "07:00") };
}

const KINDS = ["Elite Trainer Box", "Booster Bundle", "Booster Box", "Booster Pack", "Ultra Premium Collection"];

// Price targets: [{ releaseId, kind, max }], at most 50.
export function cleanPriceAlerts(a) {
  if (!Array.isArray(a)) return [];
  return a
    .filter((x) => x && typeof x.releaseId === "string" && x.releaseId.length <= 80 && KINDS.includes(x.kind) && Number.isFinite(Number(x.max)) && Number(x.max) > 0 && Number(x.max) < 5000)
    .slice(0, 50)
    .map((x) => ({ releaseId: x.releaseId, kind: x.kind, max: Math.round(Number(x.max) * 100) / 100 }));
}

// True when "now" (Brisbane, UTC+10) falls inside the user's quiet hours. Handles ranges that cross midnight.
export function inQuietHours(quiet, now = new Date()) {
  if (!quiet || !quiet.on) return false;
  const local = new Date(now.getTime() + 10 * 3600e3);
  const mins = local.getUTCHours() * 60 + local.getUTCMinutes();
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const a = toMin(quiet.from);
  const b = toMin(quiet.to);
  if (a === b) return false;
  return a < b ? mins >= a && mins < b : mins >= a || mins < b;
}

