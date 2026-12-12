// Australian shops read by the scraper. All are Shopify shops that publish their catalogue as JSON
// (/collections/<name>/products.json), so a plain request is enough: no browser, no Browserless.
// `paths` are tried in order; the first that answers is used.

export type Shop = {
  id: string;
  retailer: string;
  origin: string;
  paths: string[];
  maxPages?: number;
};

export const SHOPS: Shop[] = [
  { id: "pokebox", retailer: "Pokébox", origin: "https://pokebox.com.au", paths: ["/collections/pokemon-tcg", "/collections/pokemon"] },
  { id: "gameology", retailer: "Gameology", origin: "https://www.gameology.com.au", paths: ["/collections/pokemon", "/collections/pokemon-tcg"] },
  { id: "gamescorner", retailer: "The Games Corner", origin: "https://www.thegamescorner.com.au", paths: ["/collections/pokemon", "/collections/pokemon-tcg"] },
  { id: "hobbyco", retailer: "HobbyCo", origin: "https://www.hobbyco.com.au", paths: ["/collections/pokemon", "/collections/pokemon-tcg"] },
  { id: "onestoppokeshop", retailer: "One Stop Poke Shop", origin: "https://onestoppokeshop.com.au", paths: ["/collections/pokemon-tcg", "/collections/pokemon", "/collections/all"] },
  { id: "gdgames", retailer: "GD Games", origin: "https://www.gdgames.com.au", paths: ["/collections/pokemon-tcg-australia", "/collections/pokemon-tcg", "/collections/pokemon"] },
  { id: "collectiblemadness", retailer: "Collectible Madness", origin: "https://collectiblemadness.com.au", paths: ["/collections/pokemon-trading-card-game", "/collections/pokemon-tcg"] },
  { id: "dropstore", retailer: "Dropstore", origin: "https://dropstore.com.au", paths: ["/collections/pokemon-tcg", "/collections/pokemon"] },
  { id: "clickandcollectables", retailer: "Click and Collectables", origin: "https://clickandcollectables.com.au", paths: ["/collections/pokemon-tcg-cards-sealed-products-australia", "/collections/pokemon-tcg"] },
  { id: "aussealed", retailer: "Aus Sealed", origin: "https://aussealed.com", paths: ["/collections/pokemon", "/collections/pokemon-tcg", "/collections/all"] },
  { id: "goodgames", retailer: "Good Games", origin: "https://goodgames.com.au", paths: ["/collections/pokemon"], maxPages: 6 },
  { id: "kollecter", retailer: "Kollecter", origin: "https://kollecter.com.au", paths: ["/collections/pokemon"] },
  { id: "pushas", retailer: "Pushas", origin: "https://pushas.com.au", paths: ["/collections/trading-cards"] },
  { id: "ozziecollectables", retailer: "Ozzie Collectables", origin: "https://ozziecollectables.com", paths: ["/collections/pokemon"], maxPages: 6 },
  { id: "cardbot", retailer: "Cardbot", origin: "https://cardbot.com.au", paths: ["/collections/pokemon"] },
  { id: "cherry", retailer: "Cherry Collectables", origin: "https://www.cherrycollectables.com.au", paths: ["/collections/pokemon"], maxPages: 6 },
];

export const shopById = (id: string) => SHOPS.find((s) => s.id === id);
