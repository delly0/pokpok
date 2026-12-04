// eBay's "marketplace account deletion" notification endpoint, which eBay requires before it turns on production keys.
// pokpok stores no eBay user data, so there is nothing to delete: it answers eBay's ownership check and accepts notices.
import { createHash } from "node:crypto";

// Any 32 to 80 character string works; it only proves this endpoint is yours. Type the same text into the eBay portal.
// Set EBAY_VERIFICATION_TOKEN in Vercel to use your own instead.
const DEFAULT_TOKEN = "pokpok-ebay-verification-token-2026-x7k2q9m4v8";
const ENDPOINT = "https://pokpok-murex.vercel.app/api/ebay-deletion";

export const challengeResponse = (code, token, endpoint) => createHash("sha256").update(code).update(token).update(endpoint).digest("hex");

export default function handler(req, res) {
  if (req.method === "GET") {
    const code = String(req.query.challenge_code || "");
    if (!code || code.length > 200) return res.status(400).json({ error: "Missing challenge_code." });
    const token = process.env.EBAY_VERIFICATION_TOKEN || DEFAULT_TOKEN;
    res.setHeader("Content-Type", "application/json");
    return res.status(200).json({ challengeResponse: challengeResponse(code, token, process.env.EBAY_ENDPOINT || ENDPOINT) });
  }
  if (req.method === "POST") return res.status(200).json({ ok: true }); // nothing stored, nothing to delete
  return res.status(405).json({ error: "Use GET or POST." });
}
