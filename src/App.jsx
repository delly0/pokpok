import React, { useMemo, useState } from "react";
import { releases, asOf } from "./data.js";
import {
  STATUS_LABELS,
  LISTING_LABELS,
  statusOf,
  daysUntil,
  cheapestFirst,
  formatDate,
  countdownText,
  buildICS,
  todayISO,
} from "./lib.js";

const TYPES = ["all", "main", "special", "premium", "promo"];
const REGIONS = ["all", "AU", "US", "JP", "GLOBAL"];
const WHEN = ["upcoming", "past", "all"];

function downloadICS(items) {
  const blob = new Blob([buildICS(items)], { type: "text/calendar" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "pokemon-tcg-releases.ics";
  a.click();
  URL.revokeObjectURL(url);
}

function Badge({ status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>;
}

function Listings({ listings }) {
  if (!listings.length) {
    return <p className="muted">No retailer data yet. Retailer tracking comes in the next phase.</p>;
  }
  return (
    <table className="listings">
      <thead>
        <tr>
          <th>Retailer</th>
          <th>Price (AUD)</th>
          <th>Status</th>
          <th>Last checked</th>
        </tr>
      </thead>
      <tbody>
        {cheapestFirst(listings).map((l) => (
          <tr key={l.retailer}>
            <td>
              <a href={l.url} target="_blank" rel="noreferrer">
                {l.retailer}
              </a>
            </td>
            <td>{l.price == null ? "n/a" : `A$${l.price}`}</td>
            <td>{LISTING_LABELS[l.status]}</td>
            <td>{l.checked}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Card({ release, today }) {
  const [open, setOpen] = useState(false);
  const status = statusOf(release, today);
  return (
    <li className="card">
      <button className="card-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div>
          <div className="card-title">{release.name}</div>
          <div className="muted">
            {formatDate(release.date)}
            {release.confirmed ? "" : " (unconfirmed)"} · {release.region} · {release.type}
          </div>
        </div>
        <div className="card-right">
          <Badge status={status} />
          <span className="countdown">{countdownText(release.date, today)}</span>
        </div>
      </button>
      {open && (
        <div className="card-body">
          {release.notes && <p>{release.notes}</p>}
          <Listings listings={release.listings || []} />
          <p className="muted">
            <a href={release.source} target="_blank" rel="noreferrer">
              Source
            </a>
          </p>
        </div>
      )}
    </li>
  );
}

function Select({ label, value, options, onChange }) {
  return (
    <label className="select">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function App() {
  const today = todayISO();
  const [type, setType] = useState("all");
  const [region, setRegion] = useState("all");
  const [when, setWhen] = useState("upcoming");

  const items = useMemo(() => {
    return releases
      .filter((r) => (type === "all" ? true : r.type === type))
      .filter((r) => (region === "all" ? true : r.region === region))
      .filter((r) => {
        const d = daysUntil(r.date, today);
        return when === "all" ? true : when === "upcoming" ? d >= 0 : d < 0;
      })
      .sort((a, b) => (when === "past" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)));
  }, [type, region, when, today]);

  const next = releases
    .filter((r) => daysUntil(r.date, today) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0];

  return (
    <main className="wrap">
      <header>
        <h1>Pokémon TCG Release Radar</h1>
        <p className="muted">Hand-seeded data as of {formatDate(asOf)}. Always confirm dates and prices with the retailer.</p>
        {next && (
          <p className="next">
            Next: <strong>{next.name}</strong> · {formatDate(next.date)} · {countdownText(next.date, today)}
          </p>
        )}
      </header>

      <section className="filters">
        <Select label="When" value={when} options={WHEN} onChange={setWhen} />
        <Select label="Type" value={type} options={TYPES} onChange={setType} />
        <Select label="Region" value={region} options={REGIONS} onChange={setRegion} />
        <button className="btn" onClick={() => downloadICS(items)} disabled={!items.length}>
          Add to calendar (.ics)
        </button>
      </section>

      {items.length === 0 ? (
        <p className="muted">Nothing matches these filters.</p>
      ) : (
        <ul className="cards">
          {items.map((r) => (
            <Card key={r.id} release={r} today={today} />
          ))}
        </ul>
      )}
    </main>
  );
}
