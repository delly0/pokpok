"""A daily log of Pokemon TCG news that community lore says moves prices: reprints, restocks, sell-outs, price surges,
set announcements. There is no history of these to test against, so this starts one. Once about 20 events of a kind have
happened, model/validate.py can test whether they move prices, and the log can feed the model as a signal.

Public RSS only (no page scraping, nothing behind a login or a bot check). Entries are kept as headlines with date, source,
link and tags, appended to events.jsonl (one JSON object per line) in the `event-log` release.

    python model/events.py data/events.jsonl [--probe]
"""
from __future__ import annotations

import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

QUERIES = [
    "Pokemon TCG reprint",
    "Pokemon TCG restock",
    "Pokemon Center restock",
    "Pokemon TCG sold out",
    "Pokemon TCG price surge",
    "Pokemon TCG new set announced",
    "Pokemon TCG print run",
]
FEEDS = {f"news:{q}": "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q + " when:7d", "hl": "en-AU", "gl": "AU", "ceid": "AU:en"}) for q in QUERIES}
TAGS = {
    "reprint": r"\breprint|\bprint(?:ing)? run|\bprint[- ]to[- ]demand|\bmore supply|\bre-?stock(?:ing)? wave",
    "restock": r"\bre-?stock|back in stock|\bnow available|\bdrop(?:s|ped)? (?:at|on)\b",
    "sellout": r"sold out|sell(?:s|ing)? out|out of stock|\bsellout",
    "price_up": r"\bsurge|skyrocket|\bsoar|\bspik|\bjump|price (?:rise|increase|hike)|\bhike",
    "price_down": r"\bplummet|\bcrash|price (?:drop|fall|cut)|\bdrop in price|\bcorrection\b",
    "announce": r"\bannounc|\bunveil|\breveal|\bnew set|\bexpansion",
}
POKEMON = re.compile(r"pok[eé]mon|\bptcg\b", re.I)  # the news search returns other card games too
UA = "pokpok-research/1.0 (price tracker; public RSS only)"


def tags_for(title: str) -> list[str]:
    return [t for t, rx in TAGS.items() if re.search(rx, title, re.I)]


def parse(xml: bytes, source: str) -> list[dict]:
    """RSS 2.0 items: {id, date, source, title, link, tags}. Atom feeds are not used."""
    out = []
    for it in ET.fromstring(xml).iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        when = it.findtext("pubDate")
        if not (title and link and when and POKEMON.search(title)):
            continue
        try:
            dt = parsedate_to_datetime(when).astimezone(timezone.utc)
        except (TypeError, ValueError):
            continue
        out.append({"id": link, "date": dt.date().isoformat(), "source": source, "title": title, "tags": tags_for(title)})
    return out


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as r:
        return r.read()


def merge(existing: list[dict], new: list[dict]) -> tuple[list[dict], int]:
    seen = {e["id"] for e in existing}
    add = []
    for e in new:
        if e["id"] not in seen:
            seen.add(e["id"])
            add.append({**e, "seen": datetime.now(timezone.utc).date().isoformat()})
    return existing + add, len(add)


def main(argv: list[str]) -> int:
    path = Path(argv[0])
    probe = "--probe" in argv
    got, failed = [], 0
    for name, url in FEEDS.items():
        try:
            items = parse(fetch(url), name)
            print(f"{name}: {len(items)} entries")
            got += items
        except Exception as e:  # noqa: BLE001
            failed += 1
            print(f"{name}: FAILED {e}", file=sys.stderr)
    if probe:
        for e in got[:8]:
            print(e["date"], e["tags"], e["title"][:110])
    existing = [json.loads(x) for x in path.read_text().splitlines() if x.strip()] if path.exists() else []
    existing = [e for e in existing if POKEMON.search(e["title"])]  # drop earlier non-Pokemon headlines
    merged, added = merge(existing, got)
    path.write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in merged))
    print(f"event log: {added} new, {len(merged)} total, {failed}/{len(FEEDS)} feeds failed")
    return 1 if failed == len(FEEDS) else 0  # every feed down means something changed: fail so it gets noticed


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
