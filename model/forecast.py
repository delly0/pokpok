"""The daily forecast: train on everything resolved so far, forecast every current product, write the outlook to Convex.

Plain code, no AI at run time. Which method gives each range, and why (from the walk-forward tests):
  3 months   boosted quantile trees + conformal calibration (a few percent lower error than the pooled average)
  6 months   pooled range (trees only helped kinds the app cannot show)
  1 year     pooled range for the product's kind (the trees overfit at this length)
Longer holds are not forecast: with under three years of history they cannot be tested.

    python model/forecast.py data/seed [--dry-run]     (needs CONVEX_URL and INGEST_SECRET unless --dry-run)
"""
from __future__ import annotations

import json
import math
import os
import sys
import urllib.request
from datetime import date
from pathlib import Path

import numpy as np

import drivers as d
import facts as fmod
import harness as h
import newrelease as nr
import trees
from meta import load_meta

LIVE = {3: ("3 months", 91), 6: ("6 months", 182), 12: ("1 year", 365)}
SELL_FEE = 0.13  # assumed cost of selling, as a share of the sale price
STEP = 7  # days between forecast dates in the training table. Weekly, not monthly: with monthly dates the self-correction rested on about 4 dates and the typical forecast jumped 5 points when one entered (tested in validation, Dec 2026)
LIVE_ARM = "+ group calibration"  # set from the walk-forward tests (see model/README.md)
HURDLE_PER_YEAR = 0.045  # what the money would earn in savings; a hold has to beat it


def chances(moves) -> dict[str, float]:
    """Share of past-style outcomes that rose at all, and that rose enough to cover the selling fee."""
    m = np.asarray(moves)
    return {"pUp": round(float(np.mean(m > 0)), 2), "pFees": round(float(np.mean(m > -math.log(1 - SELL_FEE))), 2)}


def pooled_range(rows: list[dict], key: str, kind: str, cutoff: str) -> tuple[float, float, float] | None:
    ys = [r[key] for r in rows if r["origin"] <= cutoff and not math.isnan(r[key]) and r["kind"] == kind]
    if len(ys) < 200:
        ys = [r[key] for r in rows if r["origin"] <= cutoff and not math.isnan(r[key])]
    if len(ys) < 200:
        return None
    lo, mid, hi = np.percentile(ys, [10, 50, 90])
    return float(lo), float(mid), float(hi)


def live_ranges(table: dict, name: str, hd: int, now_rows: list[dict], latest: str, signals: list[str], trees_on: bool) -> dict[int, tuple[float, float, float]]:
    """Today's ranges from the self-adjusting runner that model/validate.py tested: it learns from every resolved forecast
    how often the range missed and widens or narrows itself, and (for trees) re-centres the middle on recent misses.
    Empty when there is too little resolved history, and the caller falls back to plain percentiles."""
    import validate as v

    if not now_rows:
        return {}
    if trees_on:
        run = v.Calibrated(table, name, hd, v.TreeBase(signals, trees.ARMS[LIVE_ARM]), recenter=False)
    else:
        run = v.Calibrated(table, name, hd, v.PooledBase(), refit_on_all=True)
    got = run.forecast_now(now_rows, latest)
    if got is None:
        return {}
    P = got[0]
    return {r["pid"]: (float(p[0]), float(p[1]), float(p[2])) for r, p in zip(now_rows, P)}


