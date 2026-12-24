// Garde une copie de la page pour l'ouvrir sans réseau. Le réseau passe toujours en premier.
const CACHE = 'bulle-3';
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(['./', 'style.css?v=3', 'app.js?v=3', 'player.html?v=3', 'player.js?v=3'])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE && /^(telecommande|bulle)-/.test(x)).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // Les adresses avec « ? » (retour de connexion Spotify) ne sont jamais mises en cache.
  if (e.request.method !== 'GET' || u.origin !== location.origin || (u.search && !/^\?v=\d+$/.test(u.search))) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || Response.error()));
});
