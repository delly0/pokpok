"""What the cards inside a set are worth, kept as a few numbers per set per week, so the model can compare a sealed
product's price with what is inside it. No pull rates are needed (they would have to be typed in by hand): the numbers
are the sum of the top 3, 10 and 25 cards, and the total of cards worth US$1 or more.

    python model/cards.py data/seed --end 2026-12-15 [--step 7] [--probe]

Reads the TCGCSV daily archive one day in `--step` (default weekly, to keep downloads polite), keeps only English
cards (category 3), writes data/seed/cards_summary.csv. Resumable: finished days are kept in data/seed/cards_days/.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import math
from bisect import bisect_right

import backfill

COLUMNS = ["date", "group_id", "n_cards", "top3", "top10", "top25", "total_ge1"]
CATEGORY = 3


def card_ids(products_json: dict) -> set[int]:
    """Cards, not sealed product: TCGplayer gives cards a Number and sealed products none."""
    out = set()
    for p in products_json.get("results", []):
        ext = {e.get("name"): e.get("value") for e in p.get("extendedData", [])}
        if p.get("productId") and ext.get("Number"):
            out.add(int(p["productId"]))
    return out


def summarise(prices_json: dict, cards: set[int]) -> dict | None:
    """Top-card sums for one set on one day. A card's price is its highest market price across printings (normal,
    holofoil, reverse), because the dearest printing is what a pull is worth. USD."""
    best: dict[int, float] = {}
    for r in prices_json.get("results", []):
        pid, m = r.get("productId"), r.get("marketPrice")
        if pid is None or int(pid) not in cards or not m or m <= 0:
            continue
        best[int(pid)] = max(best.get(int(pid), 0.0), float(m))
    if len(best) < 20:  # too few priced cards to say what the set is worth
        return None
    v = sorted(best.values(), reverse=True)
    return {"n_cards": len(v), "top3": round(sum(v[:3]), 2), "top10": round(sum(v[:10]), 2), "top25": round(sum(v[:25]), 2), "total_ge1": round(sum(x for x in v if x >= 1.0), 2)}


def load(path: Path) -> dict[int, tuple[list[str], list[dict]]]:
    """cards_summary.csv as {group_id: (dates, rows)}, oldest first."""
    out: dict[int, tuple[list[str], list[dict]]] = {}
    with path.open(newline="") as f:
        for r in csv.DictReader(f):
            d, rows = out.setdefault(int(r["group_id"]), ([], []))
            d.append(r["date"])
            rows.append({k: float(r[k]) for k in ("n_cards", "top3", "top10", "top25", "total_ge1")})
    return out


def load_fx(path: Path) -> dict[str, float]:
    with path.open(newline="") as f:
        return {r["date"]: float(r["aud_per_usd"]) for r in csv.DictReader(f)}


def signals_for(cards: dict, fx: dict[str, float], group_id, last: float, origin: str, max_age: int = 14) -> dict[str, float]:
    """Price against what is inside, at one forecast date, from the newest weekly sample on or before it.
    Sealed price over the top 10 cards, top 25 cards and all cards worth US$1+ (all in AUD), and how much of the top
    25 sits in the top 3. NaN when the set has no card prices near that date."""
    nan = float("nan")
    out = {"cards_top10": nan, "cards_top25": nan, "cards_all": nan, "cards_top3_share": nan, "cards_top3_mom": nan, "cards_top10_mom": nan}
    try:
        dates, rows = cards[int(group_id)]
    except (KeyError, TypeError, ValueError):
        return out
    i = bisect_right(dates, origin) - 1
    rate = fx.get(origin)
    if i < 0 or not rate or last <= 0 or (date.fromisoformat(origin) - date.fromisoformat(dates[i])).days > max_age:
        return out
    r = rows[i]
    for k, f in (("cards_top10", "top10"), ("cards_top25", "top25"), ("cards_all", "total_ge1")):
        if r[f] > 0:
            out[k] = math.log(last / (r[f] * rate))
    if r["top25"] > 0:
        out["cards_top3_share"] = r["top3"] / r["top25"]
    # chase-card momentum: the top cards' value now against the sample about four weeks earlier (USD, so no exchange rate)
    j = bisect_right(dates, (date.fromisoformat(origin) - timedelta(days=28)).isoformat()) - 1
    if j >= 0 and 21 <= (date.fromisoformat(dates[i]) - date.fromisoformat(dates[j])).days <= 38:
        for k, f in (("cards_top3_mom", "top3"), ("cards_top10_mom", "top10")):
            if rows[j][f] > 0 and r[f] > 0:
                out[k] = math.log(r[f] / rows[j][f])
    return out


def card_index(cache: Path) -> dict[int, set[int]]:
    out: dict[int, set[int]] = {}
    groups = json.loads(backfill.get(f"{backfill.BASE}/tcgplayer/{CATEGORY}/groups"))
    for g in groups.get("results", []):
        gid = int(g["groupId"])
        f = cache / "card_products" / f"{gid}.json"
        if f.exists():
            raw = f.read_bytes()
        else:
            raw = backfill.get(f"{backfill.BASE}/tcgplayer/{CATEGORY}/{gid}/products", f)
            time.sleep(0.5)
        ids = card_ids(json.loads(raw))
        if ids:
            out[gid] = ids
    return out


def read_day(day: str, archive_dir: Path, index: dict[int, set[int]]) -> list[dict]:
    rows = []
    for gdir in sorted((archive_dir / day / str(CATEGORY)).glob("*")):
        f = gdir / "prices"
        if not f.exists() or int(gdir.name) not in index:
            continue
        s = summarise(json.loads(f.read_text()), index[int(gdir.name)])
        if s:
            rows.append({"date": day, "group_id": int(gdir.name), **s})
    return rows


def write(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        w.writeheader()
        w.writerows(rows)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--start", default="2024-02-08")
    ap.add_argument("--end", required=True)
    ap.add_argument("--step", type=int, default=7)
    ap.add_argument("--pause", type=float, default=3.0)
    ap.add_argument("--probe", action="store_true")
    a = ap.parse_args(argv)
    import py7zr

    out = Path(a.out)
    cache = out / "cache"
    index = card_index(cache)
    print(f"{sum(len(v) for v in index.values())} cards across {len(index)} sets", flush=True)
    d, stop, days = date.fromisoformat(a.start), date.fromisoformat(a.end), []
    while d <= stop:
        days.append(d.isoformat())
        d += timedelta(days=a.step)
    if a.probe:
        days = days[:1]
    for day in days:
        part = out / "cards_days" / f"{day}.csv"
        if part.exists():
            continue
        archive = cache / f"prices-{day}.ppmd.7z"
        if not archive.exists():
            try:
                backfill.get(f"{backfill.BASE}/archive/tcgplayer/prices-{day}.ppmd.7z", archive)
            except Exception as e:  # noqa: BLE001
                print(f"{day}: no archive ({e})", file=sys.stderr)
                continue
            time.sleep(a.pause)
        tmp = cache / "x" / day
        tmp.mkdir(parents=True, exist_ok=True)
        with py7zr.SevenZipFile(archive) as z:
            z.extractall(tmp)
        rows = read_day(day, tmp, index)
        write(part, rows)
        archive.unlink()
        for p in sorted(tmp.rglob("*"), reverse=True):
            p.unlink() if p.is_file() else p.rmdir()
        tmp.rmdir()
        print(f"{day}: {len(rows)} sets", flush=True)
    merged: list[dict] = []
    for part in sorted((out / "cards_days").glob("*.csv")):
        with part.open(newline="") as pf:
            merged.extend(csv.DictReader(pf))
    write(out / "cards_summary.csv", merged)
    print(f"wrote {out / 'cards_summary.csv'}: {len(merged)} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
