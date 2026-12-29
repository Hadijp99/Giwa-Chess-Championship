import { ethers } from 'https://cdn.jsdelivr.net/npm/ethers@6.13.4/+esm';
import { replay, legal, sqName, color, parse } from './chess.js';
import { CHAIN, TOKENS, ABI } from './config.js';

const $ = id => document.getElementById(id);
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const say = text => { $('status').textContent = text; };
const short = a => a.slice(0, 6) + '…' + a.slice(-4);

let signer, me, contract, ws, chain, game, selected = null, received = 0;

// Temukan wallet extension (EIP-6963), dengan cadangan window.ethereum.
const wallets = new Map();
window.addEventListener('eip6963:announceProvider', e => {
  wallets.set(e.detail.info.uuid, e.detail);
  $('wallets').replaceChildren(...[...wallets.values()].map(w => new Option(w.info.name, w.info.uuid)));
  $('wallets').hidden = wallets.size < 2;
});
window.dispatchEvent(new Event('eip6963:requestProvider'));

for (const t of TOKENS) $('token').add(new Option(t.symbol, t.address));
const tokenInfo = address => TOKENS.find(t => t.address.toLowerCase() === address.toLowerCase());

async function run(button, fn) {
  button.disabled = true;
  try { await fn(); } catch (e) { say(e.shortMessage || e.message); }
  button.disabled = false;
}
const click = (id, fn) => { $(id).onclick = () => run($(id), fn); };

click('connect', async () => {
  const eth = wallets.get($('wallets').value)?.provider || window.ethereum;
  if (!eth) throw new Error('Wallet extension tidak ditemukan. Pasang MetaMask, Rabby, atau OKX.');
  await eth.request({ method: 'eth_requestAccounts' });
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN.hex }] });
  } catch (e) {
    if (e.code !== 4902 && e.data?.originalError?.code !== 4902) throw e;
    await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: CHAIN.hex, chainName: CHAIN.name,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: [CHAIN.rpc], blockExplorerUrls: [CHAIN.explorer] }] });
  }
  signer = await new ethers.BrowserProvider(eth).getSigner();
  me = await signer.getAddress();
  const { contract: address } = await (await fetch('/settings')).json();
  contract = new ethers.Contract(address, ABI, signer);
  eth.on?.('accountsChanged', () => location.reload());
  eth.on?.('chainChanged', () => location.reload());
  await login();
  $('connect').textContent = short(me);
  $('create').disabled = $('open').disabled = false;
  say('Terhubung.');
  const id = new URLSearchParams(location.search).get('room');
  if (id) { $('room').value = id; await openRoom(id); }
});

function login() {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    ws.onmessage = async ({ data }) => {
      const m = JSON.parse(data);
      try {
        if (m.type === 'hello') ws.send(JSON.stringify({ type: 'auth', signature: await signer.signMessage(m.message) }));
        else if (m.type === 'authed') resolve();
        else if (m.type === 'error') { say(m.message); selected = null; draw(); }
        else if (m.type === 'state' && m.id === chain?.id) { game = m; received = Date.now(); selected = null; render(); }
      } catch (e) { reject(e); }
    };
    ws.onclose = () => { say('Koneksi server terputus. Muat ulang halaman.'); reject(new Error('Koneksi gagal')); };
  });
}
const sendWs = m => ws.send(JSON.stringify({ ...m, id: chain.id }));

async function openRoom(id) {
  if (!/^[1-9]\d*$/.test(id)) throw new Error('ID room tidak sah');
  const g = await contract.getGame(id);
  if (!Number(g.status)) throw new Error('Room tidak ada');
  chain = { id: String(id), white: g.white, black: g.black, token: g.token, stake: g.stake, deadline: Number(g.deadline), status: Number(g.status) };
  game = null;
  history.replaceState(null, '', '?room=' + id);
  render();
  if (chain.status === 2) sendWs({ type: 'watch' });
}
const refresh = () => openRoom(chain.id);

async function tx(promise, label) {
  say(label + ': konfirmasi di wallet…');
  const sent = await promise;
  say('Menunggu transaksi…\n' + sent.hash);
  const receipt = await sent.wait();
  say(label + ' berhasil.');
  return receipt;
}

async function approve(token, amount) {
  if (token === ethers.ZeroAddress) return;
  const erc20 = new ethers.Contract(token, ['function approve(address,uint256) returns (bool)',
    'function allowance(address,address) view returns (uint256)'], signer);
  const spender = await contract.getAddress();
  const current = await erc20.allowance(me, spender);
  if (current >= amount) return;
  if (current > 0n) await tx(erc20.approve(spender, 0), 'Reset izin token');
  await tx(erc20.approve(spender, amount), 'Izin token');
}

