"""Alarms, so nobody has to watch the model. Each check returns plain sentences; any sentence fails the workflow, and GitHub
emails the repository owner about a failed run.

Daily (after the forecast is sent):   python model/monitor.py daily data/seed/forecasts.json [yesterday's forecasts-*.json]
Weekly (from score_log.py):           check_live_score(), once real outcomes exist.
"""
from __future__ import annotations

import json
import math
import sys
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np

MAX_STALE_DAYS = 3  # the price data's last day against today
MIN_ROWS_VS_PREVIOUS = 0.7  # fewer than this share of yesterday's items means something broke upstream
MAX_MID_SHIFT = 0.05  # median 3 month middle moving more than 5 points in a day (log) is not the market, it is the model
MAX_LABEL_SHIFT = 0.25  # one advice label gaining or losing more than a quarter of all items in a day
COVER_BAND = (0.68, 0.92)  # live 10-90 range coverage that is still believable around the 80% target
MIN_SCORED = 300  # outcomes (and 20 forecast days) needed before live results are judged
FEE = -math.log(1 - 0.13)


def _mid3(rows: list[dict]) -> list[float]:
    return [h["mid"] for r in rows if "release" not in r for h in r["horizons"] if h["months"] == 3]


def check_daily(log: dict, today: str, prev: dict | None = None) -> list[str]:
    rows = log.get("rows", [])
    out = []
    if not rows:
        return ["No forecasts were produced."]
    stale = (date.fromisoformat(today) - date.fromisoformat(log["asOf"])).days
    if stale > MAX_STALE_DAYS:
        out.append(f"The price data stops at {log['asOf']}, {stale} days ago. The scraper source may have changed.")
    bad = 0
    for r in rows:
        for h in r["horizons"]:
            ok = all(isinstance(h[k], (int, float)) and math.isfinite(h[k]) for k in ("lo", "mid", "hi")) and h["lo"] <= h["mid"] <= h["hi"] and abs(h["mid"]) <= 2
            bad += not ok
    if bad:
        out.append(f"{bad} forecast ranges are out of order, not a number, or beyond 7x. A fitting step went wrong.")
    if prev and prev.get("rows"):
        if len(rows) < MIN_ROWS_VS_PREVIOUS * len(prev["rows"]):
            out.append(f"{len(rows)} items forecast against {len(prev['rows'])} yesterday.")
        a, b = _mid3(rows), _mid3(prev["rows"])
        if a and b and abs(float(np.median(a)) - float(np.median(b))) > MAX_MID_SHIFT:
            out.append(f"The typical 3 month middle moved from {np.median(b):+.1%} to {np.median(a):+.1%} in one day.")
        ca, cb = Counter(r["advice"]["label"] for r in rows), Counter(r["advice"]["label"] for r in prev["rows"])
        for label in set(ca) | set(cb):
            shift = ca[label] / len(rows) - cb[label] / len(prev["rows"])
            if abs(shift) > MAX_LABEL_SHIFT:
                out.append(f'"{label}" went from {cb[label] / len(prev["rows"]):.0%} to {ca[label] / len(rows):.0%} of items in one day.')
    return out


def check_live_score(res: list[dict]) -> list[str]:
    """res: the scored forecasts from score_log.scored(). Silent until there is enough to judge."""
    out = []
    for months in (3, 6, 12):
        g = [x for x in res if x["months"] == months]
        if len(g) < MIN_SCORED or len({x["asOf"] for x in g}) < 20:
            continue
        c = float(np.mean([x["lo"] <= x["y"] <= x["hi"] for x in g]))
        if not COVER_BAND[0] <= c <= COVER_BAND[1]:
            out.append(f"{months} month ranges held {c:.0%} on live forecasts (aim 80%, alarm outside {COVER_BAND[0]:.0%} to {COVER_BAND[1]:.0%}, n={len(g)}).")
        if months == 3:
            by = {}
            for label in ("Good time to buy", "Likely to lag, consider waiting"):
                b = [x["y"] for x in g if x["label"] == label]
                if len(b) >= 50:
                    by[label] = float(np.mean(b))
            if len(by) == 2 and by["Good time to buy"] <= by["Likely to lag, consider waiting"]:
                out.append(f"\"Good time to buy\" averaged {np.expm1(by['Good time to buy']):+.1%} against {np.expm1(by['Likely to lag, consider waiting']):+.1%} for \"Likely to lag\": the labels no longer separate winners from laggards.")
    return out


def main(argv: list[str]) -> int:
    if argv[0] != "daily":
        print(__doc__)
        return 2
    log = json.loads(Path(argv[1]).read_text())
    prev = json.loads(Path(argv[2]).read_text()) if len(argv) > 2 and Path(argv[2]).exists() else None
    problems = check_daily(log, date.today().isoformat(), prev)
    for p in problems:
        print(f"ALERT: {p}")
    print("monitor: all daily checks passed" if not problems else f"monitor: {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
