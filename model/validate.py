"""Honest testing and self-adjusting ranges.

What this adds to the walk-forward tests:

  locked period   forecasts made from LOCK_FROM onward are never used to choose anything. Settings are fixed in advance
                  and the locked period is only read.
  self-adjusting ranges   the 10-90 range starts from a conformal widening (using the newest forecasts whose outcome is
                  known) and then nudges its own miss rate towards 20% after every batch of forecasts that resolves
                  (adaptive conformal inference, Gibbs and Candes 2021). The 3-month delay before a forecast can be
                  checked is respected: only resolved forecasts ever feed back. Nothing is tuned by hand.
  odds tested     "said 70% rise, got what" for the chance of rising and of covering selling fees.
  error bars      forecasts overlap in time and move together, so every score gets a margin from resampling whole
                  blocks of forecast dates, not single products.

    python model/validate.py data/seed [--facts data/seed/facts.csv]
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

import drivers as d
import harness as h
import trees
from meta import load_meta

LOCK_FROM = "2026-05-01"  # the last stretch of history, only ever read
GAMMA = 0.05  # how fast the miss-rate correction moves, fixed in advance (published guidance is 0.005 to 0.05)
TARGET_MISS = 0.2
BINS = [(0.0, 0.5), (0.5, 0.7), (0.7, 0.9), (0.9, 0.97), (0.97, 1.01)]


def quantile_shift(scores: np.ndarray | None, alpha: float) -> float:
    if scores is None or len(scores) == 0:
        return 0.0
    k = min(len(scores) - 1, math.ceil((len(scores) + 1) * (1 - alpha)) - 1)
    return float(np.sort(scores)[max(k, 0)])


class TreeBase:
    def __init__(self, signals: list[str], opts: dict):
        self.signals, self.opts = signals, opts

    def fit(self, rows, kinds, key):
        y = np.array([r[key] for r in rows])
        lo, hi = np.percentile(y, [1, 99])
        return trees.fit_trees(trees.matrix(rows, kinds, self.signals), np.clip(y, lo, hi), len(self.signals), 300, trees.constraints(self.signals) if self.opts["mono"] else None, self.opts["bag"])

    def predict(self, model, rows, kinds):
        return np.sort(np.stack([model[t].predict(trees.matrix(rows, kinds, self.signals)) for t in d.Q], axis=1), axis=1)

    def spread_of_misses(self, model, rows, kinds, key):
        return np.array([r[key] for r in rows]) - self.predict(model, rows, kinds)[:, 1]  # how far the middle was off, for the odds


class SplitBase(TreeBase):
    """Each move = the market-wide part (the median move of every product forecast on the same date) + the product's
    own part. Trees learn only the product part, which has thousands of independent samples. The market part has about
    30 independent dates, so it is not modelled: it is the long-run median of past market moves (`recent_days` None), or
    the median over the newest `recent_days` of resolved dates."""

    def __init__(self, signals: list[str], opts: dict, recent_days: int | None = None):
        super().__init__(signals, opts)
        self.recent_days = recent_days

    def fit(self, rows, kinds, key):
        by: dict[str, list[float]] = {}
        for r in rows:
            by.setdefault(r["origin"], []).append(r[key])
        market = {o: float(np.median(v)) for o, v in by.items()}
        newest = max(market)
        use = [o for o in market if self.recent_days is None or h.days_between(newest, o) <= self.recent_days]
        m_hat = float(np.median([market[o] for o in use]))
        part = [{**r, key + "_own": r[key] - market[r["origin"]]} for r in rows]
        model = super().fit(part, kinds, key + "_own")
        return {"trees": model, "market": m_hat}

    def predict(self, model, rows, kinds):
        return super().predict(model["trees"], rows, kinds) + model["market"]


class PooledBase:
    """What the same kind of product did before, as percentiles. Fits to the rows it is given; needs no features."""

    def fit(self, rows, kinds, key):
        by: dict[str, list[float]] = {}
        for r in rows:
            by.setdefault(r["kind"], []).append(r[key])
        allv = np.array([r[key] for r in rows])
        return {"all": allv, **{k: np.array(v) for k, v in by.items() if len(v) >= 200}}

    def predict(self, model, rows, kinds):
        q = {k: np.percentile(v, [10, 50, 90]) for k, v in model.items()}
        return np.stack([q.get(r["kind"], q["all"]) for r in rows])

    def spread_of_misses(self, model, rows, kinds, key):
        return None


class Calibrated:
    def __init__(self, table: dict, hname: str, hd: int, base, alpha0: float = TARGET_MISS, gamma: float = GAMMA, refit_every: int = 3, cal_days: int = 120, min_fit: int = 500, min_cal: int = 300, refit_on_all: bool = False, recenter: bool = False, iso_min: int = 1000):
        self.rows, self.kinds, self.key, self.hd, self.base = table["rows"], table["kinds"], "y_" + hname, hd, base
        self.alpha = {"premium": alpha0, "other": alpha0}
        self.alpha0, self.gamma, self.refit_every, self.cal_days, self.min_fit, self.min_cal = alpha0, gamma, refit_every, cal_days, min_fit, min_cal
        self.refit_on_all, self.recenter, self.iso_min, self.bias = refit_on_all, recenter, iso_min, 0.0
        self.pairs: dict[str, tuple[list, list]] = {"pup": ([], []), "pfee": ([], [])}
        self.iso: dict[str, object] = {}
        self.model = None
        self.scores: dict[str, np.ndarray] = {}
        self.resid = None
        self.fit_y: dict[str, np.ndarray] = {}
        self.by_origin: dict[str, list[dict]] = {}
        self.learned: set[str] = set()

    def learn(self, o: str) -> None:
        """Feed back the miss rate of every earlier batch of forecasts whose outcome is now known."""
        for o2 in sorted(self.by_origin):
            if o2 in self.learned or h.add_days(o2, self.hd) > o:
                continue
            self.learned.add(o2)
            self._collect(o2)
            for g in self.alpha:
                rs = [x for x in self.by_origin[o2] if trees.group_of(x["kind"]) == g]
                if len(rs) >= 20:
                    miss = float(np.mean([not (x["p"][0] <= x["y"] <= x["p"][2]) for x in rs]))
                    self.alpha[g] = min(0.6, max(0.01, self.alpha[g] + self.gamma * (self.alpha0 - miss)))

    def _collect(self, o2: str) -> None:
        """Resolved forecasts become the examples the odds are corrected from."""
        import forecast
        from sklearn.isotonic import IsotonicRegression

        fee = -math.log(1 - forecast.SELL_FEE)
        for x in self.by_origin[o2]:
            self.pairs["pup"][0].append(x["pup"])
            self.pairs["pup"][1].append(float(x["y"] > 0))
            self.pairs["pfee"][0].append(x["pfee"])
            self.pairs["pfee"][1].append(float(x["y"] > fee))
        self.iso = {}
        for k, (xs, ys) in self.pairs.items():
            if len(xs) >= self.iso_min:
                self.iso[k] = IsotonicRegression(y_min=0.0, y_max=1.0, out_of_bounds="clip").fit(xs, ys)

    def refit(self, o: str) -> bool:
        cutoff = h.add_days(o, -self.hd)
        known = [r for r in self.rows if r["origin"] <= cutoff and not math.isnan(r[self.key])]
        cal_from = h.add_days(cutoff, -self.cal_days)
        fit = [r for r in known if r["origin"] <= cal_from]
        cal = [r for r in known if r["origin"] > cal_from]
        if len(fit) < self.min_fit:
            fit, cal = known, []
        if len(fit) < self.min_fit:
            return False
        self.model = self.base.fit(fit, self.kinds, self.key)
        self.scores, self.resid, self.bias = {}, None, 0.0
        if len(cal) >= self.min_cal:
            P = self.base.predict(self.model, cal, self.kinds)
            yc = np.array([r[self.key] for r in cal])
            if self.recenter:  # the newest resolved forecasts show whether the middle has been running high or low
                self.bias = float(np.median(yc - P[:, 1]))
                P = P + self.bias
            sc = np.maximum(P[:, 0] - yc, yc - P[:, 2])
            g = np.array([trees.group_of(r["kind"]) for r in cal])
            self.scores["all"] = sc
            for name in self.alpha:
                if (g == name).sum() >= 100:
                    self.scores[name] = sc[g == name]
            self.resid = self.base.spread_of_misses(self.model, cal, self.kinds, self.key)
            if self.resid is not None and self.recenter:
                self.resid = self.resid - self.bias
        if self.refit_on_all:  # ranges were checked against older data; predictions use everything resolved
            fit = known
            self.model = self.base.fit(fit, self.kinds, self.key)
        self.fit_y = {"all": np.array([r[self.key] for r in fit])}
        for k in {r["kind"] for r in fit}:
            v = np.array([r[self.key] for r in fit if r["kind"] == k])
            if len(v) >= 200:
                self.fit_y[k] = v
        return True

    def predict(self, rows: list[dict]):
        import forecast

        P = self.base.predict(self.model, rows, self.kinds) + self.bias
        sh = np.array([quantile_shift(self.scores.get(trees.group_of(r["kind"]), self.scores.get("all")), self.alpha[trees.group_of(r["kind"])]) for r in rows])
        P = P.copy()
        P[:, 0] -= sh
        P[:, 2] += sh
        fee = -math.log(1 - forecast.SELL_FEE)
        if self.resid is not None:  # moves = predicted middle plus the recent misses of the middle
            M = P[:, 1][:, None] + self.resid[None, :]
            pup, pfee = (M > 0).mean(1), (M > fee).mean(1)
        else:  # moves = what the same kind did before
            pup = np.array([float(np.mean(self.fit_y.get(r["kind"], self.fit_y["all"]) > 0)) for r in rows])
            pfee = np.array([float(np.mean(self.fit_y.get(r["kind"], self.fit_y["all"]) > fee)) for r in rows])
        pup_c = self.iso["pup"].predict(pup) if "pup" in self.iso else pup
        pfee_c = self.iso["pfee"].predict(pfee) if "pfee" in self.iso else pfee
        return P, pup, pfee, pup_c, pfee_c

    def run(self) -> list[dict]:
        out: list[dict] = []
        for i, o in enumerate(sorted({r["origin"] for r in self.rows})):
            test = [r for r in self.rows if r["origin"] == o and not math.isnan(r[self.key])]
            if not test:
                continue
            self.learn(o)
            if (self.model is None or i % self.refit_every == 0) and not self.refit(o) and self.model is None:
                continue
            P, pup, pfee, pup_c, pfee_c = self.predict(test)
            for r, p, u, f, uc, fc in zip(test, P, pup, pfee, pup_c, pfee_c):
                x = {"origin": o, "pid": r["pid"], "kind": r["kind"], "last": r["last"], "age_band": r["age_band"], "y": r[self.key], "p": p, "pup": float(u), "pfee": float(f), "pup_c": float(uc), "pfee_c": float(fc), "train": 0.0}
                out.append(x)
                self.by_origin.setdefault(o, []).append(x)
        return out

    def forecast_now(self, now_rows: list[dict], latest: str):
        """Live use: learn from everything resolved by `latest`, refit on it, and forecast today's rows."""
        self.run()
        self.learn(latest)
        if not self.refit(latest):
            return None
        return self.predict(now_rows)


