import React, { useState } from "react";
import { releases } from "./releases.js";
import { countdownText, daysUntil, formatDate } from "./lib.js";
import { buildIcs, releaseEvents } from "./ics.js";
import { lowest } from "./lowest.generated.js";

export const STANDARD = ["Elite Trainer Box", "Booster Box", "Booster Bundle", "Booster Pack", "Ultra Premium Collection"];

const money = (n) => (typeof n === "number" && Number.isFinite(n) ? `A$${n.toFixed(2).replace(/\.00$/, "")}` : "n/a");

// Product types worth offering for a release: the standard ones plus whatever its shops list.
export function kindsFor(release) {
  const seen = new Set(release.listings.map((l) => l.label).filter((l) => STANDARD.includes(l)));
  if (release.kind && STANDARD.includes(release.kind)) seen.add(release.kind);
  return seen.size ? STANDARD.filter((k) => seen.has(k)) : STANDARD;
}

// "Add to collection": record a box you preordered or own. Collapsed until you need it.
export function AddToCollection({ release, add }) {
  const kinds = kindsFor(release);
  const shops = [...new Set(release.listings.map((l) => l.retailer))];
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: kinds[0], qty: 1, paid: "", shop: "", status: daysUntil(release.date) >= 0 ? "preordered" : "owned" });
  const [done, setDone] = useState(false);
  const set = (patch) => setF({ ...f, ...patch });
  const submit = (e) => {
    e.preventDefault();
    const paid = f.paid === "" ? null : Number(f.paid);
    add({ id: `${release.id}|${f.kind}|${Date.now()}`, releaseId: release.id, kind: f.kind, qty: Math.max(1, Math.min(99, Number(f.qty) || 1)), paid: Number.isFinite(paid) ? paid : null, shop: f.shop.trim().slice(0, 40), status: f.status, added: new Date().toISOString().slice(0, 10) });
    setDone(true);
    setOpen(false);
  };
  return (
    <div className="addcol">
      {!open ? (
        <button className="btn" onClick={() => { setOpen(true); setDone(false); }}>
          {done ? "Added ✓ Add another" : "＋ Add to my collection"}
        </button>
      ) : (
        <form className="panel form" onSubmit={submit}>
          <label className="field">Product
            <select value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{kinds.map((k) => <option key={k}>{k}</option>)}</select>
          </label>
          <label className="field">Status
            <select value={f.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="preordered">Preordered, waiting</option>
              <option value="owned">I have it</option>
            </select>
          </label>
          <label className="field">How many
            <input className="input" type="number" min="1" max="99" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
          </label>
          <label className="field">Paid each (A$)
            <input className="input" type="number" min="0" step="0.01" inputMode="decimal" placeholder="optional" value={f.paid} onChange={(e) => set({ paid: e.target.value })} />
          </label>
          <label className="field">Shop
            <input className="input" list={`shops-${release.id}`} placeholder="optional" value={f.shop} onChange={(e) => set({ shop: e.target.value })} />
            <datalist id={`shops-${release.id}`}>{shops.map((s) => <option key={s} value={s} />)}</datalist>
          </label>
          <div className="row-gap">
            <button className="btn" type="submit">Save</button>
            <button className="btn ghost" type="button" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

// "Tell me when it drops under A$X": only for like-for-like products, because those prices are comparable across shops.
export function PriceTarget({ release, targets, setTargets }) {
  const kinds = kindsFor(release);
  const [kind, setKind] = useState(kinds[0]);
  const [max, setMax] = useState("");
  const mine = targets.filter((t) => t.releaseId === release.id);
  const now = lowest[`${release.id}|${kind}`];
  const save = (e) => {
    e.preventDefault();
    const n = Number(max);
    if (!Number.isFinite(n) || n <= 0) return;
    setTargets([...targets.filter((t) => !(t.releaseId === release.id && t.kind === kind)), { releaseId: release.id, kind, max: Math.round(n * 100) / 100 }]);
    setMax("");
  };
  return (
    <>
      <h3>Price alert</h3>
      <form className="row-gap" onSubmit={save}>
        <select className="input short" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Product">{kinds.map((k) => <option key={k}>{k}</option>)}</select>
        <input className="input short" type="number" min="1" step="0.01" inputMode="decimal" placeholder="Alert me under A$" value={max} onChange={(e) => setMax(e.target.value)} aria-label="Target price in Australian dollars" />
        <button className="btn" type="submit">Set alert</button>
      </form>
      <p className="muted small">{now ? `Cheapest in stock now: ${money(now.price)} at ${now.retailer}.` : "Not in stock anywhere right now."} Alerts need push turned on in Settings and are checked once a day.</p>
      {mine.map((t) => (
        <div key={t.kind} className="setting">
          <span>{t.kind}: under {money(t.max)}</span>
          <button className="link-btn" onClick={() => setTargets(targets.filter((x) => !(x.releaseId === t.releaseId && x.kind === t.kind)))}>Remove</button>
        </div>
      ))}
    </>
  );
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CalendarFeed({ watch }) {
  const [copied, setCopied] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const link = `${origin}/calendar.ics${watch.length ? `?watch=${watch.map(encodeURIComponent).join(",")}` : ""}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link", link);
    }
  };
  return (
    <div className="panel">
      <h3>Put releases in your phone calendar</h3>
      <p className="muted small">
        {watch.length ? "A live feed of the releases you are watching." : "A live feed of every release (star some releases to narrow it down)."} Subscribe once and dates update on their own, including date changes.
      </p>
      <div className="row-gap">
        <a className="btn" href={link.replace(/^https?:/, "webcal:")}>Subscribe</a>
        <button className="btn ghost" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
        <button className="btn ghost" onClick={() => download("pokpok.ics", buildIcs(releaseEvents(releases, watch.length ? watch : null)))}>Download .ics</button>
      </div>
      <p className="muted small">Android and Google Calendar: Settings, Add calendar, From URL, paste the link. Subscribe works directly on iPhone and Mac.</p>
    </div>
  );
}

export default function CollectionView({ today, watch, items, setItems, open, watching, favourites }) {
  const rel = (id) => releases.find((r) => r.id === id);
  const rows = items.map((i) => ({ ...i, r: rel(i.releaseId) })).filter((i) => i.r);
  const update = (id, patch) => setItems(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const spent = rows.reduce((s, i) => s + (i.paid != null ? i.paid * i.qty : 0), 0);
  const waiting = rows.filter((i) => i.status === "preordered");
  const soon = waiting.filter((i) => { const d = daysUntil(i.r.date, today); return d >= 0 && d <= 14; }).sort((a, b) => a.r.date.localeCompare(b.r.date));
  const unpaid = rows.filter((i) => i.paid == null).length;

  return (
    <section>
      <h2>Your collection</h2>
      <p className="muted">Boxes you have preordered or own. Saved on this device only.</p>

      {soon.length > 0 && (
        <div className="banner">
          {soon.map((i) => (
            <div key={i.id}><strong>{i.r.name}</strong> {i.kind} ({i.qty}) arrives {countdownText(i.r.date, today).toLowerCase()}{i.shop ? ` from ${i.shop}` : ""}.</div>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <p>Nothing here yet. Open any release and tap “Add to my collection”.</p>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="listings">
              <thead><tr><th>Product</th><th>Qty</th><th>Paid each</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <button className="link-btn" onClick={() => open(i.r.id)}>{i.r.name}</button>
                      <span className="muted small"> · {i.kind}{i.shop ? ` · ${i.shop}` : ""}</span>
                    </td>
                    <td>{i.qty}</td>
                    <td>{i.paid != null ? money(i.paid) : "n/a"}</td>
                    <td>
                      {i.status === "preordered" ? (
                        <>
                          <span className="small">Arrives {formatDate(i.r.date, false)}</span>{" "}
                          <button className="link-btn" onClick={() => update(i.id, { status: "owned" })}>Got it</button>
                        </>
                      ) : "Owned"}
                    </td>
                    <td><button className="link-btn" onClick={() => setItems(items.filter((x) => x.id !== i.id))} aria-label="Remove">✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            <strong>Total spent: {money(spent)}</strong>
            {unpaid ? <span className="muted small"> ({unpaid} without a price)</span> : null}
          </p>
        </div>
      )}

      <CalendarFeed watch={[...new Set([...watch, ...waiting.map((i) => i.releaseId)])]} />

      <h2>Favourite cards</h2>
      {favourites}

      <h2>Watching</h2>
      {watching}
    </section>
  );
}
