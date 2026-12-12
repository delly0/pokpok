import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useSheets } from "../App";
import { ago, go, money } from "../lib";
import { call, setWatch, useMe, type Watch } from "../store";
import { Empty, Icon, Loading } from "../ui";

type Ntfy = { ready: boolean; topic: string; subscribe: string | null };
const TYPE: Record<string, string> = { stock: "In stock", preorder: "Preorder", priceDrop: "Price drop", target: "Target hit", countdown: "Countdown", announced: "New set", dateChange: "Date moved" };

export default function Alerts() {
  const me = useMe();
  const health = useQuery(api.catalog.health);
  const feed = useQuery(api.catalog.feed);
  const [more, setMore] = useState(false);
  const { openItem, openCard } = useSheets();
  const [ntfy, setNtfy] = useState<Ntfy | null>(null);
  const [test, setTest] = useState<string | null>(null);

  useEffect(() => {
    call<Ntfy>("/alerts").then(setNtfy, () => setNtfy({ ready: false, topic: "", subscribe: null }));
  }, []);

  const watches = [...me.watches.values()];
  const open = (w: Watch) => (w.kind === "set" ? go(`/set/${w.key}`) : w.kind === "item" ? openItem(w.key) : openCard(Number(w.key)));
  const sendTest = async () => {
    setTest("Sending…");
    try {
      const r = await call<{ ok: boolean; error?: string }>("/alerts/test", {});
      setTest(r.ok ? "Sent. Check the ntfy app." : (r.error ?? "Could not send"));
    } catch (e) {
      setTest(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>Alerts</h1>
        <p className="muted">Restocks, preorders, price drops and release countdowns, sent to your phone through ntfy.</p>
      </div>

      <section className="panel">
        <h3>Phone notifications</h3>
        {!ntfy ? (
          <Loading />
        ) : ntfy.ready ? (
          <>
            <p>
              Install the <strong>ntfy</strong> app and subscribe to the topic <code>{ntfy.topic}</code>.
            </p>
            <div className="btn-row">
              <a className="btn primary" href={ntfy.subscribe!} target="_blank" rel="noreferrer">
                Open topic <Icon name="out" size={16} />
              </a>
              <button type="button" className="btn" onClick={sendTest}>
                Send a test
              </button>
            </div>
            {test && (
              <p className="hint" role="status">
                {test}
              </p>
            )}
          </>
        ) : (
          <p>
            Not set up yet, so nothing is sent to your phone and there is no test button. Alerts are still listed below. To turn it on, whoever hosts the site adds a topic name in its settings (<code>NTFY_TOPIC</code>, see SETUP.md).
          </p>
        )}
      </section>

      <section>
        <h3>Watching ({watches.length})</h3>
        {!watches.length && <Empty title="No alerts yet">Tap the bell on a set, or open an item and turn alerts on.</Empty>}
        <ul className="rows">
          {watches.map((w) => (
            <li key={`${w.kind}:${w.key}`}>
              <div className="row">
                <button type="button" className="row-main as-link" onClick={() => open(w)}>
                  <strong>{w.name}</strong>
                  <div className="row-meta">
                    <span className="chip kind">{w.kind === "set" ? "Whole set" : w.kind === "item" ? "Item" : "Card"}</span>
                    {w.targetAud ? <span className="chip status-preorder">Target {money(w.targetAud)}</span> : null}
                  </div>
                </button>
                <button type="button" className="btn ghost" onClick={() => void setWatch(w, false)}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3>Recent activity</h3>
        {!feed ? <Loading /> : !feed.length ? <Empty title="Nothing has changed yet">Shop changes show here after the second run.</Empty> : null}
        <ul className="feed">
          {(feed ?? []).slice(0, more ? 100 : 8).map((e) => (
            <li key={e._id} className={e.notified ? "sent" : ""}>
              <span className={`chip type-${e.type}`}>{TYPE[e.type] ?? e.type}</span>
              <div>
                {e.url ? (
                  <a href={e.url} target="_blank" rel="noreferrer">
                    <strong>{e.title}</strong>
                  </a>
                ) : (
                  <a href={`#/set/${e.setKey}`}>
                    <strong>{e.title}</strong>
                  </a>
                )}
                <span className="muted small">
                  {e.body} · {ago(e.at)}
                  {e.notified ? " · sent to phone" : ""}
                </span>
              </div>
            </li>
          ))}
        </ul>
        {feed && feed.length > 8 && (
          <button type="button" className="btn ghost wide" onClick={() => setMore(!more)}>
            {more ? "Show fewer" : `Show all ${feed.length}`}
          </button>
        )}
      </section>

      <section className="panel">
        <h3>Data health</h3>
        {!health ? (
          <Loading />
        ) : (
          <>
            <dl className="facts">
              <div>
                <dt>Shop prices</dt>
                <dd>{ago(health.shopsAt)}</dd>
              </div>
              <div>
                <dt>Sets and cards</dt>
                <dd>{ago(health.catalogAt)}</dd>
              </div>
              <div>
                <dt>US$1</dt>
                <dd>{health.fx ? `A$${health.fx.usdAud.toFixed(4)}` : "—"}</dd>
              </div>
            </dl>
            <ul className="shops">
              {health.shops.map((s) => (
                <li key={s.shopId}>
                  <span className={`dot-status ${s.ok ? "ok" : "bad"}`} aria-hidden="true" />
                  <strong>{s.retailer}</strong>
                  <span className="muted small">{s.ok ? `${s.matched} tracked of ${s.products}` : (s.error ?? "Failed")}</span>
                  <span className="muted small">{ago(s.ok ? s.at : s.lastOkAt)}</span>
                </li>
              ))}
            </ul>
            {!health.shops.length && <p className="muted small">No shop run yet.</p>}
          </>
        )}
      </section>
    </>
  );
}
