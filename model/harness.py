"""Phase 2: the test harness. Scores any forecaster on past data without peeking at the future.

A forecaster is a function (history, horizon_days) -> {quantile: price}. The harness picks forecast origins through
time, shows the forecaster only data up to each origin, then scores its range against what really happened.
Baselines here are the bar the phase 3 model has to beat. Standard library only.

    python model/harness.py data/seed/sealed_prices.csv data/seed/fx.csv
"""
from __future__ import annotations

import csv
import math
import sys
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Callable

QUANTILES = (0.1, 0.5, 0.9)
HORIZONS = {"3 months": 91, "6 months": 182, "1 year": 365, "18 months": 548}
MIN_HISTORY_DAYS = 90  # a product needs this much price history before it is forecast

Series = list[tuple[str, float]]  # (iso date, AUD price), oldest first
Forecaster = Callable[[Series, int, "Context"], dict[float, float] | None]


LOWS: dict[int, list[float | None]] = {}


def load_rows(sealed_csv: Path, fx_csv: Path) -> dict[int, list[dict]]:
    """AUD market and cheapest-listing price per day for each sealed product. A product with several printings
    keeps the one with the most days of data."""
    fx = {r["date"]: float(r["aud_per_usd"]) for r in csv.DictReader(fx_csv.open(newline=""))}
    per: dict[tuple[int, str], list[dict]] = defaultdict(list)
    with sealed_csv.open(newline="") as f:
        for r in csv.DictReader(f):
            m, d = r["marketPrice"], r["date"]
            if not m or d not in fx:
                continue
            usd = float(m)
            if usd <= 0:
                continue
            low = float(r["lowPrice"]) * fx[d] if r.get("lowPrice") else None
            per[(int(r["product_id"]), r["subtype"])].append(
                {"date": d, "market": round(usd * fx[d], 2), "low": round(low, 2) if low else None, "group": int(r["group_id"])}
            )
    best: dict[int, list[dict]] = {}
    for (pid, _), rows in per.items():
        rows.sort(key=lambda x: x["date"])
        if pid not in best or len(rows) > len(best[pid]):
            best[pid] = rows
    return best


def load_series(sealed_csv: Path, fx_csv: Path, clean: bool = False) -> dict[int, Series]:
    """AUD market price per day for each sealed product. With clean=True, single-sale noise is removed (clean.py)."""
    rows = load_rows(sealed_csv, fx_csv)
    LOWS.clear()
    LOWS.update({pid: [r["low"] for r in rs] for pid, rs in rows.items()})  # cheapest listing, aligned with each series
    if clean:
        from clean import clean_all

        return clean_all(rows)[0]
    return {pid: [(r["date"], r["market"]) for r in rs] for pid, rs in rows.items()}


# Product kinds that are real sealed product. TCGplayer lists many cards with no card number (energies, old trainers,
# code cards) beside sealed product; the first scoring run included them, and half of its "sealed" products were kind
# "Other". Cases and displays are multi-unit lots, left out as the app leaves them out.
SEALED_KINDS = {
    "Elite Trainer Box", "Booster Box", "Booster Bundle", "Ultra Premium Collection", "Build & Battle", "Battle Deck",
    "Mini Tin", "Tin", "Blister", "Booster Pack", "Collection",
}


def only_sealed(series: dict[int, Series], meta: dict[int, dict]) -> dict[int, Series]:
    return {pid: s for pid, s in series.items() if meta.get(pid, {}).get("kind") in SEALED_KINDS}


def pinball(q: float, y: float, pred: float) -> float:
    """Penalty for a quantile forecast: under-forecasts cost q per unit, over-forecasts cost (1 - q)."""
    return q * (y - pred) if y >= pred else (1 - q) * (pred - y)


def quantile(sorted_vals: list[float], q: float) -> float:
    if not sorted_vals:
        raise ValueError("no values")
    pos = q * (len(sorted_vals) - 1)
    lo, hi = math.floor(pos), math.ceil(pos)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo)


def days_between(a: str, b: str) -> int:
    """Days from b to a (positive when a is later)."""
    return (date.fromisoformat(a) - date.fromisoformat(b)).days


def add_days(iso: str, n: int) -> str:
    return (date.fromisoformat(iso) + timedelta(days=n)).isoformat()


def price_on_or_before(s: Series, iso: str) -> float | None:
    i = bisect_right([d for d, _ in s], iso)
    return s[i - 1][1] if i else None


