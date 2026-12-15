"""Lifecycle curve: how sealed prices of one product kind typically move at each age, learned from every set.

Prices of Elite Trainer Boxes behave like other ETBs at the same age, so a product's forecast starts from the
changes that comparable products went through at its age. Kinds with few examples borrow from all products
(partial pooling) so a thin class is not forecast from a handful of boxes.
"""
from __future__ import annotations

import math
from bisect import bisect_right

from harness import Context, Series, add_days, quantile, QUANTILES

BUCKET_DAYS = 90      # products are compared at the same age, in three-month bands
MIN_CLASS = 40        # fewer same-kind examples than this and the class borrows from all kinds
BORROW_TO = 120       # how many all-kind examples are mixed in when borrowing


def age_days(release: str | None, d: str) -> int | None:
    if not release:
        return None
    from datetime import date

    return (date.fromisoformat(d) - date.fromisoformat(release)).days


def bucket(age: int) -> int:
    return max(0, age) // BUCKET_DAYS


def samples(ctx: Context, meta: dict[int, dict], horizon: int, kind: str | None, b: int, exclude: int | None = None) -> list[float]:
    """Log changes over `horizon` days, from products of `kind` (any kind if None) that were in age band `b` when
    the change began, using only changes that had finished by the origin. Worked out once per origin and shared."""
    key = ("lifecycle", horizon, kind, b)
    if key in ctx.cache:
        return ctx.cache[key]
    out: list[float] = []
    for pid, n in ctx.end.items():
        m = meta.get(pid)
        if n < 2 or not m or (kind is not None and m["kind"] != kind):
            continue
        s, dates = ctx.series[pid], ctx._dates[pid]
        step = max(1, n // 60)
        for i in range(0, n, step):
            d, p = s[i]
            a = age_days(m["release_date"], d)
            if a is None or bucket(a) != b:
                continue
            end = add_days(d, horizon)
            if end > ctx.origin:
                break
            j = bisect_right(dates, end, 0, n) - 1
            if j > i:
                out.append(math.log(s[j][1] / p))
    out.sort()
    ctx.cache[key] = out
    return out


def lifecycle_quantiles(ctx: Context, meta: dict[int, dict], pid: int, horizon: int, last_date: str) -> tuple[dict[float, float], int, str] | None:
    """Log-change quantiles for a product, with the number of examples behind them and how they were found."""
    m = meta.get(pid)
    if not m:
        return None
    a = age_days(m["release_date"], last_date)
    if a is None:
        return None
    b = bucket(a)
    same = samples(ctx, meta, horizon, m["kind"], b, pid)
    how = "same kind"
    if len(same) < MIN_CLASS:
        every = samples(ctx, meta, horizon, None, b, pid)
        stride = max(1, len(every) // BORROW_TO)
        same = sorted(same + every[::stride])
        how = "borrowed from all kinds"
    if len(same) < 30:
        return None
    return {q: quantile(same, q) for q in QUANTILES}, len(same), how


def make_forecaster(meta: dict[int, dict]):
    def lifecycle(history: Series, horizon: int, ctx: Context):
        if ctx.pid is None:
            return None
        res = lifecycle_quantiles(ctx, meta, ctx.pid, horizon, history[-1][0])
        if not res:
            return None
        qs, _, _ = res
        last = history[-1][1]
        return {q: last * math.exp(v) for q, v in qs.items()}

    return lifecycle
