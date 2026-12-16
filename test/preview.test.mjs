import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const preview = readFileSync(new URL('../scripts/preview.js', import.meta.url), 'utf8');

// Run the preview adapter with unavailable IndexedDB and a minimal demo page.
async function load(settings) {
  const values = new Map();
  const state = { color: 'white', zoom: 1, opening: null };
  const fields = { inputChessCom: { value: '' }, inputLichess: { value: '' } };
  const window = new EventTarget();
  let stored = settings;
  const context = {
    ...fields, window, state, Event, AbortController, analysis: undefined,
    engineToggle: {}, options: new EventTarget(), openings: [], openingSelect: {},
    getActiveDataset: () => ({ nodes: [] }), requestedMinimum: 4, activateOpening() {}, draw3DTree() {},
    MutationObserver: class { observe() {} },
    console: { warn() {} },
    localStorage: { getItem: () => stored, setItem: (_, json) => { stored = json; } },
    document: {
      createElement: () => ({}), querySelectorAll: () => [],
      getElementById(id) {
        if (!values.has(id)) values.set(id, {
          prepend() {}, click() { state.color = id.slice(4); },
          min: '2', max: '20', valueAsNumber: 20,
          dispatchEvent() { this.valueAsNumber = this.value; },
        });
        return values.get(id);
      },
    },
  };
  runInNewContext(preview, context);
  await new Promise(resolve => setImmediate(resolve));
  window.dispatchEvent(new Event('change'));
  return JSON.parse(stored);
}

test('preview restores valid preferences and bounds bad values even without IndexedDB', async () => {
  const saved = await load(JSON.stringify({
    color: 'black', zoom: 4, pitch: 500, users: { cc: 'Alice', li: '<invalid>' },
    ranges: { 'depth-slider': 1000 }, requestedMinimum: -1,
  }));
  assert.equal(saved.color, 'black');
  assert.equal(saved.zoom, 4);
  assert.equal(saved.pitch, undefined);
  assert.equal(saved.requestedMinimum, 4);
  assert.equal(saved.ranges['depth-slider'], 20);
  assert.deepEqual(saved.users, { cc: 'Alice', li: '' });
  assert.deepEqual(await load(JSON.stringify(saved)), saved);
  assert.equal((await load('{broken')).color, 'white');
});
