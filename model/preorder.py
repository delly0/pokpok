"""What have similar releases been worth afterwards, and how often would that have beaten your preorder price?

    python model/preorder.py data/seed "Elite Trainer Box" 95          (price in AUD, delivered)
    python model/preorder.py data/seed --backtest
"""
import sys
from pathlib import Path

import numpy as np

import facts
import harness as h
from meta import load_meta

SELL_FEE = 0.13
MIN_COMPARABLES = 8


def releases(series, meta, months: int) -> list[dict]:
    """One row per past English release with a known price `months` later."""
    start = min(s[0][0] for s in series.values())
    out = []
    for pid, s in series.items():
        m = meta.get(pid, {})
        rd = m.get("release_date")
        if m.get("kind") not in facts.STANDARD_KINDS or str(m.get("category")) != "3" or not rd or rd < start:
            continue
        at = h.add_days(rd, round(months * 30.4))
        if at <= s[-1][0] and (v := h.price_on_or_before(s, at)):
            out.append({"kind": m["kind"], "special": int(m.get("special_name") or 0), "release": rd, "known": at, "value": v})
    return out


def comparables(rows, kind: str, special: int) -> list[float]:
    same = [r["value"] for r in rows if r["kind"] == kind and r["special"] == special]
    return same if len(same) >= MIN_COMPARABLES else [r["value"] for r in rows if r["kind"] == kind]


def estimate(values, price: float) -> dict | None:
    if len(values) < MIN_COMPARABLES:
        return None
    v = np.array(values)
    lo, mid, hi = np.percentile(v, [10, 50, 90])
    return {"n": len(v), "lo": float(lo), "mid": float(mid), "hi": float(hi), "beats": float(np.mean(v * (1 - SELL_FEE) > price))}


def backtest(rows) -> tuple[int, float, float] | None:
    """Predict each release using only outcomes known on its release day: coverage and median error."""
    res = []
    for r in rows:
        e = estimate(comparables([x for x in rows if x["known"] <= r["release"]], r["kind"], r["special"]), 0)
        if e:
            res.append((e["lo"] <= r["value"] <= e["hi"], abs(e["mid"] / r["value"] - 1)))
    return (len(res), float(np.mean([a for a, _ in res])), float(np.median([b for _, b in res]))) if res else None


def main(argv) -> int:
    data = Path(argv[0])
    meta = load_meta(data / "products.csv")
    series = h.load_series(data / "sealed_prices.csv", data / "fx.csv", clean=True)
    for months in (3, 6, 12):
        rows = releases(series, meta, months)
        if argv[1] == "--backtest":
            b = backtest(rows)
            print(f"{months:2d} months: " + (f"n={b[0]} inside range {b[1]:.0%}, typical miss {b[2]:.0%}" if b else "not enough history"))
            continue
        kind, price = argv[1], float(argv[2])
        e = estimate(comparables(rows, kind, int("--special" in argv)), price)
        print(f"{months:2d} months after release: " + (f"A${e['lo']:.0f} to A${e['hi']:.0f}, typically A${e['mid']:.0f}. {e['beats']:.0%} of {e['n']} past releases would have beaten A${price:.0f} after fees." if e else "not enough past releases"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
