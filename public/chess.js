// Aturan catur, dipakai bersama oleh server dan browser.
const N = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
const D = [[1,1],[1,-1],[-1,1],[-1,-1]];
const O = [[1,0],[-1,0],[0,1],[0,-1]];
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const color = p => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);
export const sqName = i => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
const sqIdx = s => (8 - Number(s[1])) * 8 + 'abcdefgh'.indexOf(s[0]);
const at = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1);

export function parse(fen = START) {
  const [rows, turn, castle, ep, half, full] = fen.split(' ');
  const board = [];
  for (const ch of rows.replaceAll('/', '')) {
    if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push(null);
    else board.push(ch);
  }
  return { board, turn, castle: castle === '-' ? '' : castle, ep: ep === '-' ? -1 : sqIdx(ep), half: +half || 0, full: +full || 1 };
}

function attacked(b, sq, by) {
  const f = sq % 8, r = Math.floor(sq / 8);
  const is = (i, set) => i >= 0 && b[i] && color(b[i]) === by && set.includes(b[i].toLowerCase());
  const pr = by === 'w' ? r + 1 : r - 1;
  if (is(at(f - 1, pr), 'p') || is(at(f + 1, pr), 'p')) return true;
  if (N.some(([x, y]) => is(at(f + x, r + y), 'n'))) return true;
  if ([...D, ...O].some(([x, y]) => is(at(f + x, r + y), 'k'))) return true;
  for (const [dirs, set] of [[D, 'bq'], [O, 'rq']]) {
    for (const [x, y] of dirs) {
      for (let k = 1; k < 8; k++) {
        const i = at(f + x * k, r + y * k);
        if (i < 0) break;
        if (b[i]) { if (is(i, set)) return true; break; }
      }
    }
  }
  return false;
}

export function inCheck(s, c = s.turn) {
  return attacked(s.board, s.board.indexOf(c === 'w' ? 'K' : 'k'), c === 'w' ? 'b' : 'w');
}

function pseudo(s) {
  const out = [], b = s.board, me = s.turn, foe = me === 'w' ? 'b' : 'w';
  const add = (from, to, extra = {}) => out.push({ from, to, ...extra });
  b.forEach((p, i) => {
    if (color(p) !== me) return;
    const t = p.toLowerCase(), f = i % 8, r = Math.floor(i / 8);
    if (t === 'p') {
      const d = me === 'w' ? -1 : 1, start = me === 'w' ? 6 : 1, last = me === 'w' ? 0 : 7;
      const pawn = (to, extra) => {
        if (Math.floor(to / 8) === last) for (const promo of 'qrbn') add(i, to, { promo });
        else add(i, to, extra);
      };
      const one = at(f, r + d);
      if (one >= 0 && !b[one]) {
        pawn(one);
        if (r === start && !b[at(f, r + 2 * d)]) add(i, at(f, r + 2 * d), { ep: one });
      }
      for (const x of [-1, 1]) {
        const to = at(f + x, r + d);
        if (to < 0) continue;
        if (color(b[to]) === foe) pawn(to);
        else if (to === s.ep) add(i, to, { capEp: at(f + x, r) });
      }
      return;
    }
    const step = t === 'n' || t === 'k';
    const dirs = t === 'n' ? N : t === 'b' ? D : t === 'r' ? O : [...D, ...O];
    for (const [x, y] of dirs) {
      for (let k = 1; k < 8; k++) {
        const to = at(f + x * k, r + y * k);
        if (to < 0 || color(b[to]) === me) break;
        add(i, to);
        if (b[to] || step) break;
      }
    }
  });
  // Rokade
  const row = me === 'w' ? 56 : 0, K = me === 'w' ? 'K' : 'k', R = me === 'w' ? 'R' : 'r';
  if (b[row + 4] === K && !attacked(b, row + 4, foe)) {
    if (s.castle.includes(K) && b[row + 7] === R && !b[row + 5] && !b[row + 6] && !attacked(b, row + 5, foe))
      add(row + 4, row + 6, { rook: [row + 7, row + 5] });
    if (s.castle.includes(me === 'w' ? 'Q' : 'q') && b[row] === R && !b[row + 1] && !b[row + 2] && !b[row + 3] && !attacked(b, row + 3, foe))
      add(row + 4, row + 2, { rook: [row, row + 3] });
  }
  return out;
}

export function apply(s, m) {
  const b = s.board.slice(), p = b[m.from], cap = b[m.to] || m.capEp !== undefined;
  b[m.to] = m.promo ? (s.turn === 'w' ? m.promo.toUpperCase() : m.promo) : p;
  b[m.from] = null;
  if (m.capEp !== undefined) b[m.capEp] = null;
  if (m.rook) { b[m.rook[1]] = b[m.rook[0]]; b[m.rook[0]] = null; }
  let castle = s.castle;
  const lose = { 60: 'KQ', 4: 'kq', 63: 'K', 56: 'Q', 7: 'k', 0: 'q' };
  for (const i of [m.from, m.to]) for (const c of lose[i] || '') castle = castle.replace(c, '');
  return {
    board: b, turn: s.turn === 'w' ? 'b' : 'w', castle, ep: m.ep ?? -1,
    half: cap || p.toLowerCase() === 'p' ? 0 : s.half + 1, full: s.full + (s.turn === 'b' ? 1 : 0),
  };
}

export const legal = s => pseudo(s).filter(m => !inCheck(apply(s, m), s.turn));

// Kunci posisi untuk pengulangan tiga kali.
export function key(s) {
  const ep = s.ep >= 0 && legal(s).some(m => m.capEp !== undefined) ? s.ep : -1;
  return s.board.map(p => p || '.').join('') + s.turn + s.castle + ep;
}

// Memutar ulang daftar langkah ("e2e4", "e7e8q"). Melempar error jika ada yang tidak sah.
export function replay(moves) {
  let s = parse();
  const seen = new Map([[key(s), 1]]);
  for (const u of moves) {
    const m = legal(s).find(x => sqName(x.from) + sqName(x.to) + (x.promo || '') === u);
    if (!m) throw new Error('Langkah tidak sah: ' + u);
    s = apply(s, m);
    const k = key(s);
    seen.set(k, (seen.get(k) || 0) + 1);
  }
  return { state: s, repeats: seen.get(key(s)) };
}

// null jika permainan masih berjalan.
export function outcome(s, repeats = 1) {
  if (!legal(s).length) {
    if (!inCheck(s)) return { winner: null, reason: 'stalemate' };
    return { winner: s.turn === 'w' ? 'b' : 'w', reason: 'skakmat' };
  }
  const rest = s.board.map((p, i) => ({ p, i })).filter(x => x.p && x.p.toLowerCase() !== 'k');
  const dark = x => (Math.floor(x.i / 8) + (x.i % 8)) % 2;
  if (!rest.length || (rest.length === 1 && 'bn'.includes(rest[0].p.toLowerCase())) ||
      rest.every(x => x.p.toLowerCase() === 'b' && dark(x) === dark(rest[0])))
    return { winner: null, reason: 'materi tidak cukup' };
  if (s.half >= 100) return { winner: null, reason: 'aturan 50 langkah' };
  if (repeats >= 3) return { winner: null, reason: 'posisi berulang tiga kali' };
  return null;
}
