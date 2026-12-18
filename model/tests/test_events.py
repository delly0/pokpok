import events as ev

RSS = b"""<rss><channel>
<item><title>Pokemon TCG reprint announced for Destined Rivals - Example</title><link>https://x/1</link><pubDate>Tue, 16 Dec 2026 03:00:00 GMT</pubDate></item>
<item><title>Pokemon prices surge as Surging Sparks sells out</title><link>https://x/2</link><pubDate>Wed, 17 Dec 2026 03:00:00 GMT</pubDate></item>
<item><title>Magic reprint confirmed in precon</title><link>https://x/4</link><pubDate>Tue, 16 Dec 2026 03:00:00 GMT</pubDate></item>
<item><title>No date here</title><link>https://x/3</link></item>
</channel></rss>"""


def test_parse_keeps_dated_items_and_tags_them():
    items = ev.parse(RSS, "news:q")
    assert [i["id"] for i in items] == ["https://x/1", "https://x/2"]
    assert {"reprint", "announce"} <= set(items[0]["tags"])
    assert {"price_up", "sellout"} <= set(items[1]["tags"])


def test_merge_adds_each_link_once():
    items = ev.parse(RSS, "a")
    first, n1 = ev.merge([], items)
    again, n2 = ev.merge(first, items)
    assert n1 == 2 and n2 == 0 and len(again) == 2
