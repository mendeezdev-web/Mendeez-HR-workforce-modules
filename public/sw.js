// Shows the pop-ups the server sends (lib/services/alerts.ts) and opens their page. It stores nothing and never touches
// a page or a request, so the app always loads from the server.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = event.data.json();
  } catch {
    // a message without text still has to show something
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(alert.title || "Mendeez", { body: alert.body || "", icon: "/brand/mark.png", data: { url: alert.url || "/" } }),
      self.clients.matchAll({ type: "window" }).then((tabs) => tabs.forEach((tab) => tab.postMessage("alert"))),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then(async (tabs) => {
      try {
        if (tabs[0]) return await (await tabs[0].focus()).navigate(url);
      } catch {
        // the open tab cannot be moved: use a new one
      }
      return self.clients.openWindow(url);
    }),
  );
});
