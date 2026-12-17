// Loaded only by the loopback preview.
(() => {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('repertoire-explorer', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('imports');
    request.onblocked = () => reject(new Error('Local game storage is blocked'));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });

  function accountKeys(input) {
    return ['cc', 'li'].filter(key => input[key + 'User'])
      .map(key => [key, key + '/' + input[key + 'User'].toLowerCase()]);
  }

  // Commit both account histories and the active selection in one transaction.
  async function snapshot({ value, input, clear = false } = {}) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('imports', value || clear ? 'readwrite' : 'readonly');
      const store = tx.objectStore('imports');
      let saved;
      const readAccounts = selection => accountKeys(selection).map(([, name]) => store.get(name));
      let requests;
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        if (requests) saved.records = requests.flatMap(request => request.result ?? []);
        resolve(saved);
      };
      if (clear) {
        store.clear();
      } else if (value) {
        try {
          if (value.online) {
            for (const [key, name] of accountKeys(value.input)) {
              store.put(value.records.filter(record => record.key === key), name);
            }
            store.put({ input: value.input, id: value.id, online: true }, 'games-v1');
          } else {
            store.put(value, 'games-v1');
          }
        } catch (error) {
          tx.abort();
          reject(error);
        }
      } else if (input) {
        saved = { input };
        requests = readAccounts(input);
      } else {
        const request = store.get('games-v1');
        request.onsuccess = () => {
          saved = request.result;
          // PGNs and older snapshots already contain their records.
          if (saved?.online) requests = readAccounts(saved.input);
        };
      }
    });
  }

  loadCachedGames = async input => {
    // A disabled database still permits session-only imports. If an open database
    // fails mid-read, stop the sync so a partial history cannot overwrite it.
    if (!await database.catch(() => null)) return [];
    return (await snapshot({ input })).records;
  };
  const hint = document.createElement('p');
  hint.className = 'font-body text-body-sm text-on-surface-variant';
  hint.textContent = 'Local preview saves games, usernames and settings in this browser. Clear site data to remove them.';
  document.getElementById('sync-form').prepend(hint);
  document.getElementById('sync-description').textContent = 'Choose how many recent games to check. New games are added to the saved history for each selected account.';

  const settingsKey = 'repertoire-explorer.settings.v1';
  const ranges = ['depth-slider', 'branch-spread', 'level-spacing'];
  const fields = { cc: inputChessCom, li: inputLichess };
  const limits = {};
  const byId = id => document.getElementById(id);
  let dataset = null;
  let pendingView;
  let ready = false;
  let lastSettings;
  let warned = false;

  function saveSettings() {
    if (!ready) return;
    const { color, graphPalette, lens, focusLine, boardFlipped, autoOrbit,
      yaw, pitch, zoom, panX, panY, selectedId } = state;
    try {
      const json = JSON.stringify({
        dataset, color, graphPalette, lens, focusLine, boardFlipped, autoOrbit, flat: state.flat,
        yaw, pitch, zoom, panX, panY, selectedId, route: state.route, opening: state.opening?.name ?? null,
        requestedMinimum, deep: Boolean(analysis), limits,
        ranges: Object.fromEntries(ranges.map(id => [id, byId(id).valueAsNumber])),
        ...pendingView,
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
    // Avoid activating board controls or starting analysis on the welcome screen.
    if (!repertoire.imported) {
      pendingView = { ...saved, dataset: null, limits };
      return;
    }
    restoreView(saved);
  }

  function restoreView(saved) {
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
    // Older tree IDs were assigned in depth-first order and can now point elsewhere.
    if (sameOpening && Array.isArray(saved.route) && saved.route.at(-1) === saved.selectedId) {
      state.route = saved.route;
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
    if (saved.flat === true && !state.flat) byId('btn-graph-view').click();
    for (const [key, min, max] of [['yaw', -1e6, 1e6], ['pitch', -0.85, 0.85],
      ['zoom', 0.45, 5], ['panX', -1e5, 1e5], ['panY', -1e5, 1e5]]) {
      if (Number.isFinite(saved[key]) && saved[key] >= min && saved[key] <= max) state[key] = saved[key];
    }
    if (!state.flat && saved.autoOrbit === true) byId('btn-auto-orbit').click();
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
  const deleteGames = byId('btn-delete-games');
  deleteGames.hidden = false;
  deleteGames.addEventListener('click', async () => {
    if (pendingImport || deleteGames.disabled) return;
    if (!window.confirm('Delete all saved games from this browser, including all Chess.com and Lichess accounts and imported PGNs? This cannot be undone. Your settings and online games will be kept.')) return;
    deleteGames.disabled = submitSync.disabled = true;
    try {
      await snapshot({ clear: true });
      restore.abort();
      window.location.reload();
    } catch (error) {
      console.warn('Could not delete local games', error);
      deleteGames.disabled = submitSync.disabled = false;
      statusMessage('Could not delete local games. Check browser storage and try again.', true);
    }
  });

  afterImport = next => {
    restore.abort();
    const saved = next.savedGames;
    delete next.savedGames;
    saved.id = dataset = crypto.randomUUID();
    if (pendingView) {
      const view = pendingView;
      pendingView = undefined;
      try { restoreView(view); }
      catch (error) { console.warn('Could not restore preferences', error); }
    }
    ready = true;
    saveSettings();
    snapshot({ value: saved }).catch(error => {
      console.warn('Could not save games locally', error);
      hint.textContent = 'Browser storage unavailable. This import is available for this session only.';
    });
  };

  snapshot().then(async savedGames => {
    if (!savedGames?.records?.length || restore.signal.aborted) return;
    byId('restore-status').textContent = 'Loading saved games…';
    const next = await runSync(false, { savedGames }, undefined, restore.signal);
    if (!restore.signal.aborted) {
      dataset = savedGames.id;
      applyRepertoire(next);
    }
  }).catch(error => {
    if (!restore.signal.aborted) console.warn('Could not restore local games', error);
  }).finally(() => {
    byId('welcome').removeAttribute('aria-busy');
    if (restore.signal.aborted) return;
    try { restoreSettings(); }
    catch (error) { console.warn('Could not restore preferences', error); }
    ready = true;
  });
})();
