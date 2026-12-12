// Small building blocks shared by every screen.
import { useEffect, useId, useState, type ReactNode } from "react";
import { money, shortDate } from "./lib";
import { setWatch, useMe, watchOf, type Watch } from "./store";

const paths: Record<string, string> = {
  calendar: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  box: "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5v-9zM3.5 7.5 12 12l8.5-4.5M12 12v9",
  cards: "M8 4h10a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 7v11a3 3 0 0 0 3 3",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0",
  search: "M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-3.8-3.8",
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6 6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  out: "M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4",
  sun: "M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
};

export function Icon({ name, size = 20, fill }: { name: keyof typeof paths | string; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

export function LangChip({ lang }: { lang: "en" | "ja" }) {
  return <span className={`chip lang-${lang}`}>{lang === "ja" ? "Japanese" : "English"}</span>;
}

const STATUS_TEXT = { selling: "In stock", preorder: "Preorder", out_of_stock: "Sold out" } as const;
export function StatusChip({ status }: { status: keyof typeof STATUS_TEXT }) {
  return <span className={`chip status-${status}`}>{STATUS_TEXT[status]}</span>;
}

export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? "on" : ""} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// The bell: turns alerts for a set, an item or a card on and off.
export function WatchButton({ watch, compact }: { watch: Watch; compact?: boolean }) {
  const me = useMe();
  const on = Boolean(watchOf(me, watch.kind, watch.key));
  return (
    <button
      type="button"
      className={`watch ${on ? "on" : ""} ${compact ? "compact" : ""}`}
      aria-pressed={on}
      aria-label={on ? `Stop alerts for ${watch.name}` : `Alert me about ${watch.name}`}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        void setWatch(watch, !on);
      }}
    >
      <Icon name="bell" size={18} fill={on} />
      {!compact && <span>{on ? "Alerts on" : "Alert me"}</span>}
    </button>
  );
}

