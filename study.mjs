import { Chess } from 'chess.js';
import { createAnalysis } from './analysis.mjs';

export function decisionIndex(scores, color) {
  if (!(scores.at(-1) <= -0.15)) return -1;
  const first = scores.findIndex((score, i) => i > 0 && score < 0);
  // If the opponent exposed the problem, replay from our previous decision.
  const own = color === 'white' ? 1 : 0;
  return Math.max(own || 2, first % 2 === own ? first : first - 1);
}

export function candidates(result, color, original) {
  const sign = color === 'white' ? 1 : -1;
  // Compare moves in a single MultiPV search. Stored scores may use a different depth.
  const moves = result.choices
    .map(m => ({ san: m.san, score: sign * m.pawns }));
  const previous = moves.find(m => m.san === original);
  return previous ? moves.filter(m => m.score > previous.score) : moves;
}

const practiceToleranceCp = 30;
const practiceHint = 'Stay within ' + (practiceToleranceCp / 100).toFixed(2) + ' pawns of the best move.';

export function accepts(san, options, replacement) {
  const move = options.find(m => m.san === san);
  return !!move && (replacement || Math.round((options[0].score - move.score) * 100) <= practiceToleranceCp);
}

const el = id => document.getElementById(id);
export async function delayedReply(reply) {
  // Let the engine think during the pause, so slow searches add no extra wait.
  const [move] = await Promise.all([reply, new Promise(resolve => setTimeout(resolve, 600))]);
  return move;
}
const display = score => (score > 0 ? '+' : '') + score.toFixed(2);

export function startStudy({ path, scores, color, flipped, Chessground, renderSquares }) {
  const dialog = el('study-dialog');
  if (dialog.open) return;
  dialog.showModal();
  const side = color === 'white' ? 'White' : 'Black';
  el('study-title').textContent = 'Study · ' + side;
  const board = Chessground(el('practice'), {
    coordinates: false, drawable: { enabled: false, visible: false },
    premovable: { enabled: false }, movable: { free: false, color: undefined },
    animation: { enabled: !matchMedia('(prefers-reduced-motion: reduce)').matches, duration: 160 }
  });
  let stop, redraw;
  el('study-flip').onclick = () => { flipped = !flipped; redraw(); };
  el('study-exit').onclick = dialog.oncancel = () => {
    stop();
    board.destroy();
    el('study-options').replaceChildren();
    el('study-restart').onclick = el('study-flip').onclick = el('study-exit').onclick = dialog.oncancel = null;
    dialog.close();
  };
  el('study-restart').onclick = restart;
  restart();

  function restart() {
    stop?.();
    const game = new Chess();
    let engine, active = true, play, resolveSearch, rejectSearch;
    stop = () => {
      active = false;
      engine?.close();
      rejectSearch?.(new Error('Study closed'));
    };

    redraw = () => {
      const moves = game.history({ verbose: true });
      const last = moves.at(-1);
      const position = { fen: game.fen(), lastMove: last && [last.from, last.to] };
      const dests = new Map();
      if (play) for (const m of game.moves({ verbose: true })) {
        if (!dests.has(m.from)) dests.set(m.from, []);
        dests.get(m.from).push(m.to);
      }
      board.set({ ...position, orientation: flipped ? 'black' : 'white',
        turnColor: game.turn() === 'w' ? 'white' : 'black',
        movable: { color: play ? color : undefined, dests, events: { after: input } } });
      renderSquares(position, el('practice-grid'), flipped);
      const history = el('study-history');
      history.textContent = moves.map((m, i) => (i % 2 ? '' : (i / 2 + 1) + '. ') + m.san).join(' ') || 'Starting position';
      history.scrollLeft = history.scrollWidth;
    };

    function show(phase, message, handler, choices = []) {
      play = handler;
      redraw();
      el('study-phase').textContent = phase;
      el('study-message').textContent = message;
      el('study-options').replaceChildren(...choices.map(({ san, score }) => {
        const button = document.createElement('button');
        button.textContent = san + (score == null ? '' : '  ' + display(score));
        button.onclick = () => submit(san);
        return button;
      }));
    }

    function input(from, to) {
      if (!active || !play) return;
      const moves = game.moves({ square: from, verbose: true }).filter(m => m.to === to);
      if (moves.length > 1) show('Promotion', 'Choose a piece.', play, moves);
      else if (moves.length) submit(moves[0].san);
    }

    function submit(san) {
      if (!active || !play) return;
      const handler = play;
      play = undefined;
      handler(san).catch(failed);
    }

    function failed(error) {
      if (!active) return;
      console.warn(error);
      engine?.close();
      show('Study interrupted', 'Could not analyze this line. Restart to retry.');
    }

    function search() {
      return new Promise((resolve, reject) => {
        resolveSearch = resolve;
        rejectSearch = reject;
        engine ??= createAnalysis(result => {
          if (result) resolveSearch(result);
        }, () => rejectSearch(new Error('Stockfish unavailable')), { coaching: true });
        engine.select(game.fen());
      });
    }

    function finish() {
      engine?.close();
      show(game.isCheckmate() ? 'Checkmate' : game.isDraw() ? 'Draw' : 'Line complete',
        'Restart to practice again or exit to return to the selected position.');
    }

    const pivot = decisionIndex(scores, color);
    const line = path.slice(1).map(n => n.move.replace(/^\d+\.+\s*/, ''));
    async function replay(index, retry = false) {
      if (index >= line.length || game.isGameOver()) return finish();
      if (game.turn() !== color[0]) {
        show('Opponent reply', 'Playing the selected line…');
        const reply = await delayedReply(line[index]);
        if (!active) return;
        game.move(reply);
        return replay(index + 1);
      }
      if (index + 1 === pivot) return coach(0);
      const expected = line[index];
      show('Replay · ' + (index + 1) + ' / ' + line.length,
        retry ? 'Move undone. Try ' + expected + '.' : 'Your move · Play ' + expected,
        async san => {
          if (san !== expected) return replay(index, true);
          game.move(san);
          await replay(index + 1);
        });
    }

    async function coach(turn) {
      if (game.isGameOver() || turn > 3) return finish();
      show('Stockfish', 'Finding continuations…');
      const result = await search();
      if (!active) return;
      const original = turn === 0 ? line[pivot - 1] : undefined;
      const ranked = candidates(result, color, original);
      const confirmed = !ranked.length;
      const options = confirmed ? [{ san: original, score: color === 'white' ? result.pawns : -result.pawns }]
        : turn ? ranked : ranked.slice(0, 3);
      const title = turn ? 'Practice ' + turn + ' / 3' : confirmed ? 'Best move confirmed' : 'Prune · Replace ' + original;
      const phase = title + ' · Scores for ' + side;
      function prompt(message, hints) {
        show(phase, message, async san => {
          if (!accepts(san, options, turn === 0)) {
            const better = turn ? options.filter(m => accepts(m.san, options, false)) : options;
            return prompt(san + ' undone. ' + (turn ? practiceHint : 'Choose a stronger alternative.'), better);
          }
          game.move(san);
          if (game.isGameOver()) return finish();
          show('Stockfish', 'Calculating a reply…');
          const reply = await delayedReply(search());
          if (!active) return;
          game.move(reply.choices[0].san);
          await coach(turn + 1);
        }, hints);
      }
      if (turn) prompt('Best score ' + display(options[0].score) + ' · ' + practiceHint);
      else if (confirmed) prompt('Stockfish now ranks the recorded move first. Continue to practice.', options);
      else prompt('The recorded line turns negative. Stockfish prefers these moves.', options);
    }

    replay(0).catch(failed);
  }
}
