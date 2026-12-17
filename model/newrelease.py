"""Preorder and new-release outlook: where does the market price go from announcement, through release day, and after?

Why a separate model: the daily forecast (forecast.py) needs 90 days of price history and measures time as
"days of history" and "age since release". A set is first listed only 45 to 78 days before release, so a preorder
never reaches the daily model. And sets do not behave like old stock. In the data (Feb 2024 to now, English sets):

  - the market price is highest at first listing (thin sales, hype) and usually drifts down into release;
  - it keeps falling for about a month after release, and usually bottoms 1 to 3 months after release;
  - after that it either stays flat (most 2025 and 2026 sets) or spikes (most 2024 sets, Surging Sparks, Destined Rivals).

So the question is asked in release time: "this kind of product, N days from release (negative = before), priced X
now: what were comparable past products worth at release, +30, +90, +180 and +365 days, as a share of X?"

Method: a release-anchored analog table. Every past English standard product with a real preorder window is one
analog. For a live product, each analog is re-read from the same point in release time and its later moves
become the forecast: weighted quantiles (newer sets count more), one vote per set and kind, only outcomes that had
already happened at the time. The ranges are widened by WIDEN_LO and WIDEN_HI, set from the leave-one-set-out backtest below.

    python model/newrelease.py data/seed --backtest
    python model/newrelease.py data/seed --honest                                  (out-of-sample coverage, label hit rates)
    python model/newrelease.py data/seed "Elite Trainer Box" -45 --price 180      (kind, days from release, price)
"""
from __future__ import annotations

import math
import sys
from bisect import bisect_right
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

import numpy as np

import facts as fmod

STAGE_KINDS = {"Elite Trainer Box", "Booster Box", "Booster Bundle", "Build & Battle", "Ultra Premium Collection", "Booster Pack"}
CATEGORIES = ("3",)  # English only: Japanese products first appear in TCGCSV on release day or later, so no Japanese set has a preorder window to learn from
OFFSETS = (0, 30, 90, 180, 365)  # release-relative days the outlook is given at
MAX_LEAD = 120  # first price more than this long before release: a reissue or a wrong date, not a preorder
MIN_LEAD = 7  # needs at least this much preorder window to count as an analog
MAX_AS_OF = 90  # days after release this model speaks for; later the daily model takes over
MIN_N = 6  # analogs needed for a kind of its own; fewer and the kind borrows from every standard kind
HALF_LIFE = 365  # days: a set released a year before counts half as much as one released today
WIDEN_LO = 1.5  # stretch of the lower side of the 10-90 range. Past releases fell below their range more than twice as
WIDEN_HI = 1.0  # often as they rose above it (newer sets sit lower than older ones), so the lower side gets more room
#                (both picked by the leave-one-set-out backtest; see `calibrate`)
SPIKE = math.log(1.5)  # "spiked": the price later reached 1.5x its value 30 days after release
DIP = math.log(0.95)  # "dipped": the price fell at least 5%
SELL_FEE = 0.13


@dataclass
class Analog:
    pid: int
    group: str
    kind: str
    special: int
    release: int  # date ordinal
    days: list[int]  # date ordinals of each price
    prices: list[float]

    def at(self, day: int, tol: int) -> float | None:
        """Last price on or before `day`, if it is no more than `tol` days old."""
        i = bisect_right(self.days, day) - 1
        return self.prices[i] if i >= 0 and day - self.days[i] <= tol else None

    @property
    def first(self) -> int:
        return self.days[0]

    @property
    def last(self) -> int:
        return self.days[-1]


def real_sets(meta: dict, category: str) -> set[str]:
    """Groups with at least two different standard kinds. TCGplayer's catch-all groups (miscellaneous products, one-off
    boxes) carry the date of their last edit, not a release date, so a lone product in one is not a set."""
    kinds: dict[str, set] = {}
    for m in meta.values():
        if str(m.get("category")) == category and m.get("kind") in STAGE_KINDS:
            kinds.setdefault(str(m.get("group_id")), set()).add(m["kind"])
    return {g for g, k in kinds.items() if len(k) >= 2}


def _ord(iso: str) -> int:
    return date.fromisoformat(iso).toordinal()


