"""Phase 1 seed data: TCGCSV sealed-product price history and USD->AUD exchange rates.

Pure parsing lives here so it can be tested without the network. The commands that download are in
backfill.py and fx.py. Nothing here talks to a person: every input is fetched or derived.
"""
from __future__ import annotations

import csv
import json
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Iterable

PRICE_FIELDS = ("lowPrice", "midPrice", "highPrice", "marketPrice", "directLowPrice")


def _num(v) -> float | None:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None


def sealed_ids(products_json: dict) -> dict[int, str]:
    """Product ids that are sealed: TCGplayer gives cards a Number field and sealed products none."""
    out: dict[int, str] = {}
    for p in products_json.get("results", []):
        ext = {e.get("name"): e.get("value") for e in p.get("extendedData", [])}
        if p.get("productId") and p.get("name") and not ext.get("Number"):
            out[int(p["productId"])] = str(p["name"])
    return out


def parse_prices(prices_json: dict, only: Iterable[int] | None = None) -> list[dict]:
    """One row per product and printing. Keeps all five price fields; blanks stay None."""
    keep = set(only) if only is not None else None
    rows = []
    for r in prices_json.get("results", []):
        pid = r.get("productId")
        if pid is None or (keep is not None and int(pid) not in keep):
            continue
        rows.append(
            {"product_id": int(pid), "subtype": r.get("subTypeName") or "Normal", **{f: _num(r.get(f)) for f in PRICE_FIELDS}}
        )
    return rows


def usable(row: dict) -> bool:
    """A price the model may learn from: there must be a market price. Rows with only a low and high that are
    equal and huge (US$100,000 on the 1st Edition Team Rocket box) are placeholders, not sales."""
    market = row.get("marketPrice")
    if not market:
        return False
    low, high = row.get("lowPrice"), row.get("highPrice")
    return not (low and high and low == high and low >= 100000 and market == low)


def ffill_rates(rates: dict[str, float], start: str, end: str) -> dict[str, float]:
    """Exchange rates are only published on business days. Carry the last rate over weekends and holidays."""
    d, last, out = date.fromisoformat(start), None, {}
    stop = date.fromisoformat(end)
    while d <= stop:
        iso = d.isoformat()
        if iso in rates:
            last = rates[iso]
        if last is not None:
            out[iso] = last
        d += timedelta(days=1)
    return out


def iso_date(text: str) -> str:
    """Accept 2026-12-15, 2026/12/15 or 20261215 and return 2026-12-15. Anything else is an error, said plainly."""
    m = re.fullmatch(r"\s*(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})\s*", text)
    if not m:
        raise ValueError(f"not a date: {text!r} (use YYYY-MM-DD)")
    return date(int(m[1]), int(m[2]), int(m[3])).isoformat()


def day_range(start: str, end: str) -> list[str]:
    d, stop, out = date.fromisoformat(start), date.fromisoformat(end), []
    while d <= stop:
        out.append(d.isoformat())
        d += timedelta(days=1)
    return out


SEALED_COLUMNS = ["date", "category", "group_id", "product_id", "subtype", *PRICE_FIELDS]


def write_rows(path: Path, rows: Iterable[dict], columns: list[str]) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=columns)
        w.writeheader()
        for r in rows:
            w.writerow({c: ("" if r.get(c) is None else r.get(c)) for c in columns})
            n += 1
    return n


def export_sealed(csv_path: Path) -> list[dict]:
    """Sealed rows of a TCGCSV products+prices export (the Team Rocket CSV): rows with no card number."""
    out = []
    with csv_path.open(newline="") as f:
        for r in csv.DictReader(f):
            if (r.get("extNumber") or "").strip():
                continue
            out.append(
                {
                    "product_id": int(r["productId"]),
                    "name": r["name"],
                    "subtype": r.get("subTypeName") or "Normal",
                    **{k: _num(r.get(k)) for k in PRICE_FIELDS},
                }
            )
    return out
