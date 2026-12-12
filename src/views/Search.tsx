import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useSheets } from "../App";
import { money, useStored } from "../lib";
import { ownedOf, useMe } from "../store";
import { Chips, Empty, Icon, LangChip, Loading } from "../ui";

type Lang = "all" | "en" | "ja";

export default function Search({ q }: { q: string }) {
  const [lang, setLang] = useStored<Lang>("pokpok-search-lang", "all");
  const hits = useQuery(api.catalog.searchCards, q.trim().length >= 2 ? { q, ...(lang === "all" ? {} : { lang }) } : "skip");
  const { openCard } = useSheets();
  const me = useMe();

  return (
    <>
      <div className="page-head">
        <h1>Search</h1>
        <p className="muted">{q ? `Cards matching “${q}”` : "Type a card name in the search box."}</p>
      </div>
      <Chips label="Language" value={lang} onChange={setLang} options={[{ value: "all", label: "All" }, { value: "en", label: "English" }, { value: "ja", label: "Japanese" }]} />

      {q.trim().length >= 2 && hits === undefined && <Loading label="Searching" />}
      {hits && !hits.length && (
        <Empty title="No cards found">Search covers sets whose cards are loaded: recent sets, plus any set you have opened. Open an older set from Sets to add its cards.</Empty>
      )}
      {hits && hits.length >= 40 && <p className="hint">Showing the first 40 matches. Type more of the name to narrow it down.</p>}
      <ul className="results">
        {(hits ?? []).map((c) => (
          <li key={c.productId}>
            <button type="button" className="result" onClick={() => openCard(c.productId)}>
              <img src={c.image} alt="" loading="lazy" />
              <div className="result-main">
                <strong>{c.name}</strong>
                <span className="result-set">{c.setName}</span>
                <div className="row-meta">
                  <LangChip lang={c.lang} />
                  <span className="chip">{c.number}</span>
                  {!/^(none|unknown)$/i.test(c.rarity) && <span className="chip">{c.rarity}</span>}
                  {ownedOf(me, "card", c.productId) && (
                    <span className="chip status-selling">
                      <Icon name="check" size={12} /> Owned
                    </span>
                  )}
                </div>
              </div>
              <strong className="result-price">{money(c.aud)}</strong>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