def analogs(series: dict, meta: dict, category: str = "3") -> list[Analog]:
    """One analog per (set, kind, special): the English standard product with the longest price history."""
    best: dict[tuple, Analog] = {}
    ok = real_sets(meta, category)
    for pid, s in series.items():
        m = meta.get(pid) or {}
        if str(m.get("category")) != category or m.get("kind") not in STAGE_KINDS or not m.get("release_date") or len(s) < 5 or str(m.get("group_id")) not in ok:
            continue
        a = Analog(pid, str(m.get("group_id")), m["kind"], int(m.get("special_name") or 0), _ord(m["release_date"]), [_ord(d) for d, _ in s], [float(p) for _, p in s])
        if not (MIN_LEAD <= a.release - a.first <= MAX_LEAD):
            continue
        key = (a.group, a.kind, a.special)
        if key not in best or len(a.days) > len(best[key].days):
            best[key] = a
    return sorted(best.values(), key=lambda a: a.release)


def move(a: Analog, as_of: int, target: int) -> float | None:
    """log(price at release+target / price at release+as_of), or None if either is unknown or not yet happened."""
    t0, t1 = a.release + as_of, a.release + target
    if a.first > t0 or t1 > a.last:
        return None
    p0, p1 = a.at(t0, 7), a.at(t1, 10)
    return math.log(p1 / p0) if p0 and p1 else None


def path(a: Analog, as_of: int, until: int = 180) -> tuple[float, int] | None:
    """The lowest point from `as_of` to release+until, as a log change from the as_of price, and the day (from release)
    it happened. None unless the history covers the whole stretch."""
    t0, t1 = a.release + as_of, a.release + until
    if a.first > t0 or t1 > a.last:
        return None
    p0 = a.at(t0, 7)
    if not p0:
        return None
    pts = [(d, p) for d, p in zip(a.days, a.prices) if t0 <= d <= t1]
    d, p = min(pts, key=lambda x: x[1])
    return math.log(p / p0), d - a.release


def after_low(a: Analog, as_of: int) -> tuple[float, float] | None:
    """From the low of as_of..release+180: the rise to release+365 and the highest point reached by then (log)."""
    low = path(a, as_of)
    if not low or a.release + 365 > a.last:
        return None
    _, day = low
    pl = a.at(a.release + day, 0)
    p1 = a.at(a.release + 365, 10)
    top = max(p for d, p in zip(a.days, a.prices) if a.release + day <= d <= a.release + 365)
    return (math.log(p1 / pl), math.log(top / pl)) if pl and p1 else None


def wquantiles(vals: list[float], w: list[float], qs=(0.1, 0.5, 0.9)) -> list[float]:
    v = np.asarray(vals, dtype=float)
    ww = np.asarray(w, dtype=float)
    i = np.argsort(v)
    v, ww = v[i], ww[i]
    c = (np.cumsum(ww) - 0.5 * ww) / ww.sum()
    return [float(np.interp(q, c, v)) for q in qs]


def widen(lo: float, mid: float, hi: float, k: tuple[float, float] | None = None) -> tuple[float, float, float]:
    klo, khi = k or (WIDEN_LO, WIDEN_HI)
    return mid - klo * (mid - lo), mid, mid + khi * (hi - mid)


def pool(pool_all: list[Analog], kind: str, special: int, exclude_group: str | None) -> tuple[list[Analog], str]:
    cand = [a for a in pool_all if a.group != exclude_group]
    same = [a for a in cand if a.kind == kind and a.special == special]
    if len(same) >= MIN_N:
        return same, "same kind"
    return [a for a in cand if a.special == special], "all standard kinds"


def estimate(pool_all: list[Analog], kind: str, special: int, as_of: int, target: int, today: int, exclude_group: str | None = None, k: tuple[float, float] | None = None) -> dict | None:
    """Range for the price change from release+as_of to release+target, as of calendar day `today`
    (analogs whose outcome came after `today` are not used)."""
    group, how = pool(pool_all, kind, special, exclude_group)
    vals, w = [], []
    for a in group:
        if a.release + target > today:
            continue
        m = move(a, as_of, target)
        if m is not None:
            vals.append(m)
            w.append(0.5 ** (max(0, today - a.release) / HALF_LIFE))
    if len(vals) < MIN_N:
        return None
    lo, mid, hi = widen(*wquantiles(vals, w), k)
    return {"lo": lo, "mid": mid, "hi": hi, "n": len(vals), "how": how, "values": vals, "w": w}