# ---- scoring with error bars -------------------------------------------------------------------------------------

def per_origin(preds: list[dict], fn) -> tuple[list[str], np.ndarray]:
    origins = sorted({r["origin"] for r in preds})
    by = {o: [r for r in preds if r["origin"] == o] for o in origins}
    return origins, np.array([fn(by[o]) for o in origins], dtype=float)


BLOCK = 3  # forecast dates per resampled block: about 100 days of overlap, so 3 at the 30 day step, 14 at weekly


def boot(sums: np.ndarray, ratio, reps: int = 400, block: int | None = None, seed: int = 0) -> tuple[float, float, float]:
    """Point value and 90% margin, resampling blocks of consecutive forecast dates (they overlap and move together)."""
    block = block or BLOCK
    point = ratio(sums.sum(0))
    n = len(sums)
    if n < 2 * block:
        return point, float("nan"), float("nan")
    rng = np.random.default_rng(seed)
    vals = []
    for _ in range(reps):
        starts = rng.integers(0, n - block + 1, math.ceil(n / block))
        idx = np.concatenate([np.arange(s, s + block) for s in starts])[:n]
        vals.append(ratio(sums[idx].sum(0)))
    return point, float(np.percentile(vals, 5)), float(np.percentile(vals, 95))


def loss_of(r) -> float:
    return float(d.pin(0.5, np.array([r["y"]]), np.array([r["p"][1]]))[0])


