/* ==========================================================================
   Suite Multimedia Docente - Puente Compartido (shared/suite-bridge.js)
   Incluye:
   - IndexedDB local (botoneras y proyectos Stop Motion 100% locales)
   - Solicitud de persistencia (protección iOS Safari)
   - Desbloqueo silencioso de audio en iOS
   - Migrador automático de botoneras V1 -> BoardSchema v2.0
   - Registro seguro de Service Worker (solo http/https, omite file:// Electron)
   - Notificaciones (Toasts) e insignia Online/Offline
   ========================================================================== */

(function (global) {
  'use strict';

  const DB_NAME = 'SuiteMultimediaDocenteDB';
  const DB_VERSION = 1;
  const MAX_RAW_UPLOAD_BYTES = 10 * 1024 * 1024;  // ~10 MB crudos antes de Base64
  const MAX_JSON_BYTES = 15 * 1024 * 1024;        // 15 MB tope JSON final

  let dbPromise = null;
  let audioUnlocked = false;

  // --------------------------------------------------------------------------
  // 1. Notificaciones rápidas (Toasts)
  // --------------------------------------------------------------------------
  function showToast(message, type = 'info', durationMs = 3500) {
    let container = document.getElementById('suite-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'suite-toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `suite-toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, durationMs);
  }

  // --------------------------------------------------------------------------
  // 2. Base de datos local IndexedDB
  // --------------------------------------------------------------------------
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('Este navegador no soporta guardado local avanzado (IndexedDB).'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('boards')) {
          db.createObjectStore('boards', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('stopMotionProjects')) {
          db.createObjectStore('stopMotionProjects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('stopMotionFrames')) {
          db.createObjectStore('stopMotionFrames', { keyPath: 'blobKey' });
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function dbPut(storeName, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbGet(storeName, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbGetAll(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbDelete(storeName, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  // Solicitar almacenamiento persistente (clave en iOS Safari y netbooks)
  async function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        await navigator.storage.persist();
      }
      if (navigator.storage && navigator.storage.estimate) {
        return await navigator.storage.estimate();
      }
    } catch (_) {
      // Ignorar si el navegador restringe la API
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // 3. Desbloqueo silencioso de audio para iOS Safari
  // --------------------------------------------------------------------------
  function setupIOSAudioUnlock() {
    const unlock = () => {
      if (audioUnlocked) return;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const buffer = ctx.createBuffer(1, 1, 22050);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);
          source.start(0);
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
          audioUnlocked = true;
        }
      } catch (_) {}
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchend', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('touchend', unlock, true);
  }

  // --------------------------------------------------------------------------
  // 4. Registro seguro de Service Worker (solo http/https, omite file:// Electron)
  // --------------------------------------------------------------------------
  function registerServiceWorker(swPath = './sw.js') {
    const isWeb = window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (!isWeb || !('serviceWorker' in navigator)) return;

    window.addEventListener('load', () => {
      navigator.serviceWorker.register(swPath).catch(() => {
        // Silencioso para no asustar al docente si está offline en primera carga
      });
    });
  }

  // --------------------------------------------------------------------------
  // 5. Insignia de estado de conexión (Online / Offline)
  // --------------------------------------------------------------------------
  function bindNetworkBadge(elementId = 'net-status-badge') {
    const update = () => {
      const el = document.getElementById(elementId);
      if (!el) return;
      const online = navigator.onLine;
      el.className = `net-badge ${online ? 'online' : 'offline'}`;
      el.textContent = online ? '● En línea' : '● Sin internet (Modo local)';
    };
    window.addEventListener('online', () => {
      update();
      showToast('Volvió la conexión a internet', 'success');
    });
    window.addEventListener('offline', () => {
      update();
      showToast('Estás sin internet: podés seguir trabajando y guardando en tu equipo', 'info', 4500);
    });
    update();
  }

  // --------------------------------------------------------------------------
  // 6. Detección simple de iOS Safari no instalado (para mostrar guía)
  // --------------------------------------------------------------------------
  function isIOSSafariNotInstalled() {
    const ua = window.navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    return isIOS && !isStandalone;
  }

  // --------------------------------------------------------------------------
  // 7. Migrador retrocompatible: Botonera V1 -> BoardSchema v2.0
  // --------------------------------------------------------------------------
  function estimateByteSize(obj) {
    try {
      return new Blob([JSON.stringify(obj)]).size;
    } catch (_) {
      return JSON.stringify(obj).length;
    }
  }

  function migrateBoardSchema(rawJson) {
    if (!rawJson || typeof rawJson !== 'object') {
      throw new Error('El archivo no es una botonera válida.');
    }

    // Si ya es v2.0, asegurar campos requeridos y totalSizeBytes
    if (rawJson.schemaVersion === '2.0') {
      const normalized = {
        ...rawJson,
        buttons: Array.isArray(rawJson.buttons) ? rawJson.buttons : [],
        slides: Array.isArray(rawJson.slides) ? rawJson.slides : []
      };
      normalized.totalSizeBytes = estimateByteSize(normalized);
      return normalized;
    }

    // Migración desde formatos antiguos (V1)
    const oldButtons = Array.isArray(rawJson.buttons) ? rawJson.buttons : (Array.isArray(rawJson) ? rawJson : []);
    const migratedButtons = oldButtons.map((btn, idx) => {
      const audioRef = btn.audioData || btn.audio || btn.sound || (btn.media && btn.media.kind === 'audio' ? btn.media.ref : '');
      const videoRef = btn.videoUrl || btn.videoData || (btn.media && btn.media.kind === 'video' ? btn.media.ref : '');

      let media = { kind: 'none', source: 'none', ref: '' };
      if (videoRef) {
        const isExternal = /^https?:\/\//i.test(videoRef);
        media = { kind: 'video', source: isExternal ? 'external_url' : 'embedded', ref: videoRef };
      } else if (audioRef) {
        const isExternal = /^https?:\/\//i.test(audioRef);
        media = { kind: 'audio', source: isExternal ? 'external_url' : 'embedded', ref: audioRef };
      }

      return {
        id: btn.id || `btn-${idx + 1}`,
        label: btn.label || btn.name || btn.title || `Botón ${idx + 1}`,
        color: btn.color || '#D96B27',
        keyHint: btn.key || btn.keyHint || '',
        imageData: btn.imageData || btn.image || '',
        media
      };
    });

    const boardV2 = {
      schemaVersion: '2.0',
      id: rawJson.id || `board-${Date.now()}`,
      title: rawJson.title || rawJson.name || 'Botonera sin título',
      author: rawJson.author || 'Docente',
      license: rawJson.license || 'CC BY-NC-SA 4.0',
      mode: rawJson.mode === 'quiz' ? 'quiz' : 'story',
      updatedAt: new Date().toISOString(),
      buttons: migratedButtons,
      slides: Array.isArray(rawJson.slides) ? rawJson.slides : [],
      totalSizeBytes: 0
    };

    boardV2.totalSizeBytes = estimateByteSize(boardV2);
    return boardV2;
  }

  // Inicialización automática al cargar el script
  setupIOSAudioUnlock();
  requestPersistentStorage();

  // Exportar API global
  global.SuiteBridge = {
    MAX_RAW_UPLOAD_BYTES,
    MAX_JSON_BYTES,
    showToast,
    dbPut,
    dbGet,
    dbGetAll,
    dbDelete,
    requestPersistentStorage,
    registerServiceWorker,
    bindNetworkBadge,
    isIOSSafariNotInstalled,
    estimateByteSize,
    migrateBoardSchema,
    isElectron: () => window.location.protocol === 'file:' || Boolean(window.electronAPI)
  };
})(window);