// A panel that slides up from the bottom on phones and sits centred on wide screens.
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="spark-empty" aria-hidden="true" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 60},${20 - ((v - min) / span) * 16 - 2}`).join(" ");
  const up = values[values.length - 1] > values[0];
  const flat = values[values.length - 1] === values[0];
  return (
    <svg className={`spark ${flat ? "" : up ? "up" : "down"}`} viewBox="0 0 60 20" width="60" height="20" aria-hidden="true">
      <polyline points={pts} fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export type Series = { label: string; color: string; dashed?: boolean; points: { d: string; v: number }[] };

// Price over time. One or two lines, with the range picker collectors expect.
export function PriceChart({ series, empty }: { series: Series[]; empty: string }) {
  const [range, setRange] = useState<"30" | "90" | "all">("90");
  const [hover, setHover] = useState<number | null>(null);
  const cutoff = range === "all" ? "" : new Date(Date.now() - Number(range) * 864e5).toISOString().slice(0, 10);
  const shown = series.map((s) => ({ ...s, points: s.points.filter((p) => p.d >= cutoff) })).filter((s) => s.points.length);
  const main = shown[0];
  if (!main || main.points.length < 2) {
    return (
      <div className="chart-empty">
        {main?.points.length === 1 && <strong>{money(main.points[0].v)}</strong>}
        <span>{empty}</span>
      </div>
    );
  }
  const days = [...new Set(shown.flatMap((s) => s.points.map((p) => p.d)))].sort();
  const all = shown.flatMap((s) => s.points.map((p) => p.v));
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.12 || hi * 0.05 || 1;
  const min = lo - pad;
  const max = hi + pad;
  const W = 320;
  const H = 140;
  const x = (d: string) => (days.length === 1 ? W / 2 : (days.indexOf(d) / (days.length - 1)) * W);
  const y = (v: number) => H - ((v - min) / (max - min)) * H;
  const line = (pts: { d: string; v: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const first = main.points[0].v;
  const last = main.points[main.points.length - 1].v;
  const change = first ? ((last - first) / first) * 100 : 0;
  const at = hover === null ? null : days[hover];
  return (
    <div className="chart">
      <div className="chart-top">
        <div>
          <strong>{money(at ? (main.points.find((p) => p.d === at)?.v ?? last) : last)}</strong>
          <span className={`delta ${change > 0.5 ? "up" : change < -0.5 ? "down" : ""}`}>
            {at ? shortDate(at) : `${change > 0 ? "+" : ""}${change.toFixed(1)}% in this period`}
          </span>
        </div>
        <Chips label="Period" value={range} onChange={setRange} options={[{ value: "30", label: "30d" }, { value: "90", label: "90d" }, { value: "all", label: "All" }]} />
      </div>
      <svg
        viewBox={`-4 -6 ${W + 8} ${H + 12}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${main.label}: ${money(first)} to ${money(last)} from ${shortDate(days[0])} to ${shortDate(days[days.length - 1])}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.max(0, Math.min(days.length - 1, Math.round(((e.clientX - r.left) / r.width) * (days.length - 1)))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        <path d={`${line(main.points)} L${x(main.points[main.points.length - 1].d)},${H} L${x(main.points[0].d)},${H} Z`} fill={main.color} opacity="0.12" />
        {shown.map((s) => (
          <path key={s.label} d={line(s.points)} fill="none" stroke={s.color} strokeWidth="2.2" strokeDasharray={s.dashed ? "5 5" : undefined} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {at && <line x1={x(at)} x2={x(at)} y1={0} y2={H} stroke="currentColor" opacity="0.35" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="chart-foot">
        <span>{shortDate(days[0])}</span>
        <span className="legend">
          {shown.map((s) => (
            <span key={s.label}>
              <i style={{ background: s.color }} /> {s.label}
            </span>
          ))}
        </span>
        <span>{shortDate(days[days.length - 1])}</span>
      </div>
      <div className="chart-range">
        Low {money(lo)} · High {money(hi)}
      </div>
    </div>
  );
}

// Quantity stepper used for the collection.
export function Stepper({ qty, onChange, label }: { qty: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label="One fewer" disabled={qty <= 0} onClick={() => onChange(qty - 1)}>
        <Icon name="minus" size={18} />
      </button>
      <output aria-live="polite">{qty}</output>
      <button type="button" aria-label="One more" onClick={() => onChange(qty + 1)}>
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}

// "Tell me when it drops to..." input, saved on the watch.
export function TargetPrice({ watch, hint }: { watch: Watch; hint: string }) {
  const me = useMe();
  const cur = watchOf(me, watch.kind, watch.key);
  const [text, setText] = useState(cur?.targetAud ? String(cur.targetAud) : "");
  const value = Number(text);
  const valid = /^\d+(\.\d{1,2})?$/.test(text) && value > 0;
  const same = cur?.targetAud === value;
  return (
    <form
      className="target"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void setWatch({ ...watch, targetAud: value }, true);
      }}
    >
      <label>
        <span>Price target</span>
        <div className="money-input">
          <span>A$</span>
          <input inputMode="decimal" placeholder={hint} value={text} aria-invalid={text !== "" && !valid} onChange={(e) => setText(e.target.value.trim())} />
        </div>
      </label>
      <button type="submit" className="btn" disabled={!valid || same}>
        {cur?.targetAud && same ? "Saved" : "Set target"}
      </button>
      {text !== "" && !valid && <p className="hint target-error">Enter an amount in dollars, such as 250 or 249.95.</p>}
      {cur?.targetAud ? (
        <button type="button" className="btn ghost" onClick={() => (setText(""), void setWatch({ kind: watch.kind, key: watch.key, name: watch.name }, true))}>
          Clear
        </button>
      ) : null}
    </form>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export const Loading = ({ label = "Loading" }: { label?: string }) => (
  <div className="loading" role="status">
    <span className="dot" />
    <span className="dot" />
    <span className="dot" />
    <span className="sr">{label}</span>
  </div>
);
