// Server wasit: menyajikan web, memeriksa langkah, menghitung waktu, menandatangani hasil.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { ethers } from 'ethers';
import { replay, outcome } from './public/chess.js';
import { ABI, CHAIN } from './public/config.js';

const { CONTRACT_ADDRESS, REFEREE_PRIVATE_KEY, PORT = '3000', MINUTES = '10', INCREMENT = '5', DATA_FILE = 'games.json' } = process.env;
if (!CONTRACT_ADDRESS || !REFEREE_PRIVATE_KEY) throw new Error('Isi CONTRACT_ADDRESS dan REFEREE_PRIVATE_KEY di file .env');
const base = Number(MINUTES) * 60000, inc = Number(INCREMENT) * 1000;
if (!(base > 0 && base <= 3600000 && inc >= 0 && inc <= 60000)) throw new Error('MINUTES harus 1-60, INCREMENT 0-60');

const provider = new ethers.JsonRpcProvider(CHAIN.rpc, CHAIN.id);
const referee = new ethers.Wallet(REFEREE_PRIVATE_KEY, provider);
const contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, referee);

const games = existsSync(DATA_FILE) ? JSON.parse(readFileSync(DATA_FILE, 'utf8')) : {};
const save = () => { writeFileSync(DATA_FILE + '.tmp', JSON.stringify(games)); renameSync(DATA_FILE + '.tmp', DATA_FILE); };
const rooms = new Map(); // id -> Set<ws>

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const FILES = ['index.html', 'app.js', 'chess.js', 'config.js', 'style.css'];
const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/settings') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ contract: CONTRACT_ADDRESS }));
  }
  const name = path === '/' ? 'index.html' : path.slice(1);
  if (!FILES.includes(name)) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'content-type': TYPES[name.slice(name.lastIndexOf('.'))] + '; charset=utf-8' });
  res.end(await readFile(new URL('./public/' + name, import.meta.url)));
});

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
function clocks(g) {
  const c = { ...g.clock };
  if (g.started && !g.result) c[replay(g.moves).state.turn] -= Date.now() - g.last;
  return c;
}
function broadcast(id) {
  const g = games[id];
  const online = [...(rooms.get(id) || [])].map(w => w.address);
  const msg = { type: 'state', id, white: g.white, black: g.black, moves: g.moves, clock: clocks(g),
    started: g.started, result: g.result, drawOffer: g.drawOffer, online };
  for (const ws of rooms.get(id) || []) send(ws, msg);
}

async function end(id, winner, reason) { // winner: 'w' | 'b' | null
  const g = games[id];
  if (g.result) return;
  g.clock = clocks(g);
  const address = winner === 'w' ? g.white : winner === 'b' ? g.black : ethers.ZeroAddress;
  g.result = { winner: address, reason };
  save(); // hasil disimpan dulu, baru ditandatangani
  const hash = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
    ['uint256', 'address', 'uint256', 'address'], [CHAIN.id, CONTRACT_ADDRESS, id, address]));
  g.result.signature = await referee.signMessage(ethers.getBytes(hash));
  save();
  broadcast(id);
  // Kirim otomatis jika wallet wasit punya gas; kalau gagal, pemain bisa klaim sendiri.
  contract.finish(id, address, g.result.signature)
    .then(tx => tx.wait()).catch(e => console.warn(`Game ${id}: kirim otomatis gagal (${e.shortMessage || e.message})`));
}

async function loadGame(id) {
  if (games[id]) return games[id];
  const c = await contract.getGame(id);
  if (Number(c.status) !== 2) throw new Error('Game belum aktif. Lawan harus setor taruhan dulu.');
  return (games[id] ||= { white: c.white, black: c.black, deadline: Number(c.deadline), moves: [],
    clock: { w: base, b: base }, started: false, last: 0, result: null, drawOffer: null, ready: [] });
}

async function handle(ws, m) {
  if (m.type === 'auth') {
    const who = ethers.verifyMessage(loginText(ws.nonce), String(m.signature));
    ws.address = ethers.getAddress(who);
    return send(ws, { type: 'authed', address: ws.address });
  }
  if (!ws.address) throw new Error('Tanda tangani login dulu');
  const id = String(m.id);
  if (!/^[1-9]\d{0,15}$/.test(id)) throw new Error('ID room tidak sah');
  const g = await loadGame(id);
  const side = ws.address === g.white ? 'w' : ws.address === g.black ? 'b' : null;

  if (m.type === 'watch') {
    if (ws.room && ws.room !== id) rooms.get(ws.room)?.delete(ws);
    ws.room = id;
    if (!rooms.has(id)) rooms.set(id, new Set());
    rooms.get(id).add(ws);
    if (side && !g.ready.includes(side)) g.ready.push(side);
    // Mulai hanya jika kedua pemain hadir dan batas refund masih jauh.
    if (!g.started && !g.result && g.ready.length === 2) {
      if (g.deadline * 1000 - Date.now() < 3 * 3600000) throw new Error('Room hampir kedaluwarsa. Tunggu lalu refund.');
      g.started = true; g.last = Date.now();
    }
    save();
    return broadcast(id);
  }

  if (!side) throw new Error('Anda bukan pemain di room ini');
  if (g.result) throw new Error('Permainan sudah selesai');
  if (!g.started) throw new Error('Menunggu lawan terhubung');
  const { state } = replay(g.moves);
  if (await flag(id)) return;

  if (m.type === 'move') {
    if (state.turn !== side) throw new Error('Bukan giliran Anda');
    const next = replay([...g.moves, String(m.move)]); // melempar jika tidak sah
    const now = Date.now();
    g.clock[side] += inc - (now - g.last);
    g.last = now;
    g.moves.push(String(m.move));
    if (g.drawOffer !== side) g.drawOffer = null;
    save();
    const o = outcome(next.state, next.repeats);
    return o ? end(id, o.winner, o.reason) : broadcast(id);
  }
  if (m.type === 'resign') return end(id, side === 'w' ? 'b' : 'w', 'menyerah');
  if (m.type === 'draw') {
    if (g.drawOffer && g.drawOffer !== side) return end(id, null, 'sepakat seri');
    g.drawOffer = side; save();
    return broadcast(id);
  }
}

// Cek waktu habis.
async function flag(id) {
  const g = games[id];
  if (!g.started || g.result) return false;
  const { turn } = replay(g.moves).state;
  if (clocks(g)[turn] > 0) return false;
  const other = turn === 'w' ? 'b' : 'w';
  const { board } = replay(g.moves).state;
  const lone = board.filter(p => p && (p === p.toUpperCase() ? 'w' : 'b') === other).length === 1;
  await end(id, lone ? null : other, 'waktu habis');
  return true;
}
setInterval(() => { for (const id in games) flag(id).catch(console.error); }, 1000);

const loginText = nonce => `Login Catur GIWA\nKode: ${nonce}`;
const wss = new WebSocketServer({ server, maxPayload: 2048 });
wss.on('connection', ws => {
  ws.nonce = randomBytes(16).toString('hex');
  send(ws, { type: 'hello', message: loginText(ws.nonce) });
  let queue = Promise.resolve(); // pesan diproses berurutan
  ws.on('message', raw => {
    queue = queue.then(() => handle(ws, JSON.parse(raw)))
      .catch(e => send(ws, { type: 'error', message: e.shortMessage || e.message }));
  });
  ws.on('close', () => { rooms.get(ws.room)?.delete(ws); if (games[ws.room]) broadcast(ws.room); });
});
server.listen(Number(PORT), () => console.log(`http://localhost:${PORT}  |  wasit: ${referee.address}`));