def split(preds: list[dict]) -> dict[str, list[dict]]:
    return {"earlier": [r for r in preds if r["origin"] < LOCK_FROM], "locked": [r for r in preds if r["origin"] >= LOCK_FROM], "all": preds}


def cover_row(preds: list[dict], premium: bool | None = None) -> str:
    rs = [r for r in preds if premium is None or (trees.group_of(r["kind"]) == "premium") == premium]
    if not rs:
        return "n/a"
    _, s = per_origin(rs, lambda b: [sum(r["p"][0] <= r["y"] <= r["p"][2] for r in b), len(b)])
    p, lo, hi = boot(s, lambda t: t[0] / t[1])
    return f"{p:.0%} ({lo:.0%} to {hi:.0%})" if lo == lo else f"{p:.0%} (too few dates for a margin)"


def gain_row(preds: list[dict], base: list[dict], vs: str = "the plain average") -> str:
    bl = {(r["origin"], r["pid"]): loss_of(r) for r in base}
    rs = [(r, bl[(r["origin"], r["pid"])]) for r in preds if (r["origin"], r["pid"]) in bl]
    if not rs:
        return "n/a"
    origins = sorted({r["origin"] for r, _ in rs})
    by = {o: [(r, b) for r, b in rs if r["origin"] == o] for o in origins}
    s = np.array([[sum(loss_of(r) - b for r, b in by[o]), sum(loss_of(r) for r, _ in by[o]), len(by[o])] for o in origins])
    p, lo, hi = boot(s, lambda t: (t[0] / t[2]) / (t[1] / t[2]))
    verdict = "no clear gain" if lo != lo or lo <= 0 <= hi else ("better" if hi < 0 else "worse")
    return f"{p:+.1%} error vs {vs} ({lo:+.1%} to {hi:+.1%}): {verdict}" if lo == lo else f"{p:+.1%} (too few dates for a margin)"


