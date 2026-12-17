// Offline cache. Bump VERSION after changing files so phones pick up the update.
const VERSION = 'erg-v12';
const FILES = ['./', 'index.html', 'app.js', 'workout.js', 'routes.js', 'world.js', 'props.js', 'map.js', 'mapworker.js', 'vendor/post/postprocessing/EffectComposer.js', 'vendor/post/postprocessing/RenderPass.js', 'vendor/post/postprocessing/UnrealBloomPass.js', 'vendor/post/postprocessing/OutputPass.js', 'vendor/post/postprocessing/ShaderPass.js', 'vendor/post/postprocessing/MaskPass.js', 'vendor/post/postprocessing/Pass.js', 'vendor/post/shaders/CopyShader.js', 'vendor/post/shaders/LuminosityHighPassShader.js', 'vendor/post/shaders/OutputShader.js', 'vendor/three.module.min.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
// network first, cache fallback
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});
