// Backup and sync by code. No account: the code is the key (80 random bits), so keep it private.
//   POST { data }        -> { code }   new backup
//   POST { code, data }  -> { ok }     update an existing backup
//   GET  ?code=...       -> { data }   restore
// Backups expire after 180 days without use; every save or restore renews them.
import { randomBytes } from "node:crypto";
import { dbReady, redis, notReady } from "./_lib.js";
import { cleanBackup } from "../src/backup.js";

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alike letters
const TTL = String(60 * 60 * 24 * 180);

const newCode = () => {
  const bytes = randomBytes(16);
  const raw = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return raw.match(/.{4}/g).join("-");
};
const validCode = (c) => typeof c === "string" && /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/.test(c);

export default async function handler(req, res) {
  if (!dbReady()) return notReady(res);
  try {
    if (req.method === "GET") {
      const code = String((req.query || {}).code || "").toLowerCase().trim();
      if (!validCode(code)) return res.status(400).json({ error: "That code is not in the right format." });
      const raw = await redis("GET", `backup:${code}`);
      if (!raw) return res.status(404).json({ error: "No backup found for that code." });
      await redis("EXPIRE", `backup:${code}`, TTL);
      return res.status(200).json({ data: JSON.parse(raw) });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Use GET or POST." });
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (JSON.stringify(body).length > 120000) return res.status(413).json({ error: "Backup too large." });
    const data = cleanBackup(body.data);
    if (!data) return res.status(400).json({ error: "Nothing to back up." });
    if (body.code !== undefined) {
      const code = String(body.code).toLowerCase().trim();
      if (!validCode(code)) return res.status(400).json({ error: "That code is not in the right format." });
      if (!(await redis("EXISTS", `backup:${code}`))) return res.status(404).json({ error: "No backup found for that code." });
      await redis("SET", `backup:${code}`, JSON.stringify(data), "EX", TTL);
      return res.status(200).json({ ok: true });
    }
    const code = newCode();
    await redis("SET", `backup:${code}`, JSON.stringify(data), "EX", TTL, "NX");
    return res.status(200).json({ code });
  } catch {
    return res.status(500).json({ error: "The backup service failed. Try again." });
  }
}