def shares(values: list[float], w: list[float], cut: float, above: bool) -> float:
    v = np.asarray(values)
    return float(np.average((v > cut) if above else (v < cut), weights=w))


# ------------------------------------------------------------------ backtest


def backtest(pool_all: list[Analog], as_ofs=(-75, -45, -21, -7, 0, 30), k: tuple[float, float] | None = None) -> dict:
    """Leave one set out, and use only outcomes that had happened by the forecast day. Returns rows per target day."""
    out: dict[int, list[tuple]] = {t: [] for t in OFFSETS}
    for a in pool_all:
        for as_of in as_ofs:
            if a.first > a.release + as_of:
                continue
            today = a.release + as_of
            for t in OFFSETS:
                if t < as_of + 14:
                    continue
                y = move(a, as_of, t)
                e = estimate(pool_all, a.kind, a.special, as_of, t, today, exclude_group=a.group, k=k)
                if y is not None and e:
                    out[t].append((y, e["lo"], e["mid"], e["hi"], as_of, a.release))
    return out


def summarise(res: dict[int, list[tuple]]) -> list[str]:
    lines = []
    for t, rs in res.items():
        if not rs:
            continue
        y, lo, mid, hi = (np.array([r[i] for r in rs]) for i in range(4))
        pin = lambda m: float(np.mean(np.where(y >= m, 0.5 * (y - m), 0.5 * (m - y))))  # noqa: E731
        lines.append(
            f"  release{t:+4d}d  n={len(rs):4d}  range held {np.mean((y >= lo) & (y <= hi)):.0%}  below {np.mean(y < lo):.0%} above {np.mean(y > hi):.0%}"
            f"  typical miss {np.median(np.abs(y - mid)):.2f}  vs no change {np.median(np.abs(y)):.2f}  error vs no change {pin(mid) / pin(np.zeros_like(y)):.2f}x"
            f"  right direction {np.mean(np.sign(mid) == np.sign(y)):.0%}"
        )
    return lines


def calibrate(pool_all: list[Analog]) -> dict:
    """How often outcomes fall below the low end and above the high end for each widening (aim: 10% each), over
    the release, +30, +90 and +180 day targets."""
    scores = {}
    for klo in (1.0, 1.3, 1.6, 1.9):
        for khi in (1.0, 1.1, 1.3):
            res = backtest(pool_all, k=(klo, khi))
            rs = [r for t in (0, 30, 90, 180) for r in res[t]]
            if not rs:
                continue
            y, lo, hi = (np.array([r[i] for r in rs]) for i in (0, 1, 3))
            scores[(klo, khi)] = (float(np.mean(y < lo)), float(np.mean(y > hi)))
    return scores


def pick_widening(pool_all: list[Analog]) -> tuple[float, float]:
    """The (low, high) widening whose range misses closest to 10% on each side, judged only on `pool_all`."""
    best, cost = (WIDEN_LO, WIDEN_HI), 9.0
    for k, (below, above) in calibrate(pool_all).items():
        c = abs(below - 0.1) + abs(above - 0.1)
        if c < cost:
            best, cost = k, c
    return best


def heldout(pool_all: list[Analog], as_of: int = -45) -> dict[int, list[tuple]]:
    """Out-of-sample version of `backtest`. For each set in turn the widening is chosen WITHOUT that set, and the set
    is then scored once per product at a single forecast day. `backtest` picks its widening on the same sets it scores
    and counts each product at six forecast days, so its coverage reads better than this does."""
    out: dict[int, list[tuple]] = {t: [] for t in OFFSETS}
    for g in sorted({a.group for a in pool_all}):
        rest = [a for a in pool_all if a.group != g]
        k = pick_widening(rest)
        for a in pool_all:
            if a.group != g or a.first > a.release + as_of:
                continue
            today = a.release + as_of
            for t in OFFSETS:
                if t < as_of + 14:
                    continue
                y = move(a, as_of, t)
                e = estimate(rest, a.kind, a.special, as_of, t, today, k=k)
                if y is not None and e:
                    out[t].append((y, e["lo"], e["mid"], e["hi"], as_of, a.release))
    return out


