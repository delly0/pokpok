# Forecasting plan and handoff

Goal: semi-reliably say whether a cheap preorder is likely to gain value, and by how much; show sealed and ripped values.

## Done
- Forecast fixes: 6 month mismatch, label test uses the live model, 80% range, chance of rising, buy-below price, sell alerts, forecast log.
- `model/preorder.py`: what similar past releases were worth 3, 6 and 12 months on. Command line only.
  Backtest: typical miss 44-48%; the 10-90 range held 73% (3m), 63% (6m), 50% (12m). Rough guide only.
- `model/rip.py`: simulates ripped value from a card price export and pull rates. Command line only. Not yet run with real pull rates.
- Australian prices: already saved daily in Convex `itemHistory`. No change needed.

- `model/newrelease.py`: release-anchored forecast for preorders and the first 90 days after release, written daily by `forecast.py` (`release` block in Convex, shown on the item page). Backtest in `model/README.md`.

## To do, in order
1. Deploy Convex, then run the daily forecast (new probability fields).
2. Get pull rates for one recent set and its TCGCSV card export; run `rip.py` and sanity-check against known box values.
3. Export `itemHistory` and test whether Australian prices follow US ones.
4. Preorder model: add recommended-price floor (market price rarely sits below it), Australian preorder price, pack count, chase card value. Keep only what improves the leave-one-set-out backtest (`newrelease.py --backtest`).
5. Find sales prices from before February 2024 for more releases.
6. Add demand signals (shop sell-outs, listing counts, reprint news, card prices), one at a time.
7. Show preorder and ripped values on the item and set pages.
8. Rerun backtests with item facts; revisit the covering-fees probability; set SELL_FEE to real costs.

## Commands
    PYTHONPATH=model python -m pytest model/tests
    PYTHONPATH=model python model/preorder.py data/seed "Elite Trainer Box" 90
    PYTHONPATH=model python model/preorder.py data/seed --backtest
    PYTHONPATH=model python model/rip.py cards.csv rates.json --packs 36 --fx 1.55 --price 260
Price data: the `seed-data` GitHub release, into `data/seed/`.
