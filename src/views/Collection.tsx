import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useSheets } from "../App";
import { money, useStored } from "../lib";
import { useMe } from "../store";
import { Chips, Empty, Icon, Loading } from "../ui";
import { SetCard } from "./Sets";

export default function Collection() {
  const me = useMe();
  const [lang, setLang] = useStored<"en" | "ja">("pokpok-col-lang", "en");
  const en = useQuery(api.catalog.allSets, { lang: "en" });
  const ja = useQuery(api.catalog.allSets, { lang: "ja" });
  const { openItem } = useSheets();
  const [q, setQ] = useState("");
  const [more, setMore] = useState(24);

  const owned = [...me.owned.values()];
  const cards = owned.filter((o) => o.kind === "card");
  const sealed = owned.filter((o) => o.kind === "item");
  const value = owned.reduce((sum, o) => sum + (o.aud ?? 0) * o.qty, 0);
  const copies = cards.reduce((n, o) => n + o.qty, 0);

  const bySet = useMemo(() => {
    const m = new Map<string, { count: number; value: number }>();
    for (const c of cards) {
      const cur = m.get(c.setKey) ?? { count: 0, value: 0 };
      m.set(c.setKey, { count: cur.count + 1, value: cur.value + (c.aud ?? 0) * c.qty });
    }
    return m;
  }, [me.owned]);

  if (!en || !ja || !me.loaded) return <Loading label="Loading your collection" />;
  const all = [...en, ...ja];
  const mine = all.filter((s) => bySet.has(s.key));
  const text = q.trim().toLowerCase();
  const browse = (lang === "en" ? en : ja).filter((s) => !text || s.name.toLowerCase().includes(text) || s.code.toLowerCase().includes(text));

  return (
    <>
      <div className="page-head">
        <h1>Collection</h1>
        <p className="muted">Open a set and tap the cards you own. Values are in AUD.</p>
      </div>

      <div className="stats wide">
        <div>
          <span>Collection value</span>
          <strong>{money(value)}</strong>
        </div>
        <div>
          <span>Cards</span>
          <strong>{copies}</strong>
        </div>
        <div>
          <span>Sealed</span>
          <strong>{sealed.reduce((n, o) => n + o.qty, 0)}</strong>
        </div>
      </div>

      {mine.length > 0 && (
        <section>
          <h3>My sets</h3>
          <div className="set-grid">
            {mine.map((s) => {
              const p = bySet.get(s.key)!;
              const pct = s.cardCount ? Math.round((p.count / s.cardCount) * 100) : 0;
              return (
                <SetCard
                  key={s.key}
                  s={{ ...s, key: `${s.key}/cards` }}
                  footer={
                    <div className="set-progress">
                      <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${s.name} collected`}>
                        <i style={{ width: `${pct}%` }} />
                      </div>
                      <span className="small">
                        <strong>
                          {p.count}/{s.cardCount ?? "?"}
                        </strong>{" "}
                        <span className="muted">· {money(p.value)}</span>
                      </span>
                    </div>
                  }
                />
              );
            })}
          </div>
        </section>
      )}

      {sealed.length > 0 && (
        <section>
          <h3>Sealed</h3>
          <ul className="items">
            {sealed.map((o) => (
              <li key={o.key}>
                <button type="button" className="item" onClick={() => openItem(o.key)}>
                  <div className="item-img">{o.image ? <img src={o.image} alt="" loading="lazy" /> : <Icon name="box" size={28} />}</div>
                  <div className="item-main">
                    <strong>{o.name}</strong>
                    <span className="muted small">
                      {all.find((s) => s.key === o.setKey)?.name ?? ""} · ×{o.qty}
                    </span>
                  </div>
                  <div className="item-price">
                    <strong>{money(o.aud ? o.aud * o.qty : undefined)}</strong>
                    <span className="muted small">shop price now</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!owned.length && <Empty title="Nothing collected yet">Pick a set below, then tap the cards you own. Turn on Quick add to go fast.</Empty>}

      <section>
        <h3>Browse sets</h3>
        <div className="toolbar">
          <Chips label="Language" value={lang} onChange={(v) => (setLang(v), setMore(24))} options={[{ value: "en", label: "English" }, { value: "ja", label: "Japanese" }]} />
          <div className="searchbox inline">
            <Icon name="search" size={18} />
            <input type="search" aria-label="Find a set" placeholder="Find a set" value={q} onChange={(e) => (setQ(e.target.value), setMore(24))} />
          </div>
        </div>
        <div className="set-grid">
          {browse.slice(0, more).map((s) => (
            <SetCard key={s.key} s={{ ...s, key: `${s.key}/cards` }} footer={<span className="muted small">{s.cardCount ? `${s.cardCount} cards` : "Tap to load cards"}</span>} />
          ))}
        </div>
        {!browse.length && <Empty title="No set matches" />}
        {browse.length > more && (
          <button type="button" className="btn wide" onClick={() => setMore(more + 48)}>
            Show more ({browse.length - more} left)
          </button>
        )}
      </section>
    </>
  );
}
