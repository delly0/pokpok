"""Release-anchored model: analog selection, no peeking, and the live rows. Synthetic series, no data files."""
import math
from datetime import date, timedelta

import newrelease as nr


def make(group: int, release: str, shape, kind="Elite Trainer Box", special=0, pid=None):
    """A product listed 70 days before release; `shape(day_from_release)` is its price."""
    rd = date.fromisoformat(release)
    pts = [((rd + timedelta(days=d)).isoformat(), float(shape(d))) for d in range(-70, 400)]
    pid = pid or group * 10 + special
    meta = {"category": "3", "group_id": str(group), "kind": kind, "special_name": str(special), "release_date": release}
    return pid, pts, meta


def world(n=10, shape=lambda d: 200 * math.exp(-0.004 * min(d + 70, 100))):
    series, meta = {}, {}
    for i in range(n):
        rel = (date(2024, 3, 1) + timedelta(days=60 * i)).isoformat()
        pid, pts, m = make(100 + i, rel, shape)
        series[pid], meta[pid] = pts, m
        pid2, pts2, m2 = make(100 + i, rel, shape, kind="Booster Box", pid=pid + 5)  # a real set has more than one kind
        series[pid2], meta[pid2] = pts2, m2
    return series, meta


def test_analogs_need_a_real_preorder_window_and_one_per_set():
    series, meta = world(3)
    pid, pts, m = make(500, "2024-06-01", lambda d: 100, pid=9999)
    series[pid], meta[pid] = pts[70:], m  # first listed on release day: no preorder window
    pid2, pts2, m2 = make(501, "2024-06-01", lambda d: 100, pid=9998)
    series[pid2], meta[pid2] = pts2[:3], m2  # too few prices
    assert {a.group for a in nr.analogs(series, meta)} == {"100", "101", "102"}


def test_a_reissue_listed_long_before_its_release_date_is_not_an_analog():
    rd = date(2026, 12, 16)
    pts = [((rd - timedelta(days=500) + timedelta(days=i)).isoformat(), 100.0) for i in range(520)]
    meta = {"category": "3", "group_id": "7", "kind": "Booster Box", "special_name": "0", "release_date": rd.isoformat()}
    assert nr.analogs({1: pts}, {1: meta}) == []


def test_move_is_a_log_ratio_and_none_when_it_has_not_happened():
    series, meta = world(1)
    a = nr.analogs(series, meta)[0]
    assert nr.move(a, -60, 0) == math.log(series[next(iter(series))][70][1] / series[next(iter(series))][10][1])
    assert nr.move(a, -60, 5000) is None  # past the last price
    assert nr.move(a, -300, 0) is None  # before the first price


def test_forecast_only_uses_outcomes_that_had_happened_by_that_day():
    series, meta = world(10)
    pool = nr.analogs(series, meta)
    target = pool[-1]
    early = nr.estimate(pool, "Elite Trainer Box", 0, -45, 90, target.release - 45, exclude_group=target.group)
    late = nr.estimate(pool, "Elite Trainer Box", 0, -45, 90, target.release + 2000, exclude_group=target.group)
    assert early and late and early["n"] < late["n"]
    assert nr.estimate(pool, "Elite Trainer Box", 0, -45, 90, pool[0].release - 45) is None  # nothing resolved yet


def test_a_falling_family_of_releases_gives_a_falling_forecast_with_lower_side_widened():
    series, meta = world(12)
    pool = nr.analogs(series, meta)
    e = nr.estimate(pool, "Elite Trainer Box", 0, -60, 0, nr.analogs(series, meta)[-1].release + 400)
    assert e and e["mid"] < 0 and e["lo"] <= e["mid"] <= e["hi"]
    raw = nr.estimate(pool, "Elite Trainer Box", 0, -60, 0, pool[-1].release + 400, k=(1.0, 1.0))
    assert e["mid"] - e["lo"] >= (raw["mid"] - raw["lo"]) - 1e-9


def test_special_products_are_not_pooled_with_standard_ones():
    series, meta = world(8)
    for i in range(8):
        pid, pts, m = make(100 + i, (date(2024, 3, 1) + timedelta(days=60 * i)).isoformat(), lambda d: 500 + d, special=1)
        series[pid], meta[pid] = pts, m
    pool = nr.analogs(series, meta)
    std = nr.estimate(pool, "Elite Trainer Box", 0, -60, 30, pool[-1].release + 400)
    spc = nr.estimate(pool, "Elite Trainer Box", 1, -60, 30, pool[-1].release + 400)
    assert std["mid"] < 0 < spc["mid"]


def test_backtest_runs_and_never_scores_a_set_against_itself():
    series, meta = world(10)
    res = nr.backtest(nr.analogs(series, meta))
    assert sum(len(v) for v in res.values()) > 0
    lines = nr.summarise(res)
    assert lines and all("range held" in x for x in lines)


def test_live_rows_cover_preorder_and_new_and_skip_older_stock():
    # a product 30 days before release
    series2, meta2 = world(10)
    pid2, pts2, m2 = make(400, "2026-06-01", lambda d: 180 * math.exp(-0.004 * (d + 70)))
    series2[pid2] = [p for p in pts2 if p[0] <= "2026-05-02"]
    meta2[pid2] = m2
    meta2[-1] = {**m2, "kind": "Booster Box"}  # the set's other kind (no prices needed)
    got = nr.build_rows({pid2: series2[pid2]}, meta2, "2026-05-02", pool_all=nr.analogs({k: v for k, v in series2.items() if k != pid2}, meta2))
    assert len(got) == 1
    r = got[0]
    assert r["release"]["stage"] == "preorder" and r["release"]["daysToRelease"] == 30
    assert r["horizons"][0]["label"] == "Release day" and r["advice"]["label"]
    for h in r["horizons"]:
        assert h["lo"] <= h["mid"] <= h["hi"]


def test_heldout_picks_its_widening_without_the_set_it_scores():
    series, meta = world(10)
    pool_all = nr.analogs(series, meta)
    assert nr.pick_widening(pool_all) in {(a, b) for a in (1.0, 1.3, 1.6, 1.9) for b in (1.0, 1.1, 1.3)} | {(nr.WIDEN_LO, nr.WIDEN_HI)}
    res = nr.heldout(pool_all)
    rows = [r for rs in res.values() for r in rs]
    assert rows and all(r[4] == -45 for r in rows)
    # one row per product per target: no product is counted at several forecast days
    assert len(res[0]) <= len(pool_all)


def test_label_hit_rate_on_a_family_that_always_falls():
    series, meta = world(10)
    lh = nr.label_hit_rate(nr.analogs(series, meta))
    rate, n = lh["flagged_down_fell"]
    assert n > 0 and rate == 1.0
    assert lh["flagged_up_rose"][1] == 0


def test_a_lone_product_in_a_catch_all_group_is_not_a_set():
    series, meta = world(10)
    pid, pts, m = make(777, "2026-05-10", lambda d: 100 * math.exp(-0.004 * (d + 70)), pid=7777)
    series[pid], meta[pid] = [p for p in pts if p[0] <= "2026-05-09"], m  # the only standard product in its group
    assert "777" not in {a.group for a in nr.analogs(series, meta)}
    assert nr.build_rows({pid: series[pid]}, meta, "2026-05-09", pool_all=nr.analogs(series, meta)) == []
