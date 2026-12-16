"""Phase 3, state regression: put the price drivers into the model and test which ones earn their place.

Each driver from the research becomes a signal worked out from data known at the forecast date (age, momentum,
market-wide movement, price against comparable products, cheapest listing against market price, trading noise, how
recently new sets came out). A quantile regression learns how each signal shifts the 10th, 50th and 90th percentile of
the future price. Signals are added in groups and kept only if the score improves on data the model has not seen.

    python model/drivers.py data/seed/sealed_prices.csv data/seed/fx.csv data/seed/products.csv --clean
"""
from __future__ import annotations

import math
import statistics
import sys
from bisect import bisect_right
from collections import defaultdict
from pathlib import Path

import numpy as np

import harness as h
from lifecycle import age_days, bucket
from meta import load_meta

Q = (0.1, 0.5, 0.9)
HORIZONS = {"3 months": 91, "6 months": 182, "1 year": 365}

GROUPS: dict[str, list[str]] = {
    "age": ["age"],
    "momentum": ["mom30", "mom90", "off_high", "off_low"],
    "noise": ["noise"],
    "market": ["idx30", "idx90"],
    "vs peers": ["rel_peers"],
    "listings": ["low_gap"],
    "own level": ["hist_med", "vs_first"],
    "new releases": ["since_release", "recent_sets"],
    "kind": [],  # filled in from the data
}


def log_ratio(a: float, b: float) -> float:
    return math.log(a / b) if a > 0 and b > 0 else 0.0


def at_or_before(dates: list[str], s: h.Series, n: int, iso: str) -> float | None:
    i = bisect_right(dates, iso, 0, n) - 1
    return s[i][1] if i >= 0 else None


def build_table(series: dict[int, h.Series], meta: dict[int, dict], step: int = 30, facts: dict | None = None, extra_origins: list[str] | None = None) -> dict:
    """One row per (forecast date, product): signals known at that date, and what the price did next over each horizon."""
    release_dates = sorted({m["release_date"] for m in meta.values() if m.get("release_date")})
    kinds = sorted({meta[p]["kind"] for p in series if p in meta})
    rows = []
    for o in [*h.origins(series, step), *(extra_origins or [])]:
        ctx = h.Context(series, o)
        cur = []
        for pid, s in series.items():
            n = ctx.end[pid]
            m = meta.get(pid)
            if n < 20 or not m or s[n - 1][0] < h.add_days(o, -7) or s[0][0] > h.add_days(o, -h.MIN_HISTORY_DAYS):
                continue
            dates = ctx._dates[pid]
            last = s[n - 1][1]
            a = age_days(m["release_date"], o)
            if a is None:
                continue
            a = max(a, 0)  # prices listed before the release date count as age 0
            p30 = at_or_before(dates, s, n, h.add_days(o, -30))
            p90 = at_or_before(dates, s, n, h.add_days(o, -90))
            w180 = [p for d, p in s[:n] if d >= h.add_days(o, -180)]
            recent = [log_ratio(s[i][1], s[i - 1][1]) for i in range(max(1, n - 30), n)]
            lows = (h.LOWS.get(pid) or [])[max(0, n - 7) : n]
            lows = [x for x in lows if x]
            gap = log_ratio(statistics.median(lows), last) if lows else 0.0
            hist = [p for _, p in s[:n]]
            hist_med = log_ratio(last, statistics.median(hist))
            vs_first = log_ratio(last, hist[0])
            ys = {}
            for name, hd in HORIZONS.items():
                tgt = h.add_days(o, hd)
                out = h.outcome_at(ctx, pid, tgt)
                ys[name] = math.log(out[0] / last) if out and last > 0 else float("nan")
            fx = {}
            if facts is not None:
                import facts as fmod

                fx = fmod.signals_for(facts, m.get("category"), m.get("group_id"), m["kind"], last)
            cur.append(
                {
                    **fx,
                    "origin": o, "pid": pid, "kind": m["kind"], "last": last, "age_band": bucket(a),
                    "age": math.log1p(a / 30), "mom30": log_ratio(last, p30) if p30 else 0.0, "mom90": log_ratio(last, p90) if p90 else 0.0,
                    "off_high": log_ratio(last, max(w180)), "off_low": log_ratio(last, min(w180)),
                    "noise": statistics.pstdev(recent) if len(recent) > 2 else 0.0, "low_gap": gap, "hist_med": hist_med, "vs_first": vs_first, **{"y_" + k: v for k, v in ys.items()},
                }
            )
        if not cur:
            continue
        # Market-wide movement and price against comparable products, from this date's cross-section.
        by_kind = defaultdict(list)
        peers = defaultdict(list)
        for r in cur:
            by_kind[r["kind"]].append(r)
            peers[(r["kind"], r["age_band"])].append(math.log(r["last"]))
        idx30 = {k: statistics.median(x["mom30"] for x in v) for k, v in by_kind.items()}
        idx90 = {k: statistics.median(x["mom90"] for x in v) for k, v in by_kind.items()}
        peer_med = {k: statistics.median(v) for k, v in peers.items() if len(v) >= 5}
        released = [d for d in release_dates if d <= o]
        since = h.days_between(o, released[-1]) if released else 365
        recent_sets = sum(1 for d in released if h.days_between(o, d) <= 180)
        for r in cur:
            r["idx30"], r["idx90"] = idx30[r["kind"]], idx90[r["kind"]]
            r["rel_peers"] = math.log(r["last"]) - peer_med[(r["kind"], r["age_band"])] if (r["kind"], r["age_band"]) in peer_med else 0.0
            r["since_release"] = min(since, 365) / 100
            r["recent_sets"] = recent_sets / 10
            rows.append(r)
    return {"rows": rows, "kinds": kinds}


