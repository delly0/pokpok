"""Boosted quantile trees with calibrated ranges. No linear models anywhere.

Price drivers act as conditions ("listing far below market AND thin trading"), so the model is a set of boosted trees,
one per quantile (10th, 50th, 90th). Three additions are tested one at a time against the plain trees:

  events    the release calendar, known in advance: days to the next set, sets coming in 60 days, how many newer sets
            have come out since this product's set. New sets pull attention and money away from older ones.
  direction constraints   the trees may not learn that a price far above its own history, or above the cheapest listing,
            predicts a bigger rise. That is cause and effect written in as a rule, and it cuts overfitting.
  group calibration   after fitting, the range is widened or narrowed using recent forecasts whose outcome is known,
            separately for premium sealed (boxes, ETBs, bundles) and everything else.
  bagging   three trees per quantile on different random feature subsets, averaged.

    python model/trees.py data/seed/sealed_prices.csv data/seed/fx.csv data/seed/products.csv --clean [--facts facts.csv]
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
EVENT_SIGNALS = ["newer_sets", "next_release_days", "releases_next_60"]
CARD_SIGNALS = ["cards_top10", "cards_top25", "cards_all", "cards_top3_share"]
SIBLING_SIGNALS = ["sib_mom30", "sib_mom90"]
CHASE_MOMENTUM = ["cards_top3_mom", "cards_top10_mom"]
FACT_SIGNALS = ["vs_rrp", "packs", "price_per_pack", "special_fact"]
CAL_ALPHA = 0.15  # aim wider than 80%: 0.2 covered only 76% of outcomes in the walk-forward test, 0.15 covered 80%
CAL_DAYS = 120  # the newest training rows are held out to calibrate the range
PREMIUM = {"Booster Box", "Elite Trainer Box", "Booster Bundle", "Ultra Premium Collection"}
# Which way a signal may push the forecast. +1: higher signal, higher future return. -1: higher signal, lower. 0: free.
DIRECTION = {"cards_top10": -1, "cards_top25": -1, "cards_all": -1, "low_gap": 1, "hist_med": -1, "vs_first": -1, "vs_rrp": -1}

# The tested combinations, in the order they are reported.
ARMS: dict[str, dict] = {
    "trees (plain)": {"events": False, "mono": False, "group": False, "bag": 1},
    "+ events": {"events": True, "mono": False, "group": False, "bag": 1},
    "+ direction constraints": {"events": False, "mono": True, "group": False, "bag": 1},
    "+ group calibration": {"events": False, "mono": False, "group": True, "bag": 1},
    "all four": {"events": True, "mono": True, "group": True, "bag": 3},
}


class Ensemble:
    def __init__(self, models: list):
        self.models = models

    def predict(self, X: np.ndarray) -> np.ndarray:
        return np.mean([m.predict(X) for m in self.models], axis=0)


def fit_trees(X: np.ndarray, y: np.ndarray, kind_col: int, min_leaf: int = 300, mono: list[int] | None = None, bag: int = 1) -> dict[float, Ensemble]:
    out = {}
    for tau in d.Q:
        ms = []
        for seed in range(bag):
            m = HistGradientBoostingRegressor(
                loss="quantile", quantile=tau, max_iter=80, learning_rate=0.05, max_depth=3, min_samples_leaf=min_leaf,
                l2_regularization=10.0, categorical_features=[kind_col], monotonic_cst=mono, random_state=seed,
                max_features=1.0 if bag == 1 else 0.7,
            )
            ms.append(m.fit(X, y))
        out[tau] = Ensemble(ms)
    return out


def signal_list(events: bool, facts: bool = False, cards: bool = False, extra: list[str] | None = None) -> list[str]:
    return SIGNALS + (EVENT_SIGNALS if events else []) + (FACT_SIGNALS if facts else []) + (CARD_SIGNALS if cards else []) + (extra or [])


def matrix(rows: list[dict], kinds: list[str], signals: list[str] | None = None) -> np.ndarray:
    idx = {k: i for i, k in enumerate(kinds)}
    cols = SIGNALS if signals is None else signals
    return np.array([[r.get(c, float("nan")) for c in cols] + [idx.get(r["kind"], 0)] for r in rows], dtype=float)


def constraints(signals: list[str]) -> list[int]:
    return [DIRECTION.get(c, 0) for c in signals] + [0]  # the kind column is free


def cqr_shift(y: np.ndarray, lo: np.ndarray, hi: np.ndarray, alpha: float = CAL_ALPHA) -> float:
    """How far to widen (or narrow, if negative) the range so about 80% of known outcomes fall inside."""
    scores = np.maximum(lo - y, y - hi)
    k = min(len(scores) - 1, math.ceil((len(scores) + 1) * (1 - alpha)) - 1)
    return float(np.sort(scores)[max(k, 0)])


def group_of(kind: str) -> str:
    return "premium" if kind in PREMIUM else "other"


def fit_state(rows: list[dict], kinds: list[str], key: str, hd: int, o: str, signals: list[str], opts: dict, min_leaf: int = 300):
    """Models and calibration shifts using only rows whose outcome had already happened by date `o`."""
    cutoff = h.add_days(o, -hd)
    known = [r for r in rows if r["origin"] <= cutoff and not math.isnan(r[key])]
    cal_from = h.add_days(cutoff, -CAL_DAYS)
    fit = [r for r in known if r["origin"] <= cal_from]
    cal = [r for r in known if r["origin"] > cal_from]
    if len(fit) < 500:  # too little history to also hold some back: fit on everything, leave the range uncalibrated
        fit, cal = known, []
    if len(fit) < 500:
        return None
    yf = np.array([r[key] for r in fit])
    lo_c, hi_c = np.percentile(yf, [1, 99])
    models = fit_trees(matrix(fit, kinds, signals), np.clip(yf, lo_c, hi_c), len(signals), min_leaf, constraints(signals) if opts["mono"] else None, opts["bag"])
    shifts: dict[str, float] = {}
    if len(cal) >= 300:
        P = np.sort(np.stack([models[t].predict(matrix(cal, kinds, signals)) for t in d.Q], axis=1), axis=1)
        yc = np.array([r[key] for r in cal])
        shifts["all"] = cqr_shift(yc, P[:, 0], P[:, 2])
        if opts["group"]:
            g = np.array([group_of(r["kind"]) for r in cal])
            for name in ("premium", "other"):
                if (g == name).sum() >= 100:
                    shifts[name] = cqr_shift(yc[g == name], P[g == name, 0], P[g == name, 2])
    resid = yc - P[:, 1] if len(cal) >= 300 else yf - models[0.5].predict(matrix(fit, kinds, signals))  # misses of the middle, for probabilities
    tr = float(np.mean(d.pin(0.5, np.clip(yf, lo_c, hi_c), models[0.5].predict(matrix(fit, kinds, signals)))))
    return models, shifts, tr, resid


def predict_ranges(state, rows: list[dict], kinds: list[str], signals: list[str], opts: dict) -> np.ndarray:
    models, shifts = state[0], state[1]
    P = np.sort(np.stack([models[t].predict(matrix(rows, kinds, signals)) for t in d.Q], axis=1), axis=1)
    sh = np.array([shifts.get(group_of(r["kind"]), shifts.get("all", 0.0)) if opts["group"] else shifts.get("all", 0.0) for r in rows])
    P[:, 0] -= sh
    P[:, 2] += sh
    return P


def walk_forward(table: dict, horizon_name: str, hd: int, opts: dict, signals: list[str], refit_every: int = 3) -> list[dict]:
    rows, kinds = table["rows"], table["kinds"]
    key = "y_" + horizon_name
    out: list[dict] = []
    state = None
    for i, o in enumerate(sorted({r["origin"] for r in rows})):
        test = [r for r in rows if r["origin"] == o and not math.isnan(r[key])]
        if not test:
            continue
        if state is None or i % refit_every == 0:
            state = fit_state(rows, kinds, key, hd, o, signals, opts) or state
            if state is None:
                continue
        P = predict_ranges(state, test, kinds, signals, opts)
        for r, p in zip(test, P):
            out.append({"origin": o, "pid": r["pid"], "kind": r["kind"], "last": r["last"], "age_band": r["age_band"], "y": r[key], "p": p, "train": state[2]})
    return out


def pooled_walk_forward(table: dict, horizon_name: str, hd: int) -> list[dict]:
    """The plain baseline: the same kind's past outcomes, as percentiles. No model."""
    rows, key = table["rows"], "y_" + horizon_name
    out = []
    for o in sorted({r["origin"] for r in rows}):
        test = [r for r in rows if r["origin"] == o and not math.isnan(r[key])]
        known = [r for r in rows if r["origin"] <= h.add_days(o, -hd) and not math.isnan(r[key])]
        if not test or len(known) < 500:
            continue
        by_kind: dict[str, list[float]] = {}
        for r in known:
            by_kind.setdefault(r["kind"], []).append(r[key])
        allq = np.percentile([r[key] for r in known], [10, 50, 90])
        qs = {k: np.percentile(v, [10, 50, 90]) if len(v) >= 200 else allq for k, v in by_kind.items()}
        fee = -math.log(1 - 0.13)
        odds = {k: (float(np.mean(np.array(v) > 0)), float(np.mean(np.array(v) > fee))) for k, v in by_kind.items() if len(v) >= 200}
        allv = np.array([r[key] for r in known])
        odds_all = (float(np.mean(allv > 0)), float(np.mean(allv > fee)))
        for r in test:
            u, f = odds.get(r["kind"], odds_all)
            out.append({"origin": o, "pid": r["pid"], "kind": r["kind"], "last": r["last"], "age_band": r["age_band"], "y": r[key], "p": qs.get(r["kind"], allq), "pup": u, "pfee": f, "pup_c": u, "pfee_c": f, "train": 0.0})
    return out


