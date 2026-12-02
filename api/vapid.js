import { dbReady, configurePush, notReady } from "./_lib.js";

export default async function handler(req, res) {
  if (!dbReady()) return notReady(res);
  try {
    const keys = await configurePush();
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ publicKey: keys.publicKey });
  } catch {
    return res.status(500).json({ error: "Could not load the alert keys." });
  }
}
