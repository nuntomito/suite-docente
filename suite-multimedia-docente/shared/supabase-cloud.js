/* ==========================================================================
   Suite Multimedia Docente - Cliente Nube (shared/supabase-cloud.js)
   Funciona SIN usuario ni contraseña (Regla Innegociable #2)
   ========================================================================== */

(function (global) {
  'use strict';

  // 🔧 CONFIGURACIÓN DE SUPABASE
  const CLOUD_CONFIG = {
    SUPABASE_URL: 'https://ryaujzcxrdheppvfadxw.supabase.co',
    SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ5YXVqemN4cmRoZXBwdmZhZHh3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NDU5NjksImV4cCI6MjExMjEyMTk2OX0.UxfnMY8CeGYRgfjAm06HVuOQyVsm8rqnSf73Ar_lVnI',
    UPLOAD_FUNCTION: 'upload-board',
    BUCKET_NAME: 'boards-bundles'
  };

  function isConfigured() {
    return Boolean(CLOUD_CONFIG.SUPABASE_URL && CLOUD_CONFIG.SUPABASE_ANON_KEY);
  }

  // Listar botoneras públicas para el explorador/galería
  async function listPublicBoards(searchText = '') {
    if (!isConfigured()) {
      return { ok: false, reason: 'not_configured', items: [] };
    }
    if (!navigator.onLine) {
      return { ok: false, reason: 'offline', items: [] };
    }

    let url = `${CLOUD_CONFIG.SUPABASE_URL}/rest/v1/boards?visibility=eq.public&status=eq.active&order=created_at.desc&limit=50`;
    if (searchText.trim()) {
      const q = encodeURIComponent(`*${searchText.trim()}*`);
      url += `&title=ilike.${q}`;
    }

    try {
      const res = await fetch(url, {
        headers: {
          apikey: CLOUD_CONFIG.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${CLOUD_CONFIG.SUPABASE_ANON_KEY}`
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = await res.json();
      return { ok: true, items };
    } catch (err) {
      return { ok: false, reason: 'error', error: err.message, items: [] };
    }
  }

  // Descargar una botonera completa usando su ID (?b=...)
  async function loadBoardById(boardId) {
    if (!isConfigured()) {
      return { ok: false, reason: 'not_configured' };
    }
    if (!navigator.onLine) {
      return { ok: false, reason: 'offline' };
    }

    try {
      const metaRes = await fetch(
        `${CLOUD_CONFIG.SUPABASE_URL}/rest/v1/boards?id=eq.${encodeURIComponent(boardId)}&select=*`,
        {
          headers: {
            apikey: CLOUD_CONFIG.SUPABASE_ANON_KEY,
            Authorization: `Bearer ${CLOUD_CONFIG.SUPABASE_ANON_KEY}`
          }
        }
      );
      if (!metaRes.ok) throw new Error('No se pudo buscar la botonera.');
      const rows = await metaRes.json();
      if (!rows.length) return { ok: false, reason: 'not_found' };

      const meta = rows[0];
      const fileUrl = `${CLOUD_CONFIG.SUPABASE_URL}/storage/v1/object/public/${CLOUD_CONFIG.BUCKET_NAME}/${meta.storage_path}`;
      const fileRes = await fetch(fileUrl);
      if (!fileRes.ok) throw new Error('No se pudo descargar el archivo de la botonera.');
      const rawJson = await fileRes.json();

      const board = global.SuiteBridge
        ? global.SuiteBridge.migrateBoardSchema(rawJson)
        : rawJson;

      return { ok: true, meta, board };
    } catch (err) {
      return { ok: false, reason: 'error', error: err.message };
    }
  }

  // Subir y compartir botonera (vía Edge Function anti-spam)
  async function uploadBoard(boardJson, visibility = 'unlisted', honeypot = '') {
    if (!isConfigured()) {
      return { ok: false, reason: 'not_configured' };
    }
    if (!navigator.onLine) {
      return { ok: false, reason: 'offline' };
    }
    if (honeypot) {
      return { ok: false, reason: 'spam_detected' };
    }

    const sizeBytes = global.SuiteBridge
      ? global.SuiteBridge.estimateByteSize(boardJson)
      : new Blob([JSON.stringify(boardJson)]).size;

    const maxBytes = (global.SuiteBridge && global.SuiteBridge.MAX_JSON_BYTES) || 15 * 1024 * 1024;
    if (sizeBytes > maxBytes) {
      return {
        ok: false,
        reason: 'too_large',
        error: 'La botonera supera el tamaño máximo permitido (15 MB). Probá usar enlaces de YouTube para los videos.'
      };
    }

    try {
      const endpoint = `${CLOUD_CONFIG.SUPABASE_URL}/functions/v1/${CLOUD_CONFIG.UPLOAD_FUNCTION}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: CLOUD_CONFIG.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${CLOUD_CONFIG.SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          title: boardJson.title || 'Botonera sin título',
          author: boardJson.author || 'Docente',
          license: boardJson.license || 'CC BY-NC-SA 4.0',
          visibility: visibility === 'public' ? 'public' : 'unlisted',
          button_count: Array.isArray(boardJson.buttons) ? boardJson.buttons.length : 0,
          size_bytes: sizeBytes,
          payload: boardJson,
          website: honeypot // campo trampa invisible anti-bots
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, reason: 'error', error: data.error || `Error ${res.status}` };
      }

      return { ok: true, id: data.id, shareUrl: `${window.location.origin}/modules/Soundboard-simple/?b=${data.id}` };
    } catch (err) {
      return { ok: false, reason: 'error', error: err.message };
    }
  }

  global.SuiteCloud = {
    CLOUD_CONFIG,
    isConfigured,
    listPublicBoards,
    loadBoardById,
    uploadBoard
  };
})(window);