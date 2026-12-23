/* ==========================================================================
   Suite Multimedia Docente - Service Worker (sw.js)
   Guarda los archivos de la interfaz (App Shell) para uso Offline.
   NO borra datos del usuario (esos viven en IndexedDB).
   ========================================================================== */

const CACHE_VERSION = 'suite-docente-v1.1.0';

const APP_SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './shared/suite-theme.css',
  './shared/suite-bridge.js',
  './shared/supabase-cloud.js',
  './icons/kit-docente.png',
  './icons/kit-docente-192.png',
  './icons/soundboard-simple.png',
  './icons/stop-motion-tool.png',
  './modules/Soundboard-simple/index.html',
  './modules/Soundboard-simple/style.css',
  './modules/Soundboard-simple/app.js',
  './modules/stop-motion/index.html',
  './modules/stop-motion/style.css',
  './modules/stop-motion/app.js'
];

// Instalación: guarda todos los archivos base
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL_FILES))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

// Activación: limpia versiones viejas del caché de la app
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// Estrategia: primero busca en caché (instantáneo y offline); si no está, va a la red
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Nunca cachear llamadas a Supabase
  if (req.url.includes('supabase.co')) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).catch(() => {
        if (req.mode === 'navigate') {
          return caches.match('./index.html');
        }
      });
    })
  );
});