class Context:
    """What a forecaster may use: everything strictly known at the origin, for every product.

    Built to be cheap: it holds the full series and, for each product, how many points are known at the origin.
    Results that every forecast at this origin shares are worked out once and kept."""

    def __init__(self, all_series: dict[int, Series], origin: str):
        self.origin = origin
        self.pid: int | None = None
        self.series = all_series
        self._dates = {pid: _dates_of(s) for pid, s in all_series.items()}
        self.end = {pid: bisect_right(self._dates[pid], origin) for pid in all_series}
        self._pooled: dict[int, list[float]] = {}
        self._known_cache: dict[int, Series] = {}
        self.cache: dict = {}  # shared per-origin results for forecasters

    @property
    def known(self) -> "_Known":
        return _Known(self)

    def known_of(self, pid: int) -> Series:
        if pid not in self._known_cache:
            self._known_cache[pid] = self.series[pid][: self.end[pid]]
        return self._known_cache[pid]

    def log_returns_from(self, pid: int, horizon: int, step: int) -> list[float]:
        """Changes over `horizon` days that began at every `step`-th known point and had finished by the origin."""
        s, dates, n = self.series[pid], self._dates[pid], self.end[pid]
        out = []
        for i in range(0, n, step):
            d, p = s[i]
            end = add_days(d, horizon)
            if end > self.origin:
                break
            j = bisect_right(dates, end, 0, n) - 1
            if j > i:
                out.append(math.log(s[j][1] / p))
        return out

    def pooled_log_returns(self, horizon: int, exclude: int | None = None) -> list[float]:
        """Log price changes over `horizon` days that had fully played out by the origin, across products."""
        if horizon not in self._pooled:
            out: list[float] = []
            for pid, n in self.end.items():
                if n >= 2:
                    out += self.log_returns_from(pid, horizon, max(1, n // 60))
            self._pooled[horizon] = sorted(out)
        return self._pooled[horizon]


class _Known:
    """dict-like view of known history; a product's slice is only built when asked for."""

    def __init__(self, ctx: Context):
        self.ctx = ctx

    def __getitem__(self, pid: int) -> Series:
        return self.ctx.known_of(pid)

    def items(self):
        return ((pid, self.ctx.known_of(pid)) for pid in self.ctx.series)


_DATES: dict[int, tuple[Series, list[str]]] = {}


def _dates_of(s: Series) -> list[str]:
    """The date column of a series, built once per series and reused by every origin."""
    hit = _DATES.get(id(s))
    if hit is None or hit[0] is not s:
        hit = (s, [d for d, _ in s])
        _DATES[id(s)] = hit
    return hit[1]


def naive_flat(history: Series, horizon: int, ctx: Context) -> dict[float, float] | None:
    """No change: the price stays where it is. A single point, so its range has no width."""
    last = history[-1][1]
    return {q: last for q in QUANTILES}


def naive_with_spread(history: Series, horizon: int, ctx: Context) -> dict[float, float] | None:
    """No change in the middle, with a range from how much prices of all products moved over past horizons."""
    rets = ctx.pooled_log_returns(horizon)
    if len(rets) < 30:
        return None
    last = history[-1][1]
    med = quantile(rets, 0.5)
    return {q: last * math.exp(quantile(rets, q) - med) for q in QUANTILES}


def pooled_drift(history: Series, horizon: int, ctx: Context) -> dict[float, float] | None:
    """The typical past change applied to today's price: middle and range both from pooled history."""
    rets = ctx.pooled_log_returns(horizon)
    if len(rets) < 30:
        return None
    last = history[-1][1]
    return {q: last * math.exp(quantile(rets, q)) for q in QUANTILES}


BASELINES: dict[str, Forecaster] = {"no change": naive_flat, "no change + spread": naive_with_spread, "pooled drift": pooled_drift}


def outcome_at(ctx: Context, pid: int, target: str) -> list[float]:
    """Prices seen from the target date up to a week later."""
    dates, s = ctx._dates[pid], ctx.series[pid]
    i = bisect_left(dates, target)
    j = bisect_right(dates, add_days(target, 7))
    return [s[k][1] for k in range(i, j)]


def origins(all_series: dict[int, Series], step_days: int = 30) -> list[str]:
    first = min(s[0][0] for s in all_series.values() if s)
    last = max(s[-1][0] for s in all_series.values() if s)
    out, d = [], add_days(first, MIN_HISTORY_DAYS)
    while d <= last:
        out.append(d)
        d = add_days(d, step_days)
    return out


def evaluate(all_series: dict[int, Series], forecaster: Forecaster, horizon: int, step_days: int = 30) -> dict:
    """Walk-forward score. Returns the average pinball loss for each quantile (as a share of the current price, so
    cheap and dear products count equally), the share of outcomes inside the 10th to 90th range, and the count."""
    loss = {q: 0.0 for q in QUANTILES}
    inside = n = 0
    for o in origins(all_series, step_days):
        ctx = Context(all_series, o)
        for pid, s in all_series.items():
            hist = ctx.known_of(pid)
            if not hist or hist[0][0] > add_days(o, -MIN_HISTORY_DAYS) or hist[-1][0] < add_days(o, -7):
                continue
            target = add_days(o, horizon)
            outcome = outcome_at(ctx, pid, target)
            if not outcome:
                continue
            y = outcome[0]
            ctx.pid = pid
            pred = forecaster(hist, horizon, ctx)
            if pred is None:
                continue
            scale = hist[-1][1]
            for q in QUANTILES:
                loss[q] += pinball(q, y, pred[q]) / scale
            inside += pred[0.1] <= y <= pred[0.9]
            n += 1
    return {"n": n, "pinball": {q: (loss[q] / n if n else None) for q in QUANTILES}, "coverage_10_90": (inside / n if n else None)}


def coverage_report(all_series: dict[int, Series]) -> dict[str, int]:
    """How many products could be forecast and checked at each horizon: enough history before an origin and an
    observed price at the horizon after it."""
    out = {}
    for name, h in HORIZONS.items():
        ok = 0
        for s in all_series.values():
            if s and (date.fromisoformat(s[-1][0]) - date.fromisoformat(s[0][0])).days >= MIN_HISTORY_DAYS + h:
                ok += 1
        out[name] = ok
    return out


def main(argv: list[str]) -> int:
    use_clean = "--clean" in argv
    argv = [a for a in argv if a != "--clean"]
    series = load_series(Path(argv[1]), Path(argv[2]), clean=use_clean)
    if len(argv) > 3:
        from meta import load_meta

        series = only_sealed(series, load_meta(Path(argv[3])))
    print(f"{len(series)} sealed products with a market price" + (" (cleaned)" if use_clean else " (raw)"))
    print("products testable at each horizon:", coverage_report(series))
    for hname, h in HORIZONS.items():
        print(f"\n{hname}")
        for bname, fn in BASELINES.items():
            r = evaluate(series, fn, h)
            if not r["n"]:
                print(f"  {bname:20s} no forecasts")
                continue
            p = r["pinball"]
            print(f"  {bname:20s} n={r['n']:6d}  pinball 10/50/90: {p[0.1]:.3f} {p[0.5]:.3f} {p[0.9]:.3f}  in 10-90 range: {r['coverage_10_90']:.0%}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))


def evaluate_with_aci(all_series: dict[int, Series], forecaster: Forecaster, horizon: int, step_days: int = 30, gamma: float = 0.02) -> dict:
    """Like evaluate(), but the 10th to 90th range is widened or narrowed by adaptive conformal inference. An
    outcome only updates the correction once its target date has passed at the forecast origin, so nothing leaks."""
    from conformal import ACI

    aci = ACI(gamma=gamma)
    pending: list[tuple[str, float, float, float, float]] = []  # target date, raw lo, raw hi, outcome, scale
    loss = {q: 0.0 for q in QUANTILES}
    inside = n = 0
    for o in origins(all_series, step_days):
        for item in [p for p in pending if p[0] <= o]:
            aci.update(item[1], item[2], item[3], item[4])
        pending = [p for p in pending if p[0] > o]
        ctx = Context(all_series, o)
        for pid, s in all_series.items():
            hist = ctx.known_of(pid)
            if not hist or hist[0][0] > add_days(o, -MIN_HISTORY_DAYS) or hist[-1][0] < add_days(o, -7):
                continue
            target = add_days(o, horizon)
            outcome = outcome_at(ctx, pid, target)
            if not outcome:
                continue
            ctx.pid = pid
            pred = forecaster(hist, horizon, ctx)
            if pred is None:
                continue
            y, scale = outcome[0], hist[-1][1]
            lo, hi = aci.apply(pred[0.1], pred[0.9], scale)
            adj = {0.1: lo, 0.5: pred[0.5], 0.9: hi}
            for q in QUANTILES:
                loss[q] += pinball(q, y, adj[q]) / scale
            inside += lo <= y <= hi
            n += 1
            pending.append((target, pred[0.1], pred[0.9], y, scale))
    return {"n": n, "pinball": {q: (loss[q] / n if n else None) for q in QUANTILES}, "coverage_10_90": (inside / n if n else None), "final_alpha": aci.alpha}
