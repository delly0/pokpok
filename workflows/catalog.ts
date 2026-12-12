// Daily: exchange rate, the English and Japanese set lists (with release dates), then cards and card prices
// for upcoming, recent and collected sets. Started by the Vercel cron (/api/cron/catalog).
import { sleep } from "workflow";
import { api, convex, secret } from "../server/lib/convex";
import { refreshFx, sendAlerts, storedFx, syncAnnounced, syncSetCards, syncSets } from "../server/lib/sync";

export async function syncCatalog() {
  "use workflow";
  // One source being down must not stop the rest: each part that fails is noted and skipped.
  const failed: string[] = [];
  const attempt = async <T>(name: string, run: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await run();
    } catch {
      failed.push(name);
      return fallback;
    }
  };
  let usdAud: number;
  try {
    usdAud = await fx();
  } catch {
    failed.push("exchange rate");
    usdAud = await lastFx(); // yesterday's rate; with none at all the run stops here
  }
  const en = await attempt("English sets", () => sets("en"), 0);
  const ja = await attempt("Japanese sets", () => sets("ja"), 0);
  const announced = (await attempt("Serebii English", () => announcedSets("en"), 0)) + (await attempt("Serebii Japanese", () => announcedSets("ja"), 0));
  const keys = await setsToSync();
  let cards = 0;
  for (const key of keys) {
    cards += await attempt(`cards ${key}`, () => setCards(key, usdAud), 0);
    await sleep("1s");
  }
  const sent = await attempt("alerts", () => notify(), 0);
  return { usdAud, sets: en + ja, announced, synced: keys.length, cards, alerts: sent, failed };
}

async function fx() {
  "use step";
  return refreshFx();
}

async function lastFx() {
  "use step";
  return storedFx();
}

async function sets(lang: "en" | "ja") {
  "use step";
  return syncSets(lang);
}

async function announcedSets(lang: "en" | "ja") {
  "use step";
  return syncAnnounced(lang);
}

async function setsToSync() {
  "use step";
  return convex().query(api.ingest.setsToSync, { secret: secret() });
}

async function setCards(key: string, usdAud: number) {
  "use step";
  return (await syncSetCards(key, usdAud)).cards;
}

async function notify() {
  "use step";
  return sendAlerts();
}
