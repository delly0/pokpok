"""The signal table: one row per (forecast date, product) with everything known at that date and what the price did next.

Each driver from the research becomes a signal worked out from data known at the forecast date (age, momentum,
market-wide movement, price against comparable products, cheapest listing against market price, trading noise, the
release calendar). model/trees.py learns from this table; nothing here fits a model. Also holds the scoring helpers.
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


def build_table(series: dict[int, h.Series], meta: dict[int, dict], step: int = 30, facts: dict | None = None, extra_origins: list[str] | None = None, cards: dict | None = None, rates: dict | None = None) -> dict:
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
            rel_p = m["release_date"]
            newer = sum(1 for dd in release_dates if rel_p < dd <= o) if rel_p else 0
            upcoming = [dd for dd in release_dates if dd > o]
            nxt = min(h.days_between(dd, o) for dd in upcoming[:1]) if upcoming else 60
            fx.update({"newer_sets": float(newer), "next_release_days": float(min(nxt, 60)), "releases_next_60": float(sum(1 for dd in upcoming if h.days_between(dd, o) <= 60))})
            if facts is not None:
                import facts as fmod

                fx.update(fmod.signals_for(facts, m.get("category"), m.get("group_id"), m["kind"], last))
            if cards is not None:
                import cards as cmod

                fx.update(cmod.signals_for(cards, rates or {}, m.get("group_id"), last, o))
            cur.append(
                {
                    **fx,
                    "origin": o, "pid": pid, "gid": str(m.get("group_id")), "kind": m["kind"], "last": last, "age_band": bucket(a),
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
        # Sibling momentum: what the set's other products (box, ETB, bundle...) did over the last 30 and 90 days. Community lore
        # says chase-card and box demand move together, and the siblings share a set, a print run and a release date.
        sibs = defaultdict(list)
        for r in cur:
            sibs[r["gid"]].append(r)
        for r in cur:
            others = [x for x in sibs[r["gid"]] if x is not r and x["kind"] != r["kind"]]
            r["sib_mom30"] = statistics.median(x["mom30"] for x in others) if others else float("nan")
            r["sib_mom90"] = statistics.median(x["mom90"] for x in others) if others else float("nan")
        for r in cur:
            r["idx30"], r["idx90"] = idx30[r["kind"]], idx90[r["kind"]]
            r["rel_peers"] = math.log(r["last"]) - peer_med[(r["kind"], r["age_band"])] if (r["kind"], r["age_band"]) in peer_med else 0.0
            r["since_release"] = min(since, 365) / 100
            r["recent_sets"] = recent_sets / 10
            rows.append(r)
    return {"rows": rows, "kinds": kinds}


def pin(tau: float, y: np.ndarray, p: np.ndarray) -> np.ndarray:
    d = y - p
    return np.where(d >= 0, tau * d, (tau - 1) * d)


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
