import { delivered, postageFor } from "../shared/shipping";
import { itemName } from "../shared/catalog";
import { typicalPrice } from "../shared/text";
import { describe, expect, it } from "vitest";
import { allowed, parseRobots } from "../server/lib/http";
import { classify, extractOffers, itemKeyFor, languageOf, matchSet, parseReleaseDate, type MatchSet } from "../shared/catalog";
import { parseExpansionRows } from "../shared/serebii";
import { SHOPS } from "../shared/shops";
import { cleanSetName, parseGroups, parseProducts, UNDATED } from "../shared/tcgcsv";

const sets: MatchSet[] = [
  { key: "en:1", lang: "en", keywords: ["delta reign"] },
  { key: "en:2", lang: "en", keywords: ["30th celebration"] },
  { key: "en:3", lang: "en", keywords: ["30th celebration classic collection"] },
  { key: "en:4", lang: "en", keywords: ["mega evolution"], weak: true },
  { key: "ja:9", lang: "ja", keywords: ["aura seeker"] },
];

describe("classify", () => {
  it("names the standard sealed products", () => {
    expect(classify("Pokemon TCG: Delta Reign Elite Trainer Box")).toBe("Elite Trainer Box");
    expect(classify("Delta Reign Booster Box (36 Packs)")).toBe("Booster Box");
    expect(classify("Delta Reign Booster Bundle")).toBe("Booster Bundle");
    expect(classify("Delta Reign Booster Display")).toBe("Booster Box");
  });
  it("drops singles, graded cards and accessories", () => {
    expect(classify("Charizard ex PSA 10")).toBeNull();
    expect(classify("Delta Reign Card Sleeves")).toBeNull();
    expect(classify("Delta Reign", ["single"])).toBeNull();
  });
  it("still recognises a Japanese box", () => {
    expect(classify("Aura Seeker Booster Box (Japanese)")).toBe("Booster Box");
    expect(languageOf("Aura Seeker Booster Box (Japanese)")).toBe("ja");
    expect(languageOf("Korean Booster Box")).toBe("other");
  });
});

describe("matchSet", () => {
  it("prefers the longest set name", () => {
    expect(matchSet("30th Celebration Classic Collection Box", sets, "en")).toBe("en:3");
    expect(matchSet("30th Celebration Elite Trainer Box", sets, "en")).toBe("en:2");
  });
  it("uses series-like names only as a last resort", () => {
    expect(matchSet("Mega Evolution Delta Reign Booster Bundle", sets, "en")).toBe("en:1");
    expect(matchSet("Mega Evolution Booster Bundle", sets, "en")).toBe("en:4");
  });
  it("keeps languages apart", () => {
    expect(matchSet("Aura Seeker Booster Box Japanese", sets, "ja")).toBe("ja:9");
    expect(matchSet("Aura Seeker Booster Box", sets, "en")).toBeNull();
  });
});

describe("extractOffers", () => {
  const shop = SHOPS[0];
  const product = (over: object) => ({
    handle: "delta-reign-etb",
    title: "Pokemon TCG: Delta Reign Elite Trainer Box",
    tags: [],
    variants: [{ price: "89.95", compare_at_price: "99.95", available: true }],
    images: [{ src: "https://cdn.shopify.com/s/files/1/x.jpg" }],
    body_html: "<p>Release Date: 06-November-2026</p>",
    ...over,
  });
  it("reads price, crossed-out price, stock and release date", () => {
    const [o] = extractOffers([product({})], shop, sets);
    expect(o).toMatchObject({ setKey: "en:1", kind: "Elite Trainer Box", price: 89.95, was: 99.95, status: "selling", releaseDate: "2026-11-06", itemKey: "en:1|elite-trainer-box" });
    expect(o.url).toBe(`${shop.origin}/products/delta-reign-etb`);
    expect(o.image).toContain("width=480");
  });
  it("marks preorders and sold-out listings", () => {
    expect(extractOffers([product({ tags: ["Pre-Order"] })], shop, sets)[0].status).toBe("preorder");
    expect(extractOffers([product({ variants: [{ price: "89.95", available: false }] })], shop, sets)[0].status).toBe("out_of_stock");
  });
  it("skips cases, other languages and unknown sets", () => {
    expect(extractOffers([product({ title: "Delta Reign Booster Box Case" })], shop, sets)).toHaveLength(0);
    expect(extractOffers([product({ title: "Delta Reign Booster Box (Korean)" })], shop, sets)).toHaveLength(0);
    expect(extractOffers([product({ title: "Unknown Set Elite Trainer Box" })], shop, sets)).toHaveLength(0);
  });
  it("gives one-off products their own item", () => {
    expect(itemKeyFor("en:1", "Tin", "Pokemon TCG: Delta Reign Mini Tin (Pre-Order)")).toBe("en:1|delta-reign-mini-tin");
  });
});

describe("dates", () => {
  it("reads Australian shop dates, day first", () => {
    expect(parseReleaseDate("Release Date : 06-February-2027")).toBe("2027-02-06");
    expect(parseReleaseDate("release date: 06/02/2027")).toBe("2027-02-06");
    expect(parseReleaseDate("no date here")).toBeUndefined();
  });
  it("reads a Serebii style table", () => {
    const html = "<table><tr><td>Flowing Fists</td><td>February 6th 2027</td></tr><tr><td>No date</td><td>TBA</td></tr></table>";
    expect(parseExpansionRows(html)).toEqual([{ name: "Flowing Fists", date: "2027-02-06" }]);
  });
});

