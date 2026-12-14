import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import check_day
from seed import SEALED_COLUMNS, day_range, iso_date, export_sealed, ffill_rates, parse_prices, sealed_ids, usable, write_rows

PRODUCTS = {
    "results": [
        {"productId": 1, "name": "Team Rocket Booster Box", "extendedData": []},
        {"productId": 2, "name": "Dark Raichu", "extendedData": [{"name": "Number", "value": "83/82"}]},
        {"productId": 3, "name": "Devastation Theme Deck", "extendedData": [{"name": "Rarity", "value": "None"}]},
    ]
}
PRICES = {
    "results": [
        {"productId": 1, "lowPrice": 100000, "highPrice": 100000, "marketPrice": None, "subTypeName": "Unlimited"},
        {"productId": 2, "marketPrice": 400, "subTypeName": "Holofoil"},
        {"productId": 3, "lowPrice": 200, "marketPrice": 310.0, "subTypeName": "Normal"},
    ]
}


def test_sealed_ids_skip_cards():
    assert sealed_ids(PRODUCTS) == {1: "Team Rocket Booster Box", 3: "Devastation Theme Deck"}


def test_parse_prices_keeps_only_sealed_and_blanks_become_none():
    rows = parse_prices(PRICES, sealed_ids(PRODUCTS))
    assert [r["product_id"] for r in rows] == [1, 3]
    assert rows[0]["marketPrice"] is None and rows[0]["lowPrice"] == 100000


def test_usable_needs_a_market_price_and_rejects_placeholders():
    rows = {r["product_id"]: r for r in parse_prices(PRICES)}
    assert not usable(rows[1])
    assert usable(rows[3])
    assert not usable({"marketPrice": 100000, "lowPrice": 100000, "highPrice": 100000})


def test_ffill_carries_friday_over_the_weekend():
    out = ffill_rates({"2026-12-11": 1.5, "2026-12-14": 1.51}, "2026-12-11", "2026-12-14")
    assert out == {"2026-12-11": 1.5, "2026-12-12": 1.5, "2026-12-13": 1.5, "2026-12-14": 1.51}


def test_ffill_skips_days_before_the_first_rate():
    assert list(ffill_rates({"2026-12-12": 1.5}, "2026-12-10", "2026-12-12")) == ["2026-12-12"]


def test_day_range_is_inclusive():
    assert day_range("2024-02-28", "2024-03-01") == ["2024-02-28", "2024-02-29", "2024-03-01"]


def test_gate_passes_when_archive_has_every_usable_sealed_product(tmp_path):
    export = tmp_path / "export.csv"
    export.write_text(
        "productId,name,extNumber,lowPrice,midPrice,highPrice,marketPrice,directLowPrice,subTypeName\n"
        "1,Booster Box,,100000,,100000,,,Unlimited\n"
        "2,Dark Raichu,83/82,300,400,500,400,,Holofoil\n"
        "3,Devastation,,200,300,400,310,,Normal\n"
    )
    day = tmp_path / "day.csv"
    write_rows(day, [{"date": "d", "category": 3, "group_id": 1, "product_id": 3, "subtype": "Normal", "marketPrice": 310.0}], SEALED_COLUMNS)
    res = check_day.check(day, export)
    assert res["sealed_in_export"] == 2 and res["usable_in_export"] == 1
    assert res["unusable"] == ["Booster Box"] and res["pass"]
    write_rows(day, [], SEALED_COLUMNS)
    assert not check_day.check(day, export)["pass"]


def test_iso_date_accepts_slashes_and_rejects_junk():
    assert iso_date("2026/12/15") == "2026-12-15"
    assert iso_date("20261215") == "2026-12-15"
    assert iso_date("2026-12-15") == "2026-12-15"
    import pytest

    with pytest.raises(ValueError):
        iso_date("15/12/2026")
