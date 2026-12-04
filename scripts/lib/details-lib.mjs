// Builds what each release looks like and contains from the shops' own product data. Pure functions.
import { STANDARD_KINDS } from "./catalog-lib.mjs";

const IMAGE_PRIORITY = ["Elite Trainer Box", "Booster Box", "Booster Bundle", "Booster Pack", "Ultra Premium Collection", "Battle Deck", "Tin", "Mini Tin", "Collection", "Blister"];
const AVAILABLE = new Set(["selling", "preorder"]);
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const mostCommon = (values) => {
  const count = new Map();
  for (const v of values) count.set(JSON.stringify(v), (count.get(JSON.stringify(v)) || 0) + 1);
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0];
  return best ? JSON.parse(best[0]) : null;
};

// { releaseId: { image, kind, kinds: { kind: { packs, contents, shops } } } } from the latest run of each shop.
// Candidates (one-off products not yet matched to a release) are filed under the id they will get.
export function buildDetails(observations) {
  const lastRun = new Map();
  for (const o of observations) if (o.source === "catalog-run" && o.ok) lastRun.set(o.shopId, o.run);
  const byId = {};
  for (const o of observations) {
    if (!o.ok || lastRun.get(o.shopId) !== o.run) continue;
    let id = null;
    if (o.source === "catalog") id = o.releaseId;
    else if (o.source === "catalog-candidate" && o.name) id = norm(o.name).replace(/ /g, "-");
    const kind = o.kind || o.label;
    if (!id || !kind) continue;
    ((byId[id] ||= []).push({ ...o, kind }));
  }
  const out = {};
  for (const [id, rows] of Object.entries(byId)) {
    const kindsSeen = new Set(rows.map((r) => r.kind));
    const kinds = {};
    for (const kind of kindsSeen) {
      if (!STANDARD_KINDS.has(kind) && kindsSeen.size > 1) continue; // a set's many collections are not one product
      const ofKind = rows.filter((r) => r.kind === kind);
      const contents = mostCommon(ofKind.filter((r) => r.contents && r.contents.length).map((r) => r.contents));
      const packs = kind === "Booster Pack" ? null : mostCommon(ofKind.filter((r) => r.packs).map((r) => r.packs)); // one pack is one pack
      if (contents || packs) kinds[kind] = { packs: packs || null, contents: contents || [], shops: new Set(ofKind.map((r) => r.shopId)).size };
    }
    let image = null;
    for (const kind of IMAGE_PRIORITY) {
      const withImage = rows.filter((r) => r.kind === kind && r.image);
      if (withImage.length) {
        image = (withImage.find((r) => AVAILABLE.has(r.status)) || withImage[0]).image;
        break;
      }
    }
    image = image || (rows.find((r) => r.image) || {}).image || null;
    const kind = mostCommon(rows.map((r) => r.kind));
    if (image || Object.keys(kinds).length) out[id] = { image, kind, kinds };
  }
  return out;
}
