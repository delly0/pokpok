import { dbReady, subId, removeSub, notReady } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  if (!dbReady()) return notReady(res);

  const endpoint = req.body && typeof req.body.endpoint === "string" ? req.body.endpoint : "";
  if (!endpoint || endpoint.length > 1000) return res.status(400).json({ error: "Missing endpoint." });

  try {
    await removeSub(subId(endpoint));
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(500).json({ error: "Could not turn alerts off." });
  }
}
