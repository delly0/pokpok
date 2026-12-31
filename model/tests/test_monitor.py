import monitor as m


def row(mid=0.07, label="No clear edge either way", lo=0.0, hi=0.15):
    return {"itemKey": "x", "horizons": [{"months": 3, "lo": lo, "mid": mid, "hi": hi}], "advice": {"label": label}}


def log(rows, asof="2026-12-17"):
    return {"asOf": asof, "rows": rows}


def test_healthy_run_is_quiet():
    a = log([row() for _ in range(100)])
    assert m.check_daily(a, "2026-12-18", a) == []


def test_each_failure_is_named():
    prev = log([row() for _ in range(100)])
    assert m.check_daily(log([]), "2026-12-18") == ["No forecasts were produced."]
    assert any("stops at" in p for p in m.check_daily(log([row()] * 100, "2026-12-01"), "2026-12-18"))
    assert any("out of order" in p for p in m.check_daily(log([row(lo=0.2)] * 100), "2026-12-18"))
    assert any("yesterday" in p for p in m.check_daily(log([row()] * 50), "2026-12-18", prev))
    assert any("moved from" in p for p in m.check_daily(log([row(mid=0.2)] * 100), "2026-12-18", prev))
    mixed = log([row(label="Good time to buy")] * 60 + [row()] * 40)
    assert any("Good time to buy" in p for p in m.check_daily(mixed, "2026-12-18", prev))


def test_live_score_is_silent_until_enough_outcomes_then_flags_bad_coverage():
    few = [{"months": 3, "asOf": "2027-03-16", "label": "x", "y": 0.0, "lo": 1, "mid": 1, "hi": 2}] * 10
    assert m.check_live_score(few) == []
    res = [{"months": 3, "asOf": f"2027-04-{d:02d}", "label": "x", "y": 0.5, "lo": 0.0, "mid": 0.05, "hi": 0.1} for d in range(1, 29) for _ in range(12)]
    assert any("held 0%" in p for p in m.check_live_score(res))


def test_scorer_skips_release_time_horizons():
    import score_log

    z = {"lo": -0.1, "mid": 0.0, "hi": 0.1}
    rows = [{"itemKey": "a", "basisAud": 100.0, "advice": {"label": "x"},
             "horizons": [{**z, "months": 1.02, "method": "release analogs"}, {**z, "months": 3, "method": "release analogs"}, {**z, "months": 3, "method": "trees"}]}]
    res = score_log.scored([{"asOf": "2027-01-01", "rows": rows}], {"a": [("2027-04-02", 100.0)]}, "2027-04-10")
    assert [x["months"] for x in res] == [3]
