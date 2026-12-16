from pathlib import Path

import preorder
import rip


def test_rip_values_add_up():
    t = rip.simulate({"Rare": [10.0], "Common": [0.1]}, {"Rare": 1.0, "Common": 4.0}, packs=10, runs=100)
    assert (t == 100).all()  # cards under A$1 count as nothing


def test_rip_reads_a_real_export():
    cards = rip.load_cards(Path(__file__).parent.parent / "fixtures" / "team_rocket_export.csv", 1.5)
    assert "Common" in cards and all(p > 0 for v in cards.values() for p in v)


def test_preorder_estimate():
    e = preorder.estimate([100.0] * 5 + [200.0] * 5, 100)
    assert e["beats"] == 0.5 and e["mid"] == 150
    assert preorder.estimate([1.0], 1) is None