def reliability(preds: list[dict], field: str, truth) -> tuple[list[str], bool]:
    lines, ok = [], True
    for lo, hi in BINS:
        rs = [r for r in preds if lo <= r[field] < hi]
        if len(rs) < 200:
            continue
        said, got = float(np.mean([r[field] for r in rs])), float(np.mean([truth(r) for r in rs]))
        pas = abs(said - got) <= 0.05
        ok &= pas
        lines.append(f"      said {said:4.0%}  got {got:4.0%}  n={len(rs):6d}  {'ok' if pas else 'OFF by ' + format(abs(said - got) * 100, '.0f') + ' points'}")
    return lines, ok and bool(lines)


def buy_below_check(preds: list[dict]) -> str:
    """Paying exactly the buy-below price breaks even when the price ends at or above the expected middle: about half the time."""
    if not preds:
        return "n/a"
    return f"{np.mean([r['y'] >= r['p'][1] for r in preds]):.0%} of buyers at the buy-below price came out ahead (about 50% means it is honest; to be 80% sure pay the 10th-percentile price instead)"


def report(name: str, hname: str, preds: list[dict], base: list[dict] | None) -> dict:
    import forecast

    fee = -math.log(1 - forecast.SELL_FEE)
    print(f"\n  [{name}]")
    gates = {}
    for label, sub in split(preds).items():
        if not sub:
            continue
        s = d.score(sub)
        print(f"    {label:8s} n={len(sub):6d}  error {s[0]:.4f}   covers {cover_row(sub)}   boxes/ETBs/bundles {cover_row(sub, True)}   others {cover_row(sub, False)}")
        if base is not None and label in ("earlier", "locked"):
            print(f"             {gain_row(sub, [r for r in base if (r['origin'] < LOCK_FROM) == (label == 'earlier')])}")
        gates[label] = {"loss": s[0], "cover": s[1]}
    lk = split(preds)["locked"]
    if lk:
        for field, truth, what in (("pup", lambda r: r["y"] > 0, "chance of rising"), ("pfee", lambda r: r["y"] > fee, "chance of covering selling fees")):
            _, raw_ok = reliability(preds, field, truth)
            lines, ok = reliability(preds, field + "_c", truth)
            print(f"    odds check, {what} (all dates): raw {'PASS' if raw_ok else 'FAIL'}; corrected from resolved forecasts {'PASS' if ok else 'FAIL'}")
            for ln in lines:
                print(ln)
            gates[field] = ok
        print("    " + buy_below_check(lk))
    return gates


