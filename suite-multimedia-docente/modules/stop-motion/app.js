/* ==========================================================================
   Estudio Stop Motion - Lógica Principal (modules/stop-motion/app.js)
   - StopMotionProject v1.0 (con totalFrames)
   - Fotogramas completos guardados como Blob en IndexedDB (stopMotionFrames)
   - Miniaturas livianas (thumbDataUrl) en el JSON para cuidar la memoria
   - Exportación local a video con MediaRecorder y fallback claro
   ========================================================================== */

(function () {
  'use strict';

  const CANVAS_WIDTH = 640;
  const CANVAS_HEIGHT = 480;
  const LAST_PROJECT_KEY = 'stopMotionLastProjectId';

  let project = createNewProjectObj();
  let selectedIndex = -1;
  let cameraStream = null;
  let isPlaying = false;
  let playTimer = null;
  let currentPlayIdx = 0;

  function createNewProjectObj() {
    return {
      schemaVersion: '1.0',
      id: `sm-${Date.now()}`,
      title: 'Mi película Stop Motion',
      fps: 6,
      updatedAt: new Date().toISOString(),
      totalFrames: 0,
      frames: [] // { id, blobKey, thumbDataUrl, createdAt }
    };
  }

  // Referencias del DOM
  const titleInput = document.getElementById('project-title-input');
  const frameCountBadge = document.getElementById('frame-count-badge');
  const fpsRange = document.getElementById('fps-range');
  const fpsLabel = document.getElementById('fps-label');
  const onionRange = document.getElementById('onion-range');
  const onionLabel = document.getElementById('onion-label');
  const onionOverlay = document.getElementById('onion-overlay');

  const previewCanvas = document.getElementById('preview-canvas');
  const previewCtx = previewCanvas.getContext('2d');
  const previewEmpty = document.getElementById('preview-empty');

  const cameraVideo = document.getElementById('camera-video');
  const cameraOffMsg = document.getElementById('camera-off-msg');
  const btnToggleCamera = document.getElementById('btn-toggle-camera');
  const btnCapture = document.getElementById('btn-capture');

  const btnPlay = document.getElementById('btn-play');
  const btnPause = document.getElementById('btn-pause');
  const loopCheckbox = document.getElementById('loop-checkbox');

  const timelineStrip = document.getElementById('timeline-strip');
  const btnDeleteSelected = document.getElementById('btn-delete-selected');

  const projectsModal = document.getElementById('projects-modal');
  const savedProjectsList = document.getElementById('saved-projects-list');

  const exportModal = document.getElementById('export-modal');
  const exportStatusText = document.getElementById('export-status-text');
  const exportProgressFill = document.getElementById('export-progress-fill');
  const btnCloseExport = document.getElementById('btn-close-export');

  // --------------------------------------------------------------------------
  // Utilidades de imagen y Blob
  // --------------------------------------------------------------------------
  function drawSourceToCanvas(source, width, height) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1C1814';
    ctx.fillRect(0, 0, width, height);

    const srcW = source.videoWidth || source.naturalWidth || source.width;
    const srcH = source.videoHeight || source.naturalHeight || source.height;
    const scale = Math.min(width / srcW, height / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (width - drawW) / 2;
    const dy = (height - drawH) / 2;

    ctx.drawImage(source, dx, dy, drawW, drawH);
    return c;
  }

  function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.85) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  async function addFrameFromSource(source) {
    const fullCanvas = drawSourceToCanvas(source, CANVAS_WIDTH, CANVAS_HEIGHT);
    const fullBlob = await canvasToBlob(fullCanvas, 'image/jpeg', 0.88);

    const thumbCanvas = drawSourceToCanvas(source, 160, 120);
    const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);

    const id = `frame-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const blobKey = `${project.id}:${id}`;

    await SuiteBridge.dbPut('stopMotionFrames', { blobKey, blob: fullBlob });

    project.frames.push({
      id,
      blobKey,
      thumbDataUrl,
      createdAt: new Date().toISOString()
    });
    project.totalFrames = project.frames.length;
    project.updatedAt = new Date().toISOString();

    selectedIndex = project.frames.length - 1;
    await SuiteBridge.dbPut('stopMotionProjects', project);
    localStorage.setItem(LAST_PROJECT_KEY, project.id);
    render();
    drawFrameOnPreview(selectedIndex);
  }

  async function getFullImageBitmapOrElement(blobKey, fallbackThumb) {
    const record = await SuiteBridge.dbGet('stopMotionFrames', blobKey);
    const src = record && record.blob ? URL.createObjectURL(record.blob) : fallbackThumb;
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (record && record.blob) URL.revokeObjectURL(src);
        resolve(img);
      };
      img.onerror = () => {
        if (record && record.blob) URL.revokeObjectURL(src);
        reject(new Error('No se pudo cargar el fotograma.'));
      };
      img.src = src;
    });
  }

  async function drawFrameOnPreview(index) {
    if (index < 0 || index >= project.frames.length) {
      previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      previewEmpty.hidden = false;
      return;
    }
    previewEmpty.hidden = true;
    const frame = project.frames[index];
    try {
      const img = await getFullImageBitmapOrElement(frame.blobKey, frame.thumbDataUrl);
      previewCtx.fillStyle = '#1C1814';
      previewCtx.fillRect(0, 0, previewCanvas.width, previewCanvas.height);
      previewCtx.drawImage(img, 0, 0, previewCanvas.width, previewCanvas.height);
    } catch (_) {}
  }

  // --------------------------------------------------------------------------
  // Renderizado de UI
  // --------------------------------------------------------------------------
  function updateOnionSkin() {
    const last = project.frames[project.frames.length - 1];
    const opacity = Number(onionRange.value) / 100;
    onionLabel.textContent = `${onionRange.value}%`;

    if (last && cameraStream && opacity > 0) {
      onionOverlay.src = last.thumbDataUrl;
      onionOverlay.style.opacity = String(opacity);
      onionOverlay.hidden = false;
    } else {
      onionOverlay.hidden = true;
    }
  }

  function render() {
    titleInput.value = project.title;
    fpsRange.value = String(project.fps);
    fpsLabel.textContent = `${project.fps} FPS`;
    project.totalFrames = project.frames.length;
    frameCountBadge.textContent = `${project.totalFrames} ${project.totalFrames === 1 ? 'fotograma' : 'fotogramas'}`;

    previewEmpty.hidden = project.frames.length > 0;
    btnDeleteSelected.disabled = selectedIndex < 0 || selectedIndex >= project.frames.length;

    timelineStrip.innerHTML = '';
    project.frames.forEach((frame, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `frame-thumb-card ${idx === selectedIndex ? 'selected' : ''}`;
      btn.innerHTML = `
        <img src="${frame.thumbDataUrl}" alt="Fotograma ${idx + 1}" />
        <span class="frame-index">${idx + 1}</span>
      `;
      btn.addEventListener('click', () => {
        stopPlayback();
        selectedIndex = idx;
        render();
        drawFrameOnPreview(idx);
      });
      timelineStrip.appendChild(btn);
    });

    updateOnionSkin();
  }

  // --------------------------------------------------------------------------
  // Cámara en vivo
  // --------------------------------------------------------------------------
  async function toggleCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
      cameraVideo.srcObject = null;
      cameraOffMsg.hidden = false;
      btnToggleCamera.textContent = '📷 Activar cámara';
      btnCapture.disabled = true;
      updateOnionSkin();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      SuiteBridge.showToast('Este dispositivo no permite usar la cámara desde el navegador. Usá "Subir fotos".', 'error', 4500);
      return;
    }

    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      cameraVideo.srcObject = cameraStream;
      cameraOffMsg.hidden = true;
      btnToggleCamera.textContent = '⏹ Apagar cámara';
      btnCapture.disabled = false;
      updateOnionSkin();
    } catch (_) {
      SuiteBridge.showToast('No se pudo acceder a la cámara. Revisá los permisos o usá "Subir fotos".', 'error', 4500);
    }
  }

  // --------------------------------------------------------------------------
  // Reproducción
  // --------------------------------------------------------------------------
  function stopPlayback() {
    isPlaying = false;
    if (playTimer) {
      clearTimeout(playTimer);
      playTimer = null;
    }
    btnPlay.hidden = false;
    btnPause.hidden = true;
  }

  async function playLoopStep() {
    if (!isPlaying || !project.frames.length) return;
    await drawFrameOnPreview(currentPlayIdx);
    currentPlayIdx++;
    if (currentPlayIdx >= project.frames.length) {
      if (loopCheckbox.checked) {
        currentPlayIdx = 0;
      } else {
        stopPlayback();
        return;
      }
    }
    const intervalMs = Math.max(40, Math.round(1000 / Number(project.fps || 6)));
    playTimer = setTimeout(playLoopStep, intervalMs);
  }

  function startPlayback() {
    if (!project.frames.length) {
      SuiteBridge.showToast('Agregá al menos un fotograma para reproducir.', 'info');
      return;
    }
    isPlaying = true;
    currentPlayIdx = 0;
    btnPlay.hidden = true;
    btnPause.hidden = false;
    playLoopStep();
  }

  // --------------------------------------------------------------------------
  // Exportación a video (MediaRecorder + fallback amigable)
  // --------------------------------------------------------------------------
  async function exportVideo() {
    if (!project.frames.length) {
      SuiteBridge.showToast('Todavía no hay fotogramas para exportar.', 'info');
      return;
    }

    stopPlayback();
    exportModal.hidden = false;
    btnCloseExport.hidden = true;
    exportProgressFill.style.width = '0%';
    exportStatusText.textContent = 'Preparando tu animación...';

    if (typeof MediaRecorder === 'undefined' || !previewCanvas.captureStream) {
      exportStatusText.textContent = 'Tu navegador (por ejemplo, algunas versiones de iOS Safari) no permite crear archivos de video directo desde la web. Te recomendamos abrir este proyecto en Chrome/Edge o PC.';
      btnCloseExport.hidden = false;
      return;
    }

    try {
      const stream = previewCanvas.captureStream(project.fps);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise((resolve) => {
        recorder.onstop = resolve;
      });

      recorder.start();
      const frameDelay = Math.round(1000 / Number(project.fps || 6));

      for (let i = 0; i < project.frames.length; i++) {
        await drawFrameOnPreview(i);
        const pct = Math.round(((i + 1) / project.frames.length) * 100);
        exportProgressFill.style.width = `${pct}%`;
        exportStatusText.textContent = `Renderizando fotograma ${i + 1} de ${project.frames.length}...`;
        await new Promise((r) => setTimeout(r, frameDelay));
      }

      recorder.stop();
      await donePromise;

      const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (project.title || 'stop-motion').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${safeName}.webm`;
      a.click();
      URL.revokeObjectURL(url);

      exportStatusText.textContent = '¡Listo! Tu video se descargó en este dispositivo.';
      btnCloseExport.hidden = false;
    } catch (_) {
      exportStatusText.textContent = 'No se pudo generar el video en este navegador. Probá desde Chrome o Edge en computadora.';
      btnCloseExport.hidden = false;
    }
  }

  // --------------------------------------------------------------------------
  // Proyectos guardados localmente (IndexedDB)
  // --------------------------------------------------------------------------
  async function saveProjectLocal() {
    project.title = titleInput.value.trim() || 'Mi película Stop Motion';
    project.totalFrames = project.frames.length;
    project.updatedAt = new Date().toISOString();
    await SuiteBridge.dbPut('stopMotionProjects', project);
    localStorage.setItem(LAST_PROJECT_KEY, project.id);
    SuiteBridge.showToast('Proyecto guardado en este equipo', 'success');
  }

  async function openProjectsModal() {
    savedProjectsList.innerHTML = '<p style="color:var(--text-muted);">Cargando...</p>';
    projectsModal.hidden = false;
    const items = await SuiteBridge.dbGetAll('stopMotionProjects');
    if (!items.length) {
      savedProjectsList.innerHTML = '<p style="color:var(--text-muted);">Todavía no tenés proyectos guardados.</p>';
      return;
    }
    savedProjectsList.innerHTML = '';
    items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    items.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'saved-item';
      row.innerHTML = `
        <div>
          <strong>${item.title}</strong>
          <div style="font-size:0.82rem; color:var(--text-muted);">${item.totalFrames || (item.frames || []).length} fotogramas • ${item.fps || 6} FPS</div>
        </div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="btn btn-primary btn-open">Abrir</button>
          <button type="button" class="btn btn-danger btn-del">Borrar</button>
        </div>
      `;
      row.querySelector('.btn-open').addEventListener('click', () => {
        stopPlayback();
        project = item;
        localStorage.setItem(LAST_PROJECT_KEY, project.id);
        selectedIndex = project.frames.length ? 0 : -1;
        projectsModal.hidden = true;
        render();
        drawFrameOnPreview(selectedIndex);
      });
      row.querySelector('.btn-del').addEventListener('click', async () => {
        for (const f of item.frames || []) {
          await SuiteBridge.dbDelete('stopMotionFrames', f.blobKey);
        }
        await SuiteBridge.dbDelete('stopMotionProjects', item.id);
        if (localStorage.getItem(LAST_PROJECT_KEY) === item.id) {
          localStorage.removeItem(LAST_PROJECT_KEY);
        }
        openProjectsModal();
      });
      savedProjectsList.appendChild(row);
    });
  }

  // --------------------------------------------------------------------------
  // Eventos
  // --------------------------------------------------------------------------
  titleInput.addEventListener('input', () => {
    project.title = titleInput.value;
  });

  fpsRange.addEventListener('input', () => {
    project.fps = Number(fpsRange.value);
    fpsLabel.textContent = `${project.fps} FPS`;
  });

  onionRange.addEventListener('input', updateOnionSkin);

  btnToggleCamera.addEventListener('click', toggleCamera);

  btnCapture.addEventListener('click', async () => {
    if (!cameraStream) return;
    await addFrameFromSource(cameraVideo);
    SuiteBridge.showToast(`Fotograma ${project.totalFrames} capturado`, 'success', 1000);
  });

  document.getElementById('input-upload-frames').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      const url = URL.createObjectURL(file);
      await new Promise((resolve) => {
        const img = new Image();
        img.onload = async () => {
          await addFrameFromSource(img);
          URL.revokeObjectURL(url);
          resolve();
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        img.src = url;
      });
    }
    e.target.value = '';
    if (files.length) {
      SuiteBridge.showToast(`Se agregaron ${files.length} ${files.length === 1 ? 'foto' : 'fotos'}`, 'success');
    }
  });

  btnPlay.addEventListener('click', startPlayback);
  btnPause.addEventListener('click', stopPlayback);

  btnDeleteSelected.addEventListener('click', async () => {
    if (selectedIndex < 0 || selectedIndex >= project.frames.length) return;
    const [removed] = project.frames.splice(selectedIndex, 1);
    if (removed && removed.blobKey) {
      await SuiteBridge.dbDelete('stopMotionFrames', removed.blobKey);
    }
    selectedIndex = Math.min(selectedIndex, project.frames.length - 1);
    await saveProjectLocal();
    render();
    drawFrameOnPreview(selectedIndex);
  });

  document.getElementById('btn-new-project').addEventListener('click', () => {
    stopPlayback();
    project = createNewProjectObj();
    localStorage.setItem(LAST_PROJECT_KEY, project.id);
    selectedIndex = -1;
    render();
    drawFrameOnPreview(-1);
    SuiteBridge.showToast('Nuevo proyecto listo', 'info');
  });

  document.getElementById('btn-save-project').addEventListener('click', saveProjectLocal);
  document.getElementById('btn-open-projects').addEventListener('click', openProjectsModal);
  document.getElementById('btn-close-projects').addEventListener('click', () => { projectsModal.hidden = true; });
  document.getElementById('btn-export-video').addEventListener('click', exportVideo);
  btnCloseExport.addEventListener('click', () => { exportModal.hidden = true; });

  // Inicio: restaurar último proyecto si existe en IndexedDB
  (async function init() {
    const lastId = localStorage.getItem(LAST_PROJECT_KEY);
    if (lastId) {
      try {
        const saved = await SuiteBridge.dbGet('stopMotionProjects', lastId);
        if (saved && Array.isArray(saved.frames)) {
          project = saved;
          selectedIndex = project.frames.length ? 0 : -1;
          render();
          drawFrameOnPreview(selectedIndex);
          return;
        }
      } catch (_) {}
    }
    render();
  })();
})();