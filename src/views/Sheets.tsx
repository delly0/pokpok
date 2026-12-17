// The two detail panels: one card, and one thing you can buy.
import { buyBelow, SELL_FEE, shouldSell } from "../../shared/advice";
import { useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { packsFor, pullRatesFor, rippedValue } from "../../shared/rip";
import { methodWords, priceAt, releaseNotes } from "../../shared/outlook";
import { delivered, postageFor } from "../../shared/shipping";
import { bigImage, money, useStored } from "../lib";
import { ownedOf, setOwned, useMe, watchOf } from "../store";
import { OutlookChart } from "./OutlookChart";
import { Empty, Icon, LangChip, Loading, PriceChart, Sheet, StatusChip, Stepper, TargetPrice, WatchButton } from "../ui";

export function CardSheet({ productId, onClose }: { productId: number; onClose: () => void }) {
  const card = useQuery(api.catalog.card, { productId });
  const me = useMe();
  if (card === undefined) {
    return (
      <Sheet title="Card" onClose={onClose}>
        <Loading />
      </Sheet>
    );
  }
  if (card === null) {
    return (
      <Sheet title="Card" onClose={onClose}>
        <Empty title="Card not found" />
      </Sheet>
    );
  }
  const have = ownedOf(me, "card", productId);
  const watch = { kind: "card" as const, key: String(productId), name: `${card.name} (${card.setName})` };
  const own = (qty: number) => void setOwned({ kind: "card", key: String(productId), setKey: card.setKey, qty, name: card.name, image: card.image, aud: card.aud, number: card.number });

  return (
    <Sheet title={card.name} onClose={onClose}>
      <div className="card-detail">
        <img className="card-big" src={bigImage(card.image)} alt={`${card.name}, ${card.number}`} onError={(e) => (e.currentTarget.src = card.image)} />
        <div className="card-facts">
          <a className="set-link" href={`#/set/${card.setKey}/cards`} onClick={onClose}>
            {card.setName}
          </a>
          <div className="row-meta">
            <LangChip lang={card.lang} />
            <span className="chip">{card.number}</span>
            {!/^(none|unknown)$/i.test(card.rarity) && <span className="chip">{card.rarity}</span>}
          </div>
          <div className="big-price">
            <strong>{money(card.aud)}</strong>
            <span className="muted small">{card.aud ? `Market price, ${card.variant.toLowerCase()}` : "No recent sales"}</span>
          </div>
          <div className="own-row">
            <span>In my collection</span>
            <Stepper label="Copies owned" qty={have?.qty ?? 0} onChange={own} />
          </div>
        </div>
      </div>

      <h3>Price history</h3>
      <PriceChart
        empty={card.aud && card.aud >= 2 ? "History builds from today, one reading a day." : "Cards under A$2 are not charted."}
        series={[{ label: "Market price", color: "var(--accent-ink)", points: card.history.map((p) => ({ d: p.d, v: p.aud })) }]}
      />

      <h3>Alert</h3>
      <TargetPrice watch={watch} hint={card.aud ? (card.aud * 0.9).toFixed(2) : "0.00"} />
      {watchOf(me, "card", watch.key)?.targetAud ? <p className="hint">You will get an alert when the market price is at or under your target.</p> : null}

      <p className="source">
        Prices are TCGplayer market prices converted from US dollars at the day's rate.{" "}
        <a href={card.url} target="_blank" rel="noreferrer">
          View on TCGplayer <Icon name="out" size={14} />
        </a>
      </p>
    </Sheet>
  );
}

export function ItemSheet({ itemKey, onClose }: { itemKey: string; onClose: () => void }) {
  // Hooks stay above the early returns below.
  const [postageRaw, setPostage] = useStored("pokpok-postage", false);
  const item = useQuery(api.catalog.item, { key: itemKey });
  const outlook = useQuery(api.catalog.forecast, { itemKey });
  const me = useMe();
  if (item === undefined) {
    return (
      <Sheet title="Item" onClose={onClose}>
        <Loading />
      </Sheet>
    );
  }
  if (item === null) {
    return (
      <Sheet title="Item" onClose={onClose}>
        <Empty title="Item not found" />
      </Sheet>
    );
  }
  // The set is part of the alert's name, so "Booster Box" rows in the watch list can be told apart.
  const watch = { kind: "item" as const, key: item.key, name: item.setName ? `${item.name} (${item.setName})` : item.name };
  const have = ownedOf(me, "item", item.key);
  // "Include postage": prices become shelf price + standard postage to Brisbane, where the shop states it.
  const postage = postageRaw === true;
  const cost = (o: { shopId: string; price: number }) => (postage ? delivered(o.shopId, o.price) : o.price);
  const offers = postage ? [...item.offers].sort((a, b) => Number(a.status === "out_of_stock") - Number(b.status === "out_of_stock") || cost(a) - cost(b)) : item.offers;
  const best = offers.find((o) => o.status !== "out_of_stock");
  // The cheapest price delivered to Brisbane at any shop you can buy from, whether or not postage is switched on above.
  const buyable = item.offers.filter((o) => o.status !== "out_of_stock").map((o) => delivered(o.shopId, o.price));
  const cheapestDelivered = buyable.length ? Math.min(...buyable) : null;

  return (
    <Sheet title={item.name} onClose={onClose}>
      <div className="item-detail">
        <div className="item-img big">{item.image ? <img src={item.image} alt="" /> : <Icon name="box" size={40} />}</div>
        <div className="stats">
          <div>
            <span>Lowest</span>
            <strong>{money(postage && best ? cost(best) : item.lowAud)}</strong>
          </div>
          <div>
            <span>Average</span>
            <strong>{money(item.avgAud)}</strong>
          </div>
          <div>
            <span>In stock</span>
            <strong>
              {item.inStock}/{item.shops}
            </strong>
          </div>
        </div>
      </div>
      <RippedValue item={item} cheapest={cheapestDelivered} />
      {best && (
        <a className="btn primary wide" href={best.url} target="_blank" rel="noreferrer">
          Buy at {best.retailer} · {money(cost(best))} <Icon name="out" size={16} />
        </a>
      )}

      <h3>Average price</h3>
      <PriceChart
        empty="History builds from today, one reading a day."
        series={[
          { label: "Average", color: "var(--accent-ink)", points: item.history.map((p) => ({ d: p.d, v: p.avg })) },
          { label: "Lowest", color: "var(--accent2-ink)", dashed: true, points: item.history.map((p) => ({ d: p.d, v: p.low })) },
        ]}
      />
      {item.usAud ? <p className="hint">US market price for the same product: about {money(item.usAud)} before shipping.</p> : null}

      {outlook && <Outlook f={outlook} shop={cheapestDelivered} />}
      {outlook?.horizons[0]?.months === 3 && (
        <p className="hint">
          Worth buying under {money(buyBelow(outlook.basisAud, outlook.horizons[0].mid))} delivered, if you plan to sell at the US market price in 3 months and pay {SELL_FEE * 100}% in selling costs.
          {best && ` Cheapest shop now: ${money(delivered(best.shopId, best.price))}${postageFor(best.shopId, best.price).cost == null ? " plus postage" : ""}, ${Math.round((delivered(best.shopId, best.price) / outlook.basisAud - 1) * 100)}% against the US market price.`}
          {have && shouldSell(outlook.horizons[0].mid, outlook.advice.tone) ? " You own this: consider selling." : ""}
        </p>
      )}

      <h3>Shops</h3>
      <label className="postage-toggle">
        <input type="checkbox" checked={postage} onChange={(e) => setPostage(e.target.checked)} />
        <span>
          Include postage <span className="muted small">(to Brisbane, where the shop says what it charges)</span>
        </span>
      </label>
      <ul className="offers">
        {offers.map((o) => (
          <li key={o._id}>
            <a href={o.url} target="_blank" rel="noreferrer">
              <div>
                <strong>{o.retailer}</strong>
                <span className="muted small">{o.title}</span>
              </div>
              <div className="offer-end">
                <strong>{money(cost(o))}</strong>
                {postage ? <span className="muted small">{postageFor(o.shopId, o.price).cost ? `${money(o.price)} + ${postageFor(o.shopId, o.price).text}` : postageFor(o.shopId, o.price).text}</span> : o.was ? <span className="muted small">was <s>{money(o.was)}</s></span> : null}
                <StatusChip status={o.status} />
              </div>
            </a>
          </li>
        ))}
        {!item.offers.length && <li className="muted small pad">No shop lists this right now. Its price history is kept.</li>}
      </ul>

      <h3>Alerts</h3>
      <div className="alert-row">
        <div>
          <strong>Restocks, preorders and price drops</strong>
          <span className="muted small">For this item at any shop.</span>
        </div>
        <WatchButton watch={watch} />
      </div>
      <TargetPrice watch={watch} hint={item.lowAud ? Math.floor(item.lowAud * 0.9).toString() : "0"} />
      <p className="hint">The target is checked against the lowest shop price, before postage.</p>

      <h3>Collection</h3>
      <div className="own-row">
        <span>Sealed, in my collection</span>
        <Stepper label="Owned" qty={have?.qty ?? 0} onChange={(qty) => void setOwned({ kind: "item", key: item.key, setKey: item.setKey, qty, name: item.name, image: item.image, aud: item.lowAud })} />
      </div>
    </Sheet>
  );
}


type OutlookData = NonNullable<ReturnType<typeof useQuery<typeof api.catalog.forecast>>>;
const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))}%`;
const WHEN = (m: number) => (m < 12 ? `${m} months` : m === 12 ? "1 year" : `${m / 12} years`);

// The model's price outlook: a picture and a range for each horizon, never a single number, and plain words on what it can and cannot say.
function Outlook({ f, shop }: { f: OutlookData; shop: number | null }) {
  return (
    <>
      <h3>Price outlook</h3>
      <div className={`outlook ${f.advice.tone}`}>
        <strong>{f.advice.label}</strong>
        <span className="muted small">{f.advice.reason}</span>
      </div>
      <OutlookChart basis={f.basisAud} horizons={f.horizons} history={f.history ?? []} asOf={f.asOf} shop={shop} />
      {f.release && (
        <ul className="releasenotes">
          {releaseNotes(f.release).map((t) => (
            <li key={t} className="muted small">{t}</li>
          ))}
        </ul>
      )}
      <ul className="horizons">
        {f.horizons.map((h) => (
          <li key={h.months}>
            <span className="when">{h.label ?? WHEN(h.months)}</span>
            <span className="vals">
              <strong>about {money(priceAt(f.basisAud, h.mid))}</strong>
              <span className="muted small">
                likely between {money(priceAt(f.basisAud, h.lo))} and {money(priceAt(f.basisAud, h.hi))} ({pct(h.mid)})
              </span>
              <span className="muted small">Based on {methodWords(h.method)}.</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="hint">
        These are US market prices in AUD, not shop prices. The range is meant to hold about 8 times in 10, though in sharp surges it has missed far more often. {f.release ? "For a preorder or new release the range comes from about 20 past sets, so it is rough, and a set with an unusual chase card or print run can sit outside it." : "Most forecasts lean up because sealed prices have mostly risen since 2024."} These live forecasts have only just begun to be checked against real prices. It is a guide from past price moves, not a promise. Updated {f.asOf}.
      </p>
    </>
  );
}

type ItemData = NonNullable<ReturnType<typeof useQuery<typeof api.catalog.item>>>;

// What the packs inside this product are worth if opened, next to the sealed price. Only for sets with sourced pull
// rates and for plain booster products; everything else shows nothing.
function RippedValue({ item, cheapest }: { item: ItemData; cheapest: number | null }) {
  const entry = pullRatesFor(item.setKey, item.setName);
  const packs = entry && !item.packs?.special ? packsFor(item.kind, item.packs, entry) : null;
  const cards = useQuery(api.catalog.cards, entry && packs ? { setKey: item.setKey } : "skip");
  const ripped = useMemo(() => (entry && packs && cards ? rippedValue(entry, cards, packs, cheapest) : null), [entry, packs, cards, cheapest]);
  if (!entry || !packs || !ripped) return null;
  const chance = ripped.pBeat == null ? null : ripped.pBeat < 0.01 ? "under 1%" : ripped.pBeat > 0.99 ? "over 99%" : `${Math.round(ripped.pBeat * 100)}%`;
  return (
    <>
      <h3>Ripped value</h3>
      <div className="ripped">
        <div className="ripped-main">
          <strong>{money(ripped.typical)}</strong>
          <span className="muted small">
            typical value of the cards in {packs} {packs === 1 ? "pack" : "packs"}; 8 in 10 openings land between {money(ripped.lo)} and {money(ripped.hi)}
          </span>
        </div>
        {chance && cheapest != null && (
          <div className="ripped-chance">
            <strong>{chance}</strong>
            <span className="muted small">chance the cards are worth more than the cheapest delivered shop price, {money(cheapest)}</span>
          </div>
        )}
      </div>
      <p className="hint">
        Promo cards and selling costs are not included. Only Double Rare and rarer cards are counted, and cards under A$1 count as nothing. Pull rates: {entry.source.publisher}, {entry.sample.label} opened ({entry.source.publishedOn}),{" "}
        <a href={entry.source.url} target="_blank" rel="noreferrer">
          source <Icon name="out" size={14} />
        </a>
        . Card prices are US market prices in AUD.
      </p>
    </>
  );
}
