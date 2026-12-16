"""What opening packs is worth: card market prices times pull chances, simulated many times.

    python model/rip.py cards.csv rates.json --packs 36 --fx 1.55 --price 260

cards.csv is a TCGCSV set export (tcgcsv.com, "ProductsAndPrices.csv"). rates.json gives the average number of cards
of each rarity per pack, as counted by someone who opened many packs, for example {"Illustration Rare": 0.08}.
"""
import argparse
import csv
import json
from pathlib import Path

import numpy as np


def load_cards(path: Path, fx: float) -> dict[str, list[float]]:
    """AUD market price of each card, grouped by rarity. A card's cheapest printing is used."""
    best: dict[str, tuple[str, float]] = {}
    with path.open(newline="", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if not r.get("extRarity") or not r.get("marketPrice"):
                continue
            price = float(r["marketPrice"]) * fx
            pid = r["productId"]
            if pid not in best or price < best[pid][1]:
                best[pid] = (r["extRarity"], price)
    out: dict[str, list[float]] = {}
    for rarity, price in best.values():
        out.setdefault(rarity, []).append(price)
    return out


def simulate(cards: dict[str, list[float]], rates: dict[str, float], packs: int, min_card: float = 1.0, runs: int = 20000, seed: int = 0) -> np.ndarray:
    """Total value of `packs` packs, per run. Cards under `min_card` count as nothing: they are hard to sell."""
    missing = [k for k in rates if k not in cards]
    if missing:
        raise ValueError(f"no priced cards of rarity: {', '.join(missing)}. This set has: {', '.join(cards)}")
    rng = np.random.default_rng(seed)
    total = np.zeros(runs)
    for rarity, rate in rates.items():
        v = np.array(cards[rarity])
        v = np.where(v >= min_card, v, 0.0)
        whole = int(rate)
        n = packs * whole + rng.binomial(packs, rate - whole, runs)
        owner = np.repeat(np.arange(runs), n)
        total += np.bincount(owner, weights=rng.choice(v, len(owner)), minlength=runs)
    return total


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cards", type=Path)
    ap.add_argument("rates", type=Path)
    ap.add_argument("--packs", type=int, required=True)
    ap.add_argument("--fx", type=float, required=True, help="AUD per USD")
    ap.add_argument("--price", type=float, help="what the sealed product costs you, AUD")
    a = ap.parse_args()
    t = simulate(load_cards(a.cards, a.fx), json.loads(a.rates.read_text()), a.packs)
    lo, mid, hi = np.percentile(t, [10, 50, 90])
    print(f"Ripped: typically A${mid:.0f} (8 in 10 openings fall between A${lo:.0f} and A${hi:.0f}); average A${t.mean():.0f}")
    if a.price:
        print(f"Chance the cards are worth more than A${a.price:.0f}: {np.mean(t > a.price):.0%} before selling costs")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
