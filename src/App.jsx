import React, { Fragment, createContext, useContext, useEffect, useMemo, useState } from "react";
import { retailerSearches } from "./data.js";
import { generatedAt } from "./sets.generated.js";
import { history } from "./history.generated.js";
import { releases, scrapedAt } from "./releases.js";
import {
  STATUS_LABELS,
  LISTING_LABELS,
  statusOf,
  daysUntil,
  cheapestFirst,
  groupedByKind,
  formatDate,
  countdownText,
  monthGrid,
  monthLabel,
  searchUrl,
  todayISO,
  KIND_HELP,
} from "./lib.js";
import Logo from "./Logo.jsx";
import PackArt from "./PackArt.jsx";
import CollectionView, { AddToCollection, PriceTarget } from "./Collection.jsx";
import { InstallPanel, useInstall } from "./Install.jsx";
import { DEFAULT_FAVOURITES, cleanFavourites, matchNames, favouriteCards, buildSuggestions, suggest } from "./fav.js";
import { cleanBackup } from "./backup.js";
import { problemWith } from "./health.js";
import { rrp } from "./rrp.generated.js";
import { withPostage } from "./shipping.js";
import { OPENABLE, cheapestOpen, worthOpening, setHighlights, usualPrice, priceVsUsual, openKeepSell, retailVs, shopSpread, chaseOdds, buyNow, buyFlags, rrpTable } from "./guide.js";
import { health } from "./health.generated.js";
import { pokemonNames } from "./pokemon.generated.js";
import { dealFor, markupFor, verdictFor, VERDICT_TEXT, VERDICT_MIN_DAYS } from "./insights.js";
import { pushSupported, currentSubscription, enablePush, disablePush, sendTest, syncPush } from "./push.js";

const TYPES = ["all", "main", "special", "premium", "promo"];
const FavContext = createContext([]);
// "Include postage": prices become price + standard postage to Brisbane where the shop states it.
const PostageContext = createContext(false);
const usePostage = (listings) => {
  const on = useContext(PostageContext);
  return useMemo(() => (on ? withPostage(listings) : listings), [on, listings]);
};
function PriceCell({ l }) {
  if (l.price == null) return "n/a";
  if (!l.post) return `A$${l.price}`;
  return (
    <>
      A${l.price}
      <div className="muted small">{l.post.cost == null ? `A$${l.shelf} + ${l.post.text}` : l.post.cost === 0 ? `A$${l.shelf}, free postage` : `A$${l.shelf} + A$${l.post.cost} postage`}</div>
    </>
  );
}
function PostageToggle() {
  const [on, setOn] = useContext(PostageToggleContext);
  return (
    <label className="postage-toggle">
      <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Include postage <span className="muted small">(to Brisbane, where the shop says what it charges)</span>
    </label>
  );
}
const PostageToggleContext = createContext([false, () => {}]);
// Each product's RRP, from the crossed-out price shops print (see guide.js), and the products worth a "buy now" flag.
const RRP = rrp;
const flagCache = new Map();
const flagsOf = (r) => {
  if (!flagCache.has(r.id)) flagCache.set(r.id, buyFlags(r, RRP, r.singles && r.singles.list));
  return flagCache.get(r.id);
};
const SHORT_KIND = { "Elite Trainer Box": "ETB", "Booster Bundle": "Bundle", "Booster Box": "Box", "Booster Pack": "Pack" };
function BuyChip({ release }) {
  const f = flagsOf(release);
  if (!f.length) return null;
  return (
    <span className="chip buy" title={f.map((x) => `${x.kind} A$${x.listing.price} at ${x.listing.retailer}: ${x.text}`).join("\n")}>
      Buy now: {f.map((x) => `${SHORT_KIND[x.kind]}${x.pct != null && x.pct < 0 ? ` ${x.pct}%` : ""}`).join(", ")}
    </span>
  );
}

