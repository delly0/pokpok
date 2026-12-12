// Reads every Australian shop, one at a time with a pause in between, then rebuilds prices and sends alerts.
// Started by the Vercel cron (/api/cron/shops). Each step is retried on its own if Vercel restarts it.
import { sleep } from "workflow";
import { SHOPS } from "../shared/shops";
import { finishShopRun, scrapeShop, sendAlerts } from "../server/lib/sync";

export async function scrapeShops() {
  "use workflow";
  const results: Record<string, { ok: boolean; matched: number }> = {};
  for (const shop of SHOPS) {
    results[shop.id] = await readShop(shop.id);
    await sleep("4s");
  }
  const summary = await rebuildPrices();
  const sent = await notify();
  return { shops: results, items: summary.items, alerts: sent };
}

async function readShop(shopId: string) {
  "use step";
  return scrapeShop(shopId);
}

async function rebuildPrices() {
  "use step";
  return finishShopRun();
}

async function notify() {
  "use step";
  return sendAlerts();
}

