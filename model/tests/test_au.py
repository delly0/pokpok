import au as m


def days(n, start="2025-01-01"):
    import harness as h

    return [h.add_days(start, i) for i in range(n)]


def test_a_shop_that_follows_the_us_price_after_a_jump_is_counted_as_following():
    d = days(200)
    us = [(x, 100.0 if i < 60 else 130.0) for i, x in enumerate(d)]
    au_pts = [[x, 120.0, 120.0 if i < 75 else 155.0, 3] for i, x in enumerate(d)]  # the shop follows 15 days late
    data = m.pairs({"en:1|booster-box": au_pts}, {"en:1|booster-box": us})
    ep = m.episodes(data, 1)
    assert ep and ep[0]["au30"] > 0.25
    lines = m.report({"en:1|booster-box": au_pts}, {"en:1|booster-box": us})
    assert any("1 items" in l or "1 also" in l for l in lines)


def test_premium_is_the_log_ratio_of_shop_low_to_us_price():
    d = days(30)
    data = m.pairs({"k": [[x, 130.0, 120.0, 2] for x in d]}, {"k": [(x, 100.0) for x in d]})
    assert abs(m.premiums(data)[0][2] - 0.1823) < 1e-3