def label_hit_rate(pool_all: list[Analog], as_of: int = -45) -> dict:
    """Do the preorder labels mean anything? Applies the same rule as `advice` to each past product `as_of` days out
    (leave one set out) and checks whether it was really lower, or higher, on release day."""
    flagged = {"down": [], "up": [], "all": []}
    for a in pool_all:
        if a.first > a.release + as_of:
            continue
        y = move(a, as_of, 0)
        e = estimate(pool_all, a.kind, a.special, as_of, 0, a.release + as_of, exclude_group=a.group)
        if y is None or not e:
            continue
        below = shares(e["values"], e["w"], 0.0, above=False)
        flagged["all"].append(y < 0)
        if e["n"] >= 8 and e["mid"] <= -0.08 and below >= 0.65:
            flagged["down"].append(y < 0)
        elif e["n"] >= 8 and e["mid"] >= 0.08 and below <= 0.35:
            flagged["up"].append(y > 0)
    rate = lambda xs: (float(np.mean(xs)) if xs else None, len(xs))  # noqa: E731
    return {"flagged_down_fell": rate(flagged["down"]), "flagged_up_rose": rate(flagged["up"]), "all_fell": rate(flagged["all"])}


# ------------------------------------------------------------------ live outlook


def advice(stage: str, as_of: int, pts: dict[int, dict], dip: dict | None, rise: dict | None) -> dict:
    """A plain label for the item page. The wording says what past releases did; it is not a promise."""
    pr = lambda x: f"{(math.exp(x) - 1) * 100:+.0f}%"  # noqa: E731
    rel = pts.get(0)
    p90 = pts.get(90)
    if stage == "preorder" and rel:
        down = rel["pBelow"]
        span = f"Past releases like this: {pr(rel['mid'])} by release day (range {pr(rel['lo'])} to {pr(rel['hi'])}), {down:.0%} of them lower than today."
        low = f" The low usually came about {dip['day']:.0f} days after release, around {pr(dip['mid'])} from today." if dip else ""
        up = f" From that low, {rise['pSpike']:.0%} went on to spike by half again or more within a year." if rise else ""
        if rel["n"] < 8:
            return {"label": "Too few similar releases to call", "tone": "none", "reason": f"{span}{low}{up}"}
        if rel["mid"] <= -0.08 and down >= 0.65:
            return {"label": "Likely to dip before release", "tone": "down", "reason": f"{span}{low}{up}"}
        if rel["mid"] >= 0.08 and down <= 0.35:
            return {"label": "Likely to rise into release", "tone": "up", "reason": f"{span}{low}{up}"}
        return {"label": "No clear move into release", "tone": "flat", "reason": f"{span}{low}{up}"}
    if p90:
        span = f"Past releases at this point: {pr(p90['mid'])} over the next 90 days after release (range {pr(p90['lo'])} to {pr(p90['hi'])})."
        low = f" The low usually came about {dip['day']:.0f} days after release." if dip else ""
        up = f" {rise['pSpike']:.0%} later spiked by half again or more." if rise else ""
        if p90["mid"] <= -0.08 and p90["pBelow"] >= 0.65:
            return {"label": "Likely to keep dipping after release", "tone": "down", "reason": f"{span}{low}{up}"}
        if p90["mid"] >= 0.08 and p90["pBelow"] <= 0.35:
            return {"label": "Likely to rise after release", "tone": "up", "reason": f"{span}{low}{up}"}
        return {"label": "No clear move after release", "tone": "flat", "reason": f"{span}{low}{up}"}
    return {"label": "Not enough history", "tone": "none", "reason": "Too few similar releases to forecast this one."}


