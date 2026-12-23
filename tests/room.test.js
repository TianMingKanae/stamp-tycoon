import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../js/room.js';
import { chooseAction } from '../js/ai.js';
import { Parser, publishPacket, connectPacket } from '../js/mqtt.js';

class World { // 假的時鐘與網路
  t = 1e6; rooms = []; bus = new Map(); cut = new Set(); drop = 0;
  now = () => this.t;
  relay = id => async (code, { onMessage, onStatus }) => {
    this.bus.set(id, onMessage); onStatus(1);
    return { up: 1, close: () => this.bus.delete(id), send: m => {
      if (this.cut.has(id) || Math.random() < this.drop) return; const j = JSON.stringify(m);
      for (const [k, f] of this.bus) if (k !== id && !this.cut.has(k)) f(JSON.parse(j));
    } };
  };
  room(id, name) { const log = []; const r = new Room({ me: { id, name, char: 'granny' }, code: 'AAAAAA', now: this.now, openRelay: this.relay(id), cb: { update: u => log.push(u), error: e => (r.err = e) } }); r.log = log; this.rooms.push(r); return r; }
  run(ms, play = true) { for (let e = this.t + ms; this.t < e;) { this.t += 250; for (const r of this.rooms) { if (r.frozen) continue; r.tick(); const q = r.state?.pending; if (play && q && q.p === r.seat && !r.sent) r.play(chooseAction(r.state, 'normal')); } } }
}
const names = r => r.seats.map(x => x && (x.id || 'ai'));

test('加入、換角色、開局後三人一路打完，畫面一致', async () => {
  const w = new World(), a = w.room('a', '甲'), b = w.room('b', '乙'), c = w.room('c', '丙');
  await a.host({ map: 'jp' }); await b.join(); await c.join(); w.run(1000);
  assert.deepEqual(names(a), ['a', 'b', 'c', 'ai']); assert.deepEqual(b.seats, a.seats);
  assert.equal(new Set(a.seats.map(x => x.char)).size, 4, '角色不重複');
  b.pickChar('taoist'); assert.equal(a.seats[1].char, 'taoist');
  a.start(); w.run(3600e3);
  assert.ok(a.state.win); assert.deepEqual(b.state.win, a.state.win); assert.deepEqual(c.state.tiles, a.state.tiles);
  assert.equal(b.state.rng, undefined, '亂數種子不外流');
});
test('掉包 30% 也能打完', async () => {
  const w = new World(), a = w.room('a', '甲'), b = w.room('b', '乙'); w.drop = 0.3;
  await a.host(); await b.join(); w.run(20000); assert.ok(b.seat >= 0); a.start(); w.run(3600e3);
  assert.ok(a.state.win); assert.deepEqual(b.state.win, a.state.win);
});
test('玩家斷線由電腦代打，回來後接回座位', async () => {
  const w = new World(), a = w.room('a', '甲'), b = w.room('b', '乙');
  await a.host(); await b.join(); a.start(); w.run(5000);
  w.cut.add('b'); b.frozen = true; w.run(30000);
  assert.equal(a.seats[a.seats.findIndex(x => x.id === 'b')].online, false); const n = a.state.n; w.run(60000); assert.ok(a.state.n > n || a.state.win);
  w.cut.delete('b'); b.frozen = false; w.run(8000);
  assert.equal(a.seats.find(x => x.id === 'b').online, true); assert.equal(b.seq, a.seq);
});
test('房主斷線：第二位接任，舊房主回來變成一般玩家', async () => {
  const w = new World(), a = w.room('a', '甲'), b = w.room('b', '乙'), c = w.room('c', '丙');
  await a.host(); await b.join(); await c.join(); a.start(); w.run(5000);
  w.cut.add('a'); w.run(25000); assert.ok([b, c].filter(r => r.isHost).length === 1);
  const h = b.isHost ? b : c, n = h.state.n; w.run(20000); assert.ok(h.state.n > n || h.state.win);
  w.cut.delete('a'); w.run(10000);
  assert.equal(a.isHost, false); assert.equal([a, b, c].filter(r => r.isHost).length, 1);
  assert.equal(a.seq, h.seq); assert.equal(h.seats.find(x => x.id === 'a').online, true);
  w.run(3600e3); assert.ok(a.state.win); assert.deepEqual(a.state.win, c.state.win);
});
test('房主按離開，立刻有人接手；大廳裡離開則空出座位', async () => {
  const w = new World(), a = w.room('a', '甲'), b = w.room('b', '乙');
  await a.host(); await b.join(); w.run(1000); a.leave(); w.run(1500);
  assert.ok(b.isHost); assert.deepEqual(names(b), ['ai', 'b', 'ai', 'ai']);
});
test('房主重新整理後接著當房主', async () => {
  const w = new World(), a = w.room('a', '甲'); await a.host(); a.start(); w.run(8000);
  const snap = JSON.parse(JSON.stringify(a.snapshot())); a.closed = true; w.bus.delete('a');
  const a2 = w.room('a', '甲'); await a2.resume(snap); w.run(8000); assert.ok(a2.isHost); const n = a2.state.n; w.run(60000); assert.ok(a2.state.n > n || a2.state.win);
});
test('找不到房間會回報；不能替別人出手', async () => {
  const w = new World(), x = w.room('x', '路人'); await x.join(); w.run(10000); assert.equal(x.err, undefined); w.run(6000); assert.equal(x.err, 'noroom');
  const y = w.room('y', '離線'); y.openRelay = async () => ({ up: 0, send() {}, close() {} }); await y.join(); w.run(28000); assert.equal(y.err, undefined); w.run(4000); assert.equal(y.err, 'offline');
  const v = new World(), a = v.room('a', '甲'), b = v.room('b', '乙'); await a.host(); await b.join(); a.start();
  const q = a.state.pending.p, n = a.state.n, other = (q + 1) % 4;
  assert.equal(a.act(other, { type: 'roll' }, n), false); assert.equal(a.act(q, { type: 'roll', aim: '__proto__' }, n - 1), false);
  assert.equal(a.act(q, { type: 'buy', l: 9 }, n), false); assert.equal(a.state.n, n);
});
test('滿四位真人時第五人不能入座', async () => {
  const w = new World(); const r = 'abcde'.split('').map(k => w.room(k, k)); await r[0].host(); for (const x of r.slice(1)) await x.join(); w.run(1000);
  assert.deepEqual(names(r[0]), ['a', 'b', 'c', 'd']); assert.equal(r[4].seat, -1);
});
test('MQTT 封包：拆開或黏在一起都解得回來', () => {
  const big = new Uint8Array(5000).map((_, i) => i), a = publishPacket('t/1', big), b = publishPacket('t/2', new Uint8Array([7]));
  const all = new Uint8Array(a.length + b.length); all.set(a); all.set(b, a.length);
  const p = new Parser(), out = []; for (let i = 0; i < all.length; i += 777) out.push(...p.feed(all.slice(i, i + 777)));
  assert.equal(out.length, 2); assert.deepEqual(out[0].payload, big); assert.equal(out[1].topic, 't/2'); assert.equal(connectPacket('x')[0], 0x10);
});