def advice(hz: dict[int, dict], typical: float | None = None) -> dict:
    """Plain rules on the 3 and 12 month ranges. Sealed product has mostly risen over the years the data covers, so a
    rise alone says little: the label compares the item with similar products today (`typical`, the middle expected
    3 month move of the same kind) and says so."""
    a = hz.get(3)
    if not a:
        return {"label": "Not enough history", "tone": "none", "reason": "This product has too little price history to forecast."}
    lo, mid, hi = (math.exp(a[k]) - 1 for k in ("lo", "mid", "hi"))
    hurdle3 = HURDLE_PER_YEAR / 4
    pr = lambda x: f"{x * 100:+.0f}%"  # noqa: E731
    span = f"Most likely {pr(mid)} over 3 months (range {pr(lo)} to {pr(hi)})."
    edge = (a["mid"] - typical) if typical is not None else 0.0
    ref = f" Similar products are expected {pr(math.exp(typical) - 1)}, because this kind of product has mostly risen in the past 2 to 3 years; that may not continue." if typical is not None else ""
    year = hz.get(12)
    yr = f" Over a year the typical move for this kind of product has been {pr(math.exp(year['mid']) - 1)}." if year else ""
    if hi - lo > 0.6:
        return {"label": "Too uncertain to call", "tone": "none", "reason": f"{span} That range is too wide to lean on.{yr}"}
    rising = mid >= max(0.05, hurdle3) and lo >= -0.08
    if rising and edge >= 0.03:
        return {"label": "Good time to buy", "tone": "up", "reason": f"{span} Expected to rise more than similar products, and even the low end loses little.{ref}{yr}"}
    if mid <= -0.05 and hi <= 0.08 or (edge <= -0.04 and mid < max(0.05, hurdle3)):
        return {"label": "Likely to lag, consider waiting", "tone": "down", "reason": f"{span} Expected to do worse than similar products.{ref}{yr}"}
    if rising:
        return {"label": "Expected to rise, in line with similar products", "tone": "flat", "reason": f"{span}{ref}{yr}"}
    return {"label": "No clear edge either way", "tone": "flat", "reason": f"{span}{ref}{yr}"}


def build(data: Path) -> tuple[list[dict], dict]:
    meta = load_meta(data / "products.csv")
    series = h.only_sealed(h.load_series(data / "sealed_prices.csv", data / "fx.csv", clean=True), meta)
    latest = max(s[-1][0] for s in series.values() if s)
    facts_path = data / "facts.csv"
    facts = fmod.load(facts_path) if facts_path.exists() else None
    table = d.build_table(series, meta, step=STEP, facts=facts, extra_origins=[latest])
    d.GROUPS["kind"] = []
    signals = trees.signal_list(trees.ARMS[LIVE_ARM]["events"], facts is not None)
    now_rows = [r for r in table["rows"] if r["origin"] == latest]
    out: dict[int, dict] = {r["pid"]: {"row": r, "hz": {}} for r in now_rows}
    stats = {"asOf": latest, "products": len(now_rows), "method": {}}
    for months, (name, hd) in LIVE.items():
        # 3 months: boosted trees. 6 and 12 months: what the same kind did before (trees did not beat it there). Both
        # have self-adjusting ranges. The chance-of-rising and chance-of-covering-fees figures failed their reliability
        # test, so they are no longer produced.
        tr = live_ranges(table, name, hd, now_rows, latest, signals, months == 3)
        how_ok = "trees" if months == 3 else "pooled"
        for r in now_rows:
            rng, how, odds = None, "pooled", {}
            if r["pid"] in tr:
                rng, how = tr[r["pid"]], how_ok
            if rng is None:
                cut = h.add_days(latest, -hd)
                rng = pooled_range(table["rows"], "y_" + name, r["kind"], cut)
            if rng:
                lo, mid, hi = sorted(rng)
                out[r["pid"]]["hz"][months] = {"months": months, "lo": round(lo, 4), "mid": round(mid, 4), "hi": round(hi, 4), "method": how, **odds}
                stats["method"][f"{months}m {how}"] = stats["method"].get(f"{months}m {how}", 0) + 1
    # One product speaks for each shared item key (the standard, non-special one with the longest history).
    chosen: dict[str, tuple[tuple, int]] = {}
    for pid, o in out.items():
        m = meta[pid]
        key = fmod.item_key(m.get("category"), m.get("group_id"), m["kind"])
        if not key or not o["hz"]:
            continue
        rank = (-int(m.get("special_name") or 0), len(series[pid]))
        if key not in chosen or rank > chosen[key][0]:
            chosen[key] = (rank, pid)
    rows = []
    by_kind: dict[str, list[float]] = {}
    for key, (_, pid) in chosen.items():
        if 3 in out[pid]["hz"]:
            by_kind.setdefault(out[pid]["row"]["kind"], []).append(out[pid]["hz"][3]["mid"])
    typical = {k: float(np.median(v)) for k, v in by_kind.items() if len(v) >= 5}
    for key, (_, pid) in chosen.items():
        o = out[pid]
        hz = {mo: v for mo, v in o["hz"].items()}
        rows.append({"itemKey": key, "basisAud": round(o["row"]["last"], 2), "horizons": [hz[m] for m in sorted(hz)], "advice": advice({m: {k: v[k] for k in ("lo", "mid", "hi")} for m, v in hz.items()}, typical.get(o["row"]["kind"]))})
        rows[-1]["hist"] = weekly_history(series[pid])
    # Preorders and the first 90 days after release: the daily model cannot see these (it needs 90 days of history and
    # treats price as moving with age, not with release time), so the release-anchored model speaks for them.
    pre = nr.build_rows(series, meta, latest)
    by_key = {r["itemKey"]: i for i, r in enumerate(rows)}
    for r in pre:
        if r["itemKey"] in by_key:
            rows[by_key[r["itemKey"]]] = r
        else:
            rows.append(r)
    stats["release_stage"] = {"preorder": sum(1 for r in pre if r["release"]["stage"] == "preorder"), "new": sum(1 for r in pre if r["release"]["stage"] == "new")}
    stats["items"] = len(rows)
    stats["advice"] = {}
    for r in rows:
        stats["advice"][r["advice"]["label"]] = stats["advice"].get(r["advice"]["label"], 0) + 1
    mids = np.array([r["horizons"][0]["mid"] for r in rows if r["horizons"] and r["horizons"][0]["months"] == 3 and "release" not in r])
    if len(mids):
        stats["mid3_percentiles"] = {str(q): round(float(np.percentile(mids, q)), 3) for q in (10, 25, 50, 75, 90)}
        by_kind: dict[str, list[float]] = {}
        for r in rows:
            k = r["itemKey"].split("|")[-1]
            if r["horizons"] and r["horizons"][0]["months"] == 3:
                by_kind.setdefault(k, []).append(r["horizons"][0]["mid"])
        stats["mid3_median_by_kind"] = {k: [len(v), round(float(np.median(v)), 3)] for k, v in by_kind.items()}
        pooled = [r["horizons"][0]["mid"] for r in rows if r["horizons"] and r["horizons"][0]["method"] == "pooled"]
        stats["mid3_historical_median_all_rows"] = round(float(np.median([r["y_3 months"] for r in table["rows"] if not math.isnan(r["y_3 months"])])), 3)
        stats["mid3_historical_median_last_year"] = round(float(np.median([r["y_3 months"] for r in table["rows"] if not math.isnan(r["y_3 months"]) and r["origin"] >= h.add_days(latest, -365 - 91)])), 3)
    return rows, stats


