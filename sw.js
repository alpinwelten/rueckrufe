// Service Worker für "Rückruf-Radar"
// Ohne Build-Schritt, GitHub Pages unter Unterpfad /rueckrufe/ -> ausschließlich relative Pfade ("./")

// Cache-Name mit Version. Bei Änderungen der App-Shell die Versionsnummer hochzählen,
// damit alte Caches im activate-Schritt entfernt werden.
const CACHE = 'rueckrufe-v11';
// Daran erkennt der Service Worker seine eigenen Caches (auch ältere Versionen).
const VORSILBE = 'rueckrufe-';

// App-Shell: Dateien, die für den Offline-Betrieb beim Installieren vorgecacht werden.
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './karten.js',
  './manifest.webmanifest',
  './fonts/hanken-grotesk/hanken-grotesk-latin-wght-normal.woff2',
  './fonts/sofia-sans-condensed/sofia-sans-condensed-latin-wght-normal.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

// --- Install: App-Shell vorcachen ---------------------------------------------
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => {
      // Jede Ressource einzeln hinzufügen, damit eine fehlende Datei (404) nicht
      // die gesamte Installation scheitern lässt (cache.addAll wäre "alles-oder-nichts").
      return Promise.all(
        APP_SHELL.map((url) =>
          // Am HTTP-Cache vorbei: sonst könnten alte und neue Dateien gemischt im neuen Cache landen.
          cache.add(new Request(url, { cache: 'reload' })).catch((err) => {
            // Fehlende Ressource nur protokollieren, Installation fortsetzen.
            console.warn('[SW] Vorcachen fehlgeschlagen:', url, err);
          })
        )
      );
    })
  );
  // Neuen Service Worker sofort aktivieren, ohne auf das Schließen alter Tabs zu warten.
  self.skipWaiting();
});

// Die zuletzt geladenen Rückrufe in den neuen Cache mitnehmen. Sonst stünde die App
// nach einem Update ohne Daten da, bis sie wieder Netz hat.
async function nimmDatenMit(keys) {
  const neu = await caches.open(CACHE);
  if (await neu.match('./data/recalls.json')) return;
  for (const key of keys) {
    const daten = key !== CACHE && await (await caches.open(key)).match('./data/recalls.json');
    if (daten) { await neu.put('./data/recalls.json', daten); return; }
  }
}

// --- Activate: alte Caches entfernen ------------------------------------------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (alle) => {
      // Nur eigene Caches anfassen: Cache Storage gilt für die ganze Adresse, also auch für
      // andere Apps unter derselben Domain.
      const keys = alle.filter((key) => key.startsWith(VORSILBE));
      await nimmDatenMit(keys).catch(() => {});
      return Promise.all(
        keys
          // Eigene Caches mit anderem Namen (ältere Versionen) löschen.
          .filter((key) => key !== CACHE)
          .map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim()) // sofort Kontrolle über offene Clients übernehmen
  );
});

// --- Fetch: Caching-Strategien ------------------------------------------------
self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Nur GET-Anfragen behandeln (POST/PUT etc. unverändert durchreichen).
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Nur same-origin behandeln. Externe Hosts (z. B. Quelllinks, externe Bilder)
  // NICHT abfangen -> der Browser holt sie ganz normal selbst.
  if (url.origin !== self.location.origin) return;

  // Strategie 1: Rückruf-Daten -> NETWORK-FIRST (immer möglichst frische Daten).
  if (url.pathname.endsWith('/data/recalls.json')) {
    event.respondWith(networkFirst(req));
    return;
  }

  // Strategie 2: App-Shell / sonstige same-origin GETs -> STALE-WHILE-REVALIDATE.
  event.respondWith(staleWhileRevalidate(req));
});

// --- Strategie: Network-First (für recalls.json) ------------------------------
async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    // Zuerst das Netzwerk versuchen, um aktuelle Daten zu erhalten.
    const fresh = await fetch(req);
    // Erfolgreiche Antwort im Cache aktualisieren (für späteren Offline-Zugriff).
    if (fresh && fresh.ok) {
      cache.put(req, fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch (err) {
    // Netzfehler -> auf zwischengespeicherte Version zurückfallen.
    const cached = await cache.match(req);
    if (cached) return cached;
    // Weder Netz noch Cache: definierte Fehlerantwort statt unbehandelter Exception.
    return new Response(
      JSON.stringify({ error: 'offline', items: [] }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

// --- Strategie: Stale-While-Revalidate (App-Shell & übrige Ressourcen) ---------
async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req);

  // Im Hintergrund das Netzwerk anfragen und den Cache aktualisieren.
  const networkPromise = fetch(req)
    .then((res) => {
      if (res && res.ok) {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    })
    .catch(() => null); // Netzfehler robust ignorieren

  // Sofort den Cache-Treffer zurückgeben (schnell), Aktualisierung läuft nebenbei.
  if (cached) return cached;

  // Kein Cache-Treffer: auf die Netzwerkantwort warten.
  const network = await networkPromise;
  if (network) return network;

  // Weder Cache noch Netz: bei Navigationen auf die App-Shell (index.html) zurückfallen,
  // damit die App auch offline und bei tiefen Routen startet.
  if (req.mode === 'navigate') {
    const fallback = await cache.match('./index.html');
    if (fallback) return fallback;
  }

  // Letzter Ausweg: schlichte Fehlerantwort (keine unbehandelte Exception).
  return new Response('Offline', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}
