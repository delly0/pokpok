"""Product facts the forecast needs that the price archive does not carry: what kind of product it is and when
its set was released. Built from TCGCSV's group and product lists, so nobody types them in."""
from __future__ import annotations

import csv
import json
import re
from pathlib import Path

# Same order as shared/catalog.ts: the first match wins.
KINDS: list[tuple[str, re.Pattern]] = [
    ("Case", re.compile(r"\b(case|carton)\b", re.I)),
    ("Display", re.compile(r"(?<!booster )\bdisplay\b", re.I)),
    ("Ultra Premium Collection", re.compile(r"\bultra premium\b|\bupc\b", re.I)),
    ("Elite Trainer Box", re.compile(r"\belite trainer box\b|\betb\b", re.I)),
    ("Booster Bundle", re.compile(r"\bbooster bundle\b", re.I)),
    ("Booster Box", re.compile(r"\bbooster (box|display)\b|\bdisplay box\b|\b36 (booster )?packs?\b", re.I)),
    ("Build & Battle", re.compile(r"\bbuild (and|&)? ?battle\b", re.I)),
    ("Battle Deck", re.compile(r"\bbattle deck\b|\bstarter (deck|set)\b|\bdeck set\b|\btheme deck\b", re.I)),
    ("Mini Tin", re.compile(r"\bmini tins?\b", re.I)),
    ("Tin", re.compile(r"\btins?\b", re.I)),
    ("Blister", re.compile(r"\bblisters?\b|\b3 pack\b|\bthree pack\b", re.I)),
    ("Booster Pack", re.compile(r"\bbooster packs?\b|\bsleeved booster\b", re.I)),
    ("Collection", re.compile(r"\bcollection\b|\bpremium\b|\bbox set\b|\bbox\b", re.I)),
]

SPECIAL = re.compile(r"\b(pok[eé]mon center|premium|anniversary|celebration|collector|exclusive|promo box|special box|surprise box|first partner)\b", re.I)


def kind_of(name: str) -> str:
    if re.match(r"\s*code card", name, re.I):
        return "Other"  # a digital code, not a box: the app drops these too
    for kind, rx in KINDS:
        if rx.search(name):
            return kind
    return "Other"


def is_special_name(name: str) -> bool:
    return bool(SPECIAL.search(name))


def release_dates(groups_json: dict) -> dict[int, str]:
    """TCGplayer group id -> release date. Groups stamped with the day they were fetched (no real date) are skipped."""
    out: dict[int, str] = {}
    for g in groups_json.get("results", []):
        pub = str(g.get("publishedOn") or "")[:10]
        if g.get("groupId") and re.fullmatch(r"\d{4}-\d{2}-\d{2}", pub):
            out[int(g["groupId"])] = pub
    return out


def load_meta(path: Path) -> dict[int, dict]:
    with path.open(newline="") as f:
        return {int(r["product_id"]): r for r in csv.DictReader(f)}


COLUMNS = ["product_id", "category", "group_id", "name", "kind", "special_name", "release_date"]


def build_rows(category: int, group_id: int, sealed: dict[int, str], release: str | None) -> list[dict]:
    return [
        {"product_id": pid, "category": category, "group_id": group_id, "name": name, "kind": kind_of(name), "special_name": int(is_special_name(name)), "release_date": release or ""}
        for pid, name in sealed.items()
    ]


def main(out: str) -> None:  # pragma: no cover - network
    from backfill import BASE, CATEGORIES, get
    from seed import sealed_ids, write_rows

    rows: list[dict] = []
    for cat in CATEGORIES:
        groups = json.loads(get(f"{BASE}/tcgplayer/{cat}/groups"))
        dates = release_dates(groups)
        for g in groups.get("results", []):
            gid = int(g["groupId"])
            prod = json.loads(get(f"{BASE}/tcgplayer/{cat}/{gid}/products"))
            rows += build_rows(cat, gid, sealed_ids(prod), dates.get(gid))
    write_rows(Path(out), rows, COLUMNS)
    print(f"wrote {len(rows)} products to {out}")


if __name__ == "__main__":  # pragma: no cover
    import sys

    main(sys.argv[1] if len(sys.argv) > 1 else "data/seed/products.csv")
