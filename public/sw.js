// Service worker: shows push notifications, opens the site when one is tapped, and keeps the app working offline.
// The prices and dates are bundled into the app's own files, so keeping those files is enough to open the app with no signal.
const CACHE = "pokpok-v1";
const SHELL = ["/", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png"];

// The first visit is not controlled by this worker yet, so the page's script and style files are fetched here too.
async function warm() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  const html = await (await fetch("/")).text();
  const files = [...new Set(html.match(/\/assets\/[^"'\s>]+/g) || [])];
  await Promise.all(files.map((f) => cache.add(f).catch(() => {})));
}
self.addEventListener("install", (event) => {
  event.waitUntil(warm().catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
);

async function put(request, response) {
  if (response && response.ok && response.type === "basic") {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return; // shops, alerts and sync always go to the network
  if (request.mode === "navigate") {
    // Newest page when online (so updates arrive straight away), the saved page when offline.
    event.respondWith(
      fetch(request)
        .then((res) => put("/", res))
        .catch(() => caches.match("/").then((hit) => hit || Response.error()))
    );
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    // Files with a hash in the name never change, so the saved copy is always right.
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((res) => put(request, res))));
    return;
  }
  event.respondWith(
    fetch(request)
      .then((res) => put(request, res))
      .catch(() => caches.match(request).then((hit) => hit || Response.error()))
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "pokpok", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  if (/^https:\/\//.test(url)) return event.waitUntil(self.clients.openWindow(url)); // a shop link
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