const SUGGESTIONS = buildSuggestions(pokemonNames, releases.map((r) => (r.singles && r.singles.list ? r.singles.list.map((c) => c[0]) : [])));
const REGIONS = ["all", "AU", "US", "JP", "GLOBAL"];
const LANGUAGES = ["all", ...[...new Set(releases.map((r) => r.language || "English"))].sort((a, b) => (a === "English" ? -1 : b === "English" ? 1 : a.localeCompare(b)))];
const WHEN = ["upcoming", "past", "all"];
const VIEWS = [
  { id: "calendar", label: "Calendar" },
  { id: "preorders", label: "Prices" },
  { id: "collection", label: "Collection" },
  { id: "settings", label: "Settings" },
];
const DEFAULT_PREFS = {
  triggers: { announced: true, countdown: true, preorder: true, stock: true, dateChange: true, firstAU: true, favourites: true, health: false },
  lead: { "30": true, "7": true, "1": true },
  paused: false,
  quiet: { on: false, from: "22:00", to: "07:00" },
};
// Third value: whether the alert works yet (false shows a "coming soon" note).
const TRIGGER_LABELS = [
  ["announced", "New set or product announced", true],
  ["countdown", "Release countdown for items I watch", true],
  ["preorder", "Preorders open for items I watch", true],
  ["stock", "Back in stock or price drop for items I watch", true],
  ["dateChange", "Release date changed or delayed for items I watch", true],
  ["firstAU", "A Japanese set gets its first Australian listing", true],
  ["favourites", "A set has cards of my favourite Pokémon", true],
  ["health", "The prices stop updating (for whoever looks after the app)", true],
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

function LangChip({ language }) {
  if (!language) return null;
  return <span className={`chip lang${language === "English" ? " en" : ""}`} title={`Cards are in ${language}`}>{language}</span>;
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

const LISTING_ROWS = 10;

function Listings({ listings: shelfListings }) {
  const [all, setAll] = useState(false);
  const listings = usePostage(shelfListings);
  if (!listings.length) {
    return <p className="muted">No retailer prices tracked yet. Use the search links above.</p>;
  }
  return (
    <div className="table-wrap">
      <PostageToggle />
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
          {groupedByKind(listings)
            .slice(0, all ? undefined : LISTING_ROWS)
            .map((l) => (
            <tr key={`${l.retailer}-${l.url}`}>
              <td>
                <a href={l.url} target="_blank" rel="noreferrer">
                  {l.retailer}
                </a>
                {l.label ? <span className="muted small"> · {l.label}</span> : null}
              </td>
              <td><PriceCell l={l} /></td>
              <td>{LISTING_LABELS[l.status]}</td>
              <td>{l.checked}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {listings.length > LISTING_ROWS ? (
        <button className="link-btn" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${listings.length}`}
        </button>
      ) : null}
    </div>
  );
}

const W = 320;
const H = 150;
const PAD = { l: 44, r: 10, t: 10, b: 24 };

const KIND_ORDER = ["Elite Trainer Box", "Booster Box", "Booster Bundle", "Booster Pack", "Ultra Premium Collection", "Battle Deck", "Tin", "Mini Tin", "Collection", "Blister"];

// Collapsed by default. Contents come from the shops' own descriptions.
function Contents({ release }) {
  const kinds = Object.entries(release.contents || {}).sort((a, b) => KIND_ORDER.indexOf(a[0]) - KIND_ORDER.indexOf(b[0]));
  if (!kinds.length) return null;
  return (
    <details className="contents">
      <summary>What's inside</summary>
      {kinds.map(([kind, k]) => (
        <div key={kind} className="contents-kind">
          <h4 title={KIND_HELP[kind]}>
            {kind}
            {k.packs ? <span className="muted"> · {k.packs} {k.packs === 1 ? "pack" : "packs"}</span> : null}
          </h4>
          {k.contents.length ? (
            <ul>
              {k.contents.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : (
            <p className="muted small">{KIND_HELP[kind]}</p>
          )}
        </div>
      ))}
      <p className="muted small">Taken from shop descriptions, so check the shop page before you buy.</p>
    </details>
  );
}

function PriceChart({ shop, ebay }) {
  const pts = shop.map(([d, low, any]) => ({ d, v: low ?? any, out: low == null })).filter((p) => p.v != null);
  const eb = ebay.map(([d, v]) => ({ d, v }));
  const all = [...pts, ...eb];
  const days = all.map((p) => Date.parse(p.d));
  const t0 = Math.min(...days);
  const t1 = Math.max(...days);
  const lo = Math.min(...all.map((p) => p.v));
  const hi = Math.max(...all.map((p) => p.v));
  const span = hi - lo || 1;
  const x = (d) => PAD.l + (t1 === t0 ? 0.5 : (Date.parse(d) - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - (v - lo) / span) * (H - PAD.t - PAD.b);
  const path = (list) => list.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const first = pts[0];
  const last = pts[pts.length - 1];
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lowest shop price went from A$${first.v} on ${first.d} to A$${last.v} on ${last.d}`}>
      <line x1={PAD.l} x2={W - PAD.r} y1={y(lo)} y2={y(lo)} className="chart-grid" />
      <line x1={PAD.l} x2={W - PAD.r} y1={y(hi)} y2={y(hi)} className="chart-grid" />
      <text x={PAD.l - 6} y={y(hi) + 4} className="chart-label" textAnchor="end">A${Math.round(hi)}</text>
      <text x={PAD.l - 6} y={y(lo) + 4} className="chart-label" textAnchor="end">A${Math.round(lo)}</text>
      <text x={PAD.l} y={H - 6} className="chart-label">{first.d.slice(5)}</text>
      <text x={W - PAD.r} y={H - 6} className="chart-label" textAnchor="end">{last.d.slice(5)}</text>
      {eb.length > 0 && <path d={path(eb)} className="chart-ebay" />}
      <path d={path(pts)} className="chart-line" />
      {pts.map((p) => (
        <circle key={p.d} cx={x(p.d)} cy={y(p.v)} r="3.5" className={p.out ? "chart-dot out" : "chart-dot"} />
      ))}
    </svg>
  );
}

const VERDICT_KINDS = new Set(["Elite Trainer Box", "Booster Bundle", "Booster Box", "Booster Pack", "Ultra Premium Collection"]);

// Buy now / Wait / Likely to sell out, from about 8 weeks of price history. Until then it only shows progress.
function VerdictLine({ release, kind, shop }) {
  if (!VERDICT_KINDS.has(kind)) return null;
  const v = verdictFor({ shopHistory: shop, listings: release.listings, kind, date: release.date, today: todayISO(), ebay: ((release.ebay || {}).kinds || {})[kind] });
  if (v.state === "gathering") return null;
  return (
    <p className={`verdict v-${v.state}`}>
      <strong>{VERDICT_TEXT[v.state]}.</strong> {v.reason} <span className="muted small">{v.early ? `Early read (${v.days} of ${VERDICT_MIN_DAYS} days of history), a guess not advice.` : "A guess from past prices, not advice."}</span>
    </p>
  );
}

function PriceHistory({ release }) {
  const h = history[release.id] || {};
  const kinds = Object.keys(h).filter((k) => h[k].shop.length || h[k].ebay.length);
  const [kind, setKind] = useState(kinds.includes("Elite Trainer Box") ? "Elite Trainer Box" : kinds[0]);
  if (!kinds.length) return null;
  const cur = h[kind] || h[kinds[0]];
  const days = new Set([...cur.shop.map((p) => p[0]), ...cur.ebay.map((p) => p[0])]).size;
  const priced = cur.shop.filter((p) => (p[1] ?? p[2]) != null);
  const first = priced[0];
  const last = priced[priced.length - 1];
  const now = last ? last[1] ?? last[2] : null;
  const change = first && last && days > 1 ? Math.round(((now - (first[1] ?? first[2])) / (first[1] ?? first[2])) * 100) : null;
  return (
    <>
      <h3>Price history</h3>
      <div className="row-gap">
        {kinds.map((k) => (
          <button key={k} className={`pill soft${k === kind ? " on" : ""}`} onClick={() => setKind(k)}>
            {k}
          </button>
        ))}
      </div>
      <VerdictLine release={release} kind={kind} shop={cur.shop} />
      {days >= 2 && priced.length ? (
        <>
          <PriceChart shop={cur.shop} ebay={cur.ebay} />
          <p className="muted small">
            Cheapest shop price {last[1] == null ? "(sold out, last listed)" : "in stock"}: A${now}
            {change != null ? ` (${change > 0 ? "+" : ""}${change}% since ${first[0]})` : ""}.
            {cur.ebay.length ? " Dashed line: eBay median asking price." : ""} Open dots mean sold out everywhere.
          </p>
        </>
      ) : (
        <p className="muted">Collecting prices once a day ({days} {days === 1 ? "day" : "days"} so far). The chart appears after a few readings and gets useful after a couple of weeks.</p>
      )}
    </>
  );
}

const GUIDE_TONE = { good: "good", fair: "", poor: "bad", cheap: "good", normal: "", above: "", high: "bad" };

// Plain-English help for someone new: how good is each price, is it worth opening, open / keep / sell, and what makes the set exciting.
function BuyingGuide({ release }) {
  const list = release.singles && release.singles.list;
  const hl = setHighlights(list);
  const today = todayISO();
  const rows = OPENABLE.map((kind) => {
    const c = cheapestOpen(release.listings, kind);
    if (!c) return null;
    const vs = priceVsUsual(c.price, usualPrice(releases, release, kind, today));
    const worth = worthOpening(list, kind, c.price);
    const ebay = ((release.ebay || {}).kinds || {})[kind];
    const rv = retailVs(c.price, RRP[`${release.id}|${kind}`]);
    return { kind, c, vs, worth, rv, spread: shopSpread(release.listings, kind), odds: chaseOdds(list, kind), buy: buyNow({ vsRetail: rv, vsUsual: vs, worth, preorder: c.status === "preorder" }), osk: openKeepSell({ worth, ebay, price: c.price }) };
  }).filter(Boolean);
  if (!hl && !rows.length) return null;
  return (
    <>
      <h3>Is it worth buying?</h3>
      {hl && (
        <div className="guide-card">
          <p>
            <strong>{hl.style === "topheavy" ? "Top-heavy set" : hl.style === "balanced" ? "Evenly spread set" : "Mixed set"}.</strong>{" "}
            {hl.style === "topheavy"
              ? `The 3 best cards make up ${hl.share}% of the set's value, so most packs have little in them and a few have a lot.`
              : hl.style === "balanced"
                ? `Value is spread out (the top 3 cards are ${hl.share}% of the total), so packs are less of a lottery.`
                : `The top 3 cards are ${hl.share}% of the set's total value.`}{" "}
            {hl.worth10} of {hl.cards} cards are worth A$10 or more and {hl.worth1} are worth A$1 or more.
          </p>
          <ul className="products">
            {hl.top.slice(0, 3).map((c) => (
              <li key={c.number + c.name + c.rarity}>
                <strong>{c.name}</strong> <span className="muted">{c.rarity || ""} · A${Math.round(c.aud)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows.map(({ kind, c, vs, worth, osk, rv, spread, odds, buy }) => (
        <div className={`guide-card ${buy ? "buy-now" : ""}`} key={kind}>
          {buy && <p className="buy-flag"><strong>Buy now?</strong> {buy.text}</p>}
          <p>
            <strong>{kind}</strong> from A${c.price} at {c.retailer}
            {vs && (
              <>
                {" "}· <span className={`deal ${GUIDE_TONE[vs.state]}`}>{vs.text}</span>{" "}
                <span className="muted small">(usually about A${vs.median}, based on {vs.sets} other sets{vs.pct ? `, this is ${vs.pct > 0 ? "+" : ""}${vs.pct}%` : ""})</span>
              </>
            )}
          </p>
          {rv ? (
            <p className="small">
              <span className={`deal ${rv.state === "below" ? "good" : rv.state === "far" ? "bad" : ""}`}>{rv.text}</span>: the RRP is A${rv.ref} ({rv.note}), so this is {rv.pct === 0 ? "the same" : `${Math.abs(rv.pct)}% ${rv.pct < 0 ? "under" : "over"}`}.
            </p>
          ) : (
            <p className="muted small">No RRP found for this product, so it isn't compared with one.</p>
          )}
          {spread && spread.shops > 1 && (
            <p className="muted small">
              Across {spread.shops} shops: lowest A${spread.low}, average A${spread.avg}, highest A${spread.high}.
            </p>
          )}
          {worth ? (
            <p className="small">
              Opening: about <strong>A${worth.value}</strong> of cards worth keeping or selling across {worth.packs} pack{worth.packs > 1 ? "s" : ""}, which is{" "}
              <span className={`deal ${GUIDE_TONE[worth.state]}`}>{worth.pct}% of the price</span>.
            </p>
          ) : (
            <p className="muted small">{list ? "Not enough card prices yet to judge opening it." : "Card prices for this set are not available yet, so opening it can't be judged."}</p>
          )}
          {odds && (
            <p className="small">
              Best case: {odds.map((o, i) => (
                <span key={o.name + o.rarity}>
                  {i ? "; " : ""}
                  <strong>{o.name}</strong> (A${o.aud}) about {o.chance < 1 ? "<1" : o.chance}% chance{o.oneIn > 1 ? `, 1 in ${o.oneIn}` : ""}
                </span>
              ))}
              . Chances are rough guesses for one {kind.toLowerCase()}.
            </p>
          )}
          {osk && <p className="small">{osk.text}</p>}
        </div>
      ))}
      <p className="muted small">
        Estimates only. "Opening" uses card prices from TCGplayer (converted to AUD) and typical pack odds for modern sets, which the Pokémon Company does not publish. Cards under A$1 count as nothing, and selling costs (fees, postage) are not included. An Elite Trainer Box also includes sleeves, dice and other items that are not counted. "RRP" is read from the crossed-out price shops print on that product (for example Gameology shows the RRP struck through); boxes, bundles and packs with none use the per-pack RRP seen on other products. Pokémon does not publish an official Australian RRP, so products with none found are not compared. "Usual price" is the middle of the cheapest in-stock price of the same product in other English sets from the last 5 months or coming up, so old marked-up sets don't skew it.
      </p>
    </>
  );
}

// What the cards of a set are worth, to judge whether a sealed product is worth its price. US TCGplayer prices converted to AUD.
function SinglesValue({ release }) {
  const sv = release.singles;
  if (!sv || !sv.priced) return null;
  const cheapest = (kind) => cheapestFirst(release.listings.filter((l) => l.label === kind && (l.status === "selling" || l.status === "preorder") && typeof l.price === "number"))[0];
  const etb = cheapest("Elite Trainer Box");
  const box = cheapest("Booster Box");
  return (
    <details className="contents">
      <summary>What the cards are worth</summary>
      <p className="muted small">
        The 10 priciest cards in this set add up to <strong>A${Math.round(sv.top10)}</strong>, and {sv.over10} cards are worth A$10 or more ({sv.priced} of {sv.cards} cards have a price).
      </p>
      <div className="table-wrap">
        <table className="listings">
          <thead><tr><th>Card</th><th>Rarity</th><th>Worth (AUD)</th></tr></thead>
          <tbody>
            {sv.top.slice(0, 5).map((c) => (
              <tr key={c.number + c.name}><td>{c.name} <span className="muted small">#{c.number}</span></td><td>{c.rarity || "n/a"}</td><td>A${c.aud}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {(etb || box) && (
        <p className="small">
          For scale:{" "}
          {etb && <>an Elite Trainer Box costs A${etb.price} at {etb.retailer}. </>}
          {box && <>A Booster Box costs A${box.price} at {box.retailer}. </>}
          The chase cards are rare pulls, so sealed product is rarely worth more than its price in cards. Treat this as a guide to how big the prizes are, not a promise of what you'll open.
        </p>
      )}
      <p className="muted small">Prices are US market prices (TCGplayer, via pokemontcg.io) converted to Australian dollars. Australian singles usually cost a bit more.</p>
    </details>
  );
}

function Marketplace({ ebay, release }) {
  const kinds = ebay ? Object.entries(ebay.kinds || {}) : [];
  const link = `https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent("pokemon " + release.name)}&LH_BIN=1&LH_ItemCondition=1000&_sop=15`;
  return (
    <>
      <h3>Marketplace (eBay AU)</h3>
      {kinds.length ? (
        <div className="table-wrap">
          <table className="listings">
            <thead>
              <tr>
                <th>Product</th>
                <th>Cheapest</th>
                <th>Median</th>
                <th title="How far the eBay median sits above the cheapest in-stock shop price">vs shop</th>
                <th>Listings</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map(([kind, k]) => (
                <tr key={kind}>
                  <td>
                    {k.cheapest[0]?.url ? (
                      <a href={k.cheapest[0].url} target="_blank" rel="noreferrer">
                        {kind}
                      </a>
                    ) : (
                      kind
                    )}
                  </td>
                  <td>A${k.min}</td>
                  <td>A${k.median}</td>
                  <td>
                    {(() => {
                      const m = markupFor(release.listings, kind, k);
                      return m ? <span className={m.pct >= 15 ? "deal bad" : m.pct <= -5 ? "deal good" : "deal"} title={`Cheapest in-stock shop: A$${m.shop} at ${m.retailer}`}>{m.pct > 0 ? "+" : ""}{m.pct}%</span> : <span className="muted small">n/a</span>;
                    })()}
                  </td>
                  <td>{k.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No eBay data yet.</p>
      )}
      <p className="muted small">
        Brand new, Buy It Now, item price only (postage extra). Asking prices, not sold prices. “vs shop” is how far the eBay median sits above the cheapest in-stock shop price (red means resellers are asking a lot more).
        {ebay?.checked ? ` Checked ${ebay.checked.slice(0, 10)}.` : ""}{" "}
        <a href={link} target="_blank" rel="noreferrer">
          See on eBay ↗
        </a>
      </p>
      <p className="muted small">
        Secondhand and local sellers (no price data, opens a search with your own login and location):{" "}
        <a href={`https://www.facebook.com/marketplace/search/?query=${encodeURIComponent("pokemon " + release.name)}`} target="_blank" rel="noreferrer">
          Facebook Marketplace ↗
        </a>{" "}
        ·{" "}
        <a href={`https://www.gumtree.com.au/s-${encodeURIComponent("pokemon " + release.name).replace(/%20/g, "+")}/k0`} target="_blank" rel="noreferrer">
          Gumtree ↗
        </a>
      </p>
    </>
  );
}

function Detail({ release, today, watch, toggle, onClose, addItem, targets, setTargets }) {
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
              {release.kind && (
                <span className="chip kind" title={KIND_HELP[release.kind]}>
                  {release.kind}
                </span>
              )}
              <LangChip language={release.language} />
              <span className="chip plain">{release.region}</span>
              <Badge status={statusOf(release, today)} />
            </div>
            <h2>{release.name}</h2>
            <p className="when">
              {formatDate(release.date)}
              {release.confirmed ? "" : " (unconfirmed)"} · {countdownText(release.date, today)}
            </p>
            <div className="row-gap">
              <WatchButton id={release.id} watch={watch} toggle={toggle} label />
              <AddToCollection release={release} add={addItem} />
            </div>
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

        <BuyingGuide release={release} />

        <h3>Retailers</h3>
        <Contents release={release} />
        <Listings listings={release.listings} />
        <PriceHistory key={release.id} release={release} />
        <PriceTarget key={`pt-${release.id}`} release={release} targets={targets} setTargets={setTargets} />
        <Marketplace ebay={release.ebay} release={release} />
        <SinglesValue release={release} />
        <FavouritesInSet release={release} />
      </div>
    </div>
  );
}

function Filters({ type, setType, region, setRegion, language, setLanguage, favOnly, setFavOnly, hasFavs, when, setWhen, showWhen }) {
  return (
    <section className="filters">
      {showWhen && <Select label="Show" value={when} options={WHEN} onChange={setWhen} />}
      <Select label="Type" value={type} options={TYPES} onChange={setType} />
      <Select label="Region" value={region} options={REGIONS} onChange={setRegion} />
      {LANGUAGES.length > 2 && <Select label="Language" value={language} options={LANGUAGES} onChange={setLanguage} />}
      {hasFavs && <Select label="Favourites" value={favOnly} options={["all", "only my favourites"]} onChange={setFavOnly} />}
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

function CalendarView({ items, today, cursor, setCursor, pickedDate, onDate }) {
  const start = new Date(today + "T00:00:00Z");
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
    <section id="calendar" className="cal">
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
        {cells.map((iso, i) => {
          const list = iso ? byDate[iso] || [] : [];
          const cls = ["cal-cell", !iso && "empty", iso === today && "today", iso && iso === pickedDate && "picked", list.length > 0 && "has"]
            .filter(Boolean)
            .join(" ");
          return (
            <div key={i} className={cls} onClick={list.length ? () => onDate(iso, list) : undefined}>
              {iso && <span className="cal-num">{Number(iso.slice(8))}</span>}
              {list.map((r) => (
                <button
                  key={r.id}
                  className={`chip cal-chip t-${r.type}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDate(iso, [r]);
                  }}
                  title={r.name}
                >
                  {r.name}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <p className="muted small">Tap a date to open its release. Tap a card below to jump to its date.</p>
    </section>
  );
}

const releaseFavs = (r, favs) => (r.singles && r.singles.list ? matchNames(r.singles.list.map((c) => c[0]), favs) : []);

function Tiles({ items, today, onPick, onDetails, watch, toggle, pickedDate, empty = "Nothing matches these filters." }) {
  const favs = useContext(FavContext);
  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="grid">
      {items.map((r) => (
        <li key={r.id} className={`tile ${pickedDate === r.date ? "picked" : ""}`}>
          <button className="tile-main" onClick={() => onPick(r)}>
            <PackArt release={r} width={84} />
            <span className="tile-body">
              <span className="tile-chips">
                <span className={`chip t-${r.type}`}>{r.type}</span>
                {r.kind && <span className="chip kind">{r.kind}</span>}
                <LangChip language={r.language} />
                <BuyChip release={r} />
                {(() => {
                  const f = releaseFavs(r, favs);
                  return f.length ? <span className="chip fav" title={`Has cards of: ${f.join(", ")}`}>♥ {f.length}</span> : null;
                })()}
              </span>
              <span className="card-title">{r.name}</span>
              <span className="muted">
                {formatDate(r.date, false)}
                {r.confirmed ? "" : " (unconfirmed)"} · {r.region}
              </span>
              <span className="row-gap">
                <Badge status={statusOf(r, today)} />
                <span className="muted small">{countdownText(r.date, today)}</span>
              </span>
            </span>
          </button>
          <WatchButton id={r.id} watch={watch} toggle={toggle} />
          {onDetails && (
            <button className="link-btn" onClick={() => onDetails(r.id)}>
              Details →
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// Why there is no shop-to-shop deal rating: it needs three shops selling the same product. If the product has an RRP, show that instead.
function NoDeal({ l, rows, releaseId }) {
  const rv = retailVs(l.price, RRP[`${releaseId}|${l.label}`]);
  if (rv && rv.state !== "at") {
    return (
      <span className={`deal ${rv.state === "below" ? "good" : rv.state === "far" ? "bad" : ""}`} title={`RRP A$${rv.ref} (${rv.note})`}>
        {rv.text}
        <span className="muted small"> {rv.pct > 0 ? "+" : "−"}{Math.abs(rv.pct)}%</span>
      </span>
    );
  }
  if (rv) return <span className="deal" title={`RRP A$${rv.ref} (${rv.note})`}>At RRP</span>;
  const n = rows.filter((x) => x.label === l.label && typeof x.price === "number").length;
  return <span className="muted small" title="A deal rating needs 3 shops selling the same product">only {n} shop{n === 1 ? "" : "s"}</span>;
}

function PriceTable({ rows, showStatus, releaseId }) {
  return (
    <div className="table-wrap">
      <table className="listings">
        <thead>
          <tr>
            <th>Product</th>
            <th>Shop</th>
            <th>Price (AUD)</th>
            {showStatus && <th>Status</th>}
            <th>Deal</th>
            <th>Checked</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l, i) => (
            <Fragment key={l.url}>
              {(i === 0 || rows[i - 1].label !== l.label) && (
                <tr className="kind-row">
                  <th colSpan={showStatus ? 6 : 5}>{l.label || "Other products"}</th>
                </tr>
              )}
            <tr>
              <td>
                <a href={l.url} target="_blank" rel="noreferrer">
                  {l.label || "Product"}
                </a>
              </td>
              <td>{l.retailer}</td>
              <td><PriceCell l={l} /></td>
              {showStatus && <td>{LISTING_LABELS[l.status]}</td>}
              <td>
                {l.deal ? (
                  <span className={`deal ${l.deal.pct >= 7 ? "good" : l.deal.pct <= -7 ? "bad" : ""}`} title={`Middle price across ${l.deal.shops} shops: A$${l.deal.median}`}>
                    {l.deal.label}
                    <span className="muted small"> {l.deal.pct > 0 ? "−" : l.deal.pct < 0 ? "+" : ""}{Math.abs(l.deal.pct)}%</span>
                  </span>
                ) : (
                  <NoDeal l={l} rows={rows} releaseId={releaseId} />
                )}
              </td>
              <td>{l.checked}</td>
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Every item in stock or on preorder, best deal (furthest under the middle price for the same product) first.
function BestDeals({ visible, open }) {
  const [all, setAll] = useState(false);
  const rows = [];
  const on = useContext(PostageContext);
  for (const r of visible) {
    const ls = on ? withPostage(r.listings) : r.listings;
    for (const l of ls) {
      if (l.status !== "selling" && l.status !== "preorder") continue;
      const deal = dealFor(l, ls);
      if (deal) rows.push({ r, l, deal });
    }
  }
  rows.sort((a, b) => b.deal.pct - a.deal.pct || a.l.price - b.l.price);
  const shown = all ? rows : rows.slice(0, 30);
  return (
    <section>
      <p className="muted">Best deals first: how far each price is under the middle price shops charge for the same product (an ETB is only compared with other ETBs of the same set). Needs 3 shops selling it. Only items you can buy now.</p>
      {rows.length === 0 ? (
        <p>No deals to rank yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="listings">
            <thead>
              <tr>
                <th>Deal</th>
                <th>Product</th>
                <th>Shop</th>
                <th>Price (AUD)</th>
                <th>Middle price</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ r, l, deal }) => (
                <tr key={`${r.id}|${l.url}`}>
                  <td>
                    <span className={`deal ${deal.pct >= 7 ? "good" : deal.pct <= -7 ? "bad" : ""}`}>
                      {deal.pct > 0 ? `${deal.pct}% under` : deal.pct < 0 ? `${-deal.pct}% over` : "On the middle"}
                    </span>
                  </td>
                  <td>
                    <a href={l.url} target="_blank" rel="noreferrer">{l.label}</a>
                    <div className="muted small">
                      <button className="link-btn" onClick={() => open(r.id)}>{r.name}</button>{" "}
                      {l.status === "preorder" ? "· preorder" : ""}
                    </div>
                  </td>
                  <td>{l.retailer}</td>
                  <td><PriceCell l={l} /></td>
                  <td className="muted">A${deal.median} <span className="small">({deal.shops} shops)</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 30 && (
        <button className="link-btn" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>
      )}
    </section>
  );
}

// Preorders first (cheapest first), then every released item that shops still list, so old sets can be price compared too.
function PreordersView({ today, open, items: visible }) {
  const [sort, setSort] = useState("date");
  const postageOn = useContext(PostageContext);
  const eff = (rows) => (postageOn ? withPostage(rows) : rows);
  const withDeals = (r, rows) => {
    const peers = eff(r.listings);
    return groupedByKind(eff(rows)).map((l) => ({ ...l, deal: dealFor(l, peers) }));
  };
  const pre = visible
    .filter((r) => daysUntil(r.date, today) >= 0)
    .map((r) => ({ r, rows: withDeals(r, r.listings.filter((l) => l.status === "preorder")) }))
    .filter((x) => x.rows.length)
    .sort((a, b) => a.r.date.localeCompare(b.r.date));
  const preIds = new Set(pre.map((x) => x.r.id));
  const out = visible
    .filter((r) => !preIds.has(r.id) && r.listings.some((l) => l.price != null))
    .map((r) => ({ r, rows: withDeals(r, r.listings.filter((l) => l.price != null)) }))
    .sort((a, b) => b.r.date.localeCompare(a.r.date));
  return (
    <section>
      <h2>Preorders</h2>
      <p className="muted">Shops with preorders open right now, cheapest first. Read from shop catalogues once a day.</p>
      <PostageToggle />
      <div className="row-gap"><Select label="Order by" value={sort} options={["date", "deal"]} onChange={setSort} /></div>
      {sort === "deal" ? (
        <BestDeals visible={visible} open={open} />
      ) : pre.length === 0 ? (
        <p>No open preorders found yet. Shops usually list them a few weeks before release.</p>
      ) : (
        pre.map(({ r, rows }) => (
          <div className="panel" key={r.id}>
            <h3>
              <button className="link-btn" onClick={() => open(r.id)}>
                {r.name}
              </button>{" "}
              <LangChip language={r.language} /> <BuyChip release={r} /> <span className="muted small">{formatDate(r.date)} · {countdownText(r.date, today)}</span>
            </h3>
            <PriceTable rows={rows} releaseId={r.id} />
          </div>
        ))
      )}

      {sort !== "deal" && (
        <>
      <h2>Already released: compare prices</h2>
      <p className="muted">Every other release that shops still list, newest first. Open one to compare what each shop charges, including sold-out items (shown last).</p>
      {out.length === 0 ? (
        <p className="muted">Nothing matches these filters.</p>
      ) : (
        out.map(({ r, rows }) => {
          const etb = rows.find((l) => l.label === "Elite Trainer Box" && (l.status === "selling" || l.status === "preorder"));
          const anyOpen = rows.some((l) => l.status === "selling" || l.status === "preorder");
          return (
            <details className="panel released" key={r.id}>
              <summary>
                <strong>{r.name}</strong> <LangChip language={r.language} /> <BuyChip release={r} />{" "}
                <span className="muted small">
                  {formatDate(r.date, false)} · {rows.length} {rows.length === 1 ? "listing" : "listings"}
                  {etb ? ` · ETB from A$${etb.price}` : anyOpen ? "" : " · all sold out"}
                </span>
              </summary>
              <PriceTable rows={rows} showStatus releaseId={r.id} />
              <button className="link-btn" onClick={() => open(r.id)}>Open release page →</button>
            </details>
          );
        })
      )}
        </>
      )}
    </section>
  );
}

// Pick your favourite Pokémon by searching, then see their cards across every set we have a card list for.
function FavouritesPanel({ favs, setFavs }) {
  const [text, setText] = useState("");
  const options = suggest(text, SUGGESTIONS, favs);
  const add = (name) => {
    setFavs(cleanFavourites([...favs, name]));
    setText("");
  };
  return (
    <div className="panel">
      <p className="muted small">Search for a Pokémon and tap it. pokpok then marks sets that contain it (♥ on the calendar), lists its cards below, and can alert you when a set with it is coming. Your picks are saved on this device only.</p>
      <form className="row-gap" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add((options[0] || text).trim()); }}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search for a Pokémon" aria-label="Search for a Pokémon" autoCapitalize="words" autoCorrect="off" />
        <button className="btn" type="submit" disabled={!text.trim()}>Add</button>
      </form>
      {options.length > 0 && (
        <div className="chips">
          {options.map((n) => (
            <button key={n} className="chip plain" onClick={() => add(n)}>＋ {n}</button>
          ))}
        </div>
      )}
      {text.trim().length >= 2 && options.length === 0 && <p className="muted small">No suggestions. Press Add to use “{text.trim()}” as typed.</p>}
      {favs.length > 0 && (
        <>
          <div className="chips">
            {favs.map((f) => (
              <button key={f} className="chip fav" onClick={() => setFavs(favs.filter((x) => x !== f))} title="Remove">{f} ✕</button>
            ))}
          </div>
          <button className="link-btn" onClick={() => setFavs([])}>Clear all</button>
        </>
      )}
    </div>
  );
}

function FavouriteCards({ favs, setFavs, open }) {
  const rows = [];
  for (const r of releases) for (const c of favouriteCards(r.singles && r.singles.list, favs)) rows.push({ r, c });
  rows.sort((a, b) => (b.c[3] ?? -1) - (a.c[3] ?? -1));
  const shown = rows.slice(0, 30);
  return (
    <>
      <FavouritesPanel favs={favs} setFavs={setFavs} />
      {favs.length > 0 && rows.length === 0 && <p className="muted">No cards of these Pokémon found in the sets we have card lists for yet. Card lists fill in over the next daily runs.</p>}
      {rows.length > 0 && (
        <div className="panel">
          <div className="table-wrap">
            <table className="listings">
              <thead><tr><th>Card</th><th>Set</th><th>Rarity</th><th>Worth (AUD)</th></tr></thead>
              <tbody>
                {shown.map(({ r, c }) => (
                  <tr key={r.id + c[1] + c[0]}>
                    <td>{c[0]} <span className="muted small">#{c[1]}</span></td>
                    <td><button className="link-btn" onClick={() => open(r.id)}>{r.name}</button></td>
                    <td>{c[2] || "n/a"}</td>
                    <td>{c[3] != null ? `A$${c[3]}` : <span className="muted small">no price yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">{rows.length > shown.length ? `Showing the 30 priciest of ${rows.length} cards. ` : ""}Prices are US market prices converted to AUD.</p>
        </div>
      )}
    </>
  );
}

function FavouritesInSet({ release }) {
  const favs = useContext(FavContext);
  const cards = favouriteCards(release.singles && release.singles.list, favs);
  if (!cards.length) return null;
  cards.sort((a, b) => (b[3] ?? -1) - (a[3] ?? -1));
  return (
    <>
      <h3>♥ Your favourites in this set</h3>
      <ul>
        {cards.slice(0, 12).map((c) => (
          <li key={c[1] + c[0]}>
            {c[0]} <span className="muted small">#{c[1]}{c[2] ? ` · ${c[2]}` : ""}{c[3] != null ? ` · A$${c[3]}` : ""}</span>
          </li>
        ))}
      </ul>
      {cards.length > 12 && <p className="muted small">and {cards.length - 12} more.</p>}
    </>
  );
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Your watchlist, collection, price targets and settings live on this device. This saves them to a file or a sync code.
function BackupPanel({ getBackup, applyBackup }) {
  const [code, setCode] = useStored("rr-sync-code", "");
  const [entered, setEntered] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const api = async (method, body, query = "") => {
    const res = await fetch(`/api/backup${query}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  };
  const run = async (fn) => {
    setBusy(true);
    setMsg("");
    try {
      setMsg(await fn());
    } catch (e) {
      setMsg(e.message || "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  const create = () => run(async () => { const { code: c } = await api("POST", { data: getBackup() }); setCode(c); return "Backup saved. Keep the code somewhere safe."; });
  const update = () => run(async () => { await api("POST", { code, data: getBackup() }); return "Backup updated."; });
  const restore = () =>
    run(async () => {
      const c = entered.trim().toLowerCase();
      const { data } = await api("GET", null, `?code=${encodeURIComponent(c)}`);
      if (!window.confirm("Replace what is on this device with the backup?")) return "Cancelled.";
      if (!applyBackup(data)) throw new Error("That backup could not be read.");
      setCode(c);
      setEntered("");
      return "Restored.";
    });
  const importFile = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        if (!window.confirm("Replace what is on this device with this file?")) return setMsg("Cancelled.");
        setMsg(applyBackup(JSON.parse(String(reader.result))) ? "Restored from file." : "That file could not be read.");
      } catch {
        setMsg("That file could not be read.");
      }
    };
    reader.readAsText(file);
  };
  return (
    <div className="panel">
      <h3>Backup and sync</h3>
      <p className="muted small">Your watchlist, collection, price alerts, favourites and settings are stored on this device only. Save them so a new phone or a cleared browser does not lose them.</p>
      <div className="row-gap">
        <button className="btn ghost" onClick={() => download("pokpok-backup.json", JSON.stringify(getBackup(), null, 2), "application/json")}>Save to file</button>
        <label className="btn ghost">Restore from file<input type="file" accept="application/json,.json" onChange={importFile} hidden /></label>
      </div>
      <h4>Sync code</h4>
      {code ? (
        <>
          <p>Your code: <strong className="mono">{code}</strong></p>
          <p className="muted small">Anyone with this code can read the backup, so keep it private. Backups expire after 180 days without use.</p>
          <div className="row-gap"><button className="btn" disabled={busy} onClick={update}>Update backup</button></div>
        </>
      ) : (
        <div className="row-gap"><button className="btn" disabled={busy} onClick={create}>Create sync code</button></div>
      )}
      <form className="row-gap" onSubmit={(e) => { e.preventDefault(); restore(); }}>
        <input className="input short" value={entered} onChange={(e) => setEntered(e.target.value)} placeholder="xxxx-xxxx-xxxx-xxxx" aria-label="Sync code" autoCapitalize="none" autoCorrect="off" />
        <button className="btn ghost" type="submit" disabled={busy || !entered.trim()}>Restore from code</button>
      </form>
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}

function ago(iso) {
  if (!iso) return "never";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m} min ago`;
  if (m < 2880) return `${Math.round(m / 60)} hours ago`;
  return `${Math.round(m / 1440)} days ago`;
}

function HealthPanel() {
  const problem = problemWith(health);
  const shops = health.shops || [];
  const okCount = shops.filter((s) => s.ok).length;
  const src = health.sources || {};
  return (
    <div className="panel">
      <h3>Data health</h3>
      <p className={problem ? "notice warn" : "muted small"}>
        {problem || `All good: ${okCount} of ${shops.length} shops read fine. Last shop check ${ago(health.at)}.`}
      </p>
      <details>
        <summary>Shops ({okCount}/{shops.length})</summary>
        <ul className="health-list">
          {shops.map((s) => (
            <li key={s.id}>
              <span className={s.ok ? "dot ok" : "dot bad"} aria-hidden="true" />
              <strong>{s.retailer}</strong>{" "}
              <span className="muted small">
                {s.ok ? `${s.matched} sealed products found, ${ago(s.at)}` : `${s.error || "not readable"} (last worked ${ago(s.lastOkAt)})`}
              </span>
              {s.check && s.check.state !== "unknown" && (
                <span className={`small ${s.check.state === "ok" ? "muted" : "warn-text"}`}>
                  {" "}
                  · {s.check.state === "ok"
                    ? `price matches the shop page (${s.check.checked} checked)`
                    : s.check.state === "wrong"
                      ? `price differs from the shop page: ${s.check.off.map((o) => `A$${o.feed} here vs A$${o.page} there`).join("; ")}`
                      : "one price differs from its shop page (may be a different option)"}
                </span>
              )}
            </li>
          ))}
        </ul>
      </details>
      <p className="muted small">
        Release dates {ago(src.sets && src.sets.at)} · eBay {ago(src.ebayAt)} · card prices {ago(src.singlesAt)}
        {src.sets && src.sets.errors && src.sets.errors.length ? ` · release date source had ${src.sets.errors.length} problem(s)` : ""}
      </p>
    </div>
  );
}

function SettingsView({ prefs, setPrefs, watch, targets, install, favs, getBackup, applyBackup }) {
  const [device, setDevice] = useState("checking");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = (patch) => setPrefs({ ...prefs, ...patch });
  const setTrigger = (k) => set({ triggers: { ...prefs.triggers, [k]: !prefs.triggers[k] } });
  const setLead = (k) => set({ lead: { ...prefs.lead, [k]: !prefs.lead[k] } });

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!pushSupported()) return alive && setDevice("unsupported");
      if (Notification.permission === "denied") return alive && setDevice("blocked");
      const sub = await currentSubscription();
      if (alive) setDevice(sub && Notification.permission === "granted" ? "on" : "off");
    })();
    return () => {
      alive = false;
    };
  }, []);

  const run = async (fn, okText) => {
    setBusy(true);
    setMsg("");
    try {
      await fn();
      if (okText) setMsg(okText);
    } catch (e) {
      setMsg(e.message || "Something went wrong.");
      if (typeof Notification !== "undefined" && Notification.permission === "denied") setDevice("blocked");
    }
    setBusy(false);
  };
  const turnOn = () =>
    run(async () => {
      await enablePush(prefs, watch, targets, favs);
      setDevice("on");
    }, "Alerts are on for this device.");
  const turnOff = () =>
    run(async () => {
      await disablePush();
      setDevice("off");
    }, "Alerts are off for this device.");
  const test = () => run(() => sendTest(), "Test alert sent. It should arrive in a few seconds.");

  const statusText = {
    checking: "Checking…",
    unsupported: "This browser does not support push notifications",
    blocked: "Blocked in your browser settings",
    off: "Off",
    on: "On",
  }[device];

  return (
    <section className="settings">
      <h2>Settings</h2>
      <div className="notice">Alerts are free push notifications. Turn them on for each device you want them on.</div>

      <div className="panel">
        <h3>Push notifications</h3>
        <div className="setting">
          <span>
            This device
            <small>{statusText}</small>
          </span>
          {device === "on" ? (
            <button className="btn" onClick={turnOff} disabled={busy}>
              Turn off
            </button>
          ) : (
            <button className="btn" onClick={turnOn} disabled={busy || device === "unsupported" || device === "blocked" || device === "checking"}>
              Turn on alerts
            </button>
          )}
        </div>
        {device === "on" && (
          <div className="setting">
            <span>
              Send a test alert
              <small>Checks that this device receives alerts.</small>
            </span>
            <button className="btn" onClick={test} disabled={busy}>
              Send test
            </button>
          </div>
        )}
        {msg && (
          <p className="muted small" role="status" aria-live="polite">
            {msg}
          </p>
        )}
        <p className="muted small">On iPhone, add the site to your Home Screen first (Share, then Add to Home Screen), then turn alerts on from there.</p>
      </div>

      <div className="panel">
        <h3>Pause and quiet hours</h3>
        <label className="setting">
          <span>
            Pause all alerts
            <small>Nothing is sent until you turn this off. Missed alerts are not saved up.</small>
          </span>
          <input type="checkbox" checked={!!prefs.paused} onChange={() => set({ paused: !prefs.paused })} />
        </label>
        <label className="setting">
          <span>
            Quiet hours
            <small>No alerts between these times (Brisbane time).</small>
          </span>
          <input type="checkbox" checked={!!prefs.quiet.on} onChange={() => set({ quiet: { ...prefs.quiet, on: !prefs.quiet.on } })} />
        </label>
        {prefs.quiet.on && (
          <div className="setting">
            <span>From</span>
            <input className="input short" type="time" value={prefs.quiet.from} onChange={(e) => e.target.value && set({ quiet: { ...prefs.quiet, from: e.target.value } })} />
            <span>to</span>
            <input className="input short" type="time" value={prefs.quiet.to} onChange={(e) => e.target.value && set({ quiet: { ...prefs.quiet, to: e.target.value } })} />
          </div>
        )}
        <p className="muted small">Alerts are checked once a day at 7am Brisbane time. If quiet hours cover that time, alerts wait for the next day (they stay valid for 3 days).</p>
      </div>

      <HealthPanel />
      <BackupPanel getBackup={getBackup} applyBackup={applyBackup} />
      <InstallPanel install={install} />

      <div className="panel">
        <h3>Text messages (SMS)</h3>
        <div className="setting">
          <span>
            Text me too
            <small>Coming later. Push is the only alert type for now.</small>
          </span>
          <input type="checkbox" disabled aria-label="Text messages, coming later" />
        </div>
      </div>

      <div className="panel">
        <h3>What to alert me about</h3>
        {TRIGGER_LABELS.map(([key, label, ready]) => (
          <label key={key} className="setting">
            <span>
              {label}
              {!ready && <small>Coming soon</small>}
            </span>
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
        <p className="muted small">Reminders go out at 7am Brisbane time for releases you have starred (they appear on the Collection page).</p>
      </div>
    </section>
  );
}

function OfflineNotice() {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  if (online) return null;
  return (
    <p className="notice warn offline" role="status">
      You are offline. Everything you see was saved on your phone{scrapedAt ? `: shop prices were read ${formatDate(todayISO(new Date(scrapedAt)), false)}` : ""}. Prices may have changed. Alerts and sync need a connection.
    </p>
  );
}

export default function App() {
  const today = todayISO();
  const [viewRaw, setView] = useStored("rr-view", "calendar");
  const view = VIEWS.some((v) => v.id === viewRaw) ? viewRaw : viewRaw === "watchlist" ? "collection" : "calendar";
  const [themeRaw, setTheme] = useStored("rr-theme", null);
  const theme = initialTheme(themeRaw);
  const [storedPrefs, setPrefs] = useStored("rr-prefs", DEFAULT_PREFS);
  // Older saved settings may lack newer options, so fill them in from the defaults.
  const prefs = useMemo(() => ({ ...DEFAULT_PREFS, ...storedPrefs, triggers: { ...DEFAULT_PREFS.triggers, ...(storedPrefs.triggers || {}) }, quiet: { ...DEFAULT_PREFS.quiet, ...(storedPrefs.quiet || {}) } }), [storedPrefs]);
  const [postageRaw, setPostageOn] = useStored("rr-postage", false);
  const postageOn = postageRaw === true;
  const [watch, setWatch] = useStored("rr-watch", []);
  const [items, setItems] = useStored("rr-collection", []);
  const [targets, setTargets] = useStored("rr-targets", []);
  const [favsRaw, setFavs] = useStored("rr-favs", DEFAULT_FAVOURITES);
  const favs = useMemo(() => cleanFavourites(favsRaw), [favsRaw]);
  const install = useInstall();
  const [type, setType] = useState("all");
  const [region, setRegion] = useState("all");
  const [language, setLanguage] = useState("all");
  const [favOnly, setFavOnly] = useState("all");
  const [when, setWhen] = useState("upcoming");
  const [selected, setSelected] = useState(null);
  const [cursor, setCursor] = useState(() => {
    const d = new Date(today + "T00:00:00Z");
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });
  const [pickedDate, setPickedDate] = useState(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // Keep the server copy of your alert choices and watchlist current (does nothing if alerts are off).
  useEffect(() => {
    const t = setTimeout(() => syncPush(prefs, watch, targets, favs), 800);
    return () => clearTimeout(t);
  }, [prefs, watch, targets, favs]);

  // Quick links from the home screen icon (/?view=preorders).
  useEffect(() => {
    try {
      const v = new URLSearchParams(window.location.search).get("view");
      if (v && VIEWS.some((x) => x.id === v)) setView(v);
    } catch {
      /* no query */
    }
  }, []);

  // Card click: show that card's month in the calendar, highlight the date, scroll up to it.
  const jumpToDate = (r) => {
    const d = new Date(r.date + "T00:00:00Z");
    setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
    setPickedDate(r.date);
    requestAnimationFrame(() => {
      const el = document.getElementById("calendar");
      if (!el) return;
      let smooth = true;
      try {
        smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch {
        /* default to smooth */
      }
      el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    });
  };

  // Date click: highlight it and open the release (when exactly one falls on that day).
  const pickDate = (iso, list) => {
    setPickedDate(iso);
    if (list.length === 1) setSelected(list[0].id);
  };

  const toggle = (id) => setWatch((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));

  const filtered = useMemo(
    () =>
      releases
        .filter((r) => (type === "all" ? true : r.type === type))
        .filter((r) => (region === "all" ? true : r.region === region))
        .filter((r) => (language === "all" ? true : (r.language || "English") === language))
        .filter((r) => (favOnly === "all" || !favs.length ? true : releaseFavs(r, favs).length > 0))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [type, region, language, favOnly, favs]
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
  const watchItems = releases.filter((r) => watch.includes(r.id)).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <FavContext.Provider value={favs}>
      <PostageToggleContext.Provider value={[postageOn, setPostageOn]}>
      <PostageContext.Provider value={postageOn}>
      <nav className="nav">
        <div className="nav-in">
          <a className="brand" href="/" onClick={(e) => { e.preventDefault(); setView("calendar"); }}>
            <Logo />
            <span>
              pok<b>pok</b>
            </span>
          </a>
          <div className="nav-links" role="tablist">
            {VIEWS.map((v) => (
              <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? "active" : ""} onClick={() => setView(v.id)}>
                {v.label}
                {v.id === "collection" && watch.length > 0 ? <em>{watch.length}</em> : null}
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
        <OfflineNotice />
        {view === "calendar" && (
        <header className="hero">
          <h1>Never miss a Pokémon TCG drop ✨</h1>
          <p className="muted">
            {Number.isNaN(Date.parse(generatedAt)) ? "Release dates are read automatically from public set lists." : `Release dates checked ${formatDate(todayISO(new Date(generatedAt)), false)}.`}
            {scrapedAt ? ` Retailer prices last read ${formatDate(todayISO(new Date(scrapedAt)), false)}.` : ""} Always confirm dates and prices with the retailer.
          </p>
          {next && (
            <button className="next" onClick={() => setSelected(next.id)}>
              Next up: <strong>{next.name}</strong> · {formatDate(next.date)} · {countdownText(next.date, today)}
            </button>
          )}
        </header>
        )}

        {view !== "collection" && view !== "settings" && (
          <Filters type={type} setType={setType} region={region} setRegion={setRegion} language={language} setLanguage={setLanguage} favOnly={favOnly} setFavOnly={setFavOnly} hasFavs={favs.length > 0} when={when} setWhen={setWhen} showWhen={view === "calendar"} />
        )}

        {view === "calendar" && (
          <>
            <CalendarView items={filtered} today={today} cursor={cursor} setCursor={setCursor} pickedDate={pickedDate} onDate={pickDate} />
            <section className="cards-sec">
              <h2>{when === "past" ? "Past releases" : when === "all" ? "All releases" : "Upcoming releases"}</h2>
              <Tiles
                items={listItems}
                today={today}
                onPick={jumpToDate}
                onDetails={setSelected}
                watch={watch}
                toggle={toggle}
                pickedDate={pickedDate}
              />
            </section>
          </>
        )}
        {view === "preorders" && <PreordersView today={today} open={setSelected} items={filtered} />}
        {view === "collection" && (
          <CollectionView
            today={today}
            watch={watch}
            items={items}
            setItems={setItems}
            open={setSelected}
            favourites={<FavouriteCards favs={favs} setFavs={setFavs} open={setSelected} />}
            watching={
              watchItems.length === 0 ? (
                <p>Nothing here yet. Tap the ☆ on any release to follow it.</p>
              ) : (
                <Tiles items={watchItems} today={today} onPick={(r) => setSelected(r.id)} watch={watch} toggle={toggle} />
              )
            }
          />
        )}
        {view === "settings" && <SettingsView
            prefs={prefs}
            setPrefs={setPrefs}
            watch={watch}
            targets={targets}
            install={install}
            favs={favs}
            getBackup={() => ({ v: 1, watch, collection: items, targets, prefs: { triggers: prefs.triggers, lead: prefs.lead, paused: prefs.paused, quiet: prefs.quiet }, favs })}
            applyBackup={(d) => {
              const c = cleanBackup(d);
              if (!c) return false;
              setWatch(c.watch);
              setItems(c.collection);
              setTargets(c.targets);
              if (c.prefs) setPrefs({ ...prefs, ...c.prefs, triggers: { ...prefs.triggers, ...c.prefs.triggers }, lead: { ...prefs.lead, ...c.prefs.lead } });
              if (c.favs) setFavs(c.favs);
              return true;
            }}
          />}
      </main>

      <footer className="foot muted">Unofficial fan project. Not affiliated with The Pokémon Company, Nintendo or any retailer.</footer>

      {current && <Detail release={current} today={today} watch={watch} toggle={toggle} onClose={() => setSelected(null)} addItem={(i) => setItems((x) => [...x, i])} targets={targets} setTargets={setTargets} />}
      </PostageContext.Provider>
      </PostageToggleContext.Provider>
    </FavContext.Provider>
  );
}
