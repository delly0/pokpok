"""Download the TCGCSV daily price archive once, keep only sealed Pokémon products, write a CSV.

Polite on purpose: TCGCSV says repeated archive downloads can get you banned, so each day is fetched once,
cached on disk, and a run resumes where the last one stopped. Run it once, then rely on the live feed.

    python model/backfill.py --start 2024-02-08 --end 2026-12-13 --out data/seed

NOT YET RUN AGAINST THE LIVE SITE: the archive layout below (prices-YYYY-MM-DD.ppmd.7z holding
YYYY-MM-DD/<categoryId>/<groupId>/prices) is from TCGCSV's FAQ and must be confirmed with `--probe`.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from pathlib import Path

from seed import iso_date, SEALED_COLUMNS, day_range, parse_prices, sealed_ids, write_rows

BASE = "https://tcgcsv.com"
UA = "pokpok-backfill/1.0 (personal price tracker; one-off archive download)"
CATEGORIES = {3: "en", 85: "ja"}


def get(url: str, dest: Path | None = None, tries: int = 3) -> bytes:
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            if dest:
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
            return data
        except Exception as e:  # noqa: BLE001 - retry any network error, then fail loudly
            if i == tries - 1:
                raise
            time.sleep(5 * (i + 1))
    raise RuntimeError("unreachable")


def product_index(cache: Path) -> dict[tuple[int, int], dict[int, str]]:
    """Sealed product ids per (category, group), from the live products endpoint. Cached forever: ids do not change."""
    out: dict[tuple[int, int], dict[int, str]] = {}
    for cat in CATEGORIES:
        groups = json.loads(get(f"{BASE}/tcgplayer/{cat}/groups"))
        for g in groups.get("results", []):
            gid = int(g["groupId"])
            f = cache / "products" / f"{cat}-{gid}.json"
            raw = f.read_bytes() if f.exists() else get(f"{BASE}/tcgplayer/{cat}/{gid}/products", f)
            if not f.exists():
                time.sleep(0.5)
            out[(cat, gid)] = sealed_ids(json.loads(raw))
    return out


def day_rows(day: str, archive_dir: Path, index: dict[tuple[int, int], dict[int, str]]) -> list[dict]:
    rows = []
    for cat in CATEGORIES:
        for gdir in sorted((archive_dir / day / str(cat)).glob("*")):
            f = gdir / "prices"
            if not f.exists():
                continue
            gid = int(gdir.name)
            ids = index.get((cat, gid), {})
            if not ids:
                continue
            for r in parse_prices(json.loads(f.read_text()), ids):
                rows.append({"date": day, "category": cat, "group_id": gid, **r})
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2024-02-08", type=iso_date)
    ap.add_argument("--end", required=True, type=iso_date)
    ap.add_argument("--out", default="data/seed")
    ap.add_argument("--pause", type=float, default=3.0, help="seconds between archive downloads")
    ap.add_argument("--probe", action="store_true", help="download only --start, print its layout and sealed row count, then stop")
    a = ap.parse_args(argv)

    import py7zr  # imported here so the parsing tests need no extra install

    out = Path(a.out)
    cache = out / "cache"
    index = product_index(cache)
    print(f"{sum(len(v) for v in index.values())} sealed products across {len(index)} sets", flush=True)

    all_rows: list[dict] = []
    days = [a.start] if a.probe else day_range(a.start, a.end)
    for day in days:
        part = out / "days" / f"{day}.csv"
        if part.exists():
            continue
        archive = cache / f"prices-{day}.ppmd.7z"
        if not archive.exists():
            try:
                get(f"{BASE}/archive/tcgplayer/prices-{day}.ppmd.7z", archive)
            except Exception as e:  # noqa: BLE001
                print(f"{day}: no archive ({e})", file=sys.stderr)
                continue
            time.sleep(a.pause)
        tmp = cache / "x" / day
        tmp.mkdir(parents=True, exist_ok=True)
        with py7zr.SevenZipFile(archive) as z:
            z.extractall(tmp)
        rows = day_rows(day, tmp, index)
        write_rows(part, rows, SEALED_COLUMNS)
        archive.unlink()  # keep the cache small; the day's sealed rows are saved in days/
        for p in sorted(tmp.rglob("*"), reverse=True):
            p.unlink() if p.is_file() else p.rmdir()
        tmp.rmdir()
        if a.probe:
            print(f"{day}: {len(rows)} sealed price rows")
        all_rows.extend(rows)

    # Join every day into one file.
    import csv

    merged = out / "sealed_prices.csv"
    merged.parent.mkdir(parents=True, exist_ok=True)
    with merged.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=SEALED_COLUMNS)
        w.writeheader()
        for part in sorted((out / "days").glob("*.csv")):
            with part.open(newline="") as pf:
                for r in csv.DictReader(pf):
                    w.writerow(r)
    print(f"wrote {merged}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
