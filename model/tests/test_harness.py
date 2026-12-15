import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import harness as h


def walk(start="2024-02-08", days=900, drift=0.0, vol=0.01, seed=1, p0=100.0):
    rnd = random.Random(seed)
    out, p, d = [], p0, start
    for _ in range(days):
        out.append((d, round(p, 2)))
        p *= math.exp(drift + vol * rnd.gauss(0, 1))
        d = h.add_days(d, 1)
    return out


def test_pinball_penalises_the_right_side():
    assert abs(h.pinball(0.9, 110, 100) - 9.0) < 1e-9
    assert abs(h.pinball(0.9, 90, 100) - 1.0) < 1e-9
    assert h.pinball(0.5, 100, 100) == 0


def test_quantile_interpolates():
    assert h.quantile([1, 2, 3, 4], 0.5) == 2.5
    assert h.quantile([1, 2, 3, 4], 0.0) == 1


def test_context_never_sees_the_future():
    s = {1: walk()}
    ctx = h.Context(s, "2024-06-01")
    assert max(d for d, _ in ctx.known[1]) <= "2024-06-01"
    # returns used for spread must have finished by the origin
    assert all(math.isfinite(r) for r in ctx.pooled_log_returns(91))


def test_flat_forecast_is_exact_for_a_flat_price():
    flat = {1: [(h.add_days("2024-02-08", i), 50.0) for i in range(600)]}
    r = h.evaluate(flat, h.naive_flat, 91)
    assert r["n"] > 0 and r["pinball"][0.5] == 0 and r["coverage_10_90"] == 1


def test_spread_forecast_covers_close_to_its_target_on_a_random_walk():
    series = {i: walk(seed=i, vol=0.012) for i in range(25)}
    r = h.evaluate(series, h.naive_with_spread, 91)
    assert r["n"] > 200
    assert 0.65 <= r["coverage_10_90"] <= 0.95  # nominal 80%


def test_drift_baseline_beats_no_change_when_prices_trend_up():
    series = {i: walk(seed=i, drift=0.002, vol=0.005) for i in range(15)}
    flat = h.evaluate(series, h.naive_flat, 182)
    drift = h.evaluate(series, h.pooled_drift, 182)
    assert drift["pinball"][0.5] < flat["pinball"][0.5]


def test_coverage_report_counts_products_with_enough_history():
    series = {1: walk(days=900), 2: walk(days=200)}
    rep = h.coverage_report(series)
    assert rep["3 months"] == 2 and rep["1 year"] == 1 and rep["18 months"] == 1


def test_load_series_converts_to_aud_and_skips_blank_prices(tmp_path):
    (tmp_path / "s.csv").write_text(
        "date,category,group_id,product_id,subtype,lowPrice,midPrice,highPrice,marketPrice,directLowPrice\n"
        "2024-02-08,3,1,7,Normal,,,,100,\n2024-02-09,3,1,7,Normal,,,,,\n2024-02-10,3,1,7,Normal,,,,110,\n"
    )
    (tmp_path / "fx.csv").write_text("date,aud_per_usd\n2024-02-08,1.5\n2024-02-09,1.5\n2024-02-10,1.6\n")
    s = h.load_series(tmp_path / "s.csv", tmp_path / "fx.csv")
    assert s[7] == [("2024-02-08", 150.0), ("2024-02-10", 176.0)]


def test_cleaning_removes_a_one_day_spike_and_keeps_a_lasting_move():
    import clean

    def rows(prices, lows=None):
        return [{"date": h.add_days("2025-01-01", i), "market": p, "low": (lows or prices)[i], "group": 1} for i, p in enumerate(prices)]

    spike = [100] * 10 + [300] + [100] * 10
    s, f = clean.clean_product(rows(spike, [100] * 21), {})
    assert [p for _, p in s][10] == 100 and len(f) == 1 and f[0]["why"] == "market-only jump"
    lasting = [100] * 10 + [300] * 10
    s2, _ = clean.clean_product(rows(lasting, lasting), {})
    assert [p for _, p in s2][-1] == 300  # the cheapest listing moved too, so it is real


def test_cleaning_keeps_a_jump_when_the_whole_set_moves():
    import clean

    prods = {i: [{"date": h.add_days("2025-01-01", k), "market": 100.0 if k < 10 else 200.0, "low": None, "group": 7} for k in range(14)] for i in range(5)}
    series, report = clean.clean_all(prods)
    assert not report and series[0][10][1] == 200.0


def test_cleaning_flags_an_absurd_price():
    import clean

    r = [{"date": h.add_days("2025-01-01", i), "market": 50.0 if i != 6 else 100000.0, "low": None, "group": 1} for i in range(12)]
    s, f = clean.clean_product(r, {})
    assert s[6][1] == 50.0 and f[0]["why"] == "absurd"


def test_only_sealed_drops_cards_and_unknown_kinds():
    series = {1: walk(), 2: walk(seed=2), 3: walk(seed=3), 4: walk(seed=4)}
    meta = {1: {"kind": "Elite Trainer Box"}, 2: {"kind": "Other"}, 3: {"kind": "Case"}}
    assert set(h.only_sealed(series, meta)) == {1}
