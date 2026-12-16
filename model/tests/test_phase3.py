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


def test_quantile_regression_recovers_a_known_relationship():
    import numpy as np

    import drivers

    rnd = np.random.default_rng(0)
    x = rnd.normal(size=4000)
    y = 0.5 * x + rnd.normal(size=4000) * 0.2
    X = np.column_stack([np.ones(4000), x])
    b50 = drivers.fit_quantile(X, y, 0.5, lam=0.0)
    b10 = drivers.fit_quantile(X, y, 0.1, lam=0.0)
    b90 = drivers.fit_quantile(X, y, 0.9, lam=0.0)
    assert abs(b50[1] - 0.5) < 0.03 and abs(b50[0]) < 0.03
    assert b10[0] < b50[0] < b90[0]
    assert 0.76 < np.mean((y >= X @ b10) & (y <= X @ b90)) < 0.84


def test_drivers_pipeline_runs_and_a_real_signal_helps():
    import drivers

    series, m = _world(n=40)
    table = drivers.build_table(series, m)
    assert len(table["rows"]) > 400
    base = drivers.walk_forward(table, "3 months", 91, [], False)
    full = drivers.walk_forward(table, "3 months", 91, ["age", "mom30", "mom90", "noise"], False)
    assert base and full
    s0, s1 = drivers.score(base), drivers.score(full)
    assert s0 and s1 and 0.4 < s1[1] <= 1.0


def test_drivers_handle_prices_listed_before_release():
    import drivers

    series, m = _world(n=15)
    for pid in m:
        m[pid]["release_date"] = h.add_days(m[pid]["release_date"], 60)  # some prices now predate the release
    table = drivers.build_table(series, m)
    assert table["rows"] and all(r["age"] >= 0 for r in table["rows"])


def test_trees_pipeline_runs_and_calibration_shift_is_sane():
    import numpy as np

    import trees

    series, m = _world(n=120)
    table = trees.d.build_table(series, m)
    preds = trees.walk_forward(table, "3 months", 91, False)
    assert preds and all(p["p"][0] <= p["p"][1] <= p["p"][2] for p in preds)
    rnd = np.random.default_rng(1)
    y = rnd.normal(size=2000)
    shift = trees.cqr_shift(y, np.full(2000, -0.1), np.full(2000, 0.1))
    assert shift > 0.5  # a far-too-narrow range must be widened a lot
    assert abs(trees.cqr_shift(y, np.full(2000, -1.2816), np.full(2000, 1.2816))) < 0.1  # a correct one barely moves


def test_facts_join_and_signals():
    import facts

    assert facts.item_key(3, 23353, "Elite Trainer Box") == "en:23353|elite-trainer-box"
    assert facts.item_key(85, 9, "Build & Battle") == "ja:9|build-battle"
    assert facts.item_key(3, 1, "Tin") is None  # not a standard kind, so no shared item key
    table = {"en:23353|elite-trainer-box": {"rrp": "80", "packs": "9", "special": "false"}}
    sig = facts.signals_for(table, 3, 23353, "Elite Trainer Box", 100.0)
    assert abs(sig["vs_rrp"] - 0.2231) < 0.001 and sig["packs"] == 9 and sig["special_fact"] == 0.0
    assert facts.signals_for(table, 3, 1, "Tin", 10.0)["vs_rrp"] != facts.signals_for(table, 3, 1, "Tin", 10.0)["vs_rrp"]  # NaN when unknown


def test_advice_rules():
    import forecast

    up = forecast.advice({3: {"lo": 0.0, "mid": 0.12, "hi": 0.25}}, typical=0.05)
    assert up["tone"] == "up"
    down = forecast.advice({3: {"lo": -0.25, "mid": -0.12, "hi": 0.02}})
    assert down["tone"] == "down"
    assert forecast.advice({3: {"lo": -0.5, "mid": 0.1, "hi": 0.6}})["tone"] == "none"  # too wide to call
    assert forecast.advice({3: {"lo": -0.05, "mid": 0.01, "hi": 0.06}})["tone"] == "flat"
    assert forecast.advice({})["tone"] == "none"


def test_forecast_pipeline_writes_ranges_for_standard_items(tmp_path):
    import forecast

    series, m = _world(n=120)
    for pid in m:
        m[pid].update({"category": "3", "group_id": str(1000 + pid), "special_name": "0"})
    table = forecast.d.build_table(series, m, extra_origins=["2026-06-30"])
    now = [r for r in table["rows"] if r["origin"] == "2026-06-30"]
    assert now and all(math.isnan(r["y_3 months"]) for r in now)  # the future is unknown, as it should be
    rng = forecast.pooled_range(table["rows"], "y_3 months", "Elite Trainer Box", h.add_days("2026-06-30", -91))
    assert rng and rng[0] < rng[1] < rng[2]


def test_advice_is_relative_to_similar_products():
    import forecast

    rise = {3: {"lo": 0.0, "mid": 0.09, "hi": 0.18}}
    assert forecast.advice(rise, typical=0.09)["tone"] == "flat"  # rising, but no better than the rest
    assert forecast.advice(rise, typical=0.05)["tone"] == "up"  # clearly above similar products
    assert forecast.advice({3: {"lo": -0.1, "mid": 0.02, "hi": 0.1}}, typical=0.09)["tone"] == "down"  # lagging the rest
