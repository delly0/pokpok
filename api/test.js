import { dbReady, redis, subId, configurePush, sendTo, removeSub, notReady } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  if (!dbReady()) return notReady(res);

  const endpoint = req.body && typeof req.body.endpoint === "string" ? req.body.endpoint : "";
  if (!endpoint || endpoint.length > 1000) return res.status(400).json({ error: "Missing endpoint." });

  try {
    const id = subId(endpoint);
    const raw = await redis("GET", `sub:${id}`);
    if (!raw) return res.status(404).json({ error: "This device is not registered for alerts yet." });

    // One test every 20 seconds per device.
    const allowed = await redis("SET", `testlimit:${id}`, "1", "NX", "EX", "20");
    if (!allowed) return res.status(429).json({ error: "Please wait a few seconds before sending another test." });

    await configurePush();
    const result = await sendTo(JSON.parse(raw), {
      title: "Release Radar",
      body: "Test alert: this device is set up.",
      url: "/",
    });
    if (!result.ok) {
      if (result.gone) await removeSub(id);
      return res.status(502).json({ error: "The push service rejected the alert. Turn alerts off and on again." });
    }
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(500).json({ error: "Could not send the test alert." });
  }
}
