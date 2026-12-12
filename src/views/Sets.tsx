import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { daysUntil, longDate, money, useStored } from "../lib";
import { Chips, Empty, LangChip, Loading, WatchButton } from "../ui";

type Lang = "all" | "en" | "ja";

export type SetTile = {
  key: string;
  name: string;
  lang: "en" | "ja";
  releaseDate: string;
  cardCount?: number;
  topCards?: string[];
  items?: number;
  inStock?: number;
  fromAud?: number;
};

export function SetCard({ s, footer }: { s: SetTile; footer?: React.ReactNode }) {
  const dated = s.releaseDate > "1996";
  return (
    <a className="set-card" href={`#/set/${s.key}`}>
      <div className={`set-art lang-${s.lang}`}>
        {s.topCards?.length ? (
          s.topCards.slice(0, 3).map((src, i) => <img key={src} src={src} alt="" loading="lazy" style={{ ["--i" as string]: i }} />)
        ) : (
          <span className="set-art-name">{s.name}</span>
        )}
      </div>
      <div className="set-body">
        <strong>{s.name}</strong>
        <div className="row-meta">
          <LangChip lang={s.lang} />
          {dated && <span className="muted small">{daysUntil(s.releaseDate) > 0 ? `Releases ${longDate(s.releaseDate)}` : longDate(s.releaseDate)}</span>}
        </div>
        {footer ?? (
          <div className="set-shop">
            {(s.items ?? 0) > 0 ? (
              <>
                <span className="price">{s.fromAud ? `from ${money(s.fromAud)}` : "Sold out"}</span>
                <span className="muted small">
                  {s.inStock} of {s.items} {s.items === 1 ? "item" : "items"} in stock
                </span>
              </>
            ) : (
              <span className="muted small">{s.cardCount ? `${s.cardCount} cards` : "No shop listings yet"}</span>
            )}
          </div>
        )}
      </div>
    </a>
  );
}

export default function Sets() {
  const sets = useQuery(api.catalog.activeSets);
  const [lang, setLang] = useStored<Lang>("pokpok-sets-lang", "all");
  if (!sets) return <Loading label="Loading sets" />;
  const shown = sets.filter((s) => lang === "all" || s.lang === lang);
  const inShops = shown.filter((s) => (s.items ?? 0) > 0).sort((a, b) => (b.inStock ?? 0) - (a.inStock ?? 0) || b.releaseDate.localeCompare(a.releaseDate));
  const rest = shown.filter((s) => !(s.items ?? 0));

  return (
    <>
      <div className="page-head">
        <h1>Sets</h1>
        <p className="muted">What Australian shops are selling, with prices in AUD. Open a set to see its items and cards.</p>
      </div>
      <Chips label="Language" value={lang} onChange={setLang} options={[{ value: "all", label: "All" }, { value: "en", label: "English" }, { value: "ja", label: "Japanese" }]} />

      {!shown.length && <Empty title="No sets yet">The first data run has not finished. Check Alerts → Data health.</Empty>}

      {inShops.length > 0 && (
        <section>
          <h3>In Australian shops</h3>
          <div className="set-grid">
            {inShops.map((s) => (
              <div key={s.key} className="set-wrap">
                <SetCard s={s} />
                <WatchButton compact watch={{ kind: "set", key: s.key, name: s.name }} />
              </div>
            ))}
          </div>
        </section>
      )}
      {rest.length > 0 && (
        <section>
          <h3>{inShops.length ? "Other recent sets" : "Recent sets"}</h3>
          <div className="set-grid">
            {rest.map((s) => (
              <div key={s.key} className="set-wrap">
                <SetCard s={s} />
                <WatchButton compact watch={{ kind: "set", key: s.key, name: s.name }} />
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
