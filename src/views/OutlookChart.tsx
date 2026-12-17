// The price outlook as a picture: the past US market price in AUD, and the model's range at 3, 6 and 12 months.
import { dayMs, fan, priceDomain, scale, shopGap, type HistoryPoint, type Horizon } from "../../shared/outlook";
import { money } from "../lib";

const W = 360;
const H = 210;
const M = { l: 52, r: 12, t: 16, b: 24 };
const mon = (ms: number) => new Date(ms).toLocaleDateString("en-AU", { month: "short", year: "2-digit", timeZone: "UTC" });

export function OutlookChart({ basis, horizons, history, asOf, shop }: { basis: number; horizons: Horizon[]; history: HistoryPoint[]; asOf: string; shop: number | null }) {
  const today = dayMs(history.length ? history[history.length - 1].d : asOf);
  const pts = fan(basis, horizons, today);
  if (!pts.length) return null;
  const first = history.length ? dayMs(history[0].d) : today - 90 * 864e5;
  const end = pts[pts.length - 1].t;
  const [lo, hi] = priceDomain(history, pts, basis, shop);
  const x = scale(first, end, M.l, W - M.r);
  const y = scale(lo, hi, H - M.b, M.t);
  const line = (a: [number, number][]) => a.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join("");
  const upper = pts.map((p): [number, number] => [x(p.t), y(p.hi)]);
  const lower = pts.map((p): [number, number] => [x(p.t), y(p.lo)]).reverse();
  const start: [number, number] = [x(today), y(basis)];
  const ticks = [0, 1, 2].map((i) => lo + ((hi - lo) * i) / 2);
  const shopOnAxis = shop != null && shop > 0;
  const say = `Price history and forecast. Now ${money(basis)}. In ${pts[0].months} months likely ${money(pts[0].lo)} to ${money(pts[0].hi)}.`;
  return (
    <>
      <svg className="ochart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={say}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="og" />
            <text x={M.l - 6} y={y(v) + 4} textAnchor="end">{money(v)}</text>
          </g>
        ))}
        {history.length > 1 && <text x={M.l} y={H - 6}>{mon(first)}</text>}
        <text x={x(today)} y={H - 6} textAnchor="middle">now</text>
        <text x={W - M.r} y={H - 6} textAnchor="end">{mon(end)}</text>
        <line x1={x(today)} x2={x(today)} y1={M.t} y2={H - M.b} className="og dash" />
        {history.length > 1 && <path d={line(history.map((h): [number, number] => [x(dayMs(h.d)), y(h.p)]))} className="oh" />}
        <path d={`${line([start, ...upper])}${line(lower).replace("M", "L")}Z`} className="of" />
        <path d={line([start, ...pts.map((p): [number, number] => [x(p.t), y(p.mid)])])} className="om" />
        {pts.map((p) => (
          <g key={p.months}>
            <line x1={x(p.t)} x2={x(p.t)} y1={y(p.hi)} y2={y(p.lo)} className="ob" />
            <circle cx={x(p.t)} cy={y(p.mid)} r={4} className="od" />
            <text x={x(p.t)} y={y(p.hi) - 7} textAnchor="middle">{p.label ? p.label.replace(" after release", "").replace("Release day", "release").replace(" months", "m").replace(" month", "m").replace("1 year", "1y") : `${p.months}m`}</text>
          </g>
        ))}
        {shopOnAxis && (
          <g>
            <line x1={M.l} x2={W - M.r} y1={y(shop)} y2={y(shop)} className="os" />
            <text x={M.l + 4} y={y(shop) - 5}>shop {money(shop)}</text>
          </g>
        )}
      </svg>
      <ul className="olegend">
        <li><i className="k oh" />Past US market price</li>
        <li><i className="k of" />Model range, about 8 in 10</li>
        {shopOnAxis && <li><i className="k os" />Cheapest shop now, delivered ({shopGap(shop, basis) >= 0 ? "+" : "−"}{Math.abs(Math.round(shopGap(shop, basis) * 100))}% vs market)</li>}
      </ul>
    </>
  );
}