click('create', async () => {
  const token = tokenInfo($('token').value);
  const stake = ethers.parseUnits($('stake').value.trim(), token.decimals);
  await approve(token.address, stake);
  const receipt = await tx(contract.create(token.address, stake, { value: token.address === ethers.ZeroAddress ? stake : 0n }), 'Buat room');
  const event = receipt.logs.map(l => contract.interface.parseLog(l)).find(l => l?.name === 'Created');
  $('room').value = event.args.id.toString();
  await openRoom($('room').value);
  say('Room dibuat. Kirim link ini ke lawan:\n' + location.href + '\nSetelah lawan setor, klik "Buka".');
});
click('open', () => openRoom($('room').value.trim()));
click('join', async () => {
  await approve(chain.token, chain.stake);
  await tx(contract.join(chain.id, { value: chain.token === ethers.ZeroAddress ? chain.stake : 0n }), 'Gabung');
  await refresh();
});
click('cancel', async () => { await tx(contract.cancel(chain.id), 'Batalkan'); await refresh(); });
click('refund', async () => { await tx(contract.refundExpired(chain.id), 'Refund'); await refresh(); });
click('claim', async () => {
  if (Number((await contract.getGame(chain.id)).status) === 3) { await refresh(); return say('Dana sudah dicairkan otomatis.'); }
  await tx(contract.finish(chain.id, game.result.winner, game.result.signature), 'Cairkan'); await refresh();
});
click('draw', async () => sendWs({ type: 'draw' }));
click('resign', async () => { if (confirm('Yakin menyerah?')) sendWs({ type: 'resign' }); });

const mySide = () => (chain && me === chain.white ? 'w' : chain && me === chain.black ? 'b' : null);

function render() {
  const side = mySide(), token = tokenInfo(chain.token);
  const stake = token ? `${ethers.formatUnits(chain.stake, token.decimals)} ${token.symbol}` : 'token tidak dikenal';
  let text = `Room #${chain.id} · taruhan ${stake} per pemain\nBiaya platform 1% dari pot saat game selesai.\n`;
  if (chain.status === 1) text += 'Menunggu lawan.';
  else if (chain.status === 3) text += 'Dana sudah dibagikan.';
  else if (!game?.started) text += 'Menunggu kedua pemain terhubung.';
  else if (game.result) {
    const w = game.result.winner;
    text += `${w === ethers.ZeroAddress ? 'Seri' : w === me ? 'Anda menang' : 'Pemenang ' + short(w)} (${game.result.reason}).`;
  } else text += game.drawOffer && game.drawOffer !== side ? 'Lawan menawarkan seri.' : 'Permainan berjalan.';
  $('info').textContent = text;

  const live = chain.status === 2 && game?.started && !game.result && side;
  $('join').hidden = !(chain.status === 1 && !side && token);
  $('cancel').hidden = !(chain.status === 1 && side === 'w');
  $('claim').hidden = !(chain.status === 2 && game?.result?.signature);
  $('refund').hidden = !(chain.status === 2 && side && Date.now() / 1000 > chain.deadline);
  $('draw').hidden = $('resign').hidden = !live;
  draw();
  tick();
}

function draw() {
  const state = game ? replay(game.moves).state : parse();
  const side = mySide(), flip = side === 'b';
  const myTurn = game?.started && !game.result && state.turn === side;
  const moves = myTurn ? legal(state) : [];
  const targets = new Set(moves.filter(m => m.from === selected).map(m => m.to));
  const cells = [];
  for (let n = 0; n < 64; n++) {
    const i = flip ? 63 - n : n, p = state.board[i];
    const b = document.createElement('button');
    b.className = 'sq' + ((Math.floor(i / 8) + i) % 2 ? ' dark' : '') + (p ? ' ' + color(p) : '') +
      (i === selected ? ' sel' : '') + (targets.has(i) ? ' hint' : '');
    b.textContent = p ? GLYPH[p.toLowerCase()] + '\uFE0E' : '';
    b.setAttribute('aria-label', sqName(i) + (p ? ' ' + p : ''));
    b.onclick = () => {
      const options = moves.filter(m => m.from === selected && m.to === i);
      if (options.length) {
        let promo = '';
        if (options[0].promo) {
          const a = (prompt('Promosi: q, r, b, atau n', 'q') || 'q').toLowerCase();
          promo = 'qrbn'.includes(a) && a ? a[0] : 'q';
        }
        sendWs({ type: 'move', move: sqName(selected) + sqName(i) + promo });
        selected = null;
      } else selected = moves.some(m => m.from === i) ? i : null;
      draw();
    };
    cells.push(b);
  }
  $('board').replaceChildren(...cells);
}

function tick() {
  const flip = mySide() === 'b';
  const turn = game ? replay(game.moves).state.turn : 'w';
  for (const [id, c] of [['top', flip ? 'w' : 'b'], ['bottom', flip ? 'b' : 'w']]) {
    let ms = game?.clock[c];
    if (ms !== undefined && game.started && !game.result && turn === c) ms -= Date.now() - received;
    const s = Math.max(0, Math.ceil((ms || 0) / 1000));
    const address = c === 'w' ? chain?.white : chain?.black;
    $(id).firstChild.textContent = (c === 'w' ? 'Putih ' : 'Hitam ') + (address && address !== ethers.ZeroAddress ? short(address) : '') + ' ';
    $(id).lastElementChild.textContent = ms === undefined ? '--:--' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
setInterval(() => game && tick(), 500);
draw();
