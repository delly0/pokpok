# Forecasting model

`forecast.py` runs daily: 3 months uses boosted quantile trees (`trees.py`), 6 and 12 months use past moves of the same kind.

## Walk-forward results, 3 months (Dec 2026 data, without item facts)

Median pinball loss: no change 0.0751, average by kind 0.0633, trees 0.0595. On the kinds the app shows: 0.0683 average, 0.0659 trees.
The range covered 80% of outcomes overall, and much less in the late 2024 surge. The target was tuned on this same data.

Limits: under three years of history, mostly a rising market, overlapping windows, and US market prices rather than Australian ones.

## Checking live forecasts

Download the `forecast-log` release and run `PYTHONPATH=model python model/score_log.py data/seed <folder>`.

Tests: `PYTHONPATH=model python -m pytest model/tests`.
