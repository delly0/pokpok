import { useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../convex/_generated/api";
import { KIND_ORDER } from "../../shared/catalog";
import { postageFor } from "../../shared/shipping";
import { packValue } from "../../shared/value";
import { useSheets } from "../App";
import { countdown, daysUntil, go, longDate, money, useStored } from "../lib";
import { call, ownedOf, setOwned, useMe } from "../store";
import { Chips, Empty, Icon, LangChip, Loading, Segmented, Sparkline, StatusChip, WatchButton } from "../ui";

type Tab = "shop" | "value" | "cards";
const syncing = new Set<string>();

export default function SetPage({ setKey, tab }: { setKey: string; tab: Tab }) {
  const set = useQuery(api.catalog.set, { key: setKey });
  const [syncError, setSyncError] = useState<string | null>(null);

  // Older sets are loaded the first time someone opens them.
  useEffect(() => {
    if (!set || set.cardsSyncedAt || !/^(en|ja):\d+$/.test(setKey) || syncing.has(setKey)) return;
    syncing.add(setKey);
    call(`/sets/${encodeURIComponent(setKey)}/sync`, {}).catch((e) => setSyncError(e instanceof Error ? e.message : String(e)));
  }, [set, setKey]);

  if (set === undefined) return <Loading label="Loading set" />;
  if (set === null) return <Empty title="Set not found">
        It may have been renamed. <a href="#/sets">Go back to Sets</a>.
      </Empty>;
  const dated = set.releaseDate > "1996";

  return (
    <>
      <div className="set-head">
        <button type="button" className="icon-btn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : go("/sets"))}>
          <Icon name="back" />
        </button>
        <div className="set-head-main">
          <h1>{set.name}</h1>
          <div className="row-meta">
            <LangChip lang={set.lang} />
            {dated && (
              <span className="muted small">
                {longDate(set.releaseDate)}
                {daysUntil(set.releaseDate) >= 0 ? ` · ${countdown(set.releaseDate)}` : ""}
              </span>
            )}
          </div>
        </div>
        <WatchButton watch={{ kind: "set", key: set.key, name: set.name }} />
      </div>

      <Segmented
        label="Section"
        value={tab}
        onChange={(t) => go(`/set/${setKey}${t === "shop" ? "" : `/${t}`}`, true)}
        options={[
          { value: "shop", label: `Shop${set.items ? ` · ${set.items}` : ""}` },
          { value: "value", label: "Per pack" },
          { value: "cards", label: `Cards${set.cardCount ? ` · ${set.cardCount}` : ""}` },
        ]}
      />

      {tab === "shop" ? <Shop setKey={setKey} upcoming={daysUntil(set.releaseDate) > 0} /> : tab === "value" ? <PerPack setKey={setKey} lang={set.lang} /> : <Cards setKey={setKey} loading={!set.cardsSyncedAt} error={syncError} announced={setKey.includes(":s:")} />}
    </>
  );
}

function Shop({ setKey, upcoming }: { setKey: string; upcoming: boolean }) {
  const items = useQuery(api.catalog.items, { setKey });
  const { openItem } = useSheets();
  const [only, setOnly] = useState<"all" | "open">("all");
  if (!items) return <Loading label="Loading shop items" />;
  if (!items.length) {
    return (
      <Empty title="No Australian shop lists this set yet">
        {upcoming ? "Turn on alerts above and you will hear when the first preorder opens." : "Shops are checked once a day. Turn on alerts above to hear when it appears."}
      </Empty>
    );
  }
  const rank = (k: string) => (KIND_ORDER.indexOf(k) === -1 ? 99 : KIND_ORDER.indexOf(k));
  const shown = items.filter((i) => only === "all" || i.inStock > 0).sort((a, b) => rank(a.kind) - rank(b.kind) || Number(b.inStock > 0) - Number(a.inStock > 0) || (a.lowAud ?? 0) - (b.lowAud ?? 0));
  const open = items.filter((i) => i.inStock > 0).length;

  return (
    <>
      <div className="toolbar">
        <Chips label="Availability" value={only} onChange={setOnly} options={[{ value: "all", label: `All ${items.length}` }, { value: "open", label: `Can buy now ${open}` }]} />
      </div>
      <ul className="items">
        {shown.map((it) => (
          <li key={it.key}>
            <button type="button" className="item" onClick={() => openItem(it.key)}>
              <div className="item-img">{it.image ? <img src={it.image} alt="" loading="lazy" /> : <Icon name="box" size={28} />}</div>
              <div className="item-main">
                <strong>{it.name}</strong>
                <div className="row-meta">
                  <StatusChip status={it.status} />
                  <span className="muted small">{it.inStock > 0 ? `${it.inStock} of ${it.shops} ${it.shops === 1 ? "shop" : "shops"}` : `${it.shops} shop${it.shops === 1 ? "" : "s"}`}</span>
                </div>
              </div>
              <div className="item-price">
                <strong>{money(it.lowAud)}</strong>
                <span className="muted small">{it.shops > 1 ? `avg ${money(it.avgAud)}` : " "}</span>
                <Sparkline values={it.spark} />
              </div>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

// What a pack costs in each thing you can buy, and what the extras in a box cost on top.
function PerPack({ setKey, lang }: { setKey: string; lang: "en" | "ja" }) {
  const offers = useQuery(api.catalog.setOffers, { setKey });
  // The same choice as the item panel's "Include postage".
  const [postageRaw, setPostage] = useStored("pokpok-postage", false);
  const postage = postageRaw === true;
  if (!offers) return <Loading label="Loading prices" />;
  const rows = packValue(offers, lang, postage);
  if (!rows.length) {
    return <Empty title="Nothing to compare yet">This fills in once a shop has something from this set for sale or preorder with a known number of packs.</Empty>;
  }
  return (
    <>
      <label className="postage-toggle">
        <input type="checkbox" checked={postage} onChange={(e) => setPostage(e.target.checked)} />
        <span>
          Include postage <span className="muted small">(to Brisbane, where the shop says what it charges)</span>
        </span>
      </label>
      <ul className="offers per-pack">
        {rows.map((r) => (
          <li key={`${r.itemKey}|${r.packs}`}>
            <a href={r.url} target="_blank" rel="noreferrer">
              <div>
                <strong>{r.name}</strong>
                <span className="muted small">
                  {money(r.cost)} at {r.retailer} · {r.packs} {r.packs === 1 ? "pack" : "packs"}
                  {r.assumed ? " (usual count)" : ""}
                  {postage ? ` · ${postageFor(r.shopId, r.price).text}` : ""}
                </span>
                {r.extras !== null && <span className="small">{r.extras > 0 ? `Extras cost you ${money(r.extras)}` : "Extras come free"}</span>}
              </div>
              <div className="offer-end">
                <strong>{money(r.perPack)}</strong>
                <span className="muted small">per pack</span>
                <StatusChip status={r.status} />
              </div>
            </a>
          </li>
        ))}
      </ul>
      <p className="hint">Cheapest shop you can buy each product from. Sold out products are at the bottom with their last listed price. Extras cost is the price minus the same number of packs at the cheapest packs-only price. Products whose pack count is unknown are not listed.</p>
    </>
  );
}

type Sort = "number" | "high" | "low";

function Cards({ setKey, loading, error, announced }: { setKey: string; loading: boolean; error: string | null; announced: boolean }) {
  const cards = useQuery(api.catalog.cards, { setKey });
  const me = useMe();
  const { openCard } = useSheets();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("number");
  const [show, setShow] = useState<"all" | "owned" | "missing">("all");
  const [quick, setQuick] = useState(false);

  const list = useMemo(() => {
    const text = q.trim().toLowerCase();
    let out = (cards ?? []).filter((c) => !text || c.name.toLowerCase().includes(text) || c.number.toLowerCase().includes(text));
    if (show !== "all") out = out.filter((c) => Boolean(ownedOf(me, "card", c.productId)) === (show === "owned"));
    if (sort !== "number") out = [...out].sort((a, b) => (sort === "high" ? (b.aud ?? 0) - (a.aud ?? 0) : (a.aud ?? Infinity) - (b.aud ?? Infinity)));
    return out;
  }, [cards, q, sort, show, me]);

  if (announced) return <Empty title="Card list not published yet">Cards appear here once the set is catalogued, usually a few weeks before release.</Empty>;
  if (!cards || (loading && !cards.length)) {
    return error ? <Empty title="Could not load this set's cards">{error}</Empty> : <Loading label="Loading cards for the first time" />;
  }
  if (!cards.length) return <Empty title="No cards listed for this set yet" />;

  const owned = cards.filter((c) => ownedOf(me, "card", c.productId));
  const value = owned.reduce((sum, c) => sum + (c.aud ?? 0) * (ownedOf(me, "card", c.productId)?.qty ?? 1), 0);
  const pct = Math.round((owned.length / cards.length) * 100);

  return (
    <>
      <div className="progress-card">
        <div>
          <strong>
            {owned.length} of {cards.length} collected
          </strong>
          <span className="muted small">{owned.length ? `Worth ${money(value)}` : "Tap a card to add it"}</span>
        </div>
        <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Collected">
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="toolbar sticky">
        <div className="searchbox inline">
          <Icon name="search" size={18} />
          <input type="search" aria-label="Filter cards in this set" placeholder="Name or number" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="select">
          <span className="sr">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="number">By number</option>
            <option value="high">Price: high to low</option>
            <option value="low">Price: low to high</option>
          </select>
        </label>
        <Chips label="Show" value={show} onChange={setShow} options={[{ value: "all", label: "All" }, { value: "owned", label: "Owned" }, { value: "missing", label: "Missing" }]} />
        <button type="button" className={`chip-toggle ${quick ? "on" : ""}`} aria-pressed={quick} onClick={() => setQuick(!quick)}>
          <Icon name="check" size={16} /> Quick add
        </button>
      </div>
      {quick && <p className="hint">Quick add is on: tap a card to mark it owned, tap again to remove it.</p>}

      {!list.length && <Empty title="No cards match" />}
      <ul className="card-grid">
        {list.map((c) => {
          const have = ownedOf(me, "card", c.productId);
          return (
            <li key={c.productId}>
              <button
                type="button"
                className={`card-tile ${have ? "owned" : ""} ${show === "all" && owned.length && !have ? "dim" : ""}`}
                aria-label={`${c.name}, ${c.number}, ${money(c.aud)}${have ? ", owned" : ""}`}
                onClick={() => (quick ? void setOwned({ kind: "card", key: String(c.productId), setKey, qty: have ? 0 : 1, name: c.name, image: c.image, aud: c.aud, number: c.number }) : openCard(c.productId))}
              >
                <div className="card-img">
                  <img src={c.image} alt="" loading="lazy" />
                  {have && (
                    <span className="owned-badge">
                      <Icon name="check" size={14} />
                      {have.qty > 1 ? have.qty : ""}
                    </span>
                  )}
                </div>
                <span className="card-name">{c.name}</span>
                <span className="card-sub">
                  <span>{c.number.split("/")[0]}</span>
                  <strong>{money(c.aud)}</strong>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
