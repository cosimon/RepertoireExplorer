// Loaded only by the loopback preview. Keep a single atomic snapshot per origin.
(() => {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('repertoire-explorer', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('imports');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });

  async function snapshot(value) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('imports', value ? 'readwrite' : 'readonly');
      const store = tx.objectStore('imports');
      const request = value ? store.put(value, 'games-v1') : store.get('games-v1');
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  const hint = document.createElement('p');
  hint.className = 'font-body text-body-sm text-on-surface-variant';
  hint.textContent = 'Local preview saves games, usernames and settings in this browser. Clear site data to remove them.';
  document.getElementById('sync-form').prepend(hint);

  const settingsKey = 'repertoire-explorer.settings.v1';
  const ranges = ['depth-slider', 'branch-spread', 'level-spacing', 'gravity', 'repulsion'];
  const fields = { cc: inputChessCom, li: inputLichess };
  const limits = {};
  const byId = id => document.getElementById(id);
  let dataset = 'demo';
  let ready = false;
  let lastSettings;
  let warned = false;

  function saveSettings() {
    if (!ready) return;
    const { color, graphPalette, lens, focusLine, boardFlipped, autoOrbit,
      yaw, pitch, zoom, panX, panY, selectedId } = state;
    try {
      const json = JSON.stringify({
        dataset, color, graphPalette, lens, focusLine, boardFlipped, autoOrbit,
        yaw, pitch, zoom, panX, panY, selectedId, opening: state.opening?.name ?? null,
        requestedMinimum, deep: Boolean(analysis), limits,
        ranges: Object.fromEntries(ranges.map(id => [id, byId(id).valueAsNumber])),
        users: { cc: inputChessCom.value.trim(), li: inputLichess.value.trim() },
      });
      if (json === lastSettings) return;
      localStorage.setItem(settingsKey, json);
      lastSettings = json;
    } catch (error) {
      if (!warned) console.warn('Could not save preferences', error);
      warned = true;
    }
  }

  function setRange(slider, value) {
    if (!Number.isInteger(value)) return;
    slider.value = Math.max(Number(slider.min), Math.min(Number(slider.max), value));
    slider.dispatchEvent(new Event('input'));
  }

  function restoreSettings() {
    const saved = JSON.parse(localStorage.getItem(settingsKey));
    if (!saved || typeof saved !== 'object') return;
    for (const [key, field] of Object.entries(fields)) {
      const name = saved.users?.[key];
      if (typeof name === 'string' && /^[a-z0-9_-]{1,50}$/i.test(name)) field.value = name;
      const limit = saved.limits?.[key];
      if (limit?.name === field.value && Number.isInteger(limit.value)) limits[key] = limit;
    }
    if (Number.isInteger(saved.requestedMinimum) && saved.requestedMinimum > 0) {
      requestedMinimum = Math.min(10000, saved.requestedMinimum);
    }
    if (['white', 'black'].includes(saved.color)) byId('tab-' + saved.color).click();
    let sameOpening = false;
    if (saved.dataset === dataset) {
      const index = openings.findIndex(o => o.name === saved.opening);
      if (index >= 0 || saved.opening === null) {
        openingSelect.value = String(index);
        activateOpening();
        sameOpening = true;
      }
    }
    for (const id of ranges) setRange(byId(id), saved.ranges?.[id]);
    if (sameOpening && getActiveDataset().nodes.some(n => n.id === saved.selectedId)) {
      applyFilters(saved.selectedId);
    }
    if (typeof saved.boardFlipped === 'boolean' && state.boardFlipped !== saved.boardFlipped) byId('btn-flip-board').click();
    if (saved.focusLine === true) byId('focus-line').click();
    for (const button of document.querySelectorAll('.palette-btn')) {
      if (button.dataset.palette === saved.graphPalette) button.click();
    }
    for (const button of document.querySelectorAll('.lens-chip')) {
      if (button.dataset.lens === saved.lens && (!button.hidden || saved.lens === 'eval')) button.click();
    }
    if (saved.deep === true) engineToggle.click();
    for (const [key, min, max] of [['yaw', -1e6, 1e6], ['pitch', -0.85, 0.85],
      ['zoom', 0.45, 5], ['panX', -1e5, 1e5], ['panY', -1e5, 1e5]]) {
      if (Number.isFinite(saved[key]) && saved[key] >= min && saved[key] <= max) state[key] = saved[key];
    }
    if (saved.autoOrbit === true) byId('btn-auto-orbit').click();
    draw3DTree();
  }

  // Profile sliders exist only after a fresh provider check.
  new MutationObserver(() => {
    for (const slider of options.querySelectorAll('input')) {
      const limit = limits[slider.name];
      if (limit?.name === fields[slider.name].value.trim()) setRange(slider, limit.value);
    }
  }).observe(options, { childList: true });
  options.addEventListener('input', ({ target }) => {
    limits[target.name] = { name: fields[target.name].value.trim(), value: target.valueAsNumber };
  });
  for (const type of ['click', 'input', 'change', 'pointerup', 'wheel', 'pagehide']) {
    window.addEventListener(type, saveSettings, { passive: true });
  }
  new MutationObserver(saveSettings).observe(engineToggle, { attributes: true, attributeFilter: ['aria-pressed'] });

  const restore = new AbortController();
  afterImport = next => {
    restore.abort();
    const saved = next.savedGames;
    delete next.savedGames;
    saved.id = dataset = crypto.randomUUID();
    ready = true;
    saveSettings();
    snapshot(saved).catch(error => {
      console.warn('Could not save games locally', error);
      hint.textContent = 'Browser storage unavailable. This import is available for this session only.';
    });
  };

  snapshot().then(async savedGames => {
    if (!savedGames || restore.signal.aborted) return;
    const next = await runSync(false, { savedGames }, undefined, restore.signal);
    if (!restore.signal.aborted) {
      dataset = savedGames.id;
      applyRepertoire(next);
    }
  }).catch(error => {
    if (!restore.signal.aborted) console.warn('Could not restore local games', error);
  }).finally(() => {
    if (restore.signal.aborted) return;
    try { restoreSettings(); }
    catch (error) { console.warn('Could not restore preferences', error); }
    ready = true;
  });
})();
