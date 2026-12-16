import { Chess } from 'chess.js';

export function parseInfo(fen, line, quick = false) {
  const depth = line.match(/^info depth (\d+)/);
  const score = line.match(/ score (cp|mate) (-?\d+)/);
  const pv = line.split(' pv ')[1];
  if (!depth || !score || !pv || /upperbound|lowerbound/.test(line)) return;
  const value = Number(score[2]) * (fen.includes(' w ') ? 1 : -1);
  const mate = score[1] === 'mate';
  const result = {
    depth: Number(depth[1]),
    label: mate ? (value > 0 ? '+M' : '-M') + Math.abs(value)
      : (value > 0 ? '+' : '') + (value / 100).toFixed(2),
    pawns: mate ? Math.sign(value) * 100 : value / 100,
  };
  // Convert only lines that reach the inspector during a repertoire scan.
  if (quick) {
    const moves = pv.trim().split(/\s+/, 6).join(' ');
    return { ...result, get line() { return formatLine(fen, moves); } };
  }
  result.line = formatLine(fen, pv);
  return result;
}

function formatLine(fen, pv) {
  const board = new Chess(fen);
  return pv.trim().split(/\s+/, 6).map(uci =>
    board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san
  ).join(' ');
}

export function createAnalysis(update, onError, { quick = false } = {}) {
  const worker = new Worker('./stockfish.js');
  let ready = false, wanted, searching, stopping = false, latest, closed = false;
  const results = new Map();
  let timer;
  function close() {
    closed = true;
    clearTimeout(timer);
    worker.terminate();
  }
  function fail() {
    if (closed) return;
    close();
    onError();
  }
  function watchdog() {
    clearTimeout(timer);
    timer = setTimeout(fail, 30000);
  }
  function start() {
    if (!ready || searching || results.has(wanted) || !wanted) return;
    searching = wanted;
    latest = undefined;
    watchdog();
    worker.postMessage('position fen ' + searching);
    worker.postMessage(quick ? 'go depth 6 nodes 1500' : 'go depth 15 movetime 3000');
  }
  function select(fen) {
    if (closed || wanted === fen) return;
    wanted = fen;
    // UCI has no request IDs. Drain the old search through bestmove before starting another.
    if (searching && !stopping) {
      stopping = true;
      worker.postMessage('stop');
    }
    if (!results.has(fen)) {
      const board = new Chess(fen);
      if (board.isGameOver()) {
        const mate = board.isCheckmate();
        results.set(fen, { label: mate ? (board.turn() === 'w' ? '0–1' : '1–0') : '½–½',
          pawns: mate ? (board.turn() === 'w' ? -100 : 100) : 0, line: mate ? 'Checkmate' : 'Draw' });
      }
    }
    update(results.get(fen));
    start();
  }
  worker.onerror = worker.onmessageerror = fail;
  worker.onmessage = ({ data }) => {
    if (closed) return;
    if (data === 'uciok') worker.postMessage('isready');
    if (data === 'readyok') {
      clearTimeout(timer);
      ready = true;
      start();
    } else if (data.startsWith('bestmove ')) {
      clearTimeout(timer);
      if (!stopping) {
        if (!latest) return fail();
        results.set(searching, latest);
        update(latest);
      }
      searching = undefined;
      stopping = false;
      start();
    } else if (searching && !stopping && data.startsWith('info depth ')) {
      try {
        const result = parseInfo(searching, data, quick);
        if (result) {
          latest = result;
          if (!quick) update(result);
        }
      } catch {
        fail();
      }
    }
  };
  watchdog();
  worker.postMessage('uci');
  return { select, close, results };
}

export function scanRepertoire(repertoire, progress, onError) {
  // Both aggregate trees include every opening, even beyond the current display filters.
  const positions = new Set();
  for (const side of [repertoire.white, repertoire.black]) {
    for (const node of side.nodes) positions.add(node.fen);
  }
  const queue = positions.values();
  const engine = createAnalysis(result => {
    if (!result) return;
    progress(engine.results, positions.size);
    // Let bestmove clear the current search before selecting the next position.
    queueMicrotask(next);
  }, onError, { quick: true });
  function next() {
    const { value, done } = queue.next();
    if (done) engine.close();
    else engine.select(value);
  }
  progress(engine.results, positions.size);
  next();
  return engine;
}
