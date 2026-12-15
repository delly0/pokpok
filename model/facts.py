"""Item facts (recommended price, pack count, special edition, out-of-print, reprints) as the scraper worked them out.

They live in Convex, in the itemFacts table, and are read through a public query. Nothing here is typed in by hand.
Only standard kinds (booster box, ETB, bundle, pack, build and battle, ultra premium) are the same product in every
shop, so only those can be matched to a TCGplayer product: the item key is "<lang>:<group id>|<kind slug>".

    python model/facts.py data/seed/facts.csv [--url https://....convex.cloud]
"""
from __future__ import annotations

import csv
import json
import re
import sys
import time
import unicodedata
import urllib.request
from pathlib import Path

DEFAULT_URL = "https://ardent-wildcat-124.convex.cloud"
COLUMNS = ["itemKey", "setKey", "rrp", "rrpSure", "packs", "special", "oop", "oopSince", "reprints", "releaseDate", "firstSeen"]
STANDARD_KINDS = {"Elite Trainer Box", "Booster Bundle", "Booster Box", "Booster Pack", "Ultra Premium Collection", "Build & Battle"}
LANG = {"3": "en", "85": "ja"}


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r" +", "-", re.sub(r"[^a-z0-9]+", " ", s).strip())


def item_key(category: str | int, group_id: str | int, kind: str) -> str | None:
    lang = LANG.get(str(category))
    return f"{lang}:{group_id}|{slug(kind)}" if lang and kind in STANDARD_KINDS else None


def fetch(url: str = DEFAULT_URL, tries: int = 4) -> list[dict]:
    body = json.dumps({"path": "catalog:factsExport", "args": {}, "format": "json"}).encode()
    for i in range(tries):
        try:
            req = urllib.request.Request(url.rstrip("/") + "/api/query", data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                out = json.loads(r.read())
            if out.get("status") != "success":
                raise RuntimeError(f"Convex said: {out.get('errorMessage') or out}")
            return out["value"]
        except Exception:  # noqa: BLE001
            if i == tries - 1:
                raise
            time.sleep(20 * (i + 1))
    raise RuntimeError("unreachable")


def write(rows: list[dict], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({c: ("" if r.get(c) is None else r[c]) for c in COLUMNS})


def load(path: Path) -> dict[str, dict]:
    with path.open(newline="") as f:
        return {r["itemKey"]: r for r in csv.DictReader(f)}


def _num(x) -> float:
    try:
        return float(x)
    except (TypeError, ValueError):
        return float("nan")


def signals_for(facts: dict[str, dict], category, group_id, kind: str, last: float) -> dict[str, float]:
    """Signals from the facts for one product at one forecast date. Missing facts are NaN; the trees handle that natively.
    Out-of-print and reprint flags are left out of history tests: the scraper only started recording them recently, so
    using today's value on past dates would leak the future. They are used for live forecasts as history builds up."""
    nan = float("nan")
    f = facts.get(item_key(category, group_id, kind) or "")
    if not f:
        return {"vs_rrp": nan, "packs": nan, "price_per_pack": nan, "special_fact": nan}
    rrp, packs = _num(f.get("rrp")), _num(f.get("packs"))
    import math

    vs = math.log(last / rrp) if rrp > 0 and last > 0 else nan
    ppp = math.log(last / packs) if packs > 0 and last > 0 else nan
    return {"vs_rrp": vs, "packs": packs, "price_per_pack": ppp, "special_fact": 1.0 if str(f.get("special")).lower() in ("true", "1") else 0.0}


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    url = sys.argv[sys.argv.index("--url") + 1] if "--url" in sys.argv else DEFAULT_URL
    rows = fetch(url)
    write(rows, Path(args[0]))
    with_rrp = sum(1 for r in rows if r.get("rrp"))
    print(f"{len(rows)} item facts, {with_rrp} with a recommended price, {sum(1 for r in rows if r.get('oop'))} out of print, {sum(1 for r in rows if r.get('reprints'))} with reprints")
