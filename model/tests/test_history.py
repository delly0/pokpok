from datetime import date, timedelta

from forecast import weekly_history


def days(n, start="2025-01-01", price=lambda i: 10.0 + i):
    d0 = date.fromisoformat(start)
    return [((d0 + timedelta(days=i)).isoformat(), price(i)) for i in range(n)]


def test_empty_and_single():
    assert weekly_history([]) == []
    assert weekly_history([("2026-12-15", 12.345)]) == [["2026-12-15", 12.35]]


def test_last_point_is_exactly_the_latest_reading():
    pts = days(100)
    out = weekly_history(pts)
    assert out[-1] == [pts[-1][0], round(pts[-1][1], 2)]


def test_one_point_per_week_oldest_first_and_inside_the_data():
    pts = days(100)
    out = weekly_history(pts)
    dates = [d for d, _ in out]
    assert dates == sorted(dates) and len(set(dates)) == len(dates)
    assert len(out) == 15  # 100 days = 14 full weeks + the partial oldest one
    assert set(dates) <= {d for d, _ in pts}


def test_gaps_do_not_invent_points():
    pts = days(10) + days(10, start="2025-03-01")
    out = weekly_history(pts)
    assert all(d in {x for x, _ in pts} for d, _ in out)


def test_cap_keeps_the_newest_weeks():
    pts = days(7 * 30)
    out = weekly_history(pts, max_weeks=10)
    assert len(out) == 10 and out[-1][0] == pts[-1][0]
    assert out[0][0] > pts[0][0]
