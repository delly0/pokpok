// Browser side of push alerts. Talks to the /api endpoints in /api/*.js.

const API = "/api";

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function keyToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// Only the alert choices leave the device. The phone-number field is never sent.
function slim(prefs) {
  return { triggers: prefs.triggers, lead: prefs.lead, paused: prefs.paused, quiet: prefs.quiet };
}

async function post(path, body) {
  const res = await fetch(`${API}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? await reg.pushManager.getSubscription() : null;
  } catch {
    return null;
  }
}

// Must be called from a click: browsers only show the permission prompt after a user gesture.
export async function enablePush(prefs, watch, priceAlerts = [], favourites = []) {
  if (!pushSupported()) throw new Error("This browser does not support push notifications.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notifications are blocked. Allow them in your browser settings, then try again.");
  }

  const keyRes = await fetch(`${API}/vapid`);
  const keyData = await keyRes.json().catch(() => ({}));
  if (!keyRes.ok) throw new Error(keyData.error || "Alerts are not set up on the server yet.");

  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: keyToBytes(keyData.publicKey) };

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe(options);
  }
  await post("subscribe", { subscription: sub.toJSON(), prefs: slim(prefs), watch, priceAlerts, favourites });
  return sub;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  try {
    await post("unsubscribe", { endpoint: sub.endpoint });
  } catch {
    /* still remove it from this device */
  }
  await sub.unsubscribe();
}

export async function sendTest() {
  const sub = await currentSubscription();
  if (!sub) throw new Error("Turn alerts on for this device first.");
  await post("test", { endpoint: sub.endpoint });
}

// Keeps the server copy of your choices and watchlist current. Silent if alerts are off.
export async function syncPush(prefs, watch, priceAlerts = [], favourites = []) {
  try {
    if (!pushSupported() || Notification.permission !== "granted") return;
    const sub = await currentSubscription();
    if (!sub) return;
    await post("subscribe", { subscription: sub.toJSON(), prefs: slim(prefs), watch, priceAlerts, favourites });
  } catch {
    /* try again on the next change */
  }
}
