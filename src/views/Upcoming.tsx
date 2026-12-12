import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { countdown, dayNum, daysUntil, longDate, monthOf, weekday } from "../lib";
import { Chips, Empty, LangChip, Loading, WatchButton } from "../ui";

type Lang = "all" | "en" | "ja";

export default function Upcoming() {
  const sets = useQuery(api.catalog.upcoming);
  const [lang, setLang] = useState<Lang>("all"); // not remembered: a forgotten filter would hide releases
  if (!sets) return <Loading label="Loading release dates" />;

  const shown = sets.filter((s) => (lang === "all" || s.lang === lang) && s.kind !== "deck");
  const ahead = shown.filter((s) => daysUntil(s.releaseDate) >= 0);
  const recent = shown.filter((s) => daysUntil(s.releaseDate) < 0).reverse();
  const next = ahead[0];
  const months = new Map<string, typeof ahead>();
  for (const s of ahead) months.set(monthOf(s.releaseDate), [...(months.get(monthOf(s.releaseDate)) ?? []), s]);

  return (
    <>
      <div className="page-head">
        <h1>Upcoming</h1>
        <p className="muted">English and Japanese set release dates.</p>
      </div>

      {next && (
        <a className="hero-next" href={`#/set/${next.key}`}>
          <div className="hero-count">
            <strong>{daysUntil(next.releaseDate)}</strong>
            <span>{daysUntil(next.releaseDate) === 1 ? "day" : "days"}</span>
          </div>
          <div className="hero-text">
            <span className="eyebrow">Next release</span>
            <h2>{next.name}</h2>
            <span>
              {longDate(next.releaseDate)} · {next.lang === "ja" ? "Japanese" : "English"}
            </span>
          </div>
          <WatchButton compact watch={{ kind: "set", key: next.key, name: next.name }} />
        </a>
      )}

      <Chips label="Language" value={lang} onChange={setLang} options={[{ value: "all", label: "All" }, { value: "en", label: "English" }, { value: "ja", label: "Japanese" }]} />

      {!ahead.length && <Empty title={lang === "all" ? "No upcoming sets announced yet" : `No upcoming ${lang === "ja" ? "Japanese" : "English"} sets announced yet`}>
          New sets appear here as soon as a date is published.{recent.length ? " Recent releases are below." : ""}
        </Empty>}

      {[...months].map(([month, list]) => (
        <section key={month} className="month">
          <h3>{month}</h3>
          <ul className="rows">
            {list.map((s) => (
              <SetRow key={s.key} s={s} />
            ))}
          </ul>
        </section>
      ))}

      {recent.length > 0 && (
        <section className="month">
          <h3>Just released</h3>
          <ul className="rows">
            {recent.map((s) => (
              <SetRow key={s.key} s={s} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function SetRow({ s }: { s: { key: string; name: string; lang: "en" | "ja"; releaseDate: string; kind: string; inStock?: number; items?: number } }) {
  const d = daysUntil(s.releaseDate);
  return (
    <li>
      <a className="row" href={`#/set/${s.key}`}>
        <div className={`date-block ${d < 0 ? "past" : ""}`}>
          <strong>{dayNum(s.releaseDate)}</strong>
          <span>{weekday(s.releaseDate)}</span>
        </div>
        <div className="row-main">
          <strong>{s.name}</strong>
          <div className="row-meta">
            <LangChip lang={s.lang} />
            {s.kind === "special" && <span className="chip kind">Special set</span>}
            {(s.items ?? 0) > 0 && <span className="chip status-preorder">{s.inStock ? `${s.inStock} to buy` : "Listed in shops"}</span>}
          </div>
        </div>
        <div className="row-end">
          <span className={`when ${d >= 0 && d <= 7 ? "soon" : ""}`}>{countdown(s.releaseDate)}</span>
          <WatchButton compact watch={{ kind: "set", key: s.key, name: s.name }} />
        </div>
      </a>
    </li>
  );
}
