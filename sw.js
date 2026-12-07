// Service worker mínimo: permite instalar la app. No guarda nada en caché (siempre la versión más reciente).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