def label_report(preds: list[dict]) -> list[str]:
    """Does the buy / wait label work? Apply the live advice rule to every past forecast and look at what happened next."""
    import forecast

    by_group: dict[tuple, list[dict]] = {}
    for r in preds:
        by_group.setdefault((r["origin"], r["kind"]), []).append(r)
    typical = {k: float(np.median([x["p"][1] for x in v])) for k, v in by_group.items() if len(v) >= 5}
    realised_med = {k: float(np.median([x["y"] for x in v])) for k, v in by_group.items() if len(v) >= 5}
    buckets: dict[str, list[tuple[float, float]]] = {}
    for r in preds:
        k = (r["origin"], r["kind"])
        if k not in typical:
            continue
        lab = forecast.advice({3: {"lo": float(r["p"][0]), "mid": float(r["p"][1]), "hi": float(r["p"][2])}}, typical[k])["label"]
        buckets.setdefault(lab, []).append((r["y"], r["y"] - realised_med[k]))
    lines = []
    for lab, v in sorted(buckets.items(), key=lambda kv: -len(kv[1])):
        y = np.array([a for a, _ in v])
        rel = np.array([b for _, b in v])
        lines.append(f"    {lab:48s} n={len(v):6d}  avg move {np.expm1(np.mean(y)) * 100:+5.1f}%  beat similar products {np.mean(rel > 0):.0%}  rose >=5% {np.mean(np.expm1(y) >= 0.05):.0%}  fell >=5% {np.mean(np.expm1(y) <= -0.05):.0%}")
    return lines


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
    d.GROUPS["kind"] = []
    print(f"{len(series)} products, {len(table['rows'])} forecast rows ({'cleaned' if use_clean else 'raw'})")
    for hname, hd in d.HORIZONS.items():
        print(f"\n=== {hname}  (median pinball as share of price, 10-90 coverage, rows)")
        runs = {"pooled quantiles (no model)": pooled_walk_forward(table, hname, hd)}
        for name, opts in ARMS.items():
            runs[name] = walk_forward(table, hname, hd, opts, signal_list(opts["events"], facts is not None))
        for name, preds in runs.items():
            s, k = d.score(preds), d.score(preds, lambda r: r["kind"] in PREMIUM)
            if s:
                print(f"  {name:28s} all {s[0]:.3f} cover {s[1]:.0%} n={s[2]:6d} | boxes/ETBs/bundles " + (f"{k[0]:.3f} cover {k[1]:.0%}" if k else "n/a") + f" | train {s[3]:.3f}")
        import forecast

        final = runs[forecast.LIVE_ARM]
        base = runs["pooled quantiles (no model)"]
        if final:
            print("  by kind (pooled -> live): pinball, coverage")
            for kind in sorted({r["kind"] for r in final}):
                a, b = d.score(base, lambda r: r["kind"] == kind), d.score(final, lambda r: r["kind"] == kind)
                if a and b and a[2] > 200:
                    print(f"    {kind:22s} {a[0]:.3f} -> {b[0]:.3f}   cover {a[1]:.0%} -> {b[1]:.0%}   n={b[2]}")
            print("  stability by year of forecast date (pooled -> live):")
            for yr in sorted({r["origin"][:4] for r in final}):
                a, b = d.score(base, lambda r: r["origin"][:4] == yr), d.score(final, lambda r: r["origin"][:4] == yr)
                if a and b and a[2] > 200:
                    print(f"    {yr}  {a[0]:.3f} -> {b[0]:.3f}   cover {a[1]:.0%} -> {b[1]:.0%}   n={b[2]}")
            if hname == "3 months":
                print("  does the buy / wait label work? (live rule applied to every past 3-month forecast)")
                for line in label_report(final):
                    print(line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