def main(argv: list[str]) -> int:
    import facts as fmod

    data = Path(argv[0])
    facts = fmod.load(Path(argv[argv.index("--facts") + 1])) if "--facts" in argv else None
    meta = load_meta(data / "products.csv")
    series = h.only_sealed(h.load_series(data / "sealed_prices.csv", data / "fx.csv", clean=True), meta)
    import cards as cmod

    cards = cmod.load(Path(argv[argv.index("--cards") + 1])) if "--cards" in argv else None
    rates = cmod.load_fx(data / "fx.csv") if cards else None
    global BLOCK
    step = int(argv[argv.index("--step") + 1]) if "--step" in argv else 30
    BLOCK = max(3, round(100 / step))
    table = d.build_table(series, meta, step=step, facts=facts, cards=cards, rates=rates)
    d.GROUPS["kind"] = []
    opts = trees.ARMS["+ group calibration"]
    sig = trees.signal_list(opts["events"], facts is not None)
    print(f"{len(series)} products, {len(table['rows'])} forecast rows. Locked period: forecasts from {LOCK_FROM} on (read only, nothing chosen on it).")
    summary = {}
    for hname, hd in d.HORIZONS.items():
        print(f"\n=== {hname}")
        plain_preds = trees.pooled_walk_forward(table, hname, hd)  # the live 6 and 12 month method, and the fair baseline
        runs = {}
        if hname == "3 months":
            runs["trees, fixed 0.20 (the original setting)"] = Calibrated(table, hname, hd, TreeBase(sig, opts), gamma=0.0, alpha0=0.2).run()
            runs["trees, fixed 0.15 (tuned on this data)"] = Calibrated(table, hname, hd, TreeBase(sig, opts), gamma=0.0, alpha0=0.15).run()
            runs["trees, self-adjusting (candidate)"] = Calibrated(table, hname, hd, TreeBase(sig, opts)).run()
            runs["trees, self-adjusting + recentred (candidate)"] = Calibrated(table, hname, hd, TreeBase(sig, opts), recenter=True).run()
            if cards:
                runs["trees + card values, recentred (test)"] = Calibrated(table, hname, hd, TreeBase(trees.signal_list(opts["events"], facts is not None, True), opts), recenter=True).run()
            runs["trees + sibling momentum, recentred (test)"] = Calibrated(table, hname, hd, TreeBase(trees.signal_list(opts["events"], facts is not None, False, trees.SIBLING_SIGNALS), opts), recenter=True).run()
            if cards:
                runs["trees + sibling + chase-card momentum, recentred (test)"] = Calibrated(table, hname, hd, TreeBase(trees.signal_list(opts["events"], facts is not None, False, trees.SIBLING_SIGNALS + trees.CHASE_MOMENTUM), opts), recenter=True).run()
            runs["trees on the product part + long-run market, recentred (test)"] = Calibrated(table, hname, hd, SplitBase(sig, opts), recenter=True).run()
            runs["trees on the product part + recent market (120 days), recentred (test)"] = Calibrated(table, hname, hd, SplitBase(sig, opts, 120), recenter=True).run()
        runs["plain ranges, fixed (what 6 and 12 months use today)"] = plain_preds
        runs["plain ranges, self-adjusting (candidate)"] = Calibrated(table, hname, hd, PooledBase(), refit_on_all=True).run()
        if hname == "3 months":
            three = runs
        for name, preds in runs.items():
            summary[(hname, name)] = report(name, hname, preds, None if preds is plain_preds else plain_preds)
    if cards:
        a, b = three["trees + card values, recentred (test)"], three["trees, self-adjusting + recentred (candidate)"]
        print("\n=== DO CARD VALUES HELP? (3 months, card-value trees against the same trees without them)")
        for label, keep in (("all products", lambda r: True), ("boxes, ETBs, bundles", lambda r: trees.group_of(r["kind"]) == "premium"), ("others", lambda r: trees.group_of(r["kind"]) != "premium")):
            fa, fb = [r for r in a if keep(r)], [r for r in b if keep(r)]
            print(f"  {label:22s} {gain_row(fa, fb, "the same trees without it").strip()}")
    print("\n=== DO COMMUNITY-STYLE SIGNALS HELP? (3 months, against the same trees without them, both recentred)")
    base0 = three["trees, self-adjusting + recentred (candidate)"]
    for name in [n for n in three if "momentum" in n]:
        print(f"  {name}")
        for label, keep in (("all products", lambda r: True), ("boxes, ETBs, bundles", lambda r: trees.group_of(r["kind"]) == "premium"), ("locked period (from " + LOCK_FROM + ")", lambda r: r["origin"] >= LOCK_FROM)):
            fa, fb = [r for r in three[name] if keep(r)], [r for r in base0 if keep(r)]
            print(f"    {label:34s} {gain_row(fa, fb, 'the same trees without it').strip()}")
    print("\n=== DOES SPLITTING MARKET FROM PRODUCT HELP? (3 months, against trees without the split, both recentred)")
    base3 = three["trees, self-adjusting + recentred (candidate)"]
    for name in [n for n in three if "(test)" in n and "card" not in n and "momentum" not in n]:
        print(f"  {name}")
        for label, keep in (("all products", lambda r: True), ("boxes, ETBs, bundles", lambda r: trees.group_of(r["kind"]) == "premium"), ("locked period (from " + LOCK_FROM + ")", lambda r: r["origin"] >= LOCK_FROM)):
            fa, fb = [r for r in three[name] if keep(r)], [r for r in base3 if keep(r)]
            print(f"    {label:34s} {gain_row(fa, fb, "the same trees without it").strip()}")
    print("\n=== GATES (locked period)")
    for (hname, name), g in summary.items():
        if "candidate" not in name or "locked" not in g or "earlier" not in g:
            continue
        rel = (g["locked"]["loss"] - g["earlier"]["loss"]) / g["earlier"]["loss"]  # one-sided: only getting worse is a warning
        c = g["locked"]["cover"]
        cov = "PASS" if 0.78 <= c <= 0.82 else ("TOO WIDE" if c > 0.82 else "TOO NARROW")
        print(f"  {hname:9s} {name:46s} error no more than 10% worse than earlier: {'PASS' if rel <= 0.1 else 'FAIL'} ({rel:+.0%})   locked range covers 78-82%: {cov} ({c:.0%})   odds: rising {'PASS' if g.get('pup') else 'FAIL'}, fees {'PASS' if g.get('pfee') else 'FAIL'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
