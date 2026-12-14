"""When the model should show no number. A wide range is honest; a number from nothing is not."""
from __future__ import annotations

from meta import is_special_name

MIN_DAYS = 120          # days of price history before a product is forecast
MIN_PRICED_SHARE = 0.6  # share of those days that must carry a market price
MIN_SHOPS = 3           # AU shops that have ever listed it (when AU data exists)


def abstain_reason(name: str, history_days: int, priced_days: int, shops_ever: int | None = None, class_examples: int | None = None, special_flag: bool = False) -> str | None:
    if special_flag or is_special_name(name):
        return "special or limited release: a few sales set the price, so only comparable products are shown"
    if history_days < MIN_DAYS:
        return f"only {history_days} days of price history"
    if history_days and priced_days / history_days < MIN_PRICED_SHARE:
        return "no market price on most days"
    if shops_ever is not None and shops_ever < MIN_SHOPS:
        return f"listed by only {shops_ever} AU shops"
    if class_examples is not None and class_examples < 30:
        return "too few comparable products"
    return None