describe("tcgcsv", () => {
  const now = Date.parse("2026-12-12T03:00:00Z");
  it("cleans set names and spots undated groups", () => {
    expect(cleanSetName("ME06: Delta Reign")).toBe("Delta Reign");
    expect(cleanSetName("Crown Zenith: Galarian Gallery")).toBe("Crown Zenith: Galarian Gallery");
    const rows = parseGroups(
      {
        results: [
          { groupId: 1, name: "ME06: Delta Reign", abbreviation: "DLR", publishedOn: "2026-11-06T00:00:00" },
          { groupId: 2, name: "POP Series 1", abbreviation: "P1", publishedOn: "2026-12-11T00:00:00" },
          { groupId: 3, name: "ME: Mega Evolution", abbreviation: "MEG", publishedOn: "2025-09-26T00:00:00" },
        ],
      },
      "en",
      now,
    );
    expect(rows[0]).toMatchObject({ key: "en:1", name: "Delta Reign", releaseDate: "2026-11-06", keywords: ["delta reign"], kind: "main" });
    expect(rows[1].releaseDate).toBe(UNDATED);
    expect(rows[2].weak).toBe(true);
  });
  it("splits cards from sealed products and picks the dearest printing", () => {
    const products = {
      results: [
        { productId: 10, name: "Masquerain - 003/103", imageUrl: "a_200w.jpg", url: "u", extendedData: [{ name: "Number", value: "003/103" }, { name: "Rarity", value: "Common" }] },
        { productId: 11, name: "Delta Reign Elite Trainer Box", imageUrl: "b", extendedData: [] },
        { productId: 12, name: "Delta Reign Booster Box Case", imageUrl: "c", extendedData: [] },
        { productId: 13, name: "Code Card - Delta Reign", imageUrl: "d", extendedData: [] },
      ],
    };
    const prices = {
      results: [
        { productId: 10, marketPrice: 0.2, subTypeName: "Normal" },
        { productId: 10, marketPrice: 0.5, subTypeName: "Reverse Holofoil" },
        { productId: 11, marketPrice: 60, subTypeName: "Normal" },
      ],
    };
    const { cards, sealed } = parseProducts(products, prices);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ name: "Masquerain", number: "003/103", sort: 3, usd: 0.5, variant: "Reverse Holofoil" });
    expect(sealed).toEqual([{ productId: 11, name: "Delta Reign Elite Trainer Box", kind: "Elite Trainer Box", image: "b", usd: 60, standard: true }]);
  });
});

describe("robots.txt", () => {
  const robots = "User-agent: *\nDisallow: /cart\nDisallow: /collections/*sort_by*\n\nUser-agent: badbot\nDisallow: /";
  it("applies the rules for everyone to us", () => {
    const rules = parseRobots(robots);
    expect(allowed("/collections/pokemon/products.json", rules)).toBe(true);
    expect(allowed("/cart", rules)).toBe(false);
    expect(allowed("/collections/pokemon?sort_by=price", rules)).toBe(false);
  });
  it("obeys a group that names us", () => {
    expect(allowed("/anything", parseRobots("User-agent: pokpokbot\nDisallow: /"))).toBe(false);
  });
});

describe("postage", () => {
  const SH = { a: { flat: 10, freeOver: 250 }, b: { flat: null, freeOver: 175 }, c: { flat: 9, freeOver: null } };
  it("is flat under the limit, free over it, unknown when not stated", () => {
    expect(postageFor("a", 100, SH).cost).toBe(10);
    expect(postageFor("a", 250, SH).cost).toBe(0);
    expect(postageFor("b", 100, SH).cost).toBeNull();
    expect(postageFor("b", 100, SH).text).toMatch(/free over A\$175/);
    expect(postageFor("c", 500, SH).cost).toBe(9);
    expect(postageFor("z", 50, SH).cost).toBeNull();
  });
  it("gives the delivered price and leaves it alone when postage is unknown", () => {
    expect(delivered("a", 100, SH)).toBe(110);
    expect(delivered("a", 300, SH)).toBe(300);
    expect(delivered("z", 80, SH)).toBe(80);
  });
});

describe("item names and averages", () => {
  it("gives differently worded listings of one product the same name", () => {
    const words = ["flowing fists"];
    expect(itemName("Pokemon TCG: Mega Evolution Flowing Fists Three-Booster Blister", words)).toBe("3 Booster Blister");
    expect(itemName("Flowing Fists Three Booster Blister", words)).toBe("3 Booster Blister");
    expect(itemName("Pokémon TCG ME07 Flowing Fists 3 Booster Blister (Preorder)", words)).toBe("3 Booster Blister");
  });
  it("does not treat a bundle of packs as one booster pack", () => {
    expect(classify("Delta Reign Sleeved Booster Pack Art Set (4 Packs)")).not.toBe("Booster Pack");
    expect(classify("Delta Reign Booster Pack")).toBe("Booster Pack");
  });
  it("leaves far-off prices out of the average", () => {
    expect(typicalPrice([299.95, 339.95, 375, 2799.95])).toBe(338.3);
    expect(typicalPrice([9.95, 9.99, 9.99, 10, 19.95, 60])).toBe(11.98);
    expect(typicalPrice([100])).toBe(100);
  });
});
