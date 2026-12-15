"""Compare the lifecycle forecaster (with and without adaptive ranges) against the baselines on real data.

    python model/meta.py data/seed/products.csv
    python model/run_phase3.py data/seed/sealed_prices.csv data/seed/fx.csv data/seed/products.csv

The phase 3 gate: at horizons up to 18 months the lifecycle forecast has lower median pinball loss than
'no change' and its 10th to 90th range covers close to 80% of outcomes.
"""
from __future__ import annotations

import sys
from pathlib import Path

import harness as h
import lifecycle
from meta import load_meta


def main(argv: list[str]) -> int:
    use_clean = "--clean" in argv
    argv = [a for a in argv if a != "--clean"]
    series = h.load_series(Path(argv[1]), Path(argv[2]), clean=use_clean)
    meta = load_meta(Path(argv[3]))
    series = h.only_sealed({pid: s for pid, s in series.items() if pid in meta}, meta)
    print(f"{len(series)} sealed products with prices and metadata")
    methods = {**h.BASELINES, "lifecycle": lifecycle.make_forecaster(meta)}
    for hname, hd in h.HORIZONS.items():
        print(f"\n{hname}")
        for name, fn in methods.items():
            r = h.evaluate(series, fn, hd)
            if r["n"]:
                p = r["pinball"]
                print(f"  {name:20s} n={r['n']:6d} pinball 10/50/90 {p[0.1]:.3f} {p[0.5]:.3f} {p[0.9]:.3f}  covers {r['coverage_10_90']:.0%}")
        r = h.evaluate_with_aci(series, methods["lifecycle"], hd)
        if r["n"]:
            p = r["pinball"]
            print(f"  {'lifecycle + ACI':20s} n={r['n']:6d} pinball 10/50/90 {p[0.1]:.3f} {p[0.5]:.3f} {p[0.9]:.3f}  covers {r['coverage_10_90']:.0%}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
