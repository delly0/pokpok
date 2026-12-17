"""Do Australian shop prices follow the US market price, how fast, and is a shop cheap or dear against it?

Reads the shop price history the scraper keeps in Convex (itemHistory, public query catalog:auHistoryExport) and the US market
price for the same item (TCGCSV, in AUD). No fitted lines: everything is counted from what happened.

  1. premium      AU lowest price against the US market price, by kind, and how it has drifted over time
  2. pass-through when the US price rose (or fell) 10%+ over 30 days, what AU did over the next 30/60/90 days
  3. cheap/dear   does a low premium today mean AU rises more over the next 60 days?

    python model/au.py data/seed [--fetch data/seed/au_history.json]
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request
from bisect import bisect_right
from collections import defaultdict
from pathlib import Path

import numpy as np

import harness as h
import score_log as sl

URL = "https://ardent-wildcat-124.convex.cloud"
UP, DOWN = 0.10, -0.10  # the US move (fraction over 30 days) that starts an episode
SPACING = 30  # days between episodes of one item


def fetch(url: str = URL) -> dict[str, list]:
    out, cursor = {}, None
    while True:
        body = json.dumps({"path": "catalog:auHistoryExport", "args": {"cursor": cursor}, "format": "json"}).encode()
        for i in range(4):
            try:
                req = urllib.request.Request(url.rstrip("/") + "/api/query", data=body, headers={"Content-Type": "application/json"})
                with urllib.request.urlopen(req, timeout=90) as r:
                    res = json.loads(r.read())
                if res.get("status") != "success":
                    raise RuntimeError(res.get("errorMessage") or res)
                break
            except Exception:  # noqa: BLE001
                if i == 3:
                    raise
                time.sleep(15 * (i + 1))
        for r in res["value"]["rows"]:
            out[r["itemKey"]] = r["points"]
        cursor = res["value"]["next"]
        if not cursor:
            return out


def at(dates: list[str], vals: list[float], day: str, tol: int = 7) -> float | None:
    i = bisect_right(dates, day) - 1
    return vals[i] if i >= 0 and h.days_between(day, dates[i]) <= tol else None


def pairs(au: dict, us: dict[str, list]) -> dict[str, dict]:
    """Per item: AU lowest price and US price as parallel date-sorted lists, only items in both."""
    out = {}
    for key, pts in au.items():
        s = us.get(key)
        if not s or len(pts) < 20:
            continue
        pts = sorted(pts)
        out[key] = {"ad": [p[0] for p in pts], "alow": [float(p[2]) for p in pts], "ud": [d for d, _ in s], "u": [float(p) for _, p in s]}
    return out


def premiums(data: dict[str, dict]) -> list[tuple[str, str, float]]:
    """(item, date, log(AU low / US price)) at every AU date that has a US price within a week."""
    rows = []
    for key, d in data.items():
        for day, a in zip(d["ad"], d["alow"]):
            u = at(d["ud"], d["u"], day)
            if u and a > 0:
                rows.append((key, day, float(np.log(a / u))))
    return rows


def episodes(data: dict[str, dict], sign: int) -> list[dict]:
    out = []
    for key, d in data.items():
        last = None
        for day in d["ud"]:
            if last and h.days_between(day, last) < SPACING:
                continue
            u0, u1 = at(d["ud"], d["u"], h.add_days(day, -30)), at(d["ud"], d["u"], day)
            if not u0 or not u1:
                continue
            m = u1 / u0 - 1
            if (sign > 0 and m < UP) or (sign < 0 and m > DOWN):
                continue
            a0 = at(d["ad"], d["alow"], day)
            a_prior = at(d["ad"], d["alow"], h.add_days(day, -30))
            if not a0 or not a_prior:
                continue
            r = {"key": key, "day": day, "us": m, "au_prior": a0 / a_prior - 1}
            for k in (30, 60, 90):
                t = h.add_days(day, k)
                a1 = at(d["ad"], d["alow"], t) if t <= d["ad"][-1] else None
                u2 = at(d["ud"], d["u"], t) if t <= d["ud"][-1] else None
                r[f"au{k}"] = a1 / a0 - 1 if a1 else None
                r[f"us{k}"] = u2 / u1 - 1 if u2 else None
            out.append(r)
            last = day
    return out


def q(xs, p=(10, 50, 90)):
    return [float(np.percentile(xs, x)) for x in p]


def today(au: dict, us: dict[str, list]) -> list[str]:
    """What needs no history: the shop's lowest price now against the US market price now, by kind, and how many days of
    shop history there are (the pass-through study below needs months)."""
    both = [k for k in au if k in us and au[k]]
    days = sorted({p[0] for pts in au.values() for p in pts})
    lines = [f"shop history: {len(days)} days ({days[0]} to {days[-1]}), {len(au)} items, {len(both)} matched to a US price" if days else "no shop history"]
    by: dict[str, list[float]] = defaultdict(list)
    for k in both:
        p = max(au[k])  # newest day
        u = at([d for d, _ in us[k]], [float(x) for _, x in us[k]], p[0], 10)
        if u and p[2] > 0:
            by[k.split("|")[-1]].append(float(np.log(p[2] / u)))
    lines.append("Shop lowest price against the US market price now (share above; negative = the shop is cheaper)")
    for kind, v in sorted(by.items(), key=lambda x: -len(x[1])):
        if len(v) >= 5:
            a, b, c = q(v)
            lines.append(f"   {kind:30s} n={len(v):3d} median {np.expm1(b):+.0%} (10th {np.expm1(a):+.0%}, 90th {np.expm1(c):+.0%})")
    return lines


def report(au: dict, us: dict[str, list]) -> list[str]:
    data = pairs(au, us)
    lines = today(au, us)
    lines += [f"\n{len(data)} items have a US price and 20+ shop days, enough for the pass-through study below"]
    if not data:
        return lines
    spans = [(d["ad"][0], d["ad"][-1]) for d in data.values()]
    lines.append(f"shop history runs {min(s[0] for s in spans)} to {max(s[1] for s in spans)}; median {int(np.median([h.days_between(b, a) for a, b in spans]))} days per item")
    prem = premiums(data)
    lines.append("\n1. Shop lowest price against the US market price (share above the US price; negative = shop cheaper)")
    by_month = defaultdict(list)
    for _, day, p in prem:
        by_month[day[:7]].append(p)
    for mo in sorted(by_month)[-9:]:
        a, b, c = q(by_month[mo])
        lines.append(f"   {mo}: median {np.expm1(b):+.0%} (10th {np.expm1(a):+.0%}, 90th {np.expm1(c):+.0%}), {len(by_month[mo])} item-days")
    for sign, name in ((1, "US up 10%+ in 30 days"), (-1, "US down 10%+ in 30 days")):
        ep = episodes(data, sign)
        lines.append(f"\n2. Pass-through: {name}: {len(ep)} episodes, {len({e['key'] for e in ep})} items")
        for k in (30, 60, 90):
            g = [e for e in ep if e[f"au{k}"] is not None and e[f"us{k}"] is not None]
            if len(g) < 20:
                lines.append(f"   next {k} days: too few episodes ({len(g)})")
                continue
            a, u = [e[f"au{k}"] for e in g], [e[f"us{k}"] for e in g]
            same = np.mean([(x > 0.03) if sign > 0 else (x < -0.03) for x in a])
            lines.append(f"   next {k:2d} days (n={len(g)}): shop moved {np.expm1(np.log1p(a).mean()):+.1%} typical {np.median(a):+.1%} (10th {q(a)[0]:+.1%}, 90th {q(a)[2]:+.1%}); US kept moving {np.median(u):+.1%}; shop moved the same way by 3%+ in {same:.0%}")
        done = [e for e in ep if e["au60"] is not None]
        if done:
            already = np.mean([(e["au_prior"] > 0.03) if sign > 0 else (e["au_prior"] < -0.03) for e in done])
            lines.append(f"   the shop had already moved the same way in those 30 days in {already:.0%} of episodes")
    lines.append("\n3. Cheap or dear against the US price, then the shop's next 60 days (terciles of premium within each item's own history)")
    rows = []
    for key, d in data.items():
        ps = [(day, p) for k, day, p in prem if k == key]
        if len(ps) < 60:
            continue
        cuts = np.percentile([p for _, p in ps], [33.3, 66.7])
        for day, p in ps[::7]:
            a0 = at(d["ad"], d["alow"], day)
            t = h.add_days(day, 60)
            a1 = at(d["ad"], d["alow"], t) if t <= d["ad"][-1] else None
            if a0 and a1:
                rows.append((0 if p <= cuts[0] else 1 if p <= cuts[1] else 2, a1 / a0 - 1))
    for i, name in enumerate(("cheapest third (shop low against US)", "middle third", "dearest third")):
        g = [m for t, m in rows if t == i]
        if len(g) >= 50:
            lines.append(f"   {name:38s} n={len(g):5d} shop 60-day move: median {np.median(g):+.1%} (10th {q(g)[0]:+.1%}, 90th {q(g)[2]:+.1%}), rose 3%+ in {np.mean([x > 0.03 for x in g]):.0%}")
    return lines


def main(argv: list[str]) -> int:
    data = Path(argv[0])
    cache = Path(argv[argv.index("--fetch") + 1]) if "--fetch" in argv else data / "au_history.json"
    if cache.exists() and "--fetch" not in argv:
        au = json.loads(cache.read_text())
    else:
        au = fetch()
        cache.write_text(json.dumps(au))
    us, _ = sl.item_series(data)
    print("\n".join(report(au, us)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