def outlook(pool_all: list[Analog], kind: str, special: int, as_of: int, latest: int, price: float) -> dict | None:
    """Everything shown for one live product `as_of` days from release (negative = before)."""
    pts: dict[int, dict] = {}
    for t in OFFSETS:
        if t < as_of + 7:
            continue
        e = estimate(pool_all, kind, special, as_of, t, latest)
        if e:
            pts[t] = {"offset": t, "lo": e["lo"], "mid": e["mid"], "hi": e["hi"], "n": e["n"], "pBelow": shares(e["values"], e["w"], 0.0, above=False), "how": e["how"]}
    if not pts:
        return None
    group, _ = pool(pool_all, kind, special, None)
    lows = [(a, path(a, as_of)) for a in group if a.release + 180 <= latest]
    lows = [(a, p) for a, p in lows if p]
    dip = None
    if len(lows) >= MIN_N:
        w = [0.5 ** (max(0, latest - a.release) / HALF_LIFE) for a, _ in lows]
        lo, mid, hi = wquantiles([p[0] for _, p in lows], w)
        dip = {"lo": lo, "mid": mid, "hi": hi, "day": wquantiles([p[1] for _, p in lows], w, (0.5,))[0], "n": len(lows)}
    rises = [(a, after_low(a, as_of)) for a in group if a.release + 365 <= latest]
    rises = [(a, r) for a, r in rises if r]
    rise = None
    if len(rises) >= MIN_N:
        w = [0.5 ** (max(0, latest - a.release) / HALF_LIFE) for a, _ in rises]
        peaks = [r[1] for _, r in rises]
        lo, mid, hi = wquantiles([r[0] for _, r in rises], w)
        rise = {"lo": lo, "mid": mid, "hi": hi, "n": len(rises), "pSpike": shares(peaks, w, SPIKE, above=True)}
    return {"points": pts, "dip": dip, "rise": rise}


def offset_label(t: int) -> str:
    return "Release day" if t == 0 else f"{round(t / 30.44)} month{'s' if round(t / 30.44) > 1 else ''} after release" if t < 365 else "1 year after release"


def so_far(pool_all: list[Analog], kind: str, special: int, as_of: int, latest: int) -> dict | None:
    """How far past products of this kind had already moved from their first listing by `as_of`, typically."""
    group, _ = pool(pool_all, kind, special, None)
    vals, w = [], []
    for a in group:
        p0 = a.at(a.release + as_of, 7) if a.first <= a.release + as_of <= latest else None
        if p0:
            vals.append(math.log(p0 / a.prices[0]))
            w.append(0.5 ** (max(0, latest - a.release) / HALF_LIFE))
    if len(vals) < MIN_N:
        return None
    lo, mid, hi = wquantiles(vals, w)
    return {"lo": lo, "mid": mid, "hi": hi, "n": len(vals)}


def build_rows(series: dict, meta: dict, latest: str, pool_all: list[Analog] | None = None) -> list[dict]:
    """English and Japanese, each from its own past sets. `pool_all` (tests) replaces the English pool."""
    rows = []
    for c in CATEGORIES:
        pool_c = pool_all if (pool_all is not None and c == "3") else analogs(series, meta, c)
        rows += _build_rows(series, meta, latest, pool_c, c)
    return rows


def _build_rows(series: dict, meta: dict, latest: str, pool_all: list[Analog], category: str) -> list[dict]:
    """Outlooks for every standard product of one language from first listing to MAX_AS_OF days after release.
    Same row shape as forecast.py, plus `release` (the release-time detail) and a stage-aware label."""
    today = _ord(latest)
    rows, chosen = [], {}
    ok = real_sets(meta, category)
    for pid, s in series.items():
        m = meta.get(pid) or {}
        if str(m.get("group_id")) not in ok:
            continue
        if str(m.get("category")) != category or m.get("kind") not in STAGE_KINDS or not m.get("release_date") or len(s) < 3:
            continue
        rel = _ord(m["release_date"])
        as_of = today - rel
        if not (-MAX_LEAD <= as_of <= MAX_AS_OF) or today - _ord(s[-1][0]) > 7 or rel - _ord(s[0][0]) > MAX_LEAD:
            continue  # (listed long before its release date: a reissue or a wrong date, not a new set)
        key = fmod.item_key(m.get("category"), m.get("group_id"), m["kind"])
        rank = (-int(m.get("special_name") or 0), len(s))
        if key and (key not in chosen or rank > chosen[key][0]):
            chosen[key] = (rank, pid, as_of)
    for key, (_, pid, as_of) in chosen.items():
        m, s = meta[pid], series[pid]
        price = float(s[-1][1])
        o = outlook(pool_all, m["kind"], int(m.get("special_name") or 0), as_of, today, price)
        if not o:
            continue
        stage = "preorder" if as_of < 0 else "new"
        horizons = [{"months": round((t - as_of) / 30.44, 2), "lo": round(p["lo"], 4), "mid": round(p["mid"], 4), "hi": round(p["hi"], 4), "method": "release analogs", "label": offset_label(t)} for t, p in sorted(o["points"].items())]
        release = {
            "stage": stage, "daysToRelease": -as_of, "releaseDate": m["release_date"],
            "points": [{"offset": t, "lo": round(p["lo"], 4), "mid": round(p["mid"], 4), "hi": round(p["hi"], 4), "pBelow": round(p["pBelow"], 2), "n": p["n"]} for t, p in sorted(o["points"].items())],
        }
        sf = so_far(pool_all, m["kind"], int(m.get("special_name") or 0), as_of, today)
        if sf and as_of < 0 and len(s) >= 2:
            release["soFar"] = {"mine": round(math.log(price / float(s[0][1])), 4), "typical": round(sf["mid"], 4), "lo": round(sf["lo"], 4), "hi": round(sf["hi"], 4), "n": sf["n"]}
        if o["dip"]:
            release["dip"] = {k: round(v, 4) if k != "n" else v for k, v in o["dip"].items()}
        if o["rise"]:
            release["rise"] = {k: round(v, 4) if k != "n" else v for k, v in o["rise"].items()}
        rows.append({"itemKey": key, "basisAud": round(price, 2), "horizons": horizons, "release": release, "advice": advice(stage, as_of, o["points"], o["dip"], o["rise"]), "hist": [[d, round(p, 2)] for d, p in s[-60:]]})
    return rows


