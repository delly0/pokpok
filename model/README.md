# Forecasting model: phase 1 (seed data and facts)

- `seed.py`: parsing for TCGCSV archive days and exchange rates (tested, no network).
- `backfill.py`: one-off download of the TCGCSV archive, sealed products only. Use `--probe` first.
- `fx.py`: USD to AUD daily rates from Frankfurter.
- `check_day.py`: the phase 1 gate. Compares an archive day with a live TCGCSV export.
- `../shared/facts.ts`: facts derived from scraper data (pack count, AU RRP, release date, special flag,
  out of print, reprints, rarity structure). Not yet wired into the Convex ingest.

Run the tests: `PYTHONPATH=model python -m pytest model/tests`. The live downloads have not been run yet.
