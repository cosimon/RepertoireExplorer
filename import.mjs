import { Chess } from 'chess.js';
import book from './openings.json' with { type: 'json' };

const maxGames = 5000;
const depth = 20;

async function request(url, signal, accept = 'application/json', body) {
  let response;
  try {
    response = await fetch(url, { signal, headers: { Accept: accept }, ...(body && { method: 'POST', body }) });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('Cannot reach the provider. Check your connection or import a PGN file.');
  }
  if (response.status === 404 && url.includes('/api/games/user/')) {
    throw new Error('Game export unavailable. Try again later or import a PGN file.');
  }
  if (response.status === 404) throw new Error('Account or archive not found. Check the username.');
  if (response.status === 429) throw new Error('Rate limit reached. Wait a minute and try again.');
  if (!response.ok) throw new Error('Game request failed (HTTP ' + response.status + ').');
  return response;
}

function accounts({ ccUser, liUser }) {
  const entries = [
    { key: 'cc', provider: 'Chess.com', name: ccUser, load: chesscom },
    { key: 'li', provider: 'Lichess', name: liUser, load: lichess },
  ].filter(account => account.name);
  if (!entries.length) throw new Error('Enter at least one username.');
  for (const { name, provider } of entries) {
    if (typeof name !== 'string' || !/^[a-z0-9_-]{1,50}$/i.test(name)) throw new Error('Check your ' + provider + ' username.');
  }
  return entries;
}

export async function checkProfiles(input, signal) {
  const profiles = [];
  for (const { key, provider, name } of accounts(input)) {
    const user = name.toLowerCase();
    let count = 0;
    try {
      if (key === 'li') {
        const profile = await (await request('https://lichess.org/api/user/' + user, signal)).json();
        count = profile.count?.all;
      } else {
        const stats = await (await request('https://api.chess.com/pub/player/' + user + '/stats', signal)).json();
        for (const type of ['chess_bullet', 'chess_blitz', 'chess_rapid', 'chess_daily']) {
          const record = stats[type]?.record;
          if (record) count += (record.win ?? 0) + (record.loss ?? 0) + (record.draw ?? 0);
        }
      }
      if (!Number.isSafeInteger(count) || count < 0) throw new Error('Missing game count.');
      profiles.push({ key, provider, name, count, max: Math.min(count, maxGames) });
    } catch (error) {
      throw new Error(provider + ': ' + error.message);
    }
  }
  return profiles;
}

// Closing the iterator after reaching the requested count also closes the body.
async function* gameLines(body) {
  let pending = '';
  for await (const text of body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + text).split('\n');
    pending = lines.pop();
    yield* lines;
  }
  if (pending.trim()) yield pending;
}

async function* lichessExport(url, signal, body) {
  const response = await request(url, signal, 'application/x-ndjson', body);
  for await (const line of gameLines(response.body)) {
    if (!line.trim()) continue;
    const game = JSON.parse(line);
    if (game.variant !== 'standard') continue;
    if (!game.winner && !['draw', 'stalemate', 'timeout', 'outoftime'].includes(game.status)) continue;
    yield {
      id: game.id,
      white: game.players.white.user?.id, black: game.players.black.user?.id,
      winner: game.winner ?? 'draw', moves: game.moves,
    };
  }
}

async function* lichess(user, signal, limit, report, cached) {
  const url = 'https://lichess.org/api/games/user/' + encodeURIComponent(user)
    + '?max=' + limit + '&moves=' + !cached.size + '&clocks=false&evals=false&finished=true';
  if (!cached.size) {
    yield* lichessExport(url, signal);
    return;
  }
  report('Checking game IDs');
  const recent = new Map();
  for await (const game of lichessExport(url, signal)) {
    if (!game.id) throw new Error('Missing game ID.');
    recent.set(game.id, cached.get(game.id));
  }
  // Finish streaming the profile before starting sequential exports (300 IDs per request).
  const ids = [...recent.keys()].filter(id => !cached.has(id));
  for (let i = 0; i < ids.length; i += 300) {
    report('Downloading new games');
    const batch = new Set(ids.slice(i, i + 300));
    const endpoint = 'https://lichess.org/api/games/export/_ids?moves=true&clocks=false&evals=false';
    for await (const game of lichessExport(endpoint, signal, [...batch].join(','))) {
      if (batch.delete(game.id)) recent.set(game.id, game);
    }
    if (batch.size) throw new Error('Incomplete game export. Try syncing again.');
  }
  yield* recent.values();
}

