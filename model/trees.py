"""Phase 3, boosted quantile trees plus conformal calibration.

The linear driver model could not use the signals well, because price drivers act as conditions ("listing far below market
AND thin trading") and not as straight lines. Boosted trees learn those conditions. Each forecast date gets a 10th, 50th and
90th percentile. A calibration step (conformalised quantile regression) then widens or narrows the range using recent forecasts
whose outcome is already known, so the 10-90 range lands near 80% coverage.

    python model/trees.py data/seed/sealed_prices.csv data/seed/fx.csv data/seed/products.csv --clean
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

import drivers as d
import harness as h
from meta import load_meta

SIGNALS = [c for cs in d.GROUPS.values() for c in cs]
FACT_SIGNALS = ["vs_rrp", "packs", "price_per_pack", "special_fact"]
CAL_DAYS = 120  # the newest training rows are held out to calibrate the range


def fit_trees(X: np.ndarray, y: np.ndarray, kind_col: int, min_leaf: int = 300) -> dict[float, HistGradientBoostingRegressor]:
    models = {}
    for tau in d.Q:
        m = HistGradientBoostingRegressor(
            loss="quantile", quantile=tau, max_iter=80, learning_rate=0.05, max_depth=3, min_samples_leaf=min_leaf,
            l2_regularization=10.0, categorical_features=[kind_col], random_state=0,
        )
        models[tau] = m.fit(X, y)
    return models


def matrix(rows: list[dict], kinds: list[str], signals: list[str] | None = None) -> np.ndarray:
    idx = {k: i for i, k in enumerate(kinds)}
    cols = SIGNALS if signals is None else signals
    return np.array([[r.get(c, float("nan")) for c in cols] + [idx.get(r["kind"], 0)] for r in rows], dtype=float)


def cqr_shift(y: np.ndarray, lo: np.ndarray, hi: np.ndarray, alpha: float = 0.2) -> float:
    """How far to widen (or narrow, if negative) the range so about 80% of known outcomes fall inside."""
    scores = np.maximum(lo - y, y - hi)
    k = min(len(scores) - 1, math.ceil((len(scores) + 1) * (1 - alpha)) - 1)
    return float(np.sort(scores)[max(k, 0)])


def walk_forward(table: dict, horizon_name: str, hd: int, calibrate: bool, refit_every: int = 3, signals: list[str] | None = None, only=None, min_leaf: int = 300) -> list[dict]:
    rows, kinds = table["rows"], table["kinds"]
    if only is not None:
        rows = [r for r in rows if only(r)]
    key = "y_" + horizon_name
    out: list[dict] = []
    state = None
    origins_ = sorted({r["origin"] for r in rows})
    for i, o in enumerate(origins_):
        test = [r for r in rows if r["origin"] == o and not math.isnan(r[key])]
        if not test:
            continue
        if state is None or i % refit_every == 0:
            cutoff = h.add_days(o, -hd)
            known = [r for r in rows if r["origin"] <= cutoff and not math.isnan(r[key])]
            cal_from = h.add_days(cutoff, -CAL_DAYS)
            fit = [r for r in known if r["origin"] <= cal_from] if calibrate else known
            cal = [r for r in known if r["origin"] > cal_from] if calibrate else []
            if len(fit) < (500 if only is None else 150):
                continue
            yf = np.array([r[key] for r in fit])
            lo_c, hi_c = np.percentile(yf, [1, 99])
            kc = len(SIGNALS if signals is None else signals)
            models = fit_trees(matrix(fit, kinds, signals), np.clip(yf, lo_c, hi_c), kc, min_leaf)
            shift = 0.0
            if len(cal) >= (300 if only is None else 100):
                P = np.sort(np.stack([models[t].predict(matrix(cal, kinds, signals)) for t in d.Q], axis=1), axis=1)
                shift = cqr_shift(np.array([r[key] for r in cal]), P[:, 0], P[:, 2])
            tr = float(np.mean(d.pin(0.5, np.clip(yf, lo_c, hi_c), models[0.5].predict(matrix(fit, kinds, signals)))))
            state = (models, shift, tr)
        models, shift, tr = state
        P = np.sort(np.stack([models[t].predict(matrix(test, kinds, signals)) for t in d.Q], axis=1), axis=1)
        P[:, 0] -= shift
        P[:, 2] += shift
        for r, p in zip(test, P):
            out.append({"origin": o, "kind": r["kind"], "last": r["last"], "age_band": r["age_band"], "y": r[key], "p": p, "train": tr})
    return out


def main(argv: list[str]) -> int:
    use_clean = "--clean" in argv
    facts = None
    if "--facts" in argv:
        import facts as fmod

        i = argv.index("--facts")
        facts = fmod.load(Path(argv[i + 1]))
        argv = argv[:i] + argv[i + 2 :]
    argv = [a for a in argv if a != "--clean"]
    meta = load_meta(Path(argv[3]))
    series = h.only_sealed(h.load_series(Path(argv[1]), Path(argv[2]), clean=use_clean), meta)
    table = d.build_table(series, meta, facts=facts)
    if facts is not None:
        have = sum(1 for r in table["rows"] if r.get("vs_rrp") == r.get("vs_rrp"))
        print(f"item facts: {len(facts)} items; {have} of {len(table['rows'])} forecast rows have a recommended price")
    d.GROUPS["kind"] = []
    print(f"{len(series)} products, {len(table['rows'])} forecast rows ({'cleaned' if use_clean else 'raw'})")
    best = d.GROUPS["listings"] + d.GROUPS["own level"] + ["mom30", "mom90", "noise", "age"]
    for hname, hd in d.HORIZONS.items():
        print(f"\n=== {hname}  (median pinball as share of price, 10-90 coverage, rows)")
        runs = {
            "pooled average (no signals)": d.walk_forward(table, hname, hd, [], False),
            "linear, best signals": d.walk_forward(table, hname, hd, best, False),
            "trees": walk_forward(table, hname, hd, False),
            "trees + calibrated range": walk_forward(table, hname, hd, True),
        }
        if facts is not None:
            runs["trees + facts + calibrated"] = walk_forward(table, hname, hd, True, signals=SIGNALS + FACT_SIGNALS)
            has = lambda r: r.get("vs_rrp") == r.get("vs_rrp")  # noqa: E731 - rows whose product has a known recommended price
            runs["facts rows: pooled"] = d.walk_forward({**table, "rows": [r for r in table["rows"] if has(r)]}, hname, hd, [], False)
            runs["facts rows: trees no facts"] = walk_forward(table, hname, hd, True, signals=SIGNALS, only=has, min_leaf=60)
            runs["facts rows: trees + facts"] = walk_forward(table, hname, hd, True, signals=SIGNALS + FACT_SIGNALS, only=has, min_leaf=60)
        for name, preds in runs.items():
            s, k = d.score(preds), d.score(preds, lambda r: r["kind"] in d.KEY_KINDS)
            if s:
                print(f"  {name:28s} all {s[0]:.3f} cover {s[1]:.0%} n={s[2]:6d} | boxes+ETBs " + (f"{k[0]:.3f} cover {k[1]:.0%}" if k else "n/a") + f" | train {s[3]:.3f}")
        final = runs.get("trees + facts + calibrated") or runs["trees + calibrated range"]
        final = runs["trees + calibrated range"]
        base = runs["pooled average (no signals)"]
        if final:
            print("  by kind (pooled -> trees+calibrated): pinball, coverage")
            for kind in sorted({r["kind"] for r in final}):
                a, b = d.score(base, lambda r: r["kind"] == kind), d.score(final, lambda r: r["kind"] == kind)
                if a and b and a[2] > 200:
                    print(f"    {kind:22s} {a[0]:.3f} -> {b[0]:.3f}   cover {a[1]:.0%} -> {b[1]:.0%}   n={b[2]}")
            print("  by price band:")
            for band in ["under A$20", "A$20-60", "A$60-150", "over A$150"]:
                a, b = d.score(base, lambda r: d.BAND(r) == band), d.score(final, lambda r: d.BAND(r) == band)
                if a and b and a[2] > 200:
                    print(f"    {band:14s} {a[0]:.3f} -> {b[0]:.3f}   cover {a[1]:.0%} -> {b[1]:.0%}   n={b[2]}")
            print("  stability by year of forecast date:")
            for yr in sorted({r["origin"][:4] for r in final}):
                a, b = d.score(base, lambda r: r["origin"][:4] == yr), d.score(final, lambda r: r["origin"][:4] == yr)
                if a and b and a[2] > 200:
                    print(f"    {yr}  {a[0]:.3f} -> {b[0]:.3f}   cover {a[1]:.0%} -> {b[1]:.0%}   n={b[2]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
