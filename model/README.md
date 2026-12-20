# Forecasting model

`forecast.py` runs daily: 3 months uses boosted quantile trees (`trees.py`), 6 and 12 months use past moves of the same kind.

## Walk-forward results, 3 months (Dec 2026 data, without item facts)

Median pinball loss: no change 0.0751, average by kind 0.0633, trees 0.0595. On the kinds the app shows: 0.0683 average, 0.0659 trees.
The range covered 80% of outcomes overall, and much less in the late 2024 surge. The target was tuned on this same data.

Limits: under three years of history, mostly a rising market, overlapping windows, and US market prices rather than Australian ones.

## Checking live forecasts

Download the `forecast-log` release and run `PYTHONPATH=model python model/score_log.py data/seed <folder>`.

Tests: `PYTHONPATH=model python -m pytest model/tests`.

## Preorders and new releases (`newrelease.py`)

The daily model needs 90 days of history, and a set is only listed 45 to 78 days before release, so preorders were never forecast.
`newrelease.py` measures time from release instead (release-anchored analogs, one per past set and kind, newer sets weighted more,
only outcomes known at the time). It speaks for products from first listing to 90 days after release.

What the data shows (English sets, Feb 2024 to Dec 2026, TCGplayer market price in AUD):
- The market price is highest at first listing and typically falls into release (80% of preorder products fell over the next 3 months, median -22%).
- It keeps falling for about a month after release; the low usually comes 1 to 3 months after release.
- After that, 2024 sets mostly spiked (+50% to +90% by a year) and 2025/26 sets mostly did not.

Leave-one-set-out backtest (`python model/newrelease.py data/seed --backtest`), 21 sets, 83 products:
range held 81-85% at release, +30, +90, +180 days; typical error 0.56x to 0.78x of "no change" through +90 days, 0.90x at +180 days
(direction no better than a coin flip at +180). A year out cannot be tested yet (2 resolved cases). The lower side of the range is
widened 1.5x because past releases fell below their range twice as often as they rose above it.

Not predictive at this sample size (tested, left out): how much the price fell between first listing and now, and the shape of the
pre-release decay. Not tested yet: chase card value, print run, reprint news, Australian shop sell-outs, recommended price floor.

Honest check (`python model/newrelease.py data/seed --honest`: widening chosen without the set being scored, one forecast day, 45 days before release):
range held 86% at release, 90% at +30d, 82% at +90d and 70% at +180d (10 products, too few to trust). Error is 0.46x to 0.67x of "no change".
The "likely to dip" label came true 91% of the time over 23 releases, but 92% of all preorders fell, so the label says little beyond
"preorders usually fall". There is no case yet of a "likely to rise" label. Treat the labels as a base rate, not a signal for one product.

## Card values (tested, not used)

`cards.py` keeps the value of the top 3, 10 and 25 cards and all cards worth US$1+ per set per week (no pull rates needed), and
`validate.py --cards` tests them as signals for the 3 month trees (sealed price against what is inside). Result (Dec 2026):
no gain overall (+0.2% error), and slightly worse for boxes, ETBs and bundles (+1.1%, margin +0.3% to +1.6%). They stay out of
the live model. A pull-rate-weighted ripped value was not tested, because pull rates would need typing in by hand.

## Market and product moves split (tested, not used)

`validate.py` (SplitBase) trains the trees on each product's move minus that date's market-wide median move, then adds back a
long-run or recent (120 day) market median. Result (Dec 2026, 3 months, against the same trees recentred without the split):
+3.4% error overall (margin +0.9% to +6.9%) and +4.0% for boxes, ETBs and bundles, so worse; the locked period was -0.9% with
too few dates for a margin. The two market choices came out identical, because the recentring step already tracks the
market level. The live model is unchanged.

## Community-lore signals (tested, not used)

Sibling momentum (what the set's other products did over 30 and 90 days) and chase-card momentum (top 3 and top 10 card value
now against four weeks ago) were added to the 3 month trees. Result (Dec 2026): -0.3% error (margin -1.1% to +0.3%) for
siblings and no change with chase-card momentum added, so no clear gain. The live model is unchanged.

## Weekly forecast dates, no recentring (Dec 2026)

The live 3 month forecast jumped between days (typical middle +6.9% to +12.2% with the same price data) because the
self-correction rested on about four monthly forecast dates. Validation with weekly dates: trees with self-adjusting ranges
-4.7% error vs the plain average (-5.6% to -1.5%, clear gain), ranges cover 78% (72% to 89%); the recentred version lost its
edge (-2.8%, -6.7% to +0.1%) so recentring was dropped. Live now trains on weekly dates without recentring; two runs one day
apart moved the typical middle by 0.0 points (items: 10th to 90th percentile of the change -1.0 to +0.6 points).