async function* chesscom(user, signal, limit, report, cached, accepted) {
  const base = 'https://api.chess.com/pub/player/' + encodeURIComponent(user) + '/games/';
  const { archives } = await (await request(base + 'archives', signal)).json();
  const months = new Map();
  for (const game of cached.values()) {
    if (!months.has(game.month)) months.set(game.month, []);
    months.get(game.month).push(game);
  }
  const currentMonth = new Date().toISOString().slice(0, 7).replace('-', '/');
  for (const [index, archive] of archives.reverse().entries()) {
    const month = archive.match(/\d{4}\/\d{2}$/)?.[0];
    if (!month) throw new Error('Unexpected archive format.');
    const known = months.get(month) ?? [];
    // Refresh the newest archive. Older months only need fetching for deeper history.
    if (index && (known.length >= limit - accepted() || known.some(game => game.completeMonth))) {
      yield* known;
      continue;
    }
    report('Downloading ' + month);
    const response = await request(base + month, signal);
    const decoder = new TextDecoder();
    let json = '';
    let bytes = 0;
    for await (const chunk of response.body) {
      json += decoder.decode(chunk, { stream: true });
      bytes += chunk.length;
      report('Downloading ' + month + ' · ' + Math.ceil(bytes / 1024).toLocaleString() + ' KB');
    }
    const data = JSON.parse(json + decoder.decode());
    const downloaded = [];
    for (const game of data.games.slice().reverse()) {
      if (game.rules !== 'chess' || !game.pgn) continue;
      const id = game.uuid || game.url;
      const parsed = cached.get(id) ?? parsePgn(game.pgn);
      if (parsed) {
        const record = { ...parsed, id, month, white: game.white.username, black: game.black.username };
        downloaded.push(record);
        yield record;
      }
    }
    // Breaking at the slider limit skips this step, leaving partial months eligible for backfill.
    if (month < currentMonth) for (const game of downloaded) game.completeMonth = true;
  }
}

