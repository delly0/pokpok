// Reads the list of every Pokémon name from PokeAPI (free, public) so the favourites search can suggest them.
// If it cannot be reached the previous list is kept.
import { writeFile } from "node:fs/promises";
import { USER_AGENT } from "./lib/scrape-lib.mjs";
import { pokemonNames as previous } from "../src/pokemon.generated.js";

const title = (slug) => slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
try {
  const res = await fetch("https://pokeapi.co/api/v2/pokemon-species?limit=3000", { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const names = (data.results || []).map((x) => title(String(x.name))).filter((n) => /^[A-Za-z0-9 .'\u00e9:-]{2,30}$/.test(n)).sort((a, b) => a.localeCompare(b));
  if (names.length < 500) throw new Error(`only ${names.length} names`);
  await writeFile(new URL("../src/pokemon.generated.js", import.meta.url), `// Written by scripts/pokemon.mjs. Do not edit by hand.\nexport const pokemonNames = ${JSON.stringify(names)};\n`);
  console.log(`pokemon: ${names.length} names`);
} catch (e) {
  console.log(`pokemon: kept ${previous.length} names (${e.message})`);
}
