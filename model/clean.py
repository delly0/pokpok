"""Cleaning for TCGplayer market prices.

TCGplayer's market price is compiled from recent completed sales (help.tcgplayer.com), and is updated as sales complete.
On a sealed product that sells a few times a week, one odd sale moves it. The first scoring run showed typical
errors of about 35% over 3 months, far more than real price moves explain, so single-sale noise is removed here
before forecasting. Nothing is cleaned using the future: each day is judged only against days before it.

A jump is kept as real when something else agrees with it:
  - the cheapest listing (lowPrice) moved the same way, so sellers repriced, not just one buyer overpaying;
  - other products in the same set moved the same way that day (a set-wide event: news, a reprint, a restock);
  - it lasts: four days in a row at the new level (within 25% of each other) is a new level, not a blip.
"""
from __future__ import annotations

import math
import statistics
from collections import defaultdict

JUMP = math.log(1.5)       # a day this far (up or down) from the recent middle is a suspect
WINDOW = 7                 # recent observations the middle is taken from
LOW_AGREES = 0.5           # the cheapest listing must have moved at least this share of the market price move
SET_MOVE = math.log(1.15)  # the set's median daily move that counts as a set-wide event
ABSURD = 20                # market price this many times the product's usual level is a data error


def set_moves(rows_by_product: dict[int, list[dict]]) -> dict[tuple[int, str], float]:
    """Median day-over-day log change of market price across a group's products, for each (group, date)."""
    per: dict[tuple[int, str], list[float]] = defaultdict(list)
    for rows in rows_by_product.values():
        for a, b in zip(rows, rows[1:]):
            if a["market"] > 0 and b["market"] > 0:
                per[(b["group"], b["date"])].append(math.log(b["market"] / a["market"]))
    return {k: statistics.median(v) for k, v in per.items() if len(v) >= 3}


def clean_product(rows: list[dict], moves: dict[tuple[int, str], float]) -> tuple[list[tuple[str, float]], list[dict]]:
    """rows: oldest first, each with date, market, low (or None), group (prices in one currency).
    Returns the cleaned (date, price) series and a list of what was changed."""
    out: list[tuple[str, float]] = []
    flagged: list[dict] = []
    level_from = 0  # index in `out` where the current price level began (moves back to an accepted jump)
    for i, r in enumerate(rows):
        # The usual level is the median of the last few prices kept, so an accepted move becomes the new level at
        # once and a rejected spike never does.
        recent = [p for _, p in out[max(level_from, len(out) - WINDOW) :]]
        if len(out) < 3 or not recent:
            out.append((r["date"], r["market"]))
            continue
        ref = statistics.median(recent)
        move = math.log(r["market"] / ref)
        why = None
        if r["market"] > ABSURD * ref or r["market"] < ref / ABSURD:
            why = "absurd"
        elif abs(move) > JUMP:
            lows = [x["low"] for x in rows[max(0, i - WINDOW) : i] if x["low"]]
            low_move = math.log(r["low"] / statistics.median(lows)) if r["low"] and lows else None
            corroborated = low_move is not None and low_move * move > 0 and abs(low_move) >= LOW_AGREES * abs(move)
            setwide = abs(moves.get((r["group"], r["date"]), 0.0)) >= SET_MOVE and moves.get((r["group"], r["date"]), 0.0) * move > 0
            last4 = [x["market"] for x in rows[max(0, i - 3) : i + 1]]
            lasting = len(last4) == 4 and max(last4) / min(last4) <= 1.25 and abs(math.log(statistics.median(last4) / ref)) > JUMP
            if not corroborated and not setwide and not lasting:
                why = "market-only jump"
            else:
                level_from = len(out)  # an accepted move: the level starts here
        if why:
            flagged.append({"date": r["date"], "raw": r["market"], "used": round(ref, 2), "why": why, "move": round(move, 2)})
            out.append((r["date"], round(ref, 2)))
        else:
            out.append((r["date"], r["market"]))
    return out, flagged


def clean_all(rows_by_product: dict[int, list[dict]]) -> tuple[dict[int, list[tuple[str, float]]], dict[int, list[dict]]]:
    moves = set_moves(rows_by_product)
    series, report = {}, {}
    for pid, rows in rows_by_product.items():
        s, f = clean_product(rows, moves)
        series[pid] = s
        if f:
            report[pid] = f
    return series, report