// Standard single-line-of-play exports from Chess.com and Lichess.
function parsePgn(pgn) {
  const tags = Object.fromEntries(Array.from(pgn.matchAll(/^\[(\w+) "([^"\r\n]*)"\]/gm), m => [m[1], m[2]]));
  if (tags.SetUp === '1' || tags.FEN || (tags.Variant && tags.Variant !== 'Standard')) return;
  if (!['1-0', '0-1', '1/2-1/2'].includes(tags.Result)) return;
  const moves = pgn.replace(/^\[.*$/gm, '').replace(/\{[^}]*\}|;.*$/gm, ' ')
    .replace(/\d+\.+|\$\d+/g, ' ').replace(/(1-0|0-1|1\/2-1\/2)\s*$/, '').trim();
  if (!moves || moves.includes('(')) return;
  return {
    white: tags.White, black: tags.Black, moves,
    winner: tags.Result === '1-0' ? 'white' : tags.Result === '0-1' ? 'black' : 'draw',
  };
}

export function importPgn(input, text, progress = () => {}, accepted) {
  const selected = accounts(input);
  if (selected.length !== 1) throw new Error('Enter just one username for a PGN file.');
  const user = selected[0].name.toLowerCase();
  const games = { white: [], black: [] };
  const records = text.trim().split(/\r?\n(?=\[Event ")/);
  let completed = 0;
  for (const record of records) {
    const game = parsePgn(record);
    if (!game || !addGame(games, game, user)) continue;
    accepted?.push({ key: selected[0].key, game });
    progress({ provider: 'PGN', stage: 'Reading games', completed: ++completed, total: records.length });
    if (completed === maxGames) break;
  }
  if (!completed) throw new Error('No standard games matched that username in this PGN file.');
  return repertoire(games, selected);
}

function addGame(games, game, user) {
  const color = ['white', 'black'].find(side => game[side]?.toLowerCase() === user);
  if (!color) return false;
  const line = opening(game.moves);
  if (!line?.length) return false;
  games[color].push({ line, winner: game.winner });
  return true;
}

// Lichess chess-openings (CC0), positions through eight plies. Ignore move clocks.
const positionKey = fen => fen.split(' ').slice(0, 4).join(' ');

function opening(moves) {
  const board = new Chess();
  const line = [];
  for (const san of moves.trim().split(/\s+/).slice(0, depth)) {
    let move;
    try { move = board.move(san, { strict: true }); }
    catch { return null; }
    const entry = (line.length < 8 ? book[positionKey(move.after)] : undefined) ?? line.at(-1)?.entry;
    line.push({ san: move.san, fen: move.after, lastMove: [move.from, move.to], entry });
  }
  return line;
}

function tree(games, color) {
  const nodes = [];
  function stats(records) {
    const rate = result => records.length
      ? +(100 * records.filter(g => g.winner === result).length / records.length).toFixed(1) : 0;
    return { games: records.length, winRate: rate(color), drawRate: rate('draw') };
  }

  // Finish each ply before expanding it. A game enters each position once
  // per layer, even when earlier move orders have already converged.
  const root = {
    id: 'root', parent: null, ply: 0, move: 'Start', ...stats(games),
    name: 'Starting Position', eco: color === 'white' ? 'White' : 'Black',
    eval: '—', fen: new Chess().fen(), lastMove: null,
  };
  nodes.push(root);
  let layer = new Map([[root.id, games]]);
  for (let ply = 1; layer.size && ply <= depth; ply++) {
    const positions = new Map();
    for (const [parent, records] of layer) {
      for (const game of records) {
        const step = game.line[ply - 1];
        if (!step) continue;
        // chess.js omits en passant targets unless a legal capture exists.
        const key = positionKey(step.fen);
        if (!positions.has(key)) positions.set(key, new Map());
        const arrivals = positions.get(key);
        if (!arrivals.has(parent)) arrivals.set(parent, []);
        arrivals.get(parent).push(game);
      }
    }
    layer = new Map();
    for (const arrivals of positions.values()) {
      const incoming = Array.from(arrivals, ([parent, records]) => {
        const step = records[0].line[ply - 1];
        const move = Math.ceil(ply / 2) + (ply % 2 ? '. ' : '... ') + step.san;
        return { parent, move, lastMove: step.lastMove, ...stats(records) };
      }).sort((a, b) => b.games - a.games);
      const records = incoming.length === 1 ? arrivals.get(incoming[0].parent) : [...arrivals.values()].flat();
      const step = arrivals.get(incoming[0].parent)[0].line[ply - 1];
      const node = {
        id: 'n' + nodes.length, ply, ...incoming[0],
        name: step.entry?.[1] ?? incoming[0].move,
        eco: step.entry?.[0] ?? root.eco, eval: '—', fen: step.fen,
      };
      if (incoming.length > 1) Object.assign(node, stats(records), { incoming });
      nodes.push(node);
      layer.set(node.id, records);
    }
  }
  return { nodes, defaultSelected: 'root', gamesLabel: '· ' + games.length + ' games (' + color + ')' };
}

function repertoireForColor(games, color) {
  const all = tree(games, color);
  const families = new Map();
  for (const game of games) {
    const family = game.line.at(-1).entry?.[1].split(':')[0] ?? ('1. ' + game.line[0].san);
    if (!families.has(family)) families.set(family, []);
    families.get(family).push(game);
  }
  all.openings = Array.from(families, ([name, records]) => ({
    name, games: records.length,
    nodes: records.length === games.length ? undefined : tree(records, color).nodes,
  })).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
  return all;
}

export async function importGames(input, signal, progress = () => {}, records, previous = []) {
  const games = { white: [], black: [] };
  const selected = accounts(input);
  let total = 0;
  for (const account of selected) {
    account.limit = input.limits?.[account.key] ?? 100;
    if (!Number.isInteger(account.limit) || account.limit < 1 || account.limit > maxGames) {
      throw new Error('Choose between 1 and ' + maxGames + ' games per account.');
    }
    total += account.limit;
  }
  let completed = 0;
  for (const { key, provider, name, load, limit } of selected) {
    const user = name.toLowerCase();
    const cached = new Map(previous.filter(r => r.key === key && r.game.id)
      .map(r => [r.game.id, r.game]));
    const seen = new Set();
    let count = 0;
    const report = stage => progress({ provider, stage, completed, total });
    report('Connecting');
    try {
      for await (const game of load(user, signal, limit, report, cached, () => count)) {
        signal?.throwIfAborted();
        const { id } = game;
        if (!game.moves || (id && seen.has(id))) continue;
        if (!addGame(games, game, user)) continue;
        if (id) seen.add(id);
        records?.push({ key, game });
        completed++;
        count++;
        report('Reading games');
        if (count === limit) break;
      }
    } catch (error) {
      throw new Error(provider + ': ' + error.message);
    }
    for (const [id, game] of cached) {
      if (seen.has(id) || !addGame(games, game, user)) continue;
      records?.push({ key, game });
      count++;
    }
    if (!count) throw new Error(provider + ' returned no usable standard games for ' + name + '.');
  }
  progress({ stage: 'Building your opening tree', completed, total });
  return repertoire(games, selected);
}

export function restoreGames({ input, records }) {
  const selected = accounts(input);
  const games = { white: [], black: [] };
  if (!Array.isArray(records) || !records.length) throw new Error('Missing games.');
  for (const { key, game } of records) {
    const account = selected.find(a => a.key === key);
    if (!account || !['white', 'black', 'draw'].includes(game.winner)
        || !addGame(games, game, account.name.toLowerCase())) throw new Error('Invalid saved game.');
  }
  return repertoire(games, selected);
}

function repertoire(games, selected) {
  return {
    imported: true, player: selected.map(a => a.name).join(' + '), elo: '',
    white: repertoireForColor(games.white, 'white'), black: repertoireForColor(games.black, 'black'),
  };
}
