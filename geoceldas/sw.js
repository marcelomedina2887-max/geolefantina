// Guarda la aplicación para usarla sin conexión. Los mapas y las búsquedas necesitan internet.
const V = 'geoceldas-v1';
const BASE = ['./', 'index.html', 'estilos.css', 'manifest.webmanifest', 'js/app.js', 'js/nucleo.js', 'js/mapas.js', 'js/almacen.js', 'js/ia.js', 'js/informes.js', 'js/ejemplo.js', 'vendor/anthropic.js', 'vendor/excel.js', 'vendor/pdf.js', 'vendor/docx.js', 'vendor/planilla.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png', 'iconos/icono-192.png', 'iconos/icono-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('geoceldas-') && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
