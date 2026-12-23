/**
 * shared/supabase-cloud.js
 * Cliente nube para Suite Multimedia Docente (Kit de Aula)
 * Adaptado a la tabla real: public.soundboards
 */
(function () {
  const SUPABASE_URL = 'https://ryaujzcxrdheppvfadxw.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ5YXVqemN4cmRoZXBwdmZhZHh3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NDU5NjksImV4cCI6MjExMjEyMTk2OX0.UxfnMY8CeGYRgfjAm06HVuOQyVsm8rqnSf73Ar_lVnI';

  const PUBLIC_COLUMNS = 'id,owner_id,title,visibility,buttons,updated_at';

  function isConfigured() {
    return Boolean(
      SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_ANON_KEY.includes('PEGAR_AQUI') &&
      SUPABASE_URL.startsWith('http')
    );
  }

  function getHeaders(extra = {}) {
    return {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      ...extra
    };
  }

  function buildShareUrl(id) {
    const url = new URL(window.location.href);
    url.searchParams.set('b', id);
    return url.toString();
  }

  function parseButtons(raw) {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        if (parsed && Array.isArray(parsed.buttons)) return parsed.buttons;
      } catch (e) {}
    }
    if (raw && Array.isArray(raw.buttons)) return raw.buttons;
    return [];
  }

  function mapRowToListItem(row) {
    const btns = parseButtons(row.buttons);
    return {
      id: row.id,
      title: row.title || 'Botonera sin título',
      author: row.owner_id || 'Docente',
      visibility: row.visibility || 'public',
      button_count: btns.length,
      updated_at: row.updated_at || null
    };
  }

  function mapRowToBoard(row) {
    const btns = parseButtons(row.buttons);
    return {
      appType: 'soundboard-simple',
      id: row.id,
      title: row.title || 'Botonera sin título',
      author: row.owner_id || 'Docente',
      visibility: row.visibility || 'public',
      buttonCount: btns.length,
      masterVolume: 1.0,
      buttons: btns
    };
  }

  function formatHttpError(status, fallbackText) {
    if (status === 404) {
      return 'HTTP 404: No se encontró el recurso en Supabase (verificá que la tabla public.soundboards o la función upload-board existan).';
    }
    return fallbackText || `HTTP ${status}`;
  }

  async function uploadBoard(boardState, visibility = 'unlisted', honeypot = '') {
    if (!isConfigured()) {
      return { ok: false, reason: 'not_configured' };
    }
    if (!navigator.onLine) {
      return { ok: false, reason: 'offline' };
    }

    try {
      const endpoint = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/upload-board`;
      const safeButtons = Array.isArray(boardState.buttons) ? boardState.buttons : [];
      const safeTitle = boardState.title || 'Botonera sin título';
      const safeAuthor = boardState.author || 'Docente';
      const safeVisibility = visibility === 'public' ? 'public' : 'unlisted';

      const payload = {
        board: {
          title: safeTitle,
          author: safeAuthor,
          buttons: safeButtons
        },
        title: safeTitle,
        author: safeAuthor,
        owner_id: safeAuthor,
        buttons: safeButtons,
        visibility: safeVisibility,
        honeypot: honeypot || ''
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.id) {
        return {
          ok: false,
          error: data.error || formatHttpError(res.status, '')
        };
      }

      return {
        ok: true,
        id: data.id,
        shareUrl: buildShareUrl(data.id)
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch'
      };
    }
  }

  async function listPublicBoards(searchQuery = '') {
    if (!isConfigured()) {
      return { ok: false, reason: 'not_configured', items: [] };
    }
    if (!navigator.onLine) {
      return { ok: false, reason: 'offline', items: [] };
    }

    try {
      const base = `${SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/soundboards`;
      const params = new URLSearchParams({
        select: PUBLIC_COLUMNS,
        visibility: 'eq.public',
        order: 'updated_at.desc',
        limit: '50'
      });

      const q = String(searchQuery || '').trim();
      if (q) {
        params.set('title', `ilike.*${q}*`);
      }

      const res = await fetch(`${base}?${params.toString()}`, {
        method: 'GET',
        headers: getHeaders()
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          error: formatHttpError(res.status, errText),
          items: []
        };
      }

      const rows = await res.json();
      const items = Array.isArray(rows) ? rows.map(mapRowToListItem) : [];
      return { ok: true, items };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch',
        items: []
      };
    }
  }

  async function loadBoardById(boardId) {
    if (!isConfigured()) {
      return { ok: false, reason: 'not_configured' };
    }
    if (!navigator.onLine) {
      return { ok: false, reason: 'offline' };
    }
    if (!boardId) {
      return { ok: false, reason: 'not_found' };
    }

    try {
      const base = `${SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/soundboards`;
      const params = new URLSearchParams({
        select: PUBLIC_COLUMNS,
        id: `eq.${boardId}`,
        limit: '1'
      });

      const res = await fetch(`${base}?${params.toString()}`, {
        method: 'GET',
        headers: getHeaders()
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          error: formatHttpError(res.status, errText)
        };
      }

      const rows = await res.json();
      if (!Array.isArray(rows) || rows.length === 0) {
        return { ok: false, reason: 'not_found' };
      }

      return { ok: true, board: mapRowToBoard(rows[0]) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch'
      };
    }
  }

  window.SuiteCloud = {
    isConfigured,
    uploadBoard,
    listPublicBoards,
    loadBoardById
  };
})();