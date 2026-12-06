'use strict';
/*
 * Andrômeda Cam — página guardada no celular (0.47).
 * O link do convite abre a página no GitHub Pages. Na rede móvel o GitHub às vezes não responde ("Não é possível acessar esse
 * site"), e sem a página a câmera nem começa. Depois da primeira abertura, a página fica guardada no aparelho: sempre busca a
 * versão nova na internet (para receber as atualizações) e, se o servidor não responder em 6 s, abre a cópia guardada.
 * A conexão com a mesa não passa por aqui (ponto de encontro e ligação direta são feitos pela própria página).
 */
const CACHE = 'andromeda-cam-v1';
const CORE = ['./', './index.html', './cam.css', './config.js', './relay.js', './cam.js', './optics.js','./sw-boot.js', './icon.png', './manifest.json', './ponto.html', './ponto.css', './ponto.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {}))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([fetch(req, { cache: 'no-cache' }), new Promise((_, no) => setTimeout(() => no(Error('sem resposta')), 6000))]);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('./index.html') || await cache.match('./') : null);
      if (hit) return hit;
      throw err;
    }
  })());
});
