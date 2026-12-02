import React, { useEffect, useMemo, useState } from "react";
import { releases, asOf, retailerSearches } from "./data.js";
import {
  STATUS_LABELS,
  LISTING_LABELS,
  statusOf,
  daysUntil,
  cheapestFirst,
  formatDate,
  countdownText,
  monthGrid,
  monthLabel,
  groupByMonth,
  searchUrl,
  todayISO,
} from "./lib.js";
import Logo from "./Logo.jsx";
import PackArt from "./PackArt.jsx";

const TYPES = ["all", "main", "special", "premium", "promo"];
const REGIONS = ["all", "AU", "US", "JP", "GLOBAL"];
const WHEN = ["upcoming", "past", "all"];
const VIEWS = [
  { id: "calendar", label: "Calendar" },
  { id: "timeline", label: "Timeline" },
  { id: "list", label: "List" },
  { id: "watchlist", label: "Watchlist" },
  { id: "settings", label: "Settings" },
];
const DEFAULT_PREFS = {
  push: true,
  sms: false,
  phone: "",
  triggers: { announced: true, countdown: true, preorder: true, stock: true, dateChange: true },
  lead: { "30": true, "7": true, "1": true },
};
const TRIGGER_LABELS = [
  ["announced", "New set or product announced"],
  ["countdown", "Release countdown for items I watch"],
  ["preorder", "Preorders open for items I watch"],
  ["stock", "Back in stock or price drop"],
  ["dateChange", "Release date changed or delayed"],
];

function initialTheme(stored) {
  if (stored === "day" || stored === "night") return stored;
  if (stored === "midnight") return "night";
  if (stored) return "day";
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "day";
  } catch {
    return "day";
  }
}

function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw == null ? initial : JSON.parse(raw);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable: keep working in memory */
    }
  }, [key, value]);
  return [value, setValue];
}