def design(rows: list[dict], cols: list[str], kinds: list[str], with_kind: bool) -> np.ndarray:
    X = [[1.0] + [r[c] for c in cols] + ([1.0 if r["kind"] == k else 0.0 for k in kinds[1:]] if with_kind else []) for r in rows]
    return np.array(X, dtype=float)


def fit_quantile(X: np.ndarray, y: np.ndarray, tau: float, lam: float = 300.0, iters: int = 40) -> np.ndarray:
    """Ridge-penalised linear quantile regression by iteratively reweighted least squares. The intercept is not penalised."""
    pen = np.eye(X.shape[1]) * lam
    pen[0, 0] = 0.0
    beta = np.linalg.solve(X.T @ X + pen, X.T @ y)
    for _ in range(iters):
        r = y - X @ beta
        w = np.where(r >= 0, tau, 1 - tau) / np.maximum(np.abs(r), 1e-3)
        Xw = X * w[:, None]
        beta = np.linalg.solve(Xw.T @ X + pen, Xw.T @ y)
    return beta


def scale_cols(train: np.ndarray, test: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    mu, sd = train[:, 1:].mean(0), train[:, 1:].std(0) + 1e-9
    a, b = train.copy(), test.copy()
    a[:, 1:], b[:, 1:] = (train[:, 1:] - mu) / sd, (test[:, 1:] - mu) / sd
    return a, b


def pin(tau: float, y: np.ndarray, p: np.ndarray) -> np.ndarray:
    d = y - p
    return np.where(d >= 0, tau * d, (tau - 1) * d)


def walk_forward(table: dict, horizon_name: str, hd: int, cols: list[str], with_kind: bool, refit_every: int = 3) -> list[dict]:
    """Predictions for every test row. Each fit uses only rows whose outcome had already happened at the fit date."""
    rows, kinds = table["rows"], table["kinds"]
    key = "y_" + horizon_name
    origins_ = sorted({r["origin"] for r in rows})
    out: list[dict] = []
    betas = None
    for i, o in enumerate(origins_):
        test = [r for r in rows if r["origin"] == o and not math.isnan(r[key])]
        if not test:
            continue
        if betas is None or i % refit_every == 0:
            cutoff = h.add_days(o, -hd)
            train = [r for r in rows if r["origin"] <= cutoff and not math.isnan(r[key])]
            if len(train) < 500:
                continue
            Xtr, ytr = design(train, cols, kinds, with_kind), np.array([r[key] for r in train])
            nc = len(cols)
            # Winsorise: extreme signals and outcomes are clipped to the 1st-99th percentile of the training data.
            lo, hi = np.percentile(Xtr[:, 1 : 1 + nc], 1, axis=0), np.percentile(Xtr[:, 1 : 1 + nc], 99, axis=0)
            Xtr[:, 1 : 1 + nc] = np.clip(Xtr[:, 1 : 1 + nc], lo, hi)
            ylo, yhi = np.percentile(ytr, [1, 99])
            ytr = np.clip(ytr, ylo, yhi)
            mu, sd = Xtr[:, 1:].mean(0), Xtr[:, 1:].std(0) + 1e-9
            Xs = Xtr.copy()
            Xs[:, 1:] = (Xtr[:, 1:] - mu) / sd
            bs = {tau: fit_quantile(Xs, ytr, tau) for tau in Q}
            tr_loss = float(np.mean(pin(0.5, ytr, Xs @ bs[0.5])))
            betas = (bs, mu, sd, lo, hi, nc, tr_loss)
        b, mu, sd, lo, hi, nc, tr_loss = betas
        X = design(test, cols, kinds, with_kind)
        X[:, 1 : 1 + nc] = np.clip(X[:, 1 : 1 + nc], lo, hi)
        X[:, 1:] = (X[:, 1:] - mu) / sd
        preds = np.sort(np.stack([X @ b[tau] for tau in Q], axis=1), axis=1)
        for r, p in zip(test, preds):
            out.append({"origin": o, "kind": r["kind"], "last": r["last"], "age_band": r["age_band"], "y": r[key], "p": p, "train": tr_loss})
    return out


def score(preds: list[dict], subset=lambda r: True) -> tuple[float, float, int] | None:
    rs = [r for r in preds if subset(r)]
    if not rs:
        return None
    y = np.array([r["y"] for r in rs])
    P = np.stack([r["p"] for r in rs])
    # median pinball as a share of the current price (same measure as the earlier runs)
    loss = float(np.mean([pin(0.5, y, P[:, 1]) * 1.0]))
    cover = float(np.mean((y >= P[:, 0]) & (y <= P[:, 2])))
    return loss, cover, len(rs), float(np.mean([r["train"] for r in rs]))


BAND = lambda r: "under A$20" if r["last"] < 20 else "A$20-60" if r["last"] < 60 else "A$60-150" if r["last"] < 150 else "over A$150"
KEY_KINDS = {"Booster Box", "Elite Trainer Box"}


def main(argv: list[str]) -> int:
    use_clean = "--clean" in argv
    argv = [a for a in argv if a != "--clean"]
    meta = load_meta(Path(argv[3]))
    series = h.only_sealed(h.load_series(Path(argv[1]), Path(argv[2]), clean=use_clean), meta)
    table = build_table(series, meta)
    GROUPS["kind"] = []
    print(f"{len(series)} products, {len(table['rows'])} forecast rows ({'cleaned' if use_clean else 'raw'})")
    for hname, hd in HORIZONS.items():
        print(f"\n=== {hname}  (median pinball as share of price, 10-90 coverage, rows)")
        configs = {"nothing (pooled average)": ([], False)}
        for g, cols in GROUPS.items():
            configs[f"+ {g}"] = (cols, g == "kind")
        allcols = [c for g, cs in GROUPS.items() for c in cs]
        configs["all drivers"] = (allcols, True)
        configs["best: listings+momentum+own level"] = (GROUPS["listings"] + GROUPS["own level"] + ["mom30", "mom90"], False)
        configs["best + noise + age"] = (GROUPS["listings"] + GROUPS["own level"] + ["mom30", "mom90", "noise", "age"], False)
        results = {}
        for name, (cols, wk) in configs.items():
            preds = walk_forward(table, hname, hd, cols, wk)
            results[name] = preds
            s = score(preds)
            k = score(preds, lambda r: r["kind"] in KEY_KINDS)
            if s:
                print(f"  {name:26s} all {s[0]:.3f} cover {s[1]:.0%} n={s[2]:6d} | boxes+ETBs " + (f"{k[0]:.3f} cover {k[1]:.0%} n={k[2]}" if k else "n/a") + f" | train {s[3]:.3f}")
        base, full = results["nothing (pooled average)"], results["all drivers"]
        if full:
            print("  by kind (all drivers vs nothing): pinball, coverage")
            for kind in sorted({r["kind"] for r in full}):
                a, b = score(base, lambda r: r["kind"] == kind), score(full, lambda r: r["kind"] == kind)
                if a and b and a[2] > 200:
                    print(f"    {kind:26s} {a[0]:.3f} -> {b[0]:.3f}   cover {a[1]:.0%} -> {b[1]:.0%}   n={b[2]}")
            print("  by price band:")
            for band in ["under A$20", "A$20-60", "A$60-150", "over A$150"]:
                a, b = score(base, lambda r: BAND(r) == band), score(full, lambda r: BAND(r) == band)
                if a and b and a[2] > 200:
                    print(f"    {band:14s} {a[0]:.3f} -> {b[0]:.3f}   cover {a[1]:.0%} -> {b[1]:.0%}   n={b[2]}")
            print("  stability by year of forecast date (all drivers vs nothing):")
            for yr in sorted({r["origin"][:4] for r in full}):
                a, b = score(base, lambda r: r["origin"][:4] == yr), score(full, lambda r: r["origin"][:4] == yr)
                if a and b and a[2] > 200:
                    print(f"    {yr}  {a[0]:.3f} -> {b[0]:.3f}   n={b[2]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
