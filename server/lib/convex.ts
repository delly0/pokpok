import { ConvexHttpClient } from "convex/browser";

export { api } from "../../convex/_generated/api";

let client: ConvexHttpClient | null = null;

export function convex(): ConvexHttpClient {
  const url = process.env.CONVEX_URL || process.env.VITE_CONVEX_URL;
  if (!url) throw new Error("CONVEX_URL is not set");
  return (client ??= new ConvexHttpClient(url));
}

export function secret(): string {
  const s = process.env.INGEST_SECRET;
  if (!s) throw new Error("INGEST_SECRET is not set");
  return s;
}
