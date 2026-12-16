import { Chess } from 'chess.js';
import book from './openings.json' with { type: 'json' };

const maxGames = 5000;
const depth = 20;

async function request(url, signal, accept = 'application/json') {
  let response;
  try {
    response = await fetch(url, { signal, headers: { Accept: accept } });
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

async function* lichess(user, signal, limit) {
  const url = 'https://lichess.org/api/games/user/' + encodeURIComponent(user)
    + '?max=' + limit + '&moves=true&clocks=false&evals=false&finished=true';
  const response = await request(url, signal, 'application/x-ndjson');
  for await (const line of gameLines(response.body)) {
    if (!line.trim()) continue;
    const game = JSON.parse(line);
    if (game.variant !== 'standard' || !game.moves) continue;
    if (!game.winner && !['draw', 'stalemate', 'timeout', 'outoftime'].includes(game.status)) continue;
    yield {
      white: game.players.white.user?.id, black: game.players.black.user?.id,
      winner: game.winner ?? 'draw', moves: game.moves,
    };
  }
}

async function* chesscom(user, signal, limit, report) {
  const base = 'https://api.chess.com/pub/player/' + encodeURIComponent(user) + '/games/';
  const { archives } = await (await request(base + 'archives', signal)).json();
  for (const archive of archives.reverse()) {
    const month = archive.match(/\d{4}\/\d{2}$/)?.[0];
    if (!month) throw new Error('Unexpected archive format.');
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
    for (const game of data.games.slice().reverse()) {
      if (game.rules !== 'chess' || !game.pgn) continue;
      const parsed = parsePgn(game.pgn);
      if (parsed) yield { ...parsed, white: game.white.username, black: game.black.username };
    }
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
  const positions = new Map();
  function branch(records, parent, ply) {
    const step = records[0]?.line[ply - 1];
    const id = ply ? 'n' + nodes.length : 'root';
    const move = ply ? Math.ceil(ply / 2) + (ply % 2 ? '. ' : '... ') + step.san : 'Start';
    const rate = result => records.length
      ? +(100 * records.filter(g => g.winner === result).length / records.length).toFixed(1) : 0;
    const node = {
      id, parent, ply, move, games: records.length, winRate: rate(color), drawRate: rate('draw'),
      name: step?.entry?.[1] ?? (ply ? move : 'Starting Position'),
      eco: step?.entry?.[0] ?? (color === 'white' ? 'White' : 'Black'),
      eval: '—', fen: step?.fen ?? new Chess().fen(), lastMove: step?.lastMove ?? null,
    };
    nodes.push(node);
    const key = positionKey(node.fen);
    if (positions.has(key)) node.transposeTo = positions.get(key);
    else positions.set(key, id);

    const groups = new Map();
    for (const game of records) {
      const san = game.line[ply]?.san;
      if (!san) continue;
      if (!groups.has(san)) groups.set(san, []);
      groups.get(san).push(game);
    }
    const children = [...groups.values()].sort((a, b) => b.length - a.length);
    for (const group of children) branch(group, id, ply + 1);
  }
  branch(games, null, 0);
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

export async function importGames(input, signal, progress = () => {}, records) {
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
    let count = 0;
    const report = stage => progress({ provider, stage, completed, total });
    report('Connecting');
    try {
      for await (const game of load(user, signal, limit, report)) {
        signal?.throwIfAborted();
        if (!addGame(games, game, user)) continue;
        records?.push({ key, game });
        completed++;
        count++;
        report('Reading games');
        if (count === limit) break;
      }
    } catch (error) {
      throw new Error(provider + ': ' + error.message);
    }
    if (!count) throw new Error(provider + ' returned no usable standard games for ' + name + '.');
  }
  progress({ stage: 'Building your opening tree', completed, total });
  return repertoire(games, selected);
}

export function restoreGames({ input, records }) {
  const selected = accounts(input);
  const remaining = new Map(selected.map(({ key }) => [key, maxGames]));
  const games = { white: [], black: [] };
  if (!Array.isArray(records) || !records.length) throw new Error('Missing games.');
  for (const { key, game } of records) {
    const account = selected.find(a => a.key === key);
    if (!account || !remaining.get(key) || !['white', 'black', 'draw'].includes(game.winner)
        || !addGame(games, game, account.name.toLowerCase())) throw new Error('Invalid saved game.');
    remaining.set(key, remaining.get(key) - 1);
  }
  return repertoire(games, selected);
}

function repertoire(games, selected) {
  return {
    imported: true, player: selected.map(a => a.name).join(' + '), elo: '',
    white: repertoireForColor(games.white, 'white'), black: repertoireForColor(games.black, 'black'),
  };
}