def weekly_history(points: list, max_weeks: int = 200) -> list[list]:
    """One reading a week for the item chart: the newest in each 7 day bucket, counted back from the latest day, so the
    last point is exactly the latest price. Oldest first."""
    if not points:
        return []
    last = date.fromisoformat(points[-1][0])
    newest: dict[int, tuple] = {}
    for day, price in points:  # ascending, so a later reading replaces an earlier one in the same bucket
        newest[(last - date.fromisoformat(day)).days // 7] = (day, price)
    weeks = sorted(newest, reverse=True)[-max_weeks:]
    return [[newest[w][0], round(float(newest[w][1]), 2)] for w in weeks]


def post(rows: list[dict], as_of: str, url: str, secret: str, chunk: int = 60) -> None:
    for i in range(0, max(len(rows), 1), chunk):
        body = json.dumps({"path": "ingest:saveForecasts", "format": "json", "args": {"secret": secret, "asOf": as_of, "rows": rows[i : i + chunk], "last": i + chunk >= len(rows)}}).encode()
        req = urllib.request.Request(url.rstrip("/") + "/api/mutation", data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=120) as r:
            res = json.loads(r.read())
        if res.get("status") != "success":
            raise RuntimeError(f"Convex refused the forecasts: {res.get('errorData') or res.get('errorMessage') or res}")


def main(argv: list[str]) -> int:
    data = Path(argv[0])
    rows, stats = build(data)
    (data / "forecasts.json").write_text(json.dumps({"asOf": stats["asOf"], "rows": [{k: v for k, v in r.items() if k != "hist"} for r in rows]}))  # the log stays small; history only goes to the site
    print(json.dumps(stats, indent=2))
    if "--dry-run" in argv:
        return 0
    url, secret = (os.environ.get("CONVEX_URL") or "").strip(), (os.environ.get("INGEST_SECRET") or "").strip()
    if not url or not secret:
        print("CONVEX_URL and INGEST_SECRET are not set, so nothing was sent.", file=sys.stderr)
        return 1
    post(rows, stats["asOf"], url, secret)
    print(f"sent {len(rows)} outlooks to Convex")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