function Badge({ status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>;
}

function WatchButton({ id, watch, toggle, label }) {
  const on = watch.includes(id);
  return (
    <button
      className={`star ${on ? "on" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        toggle(id);
      }}
      aria-pressed={on}
      aria-label={on ? "Remove from watchlist" : "Add to watchlist"}
      title={on ? "Remove from watchlist" : "Add to watchlist"}
    >
      {on ? "★" : "☆"}
      {label ? <span> {on ? "Watching" : "Watch"}</span> : null}
    </button>
  );
}

function Listings({ listings }) {
  if (!listings.length) {
    return <p className="muted">No retailer prices tracked yet. Use the search links above.</p>;
  }
  return (
    <div className="table-wrap">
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
    </div>
  );
}

function Detail({ release, today, watch, toggle, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={release.name} onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <div className="modal-top">
          <PackArt release={release} width={140} />
          <div>
            <div className="row-gap">
              <span className={`chip t-${release.type}`}>{release.type}</span>
              <span className="chip plain">{release.region}</span>
              <Badge status={statusOf(release, today)} />
            </div>
            <h2>{release.name}</h2>
            <p className="when">
              {formatDate(release.date)}
              {release.confirmed ? "" : " (unconfirmed)"} · {countdownText(release.date, today)}
            </p>
            <WatchButton id={release.id} watch={watch} toggle={toggle} label />
          </div>
        </div>

        {release.notes && <p>{release.notes}</p>}

        {release.products.length > 0 && (
          <>
            <h3>What's in it</h3>
            <ul className="products">
              {release.products.map((p) => (
                <li key={p.name}>
                  <strong>{p.name}</strong>
                  <span className="muted">{p.detail}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        <h3>Links</h3>
        <div className="row-gap">
          {release.links.map((l) => (
            <a key={l.url} className="pill" href={l.url} target="_blank" rel="noreferrer">
              {l.label} ↗
            </a>
          ))}
        </div>
        <p className="muted small">Find it at (opens a web search limited to that shop):</p>
        <div className="row-gap">
          {retailerSearches.map((r) => (
            <a key={r.site} className="pill soft" href={searchUrl(release, r.site)} target="_blank" rel="noreferrer">
              {r.label} ↗
            </a>
          ))}
        </div>

        <h3>Retailers</h3>
        <Listings listings={release.listings} />
      </div>
    </div>
  );
}

function Filters({ type, setType, region, setRegion, when, setWhen, showWhen }) {
  return (
    <section className="filters">
      {showWhen && <Select label="When" value={when} options={WHEN} onChange={setWhen} />}
      <Select label="Type" value={type} options={TYPES} onChange={setType} />
      <Select label="Region" value={region} options={REGIONS} onChange={setRegion} />
    </section>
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

function CalendarView({ items, today, open }) {
  const start = new Date(today + "T00:00:00Z");
  const [cursor, setCursor] = useState({ y: start.getUTCFullYear(), m: start.getUTCMonth() });
  const cells = monthGrid(cursor.y, cursor.m);
  const byDate = useMemo(() => {
    const map = {};
    for (const r of items) (map[r.date] ||= []).push(r);
    return map;
  }, [items]);

  const shift = (delta) => {
    const d = new Date(Date.UTC(cursor.y, cursor.m + delta, 1));
    setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
  };

  return (
    <section>
      <div className="cal-head">
        <button className="btn" onClick={() => shift(-1)} aria-label="Previous month">
          ←
        </button>
        <h2>{monthLabel(cursor.y, cursor.m)}</h2>
        <button className="btn" onClick={() => shift(1)} aria-label="Next month">
          →
        </button>
        <button className="btn ghost" onClick={() => setCursor({ y: start.getUTCFullYear(), m: start.getUTCMonth() })}>
          Today
        </button>
      </div>
      <div className="cal-grid">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="cal-dow">
            {d}
          </div>
        ))}
        {cells.map((iso, i) => (
          <div key={i} className={`cal-cell ${iso ? "" : "empty"} ${iso === today ? "today" : ""}`}>
            {iso && <span className="cal-num">{Number(iso.slice(8))}</span>}
            {iso &&
              (byDate[iso] || []).map((r) => (
                <button key={r.id} className={`chip cal-chip t-${r.type}`} onClick={() => open(r.id)} title={r.name}>
                  {r.name}
                </button>
              ))}
          </div>
        ))}
      </div>
      <p className="muted small">Tap a release to see the pack, links and retailers.</p>
    </section>
  );
}

function TimelineView({ items, today, open, watch, toggle }) {
  const groups = groupByMonth(items);
  if (!groups.length) return <p className="muted">Nothing matches these filters.</p>;
  return (
    <section className="timeline">
      {groups.map((g) => (
        <div key={g.key}>
          <h2 className="tl-month">{monthLabel(g.year, g.month)}</h2>
          {g.items.map((r) => {
            const past = daysUntil(r.date, today) < 0;
            return (
              <div key={r.id} className={`tl-row ${past ? "past" : ""}`}>
                <div className="tl-date">
                  <strong>{Number(r.date.slice(8))}</strong>
                  <span>{new Date(r.date + "T00:00:00Z").toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" })}</span>
                </div>
                <button className="tl-card" onClick={() => open(r.id)}>
                  <PackArt release={r} width={54} />
                  <div className="tl-text">
                    <div className="card-title">{r.name}</div>
                    <div className="muted">
                      {r.region} · {r.type}
                      {r.confirmed ? "" : " · unconfirmed"} · {countdownText(r.date, today)}
                    </div>
                  </div>
                  <Badge status={statusOf(r, today)} />
                </button>
                <WatchButton id={r.id} watch={watch} toggle={toggle} />
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

function ListView({ items, today, open, watch, toggle }) {
  if (!items.length) return <p className="muted">Nothing matches these filters.</p>;
  return (
    <ul className="grid">
      {items.map((r) => (
        <li key={r.id} className="tile" onClick={() => open(r.id)}>
          <WatchButton id={r.id} watch={watch} toggle={toggle} />
          <PackArt release={r} width={96} />
          <div className="tile-body">
            <span className={`chip t-${r.type}`}>{r.type}</span>
            <div className="card-title">{r.name}</div>
            <div className="muted">
              {formatDate(r.date, false)}
              {r.confirmed ? "" : " (unconfirmed)"}
            </div>
            <div className="row-gap">
              <Badge status={statusOf(r, today)} />
              <span className="muted small">{countdownText(r.date, today)}</span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function WatchlistView({ today, watch, toggle, open }) {
  const items = releases.filter((r) => watch.includes(r.id)).sort((a, b) => a.date.localeCompare(b.date));
  const soon = items.filter((r) => {
    const d = daysUntil(r.date, today);
    return d >= 0 && d <= 7;
  });
  return (
    <section>
      <h2>Your watchlist</h2>
      <p className="muted">Saved in this browser only for now. Accounts and alerts come next (see Settings).</p>
      {soon.length > 0 && (
        <div className="banner">
          {soon.map((r) => (
            <div key={r.id}>
              <strong>{r.name}</strong> is {countdownText(r.date, today).toLowerCase()}.
            </div>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <p>Nothing here yet. Tap the ☆ on any release to follow it.</p>
      ) : (
        <ListView items={items} today={today} open={open} watch={watch} toggle={toggle} />
      )}
    </section>
  );
}

function SettingsView({ prefs, setPrefs }) {
  const [perm, setPerm] = useState(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const set = (patch) => setPrefs({ ...prefs, ...patch });
  const setTrigger = (k) => set({ triggers: { ...prefs.triggers, [k]: !prefs.triggers[k] } });
  const setLead = (k) => set({ lead: { ...prefs.lead, [k]: !prefs.lead[k] } });
  const ask = async () => {
    if (typeof Notification === "undefined") return;
    try {
      setPerm(await Notification.requestPermission());
    } catch {
      /* permission prompt unavailable */
    }
  };
  const permText = {
    granted: "Allowed on this device",
    denied: "Blocked in your browser settings",
    default: "Not asked yet",
    unsupported: "This browser does not support notifications",
  }[perm];

  return (
    <section className="settings">
      <h2>Settings</h2>
      <div className="notice">
        Alerts are not sending yet. Your choices are saved on this device and will apply when accounts launch.
      </div>

      <div className="panel">
        <h3>Push notifications</h3>
        <label className="setting">
          <span>
            Push alerts (on by default)
            <small>Banners on your phone or computer, free.</small>
          </span>
          <input type="checkbox" checked={prefs.push} onChange={() => set({ push: !prefs.push })} />
        </label>
        <div className="setting">
          <span>
            This device
            <small>{permText}</small>
          </span>
          <button className="btn" onClick={ask} disabled={perm === "granted" || perm === "unsupported" || perm === "denied"}>
            Allow on this device
          </button>
        </div>
        <p className="muted small">On iPhone, add the site to your Home Screen first (Share, then Add to Home Screen).</p>
      </div>

      <div className="panel">
        <h3>Text messages (SMS)</h3>
        <label className="setting">
          <span>
            Also send me a text
            <small>Off by default. Standard SMS rates may apply to the sender.</small>
          </span>
          <input type="checkbox" checked={prefs.sms} onChange={() => set({ sms: !prefs.sms })} />
        </label>
        {prefs.sms && (
          <div className="setting">
            <input
              className="input"
              type="tel"
              inputMode="tel"
              placeholder="Mobile number"
              value={prefs.phone}
              onChange={(e) => set({ phone: e.target.value })}
              aria-label="Mobile number"
            />
          </div>
        )}
      </div>

      <div className="panel">
        <h3>What to alert me about</h3>
        {TRIGGER_LABELS.map(([key, label]) => (
          <label key={key} className="setting">
            <span>{label}</span>
            <input type="checkbox" checked={prefs.triggers[key]} onChange={() => setTrigger(key)} />
          </label>
        ))}
      </div>

      <div className="panel">
        <h3>Countdown reminders</h3>
        {[["30", "30 days before"], ["7", "7 days before"], ["1", "1 day before"]].map(([key, label]) => (
          <label key={key} className="setting">
            <span>{label}</span>
            <input type="checkbox" checked={!!prefs.lead[key]} onChange={() => setLead(key)} />
          </label>
        ))}
      </div>
    </section>
  );
}

export default function App() {
  const today = todayISO();
  const [view, setView] = useStored("rr-view", "calendar");
  const [themeRaw, setTheme] = useStored("rr-theme", null);
  const theme = initialTheme(themeRaw);
  const [prefs, setPrefs] = useStored("rr-prefs", DEFAULT_PREFS);
  const [watch, setWatch] = useStored("rr-watch", []);
  const [type, setType] = useState("all");
  const [region, setRegion] = useState("all");
  const [when, setWhen] = useState("upcoming");
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const toggle = (id) => setWatch((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));

  const filtered = useMemo(
    () =>
      releases
        .filter((r) => (type === "all" ? true : r.type === type))
        .filter((r) => (region === "all" ? true : r.region === region))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [type, region]
  );

  const listItems = useMemo(() => {
    const out = filtered.filter((r) => {
      const d = daysUntil(r.date, today);
      return when === "all" ? true : when === "upcoming" ? d >= 0 : d < 0;
    });
    return when === "past" ? [...out].reverse() : out;
  }, [filtered, when, today]);

  const next = releases
    .filter((r) => daysUntil(r.date, today) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0];

  const current = releases.find((r) => r.id === selected);

  return (
    <>
      <nav className="nav">
        <div className="nav-in">
          <a className="brand" href="/" onClick={(e) => { e.preventDefault(); setView("calendar"); }}>
            <Logo />
            <span>
              Release<b>Radar</b>
            </span>
          </a>
          <div className="nav-links" role="tablist">
            {VIEWS.map((v) => (
              <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? "active" : ""} onClick={() => setView(v.id)}>
                {v.label}
                {v.id === "watchlist" && watch.length > 0 ? <em>{watch.length}</em> : null}
              </button>
            ))}
          </div>
          <div className="nav-right">
            <button
              className="mode"
              onClick={() => setTheme(theme === "night" ? "day" : "night")}
              title={theme === "night" ? "Switch to day mode" : "Switch to night mode"}
              aria-label={theme === "night" ? "Switch to day mode" : "Switch to night mode"}
            >
              {theme === "night" ? "☀️" : "🌙"}
            </button>
            <button className="btn ghost" disabled title="Accounts and phone alerts are the next feature">
              Sign in · soon
            </button>
          </div>
        </div>
      </nav>

      <main className="wrap">
        <header className="hero">
          <h1>Never miss a Pokémon TCG drop ✨</h1>
          <p className="muted">
            Hand-seeded data as of {formatDate(asOf)}. Always confirm dates and prices with the retailer.
          </p>
          {next && (
            <button className="next" onClick={() => setSelected(next.id)}>
              Next up: <strong>{next.name}</strong> · {formatDate(next.date)} · {countdownText(next.date, today)}
            </button>
          )}
        </header>

        {view !== "watchlist" && view !== "settings" && (
          <Filters type={type} setType={setType} region={region} setRegion={setRegion} when={when} setWhen={setWhen} showWhen={view === "list"} />
        )}

        {view === "calendar" && <CalendarView items={filtered} today={today} open={setSelected} />}
        {view === "timeline" && <TimelineView items={filtered} today={today} open={setSelected} watch={watch} toggle={toggle} />}
        {view === "list" && <ListView items={listItems} today={today} open={setSelected} watch={watch} toggle={toggle} />}
        {view === "watchlist" && <WatchlistView today={today} watch={watch} toggle={toggle} open={setSelected} />}
        {view === "settings" && <SettingsView prefs={prefs} setPrefs={setPrefs} />}
      </main>

      <footer className="foot muted">Unofficial fan project. Not affiliated with The Pokémon Company, Nintendo or any retailer.</footer>

      {current && <Detail release={current} today={today} watch={watch} toggle={toggle} onClose={() => setSelected(null)} />}
    </>
  );
}