# ------------------------------------------------------------------ command line


def main(argv: list[str]) -> int:
    import harness as h
    from meta import load_meta

    data = Path(argv[0])
    meta = load_meta(data / "products.csv")
    series = h.only_sealed(h.load_series(data / "sealed_prices.csv", data / "fx.csv", clean=True), meta)
    cat = argv[argv.index("--category") + 1] if "--category" in argv else "3"
    pool_all = analogs(series, meta, cat)
    print(f"{len(pool_all)} past products with a preorder window, {len({a.group for a in pool_all})} sets")
    if "--honest" in argv:
        print("\nOut of sample: widening chosen without the set being scored, one forecast day (45 days before release)")
        print("\n".join(summarise(heldout(pool_all))))
        lh = label_hit_rate(pool_all)
        print("\nPreorder labels, 45 days out. Each line: share that came true, over how many releases")
        print(f"  flagged 'likely to dip':  fell by release day {lh['flagged_down_fell']}   (all products fell: {lh['all_fell']})")
        print(f"  flagged 'likely to rise': rose by release day {lh['flagged_up_rose']}")
        return 0
    if "--backtest" in argv:
        print("\nLeave-one-set-out backtest, widening (low, high) =", (WIDEN_LO, WIDEN_HI))
        print("\n".join(summarise(backtest(pool_all))))
        if "--calibrate" in argv:
            for k_, (b, a) in calibrate(pool_all).items():
                print(f"  widening {k_}: below the range {b:.0%}, above it {a:.0%}")
        return 0
    kind, as_of = argv[1], int(argv[2])
    price = float(argv[argv.index("--price") + 1]) if "--price" in argv else 100.0
    o = outlook(pool_all, kind, int("--special" in argv), as_of, max(s[-1][0] for s in series.values() if s) and _ord(max(s[-1][0] for s in series.values() if s)), price)
    if not o:
        print("not enough comparable releases")
        return 1
    for t, p in sorted(o["points"].items()):
        print(f"release{t:+4d}d: A${price * math.exp(p['lo']):.0f} to A${price * math.exp(p['hi']):.0f}, typically A${price * math.exp(p['mid']):.0f}  ({p['pBelow']:.0%} lower than now, {p['n']} releases, {p['how']})")
    if o["dip"]:
        d = o["dip"]
        print(f"low point: typically {(math.exp(d['mid']) - 1) * 100:+.0f}% from now, about {d['day']:.0f} days after release ({d['n']} releases)")
    if o["rise"]:
        r = o["rise"]
        print(f"from that low, a year after release: typically {(math.exp(r['mid']) - 1) * 100:+.0f}%; {r['pSpike']:.0%} spiked 1.5x or more ({r['n']} releases)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
