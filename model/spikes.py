"""Where do the price jumps come from? Run before and after cleaning to see what the cleaning removes.

    python model/spikes.py data/seed/sealed_prices.csv data/seed/fx.csv data/seed/products.csv
"""
from __future__ import annotations

import math
import statistics
import sys
from collections import Counter
from pathlib import Path

import harness as h
from clean import clean_all
from meta import load_meta


def main(argv: list[str]) -> int:
    rows = h.load_rows(Path(argv[1]), Path(argv[2]))
    meta = load_meta(Path(argv[3])) if len(argv) > 3 else {}
    if meta:
        kinds = Counter(m["kind"] for m in meta.values())
        print("all listed 'sealed' products by kind (before filtering):", dict(kinds.most_common()))
        rows = {pid: r for pid, r in rows.items() if meta.get(pid, {}).get("kind") in h.SEALED_KINDS}
    n_rows = sum(len(r) for r in rows.values())
    series, report = clean_all(rows)
    flagged = [(pid, f) for pid, fs in report.items() for f in fs]
    print(f"{len(rows)} products, {n_rows} price days; {len(flagged)} days changed ({len(flagged) / n_rows:.2%}) on {len(report)} products")
    print("why:", dict(Counter(f["why"] for _, f in flagged)))
    print("direction:", {"up": sum(f["move"] > 0 for _, f in flagged), "down": sum(f["move"] < 0 for _, f in flagged)})
    print("size of move (log, median):", round(statistics.median(abs(f["move"]) for _, f in flagged), 2) if flagged else None)
    by_kind = Counter(meta.get(pid, {}).get("kind", "?") for pid, _ in flagged)
    totals = Counter(meta.get(pid, {}).get("kind", "?") for pid in rows)
    print("share of products with flagged days, by kind:")
    for k, c in totals.most_common():
        hit = len({pid for pid, _ in flagged if meta.get(pid, {}).get("kind", "?") == k})
        print(f"  {k:26s} {hit:5d} of {c:5d} ({hit / c:.0%})")
    # Typical day-over-day noise before and after cleaning.
    def noise(ser):
        v = [abs(math.log(b[1] / a[1])) for s in ser.values() for a, b in zip(s, s[1:]) if a[1] > 0 and b[1] > 0]
        return statistics.median(v), sum(x > math.log(1.5) for x in v) / len(v)
    raw = {pid: [(r["date"], r["market"]) for r in rs] for pid, rs in rows.items()}
    print("median daily move / share of days over 50%, raw:", tuple(round(x, 4) for x in noise(raw)), " cleaned:", tuple(round(x, 4) for x in noise(series)))
    print("\\nlargest changes:")
    for pid, f in sorted(flagged, key=lambda x: -abs(x[1]["move"]))[:25]:
        print(f"  {meta.get(pid, {}).get('name', pid)[:48]:48s} {f['date']} raw A${f['raw']:>9.2f} -> A${f['used']:>9.2f} ({f['why']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
