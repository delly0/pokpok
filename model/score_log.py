"""Score logged live forecasts against what happened. Usage: python model/score_log.py data/seed <folder of forecasts-*.json>"""
import json, math, sys
from pathlib import Path

import facts as fmod
import harness as h
from meta import load_meta

data = Path(sys.argv[1])
meta = load_meta(data / "products.csv")
series = h.load_series(data / "sealed_prices.csv", data / "fx.csv")
by_key: dict = {}
for pid, s in series.items():
    m = meta.get(pid)
    key = m and fmod.item_key(m.get("category"), m.get("group_id"), m["kind"])
    if key:
        rank = (-int(m.get("special_name") or 0), len(s))
        if key not in by_key or rank > by_key[key][0]:
            by_key[key] = (rank, dict(s))
res = []
for f in sorted(Path(sys.argv[2]).glob("forecasts-*.json")):
    log = json.loads(f.read_text())
    for r in log["rows"]:
        for z in r["horizons"]:
            prices = by_key.get(r["itemKey"], (None, {}))[1]
            p = prices.get(h.add_days(log["asOf"], {3: 91, 6: 182, 12: 365}[z["months"]]))
            if p and r["basisAud"] > 0:
                y = math.log(p / r["basisAud"])
                res.append((z["months"], z["lo"] <= y <= z["hi"], z.get("pUp"), y > 0))
for months in (3, 6, 12):
    g = [x for x in res if x[0] == months]
    if not g:
        continue
    print(f"{months} months: n={len(g)} inside range {sum(x[1] for x in g) / len(g):.0%}")
    for lo in (0.0, 0.5, 0.7, 0.9):
        b = [x for x in g if x[2] is not None and lo <= x[2] < {0.0: 0.5, 0.5: 0.7, 0.7: 0.9, 0.9: 1.01}[lo]]
        if b:
            print(f"  said {sum(x[2] for x in b) / len(b):.0%} rise, got {sum(x[3] for x in b) / len(b):.0%} (n={len(b)})")
