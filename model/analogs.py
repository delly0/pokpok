"""Analogs: what happened to the closest comparable products. For special products these are all the model shows."""
from __future__ import annotations

import math
from bisect import bisect_right

from harness import Context, add_days
from lifecycle import age_days


def analog_outcomes(ctx: Context, meta: dict[int, dict], pid: int, horizon: int, last_date: str, k: int = 8) -> list[dict]:
    """The k products of the same kind closest in age, with how their price changed over `horizon` days from that
    age. Only changes finished by the origin are used."""
    me = meta.get(pid)
    if not me:
        return []
    my_age = age_days(me["release_date"], last_date)
    if my_age is None:
        return []
    found = []
    for other, s in ctx.known.items():
        m = meta.get(other)
        if other == pid or not m or m["kind"] != me["kind"] or len(s) < 2:
            continue
        dates = [d for d, _ in s]
        best = None
        for d, p in s:
            a = age_days(m["release_date"], d)
            if a is None or abs(a - my_age) > 45:
                continue
            end = add_days(d, horizon)
            if end > ctx.origin:
                break
            j = bisect_right(dates, end) - 1
            if j >= 0 and dates[j] > d:
                gap = abs(a - my_age)
                if best is None or gap < best[0]:
                    best = (gap, m["name"], d, s[j][1] / p)
        if best:
            found.append({"name": best[1], "from": best[2], "ratio": round(best[3], 3), "age_gap_days": best[0]})
    found.sort(key=lambda x: x["age_gap_days"])
    return found[:k]
