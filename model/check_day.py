"""The phase 1 gate: does one archive day carry the same sealed products and prices as the live feed?

    python model/check_day.py data/seed/sealed_prices.csv path/to/live-export.csv 2026-12-02

The live export is a TCGCSV products+prices join (like the Team Rocket CSV). Prints how many sealed products the
export has, how many have a usable market price, and which of them appear in the archive day. Exit 0 only if
every usable sealed product in the export is present in the archive day.
"""
from __future__ import annotations

import csv
import sys
from pathlib import Path

from seed import export_sealed, usable


def check(day_csv: Path, export_csv: Path, day: str | None = None) -> dict:
    live = export_sealed(export_csv)
    with day_csv.open(newline="") as f:
        arch = {int(r["product_id"]): r for r in csv.DictReader(f) if day is None or r["date"] == day}
    ok = [r for r in live if usable(r)]
    missing = [r["name"] for r in ok if r["product_id"] not in arch]
    return {
        "sealed_in_export": len(live),
        "usable_in_export": len(ok),
        "unusable": [r["name"] for r in live if not usable(r)],
        "missing_from_archive": missing,
        "pass": not missing and bool(ok),
    }


if __name__ == "__main__":
    res = check(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else None)
    for k, v in res.items():
        print(f"{k}: {v}")
    raise SystemExit(0 if res["pass"] else 1)
