import cards


def test_cards_are_the_products_with_a_number():
    p = {"results": [{"productId": 1, "extendedData": [{"name": "Number", "value": "001/100"}]}, {"productId": 2, "extendedData": []}]}
    assert cards.card_ids(p) == {1}


def test_summary_takes_dearest_printing_and_top_sums():
    res = [{"productId": i, "subTypeName": "Normal", "marketPrice": float(i)} for i in range(1, 31)]
    res.append({"productId": 30, "subTypeName": "Holofoil", "marketPrice": 100.0})
    res.append({"productId": 999, "subTypeName": "Normal", "marketPrice": 500.0})  # sealed product, not a card
    s = cards.summarise({"results": res}, set(range(1, 31)))
    assert s["top3"] == 100 + 29 + 28 and s["n_cards"] == 30
    assert s["top25"] == 100 + sum(range(6, 30))
    assert s["total_ge1"] == 100 + sum(range(1, 30))


def test_too_few_priced_cards_gives_nothing():
    assert cards.summarise({"results": [{"productId": 1, "marketPrice": 5.0}]}, {1}) is None


def test_signals_use_the_newest_sample_and_skip_stale_or_missing_sets():
    import math

    data = {7: (["2025-01-01", "2025-01-08"], [{"n_cards": 100, "top3": 30, "top10": 60, "top25": 100, "total_ge1": 200}, {"n_cards": 100, "top3": 40, "top10": 80, "top25": 100, "total_ge1": 250}])}
    fx = {"2025-01-10": 1.5}
    s = cards.signals_for(data, fx, 7, 240.0, "2025-01-10")
    assert math.isclose(s["cards_top10"], math.log(240 / (80 * 1.5))) and math.isclose(s["cards_top3_share"], 0.4)
    assert math.isnan(cards.signals_for(data, fx, 7, 240.0, "2025-03-01")["cards_top10"])  # sample too old (and no rate)
    assert math.isnan(cards.signals_for(data, fx, 99, 240.0, "2025-01-10")["cards_all"])


def test_split_base_learns_the_product_part_and_adds_the_market_part_back():
    import numpy as np
    import validate as v
    import trees

    rng = np.random.default_rng(0)
    rows = []
    for o in range(40):  # each date has its own market move; products differ by a signal
        mkt = 0.1 * np.sin(o)
        for i in range(60):
            x = rng.normal()
            rows.append({"origin": f"2025-01-{o + 1:02d}", "pid": i, "kind": "Booster Box", "mom30": x, "y_3 months": mkt + 0.05 * x + rng.normal(0, 0.01)})
    b = v.SplitBase(["mom30"], {"mono": False, "bag": 1})
    m = b.fit(rows, ["Booster Box"], "y_3 months")
    assert abs(m["market"] - float(np.median([0.1 * np.sin(o) for o in range(40)]))) < 0.02
    P = b.predict(m, rows[:5], ["Booster Box"])
    assert P.shape == (5, 3) and np.all(P[:, 0] <= P[:, 2])
