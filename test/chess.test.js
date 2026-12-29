import assert from 'node:assert';
import { parse, legal, apply, replay, outcome } from '../public/chess.js';

const perft = (s, d) => (d === 0 ? 1 : legal(s).reduce((n, m) => n + perft(apply(s, m), d - 1), 0));
// Angka acuan baku (perft) untuk memastikan semua aturan langkah benar.
for (const [fen, depth, expected] of [
  [undefined, 4, 197281],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
]) assert.strictEqual(perft(parse(fen), depth), expected);

const mate = replay(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
assert.deepStrictEqual(outcome(mate.state), { winner: 'b', reason: 'skakmat' });
const rep = replay(['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8']);
assert.strictEqual(outcome(rep.state, rep.repeats).reason, 'posisi berulang tiga kali');
assert.throws(() => replay(['e2e5']));
console.log('Semua tes catur lulus');
