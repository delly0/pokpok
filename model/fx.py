"""USD -> AUD daily exchange rates from the ECB via Frankfurter, carried over weekends.

    python model/fx.py --start 2024-02-08 --end 2026-12-13 --out data/seed/fx.csv

NOT YET RUN AGAINST THE LIVE SITE: the range endpoint (/v1/<start>..<end>?base=USD&symbols=AUD) is from
Frankfurter's docs and must be confirmed. The app already reads the daily rate from the same service.
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

from seed import iso_date, ffill_rates, write_rows


def fetch(start: str, end: str) -> dict[str, float]:
    url = f"https://api.frankfurter.dev/v1/{start}..{end}?base=USD&symbols=AUD"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "pokpok-backfill/1.0"}), timeout=60) as r:
        data = json.load(r)
    return {d: float(v["AUD"]) for d, v in data["rates"].items()}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2024-02-08", type=iso_date)
    ap.add_argument("--end", required=True, type=iso_date)
    ap.add_argument("--out", default="data/seed/fx.csv")
    a = ap.parse_args(argv)
    rates = ffill_rates(fetch(a.start, a.end), a.start, a.end)
    n = write_rows(Path(a.out), ({"date": d, "aud_per_usd": r} for d, r in rates.items()), ["date", "aud_per_usd"])
    print(f"wrote {n} days to {a.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
