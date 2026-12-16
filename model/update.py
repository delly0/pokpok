"""Keep the price data current without anyone doing anything: fetch each new day from the TCGCSV archive once, append
its sealed rows, refresh exchange rates, and pick up products from new sets.

    python model/update.py data/seed --end 2026-12-15
"""
from __future__ import annotations

import csv
import json
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import backfill
import fx
import meta
from seed import SEALED_COLUMNS, day_range, ffill_rates, sealed_ids, write_rows

REFRESH_GROUPS_NEWER_THAN_DAYS = 150  # sets this young still gain products (ETBs, bundles) after release


def last_day(sealed_csv: Path) -> str:
    last = ""
    with sealed_csv.open(newline="") as f:
        for r in csv.DictReader(f):
            if r["date"] > last:
                last = r["date"]
    return last


def refresh_products(products_csv: Path, today: str) -> int:
    """Add products from sets we have not seen, and re-read the products of recent sets. Old sets are not fetched again."""
    have = meta.load_meta(products_csv) if products_csv.exists() else {}
    known_groups = {(int(r["category"]), int(r["group_id"])) for r in have.values()}
    cutoff = (date.fromisoformat(today) - timedelta(days=REFRESH_GROUPS_NEWER_THAN_DAYS)).isoformat()
    rows = {pid: dict(r) for pid, r in have.items()}
    fetched = 0
    for cat in backfill.CATEGORIES:
        groups = json.loads(backfill.get(f"{backfill.BASE}/tcgplayer/{cat}/groups"))
        dates = meta.release_dates(groups)
        for g in groups.get("results", []):
            gid = int(g["groupId"])
            if (cat, gid) in known_groups and (dates.get(gid) or "") < cutoff:
                continue
            prod = json.loads(backfill.get(f"{backfill.BASE}/tcgplayer/{cat}/{gid}/products"))
            for r in meta.build_rows(cat, gid, sealed_ids(prod), dates.get(gid)):
                rows[int(r["product_id"])] = {k: str(v) for k, v in r.items()}
            fetched += 1
            time.sleep(0.5)
    write_rows(products_csv, list(rows.values()), meta.COLUMNS)
    return fetched


def append_days(data: Path, end: str, pause: float = 3.0) -> int:
    sealed = data / "sealed_prices.csv"
    start = (date.fromisoformat(last_day(sealed)) + timedelta(days=1)).isoformat()
    if start > end:
        return 0
    import py7zr

    products = meta.load_meta(data / "products.csv")
    index: dict[tuple[int, int], dict[int, str]] = {}
    for pid, r in products.items():
        index.setdefault((int(r["category"]), int(r["group_id"])), {})[pid] = r["name"]
    cache = data / "cache"
    new_rows: list[dict] = []
    for day in day_range(start, end):
        archive = cache / f"prices-{day}.ppmd.7z"
        try:
            backfill.get(f"{backfill.BASE}/archive/tcgplayer/prices-{day}.ppmd.7z", archive)
        except Exception as e:  # noqa: BLE001
            print(f"{day}: no archive yet ({e})", file=sys.stderr)
            continue
        time.sleep(pause)
        tmp = cache / "x" / day
        tmp.mkdir(parents=True, exist_ok=True)
        with py7zr.SevenZipFile(archive) as z:
            z.extractall(tmp)
        new_rows += backfill.day_rows(day, tmp, index)
        archive.unlink()
        for p in sorted(tmp.rglob("*"), reverse=True):
            p.unlink() if p.is_file() else p.rmdir()
        tmp.rmdir()
    if new_rows:
        with sealed.open("a", newline="") as f:
            w = csv.DictWriter(f, fieldnames=SEALED_COLUMNS)
            for r in new_rows:
                w.writerow({c: ("" if r.get(c) is None else r.get(c)) for c in SEALED_COLUMNS})
    return len(new_rows)


def main(argv: list[str]) -> int:
    data = Path(argv[0])
    end = argv[argv.index("--end") + 1] if "--end" in argv else (date.today() - timedelta(days=1)).isoformat()
    print(f"products: {refresh_products(data / 'products.csv', end)} sets read")
    print(f"prices: {append_days(data, end)} new rows, now up to {last_day(data / 'sealed_prices.csv')}")
    start = "2024-02-08"
    write_rows(data / "fx.csv", ({"date": d, "aud_per_usd": r} for d, r in ffill_rates(fx.fetch(start, end), start, end).items()), ["date", "aud_per_usd"])
    return 0


if __name__ == "__main__":  # pragma: no cover - network
    raise SystemExit(main(sys.argv[1:]))
