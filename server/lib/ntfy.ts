// Alerts go out through ntfy (ntfy.sh, or your own server): a plain HTTP post to a topic.
// Subscribe to the same topic in the ntfy app on your phone to receive them.
export type Notice = { title: string; message: string; click?: string; tags?: string[]; priority?: number };

export const ntfyConfig = () => ({
  url: (process.env.NTFY_URL || "https://ntfy.sh").replace(/\/+$/, ""),
  topic: process.env.NTFY_TOPIC || "",
  token: process.env.NTFY_TOKEN || "",
});

export async function publish(n: Notice): Promise<{ ok: boolean; error?: string }> {
  const { url, topic, token } = ntfyConfig();
  if (!topic) return { ok: false, error: "NTFY_TOPIC is not set" };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ topic, title: n.title, message: n.message, ...(n.click ? { click: n.click } : {}), tags: n.tags ?? [], priority: n.priority ?? 3 }),
    signal: AbortSignal.timeout(15000),
  });
  return res.ok ? { ok: true } : { ok: false, error: `ntfy answered ${res.status}` };
}
