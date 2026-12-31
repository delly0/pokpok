"""Score the forecasts the site actually showed, against what the price did next.

The only test that cannot be fooled: forecasts written before the outcome existed. Run weekly by the score-log workflow.

    python model/score_log.py data/seed <folder of forecasts-*.json>
"""
from __future__ import annotations

import json
import math
import sys
from bisect import bisect_right
from datetime import date
from pathlib import Path

import numpy as np

import facts as fmod
import harness as h
from meta import load_meta

DAYS = {3: 91, 6: 182, 12: 365}
FEE = -math.log(1 - 0.13)


def item_series(data: Path) -> tuple[dict[str, list], str]:
    meta = load_meta(data / "products.csv")
    series = h.load_series(data / "sealed_prices.csv", data / "fx.csv", clean=True)
    by_key: dict[str, tuple] = {}
    for pid, s in series.items():
        m = meta.get(pid)
        key = m and fmod.item_key(m.get("category"), m.get("group_id"), m["kind"])
        if key:
            rank = (-int(m.get("special_name") or 0), len(s))
            if key not in by_key or rank > by_key[key][0]:
                by_key[key] = (rank, s)
    return {k: v[1] for k, v in by_key.items()}, max(s[-1][0] for s in series.values() if s)


def scored(logs: list[dict], prices: dict[str, list], latest: str) -> list[dict]:
    res = []
    for log in logs:
        for r in log["rows"]:
            s = prices.get(r["itemKey"])
            if not s or r["basisAud"] <= 0:
                continue
            for z in r["horizons"]:
                # Release-time horizons (model/newrelease.py) use odd month counts and are not scored here.
                if z.get("method") == "release analogs" or z["months"] not in DAYS:
                    continue
                target = h.add_days(log["asOf"], DAYS[z["months"]])
                if target > latest:
                    continue  # the answer is not in yet
                i = bisect_right([d for d, _ in s], target)
                # the price on the day, or the last one within a week of it (a product that stopped trading is not scored)
                p = s[i - 1][1] if i and h.days_between(target, s[i - 1][0]) <= 7 else None
                if p and p > 0:
                    res.append({"months": z["months"], "asOf": log["asOf"], "label": r["advice"]["label"], "y": math.log(p / r["basisAud"]), "lo": z["lo"], "mid": z["mid"], "hi": z["hi"], "pUp": z.get("pUp"), "pFees": z.get("pFees")})
    return res


def summary(res: list[dict], logs: list[dict]) -> list[str]:
    out = []
    first = min((l["asOf"] for l in logs), default=None)
    out.append(f"{len(logs)} daily forecast files" + (f", the first from {first}" if first else ""))
    for months in (3, 6, 12):
        g = [x for x in res if x["months"] == months]
        if not g:
            due = h.add_days(first, DAYS[months]) if first else "unknown"
            out.append(f"{months:2d} months: no outcomes yet (the first are due {due})")
            continue
        inside = np.mean([x["lo"] <= x["y"] <= x["hi"] for x in g])
        err = np.median([abs(x["y"] - x["mid"]) for x in g])
        dates = len({x["asOf"] for x in g})
        out.append(f"{months:2d} months: n={len(g)} from {dates} forecast days. Range held {inside:.0%} (target 80%). Typical miss of the middle {err:.1%} of price.")
        for field, truth, what in (("pUp", lambda x: x["y"] > 0, "rise"), ("pFees", lambda x: x["y"] > FEE, "cover fees")):
            for lo, hi in ((0.0, 0.5), (0.5, 0.7), (0.7, 0.9), (0.9, 1.01)):
                b = [x for x in g if x[field] is not None and lo <= x[field] < hi]
                if len(b) >= 30:
                    out.append(f"    chance to {what}: said {np.mean([x[field] for x in b]):.0%}, got {np.mean([truth(x) for x in b]):.0%} (n={len(b)})")
        for label in sorted({x["label"] for x in g}):
            b = [x for x in g if x["label"] == label]
            if len(b) >= 30:
                out.append(f"    {label:48s} n={len(b):5d} average move {np.expm1(np.mean([x['y'] for x in b])):+.1%}")
    if date.fromisoformat(first or "2099-01-01") > date.today():
        out.append("(forecast dates are in the future?)")
    return out


def main(argv: list[str]) -> int:
    data, folder = Path(argv[0]), Path(argv[1])
    logs = [json.loads(f.read_text()) for f in sorted(folder.glob("forecasts-*.json"))]
    if not logs:
        print("No forecast log files found.")
        return 0
    prices, latest = item_series(data)
    res = scored(logs, prices, latest)
    print("\n".join(summary(res, logs)))
    import monitor

    problems = monitor.check_live_score(res)
    for p in problems:
        print(f"ALERT: {p}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
