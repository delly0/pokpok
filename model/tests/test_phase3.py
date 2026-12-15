import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import abstain
import analogs
import conformal
import harness as h
import lifecycle
import meta


def test_kind_of_names_standard_products():
    assert meta.kind_of("Delta Reign Elite Trainer Box") == "Elite Trainer Box"
    assert meta.kind_of("Team Rocket Booster Box [1st Edition]") == "Booster Box"
    assert meta.kind_of("Pokemon Center Ultra Premium Collection") == "Ultra Premium Collection"
    assert meta.kind_of("Mystery thing") == "Other"
    assert meta.kind_of("Code Card - Perfect Order Booster Bundle") == "Other"


def test_release_dates_skip_undated_groups():
    g = {"results": [{"groupId": 1, "publishedOn": "2026-09-16T00:00:00"}, {"groupId": 2, "publishedOn": None}]}
    assert meta.release_dates(g) == {1: "2026-09-16"}


def test_aci_widens_after_misses_and_stays_put_when_covered():
    a = conformal.ACI(gamma=0.05)
    assert a.apply(90, 110, 100) == (90, 110)  # no scores yet: no change
    for _ in range(40):
        a.update(90, 110, 130, 100)  # always above the range by 0.2 of price
    assert a.widen_by() > 0.15
    lo, hi = a.apply(90, 110, 100)
    assert lo < 90 and hi > 110
    b = conformal.ACI()
    for _ in range(60):
        b.update(90, 110, 100, 100)  # always inside
    assert b.widen_by() == 0.0 or b.widen_by() < 0.01


def test_aci_restores_coverage_after_a_regime_shift():
    rnd = random.Random(3)
    a = conformal.ACI(gamma=0.03)
    hits = []
    for t in range(1500):
        vol = 0.05 if t < 500 else 0.15  # the market gets three times wilder
        y = 100 * math.exp(rnd.gauss(0, vol))
        lo, hi = 100 * math.exp(-1.28 * 0.05), 100 * math.exp(1.28 * 0.05)  # range sized for the calm period
        wl, wh = a.apply(lo, hi, 100)
        hits.append(wl <= y <= wh)
        a.update(lo, hi, y, 100)
    late = sum(hits[1000:]) / 500
    assert 0.7 <= late <= 0.9


def test_abstain_rules():
    assert abstain.abstain_reason("Pokémon Center Elite Trainer Box", 400, 400, 12)
    assert abstain.abstain_reason("Booster Box", 50, 50)
    assert "no market price" in abstain.abstain_reason("Booster Box", 300, 50)
    assert abstain.abstain_reason("Booster Box", 300, 290, 2)
    assert abstain.abstain_reason("Booster Box", 300, 290, 10, 100) is None


def _world(n=30, days=900):
    rnd = random.Random(5)
    series, m = {}, {}
    for i in range(n):
        rel = h.add_days("2023-06-01", i * 20)
        p, out = 100.0, []
        for k in range(days):
            d = h.add_days("2024-02-08", k)
            if d >= rel:
                age = (k - (0 if rel <= "2024-02-08" else 0))
                out.append((d, round(p, 2)))
                p *= math.exp(0.0006 + 0.004 * rnd.gauss(0, 1))
        series[i] = out
        m[i] = {"product_id": str(i), "name": f"Set {i} Elite Trainer Box", "kind": "Elite Trainer Box", "release_date": rel}
    return series, m


def test_lifecycle_forecaster_runs_and_uses_only_the_past():
    series, m = _world()
    f = lifecycle.make_forecaster(m)
    r = h.evaluate(series, f, 91)
    assert r["n"] > 100
    assert r["coverage_10_90"] is not None and 0.55 <= r["coverage_10_90"] <= 0.99


def test_aci_evaluation_runs_end_to_end():
    series, m = _world(n=20)
    f = lifecycle.make_forecaster(m)
    r = h.evaluate_with_aci(series, f, 91)
    assert r["n"] > 100 and 0.5 <= r["coverage_10_90"] <= 1.0


def test_analogs_return_closest_same_kind_products():
    series, m = _world(n=12)
    ctx = h.Context(series, "2026-06-01")
    out = analogs.analog_outcomes(ctx, m, 0, 91, "2025-01-01", k=5)
    assert 0 < len(out) <= 5 and all("ratio" in x for x in out)
    assert out == sorted(out, key=lambda x: x["age_gap_days"])
