import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Room, SPEEDS } from '../js/room.js';
import { chooseAction } from '../js/ai.js';
import { Mqtt, Parser, publishPacket, connectPacket } from '../js/mqtt.js';
import { openRelay } from '../js/relay.js';

const seeded = a => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// 假的時鐘與網路：訊息要 60 到 400 毫秒才到，會掉包，同一對之間不會亂序。
// cut：斷網；frozen：頁面停住，期間的訊息掉光（'hold' 則是積到醒來一次收）；noplay：人在但不出手。
class World {
  t = 1.8e12; rooms = []; q = []; bus = new Map(); cut = new Set(); drop = 0; last = new Map(); k = 0;
  constructor(seed = 1) { this.rnd = seeded(seed * 7919); }
  now = () => this.t;
  at(ms, f, to) { this.q.push({ at: this.t + ms, k: this.k++, f, to }); }
  relay = key => async (code, { onMessage, onStatus }) => {
    const w = this; this.bus.set(key, onMessage); onStatus(1);
    return { up: 1, get fresh() { return !w.cut.has(key); }, close: () => this.bus.delete(key), send: m => {
      if (this.cut.has(key) || !this.bus.has(key)) return; const j = JSON.stringify(m);
      for (const to of this.bus.keys()) if (to !== key && this.rnd() >= this.drop) {
        const p = key + '>' + to, at = Math.max(this.last.get(p) || 0, this.t + 60 + this.rnd() * 340); this.last.set(p, at);
        this.at(at - this.t, () => { if (!this.cut.has(to)) this.bus.get(to)?.(JSON.parse(j)); }, to);
      }
    } };
  };
  room(id, name = id, { key = id, solo = false } = {}) {
    const log = [], errs = [], r = new Room({ me: { id, name, char: 'granny' }, code: solo ? null : 'AAAAAA', now: this.now, rnd: this.rnd, openRelay: solo ? null : this.relay(key),
      cb: { update: u => log.push({ at: this.t, ...u }), error: e => errs.push(e), room: () => { r.calls = (r.calls || 0) + 1; } } });
    Object.assign(r, { log, errs, key }); this.rooms.push(r); return r;
  }
  step() {
    this.t += 50; this.q.sort((a, b) => a.at - b.at || a.k - b.k);
    while (this.q.length && this.q[0].at <= this.t) { const m = this.q.shift(), r = this.rooms.find(x => x.key === m.to); if (!r?.frozen) m.f(); else if (r.frozen === 'hold') (r.held ??= []).push(m.f); }
    this.rooms.forEach((r, i) => {
      if (r.frozen || r.closed) return; const h = r.held; r.held = null; h?.forEach(f => f());
      if ((this.t / 50 + i) % 5) return; r.tick();
      const q = r.state?.pending; if (!r.noplay && q && q.p === r.seat && !r.sent && this.rnd() < 0.5) r.play(chooseAction(r.state, 'normal', this.rnd));
    });
  }
  async run(ms) { for (const e = this.t + ms; this.t < e;) { this.step(); if (this.t % 2000 === 0) await null; } }
  async until(f, ms = 60000) { for (const e = this.t + ms; this.t < e;) { if (f()) return true; this.step(); if (this.t % 2000 === 0) await null; } return false; }
  live() { return this.rooms.filter(r => !r.closed); }
  same() { // 只有一位房主，大家的進度、盤面、座位都一樣
    const l = this.live(), one = f => new Set(l.map(f)).size === 1, bare = ({ rng, ...s }) => JSON.stringify(s);
    return l.filter(r => r.isHost).length === 1 && one(r => r.phase + r.seq + '/' + r.epoch) && one(r => r.state && bare(r.state)) && one(r => JSON.stringify(r.seats));
  }
  async settle(what) { assert.ok(await this.until(() => this.same(), 20000), what + '：' + this.live().map(r => `${r.me.id} ${r.phase}${r.seq} e${r.epoch} 房主 ${r.hostId}`).join('、')); }
  async finish() { assert.ok(await this.until(() => this.live().every(r => r.state?.win), 3 * 3600e3), '對局要能打完'); await this.settle('終局'); }
}
const names = r => r.seats.map(x => x && (x.id || 'ai')), host = w => w.live().find(r => r.isHost);
async function table(seed, ids = 'abc', cfg = { rounds: 15 }) { // 開好房間並開局
  const w = new World(seed), rs = [...ids].map(k => w.room(k)); await rs[0].host(cfg); for (const r of rs.slice(1)) await r.join(); await w.run(3000); rs[0].start(); return [w, ...rs];
}

test('加入、換角色、開局後三人一路打完，畫面一致', async () => {
  const w = new World(), a = w.room('a', '甲'), b = w.room('b', '乙'), c = w.room('c', '丙');
  await a.host({ map: 'jp' }); await b.join(); await c.join(); await w.run(1500);
  assert.deepEqual(new Set(names(a)), new Set(['a', 'b', 'c', 'ai'])); assert.deepEqual(b.seats, a.seats);
  assert.equal(new Set(a.seats.map(x => x.char)).size, 4, '角色不重複');
  b.pickChar('taoist'); await w.run(1000); assert.equal(a.seats[a.seats.findIndex(x => x.id === 'b')].char, 'taoist');
  a.start(); await w.finish(); assert.equal(b.state.rng, undefined, '亂數種子不外流');
});
test('掉包 30% 也能打完', async () => {
  const w = new World(2), a = w.room('a', '甲'), b = w.room('b', '乙'); w.drop = 0.3;
  await a.host(); await b.join(); await w.run(20000); assert.ok(b.seat >= 0); a.start(); await w.run(60000); w.drop = 0.3; await w.until(() => a.state.win, 3 * 3600e3); w.drop = 0; await w.finish();
});
test('玩家斷線由電腦代打，回來後接回座位', async () => {
  const [w, a, b] = await table(3, 'ab', {}); await w.run(5000);
  w.cut.add('b'); b.frozen = true; await w.run(30000);
  assert.equal(a.seats.find(x => x.id === 'b').online, false); const n = a.state.n; await w.run(60000); assert.ok(a.state.n > n || a.state.win);
  w.cut.delete('b'); b.frozen = false; await w.run(8000); await w.settle('回來後'); assert.equal(a.seats.find(x => x.id === 'b').online, true); assert.ok(a.isHost, '原本的房主不該被換掉');
});
test('房主斷線：有人接任，舊房主回來變成一般玩家', async () => {
  const [w, a, b, c] = await table(4); await w.run(5000);
  w.cut.add('a'); a.frozen = true; await w.run(25000); assert.equal([b, c].filter(r => r.isHost).length, 1);
  const h = host({ live: () => [b, c] }), n = h.state.n; await w.run(20000); assert.ok(h.state.n > n || h.state.win);
  w.cut.delete('a'); a.frozen = false; await w.run(8000); await w.settle('舊房主回來');
  assert.equal(a.isHost, false); assert.equal(h.seats.find(x => x.id === 'a').online, true); await w.finish();
});
test('房主按離開，立刻有人接手；大廳裡離開則空出座位', async () => {
  const w = new World(5), a = w.room('a', '甲'), b = w.room('b', '乙');
  await a.host(); await b.join(); await w.run(4000); a.leave(); await w.run(1500);
  assert.ok(b.isHost); assert.deepEqual(names(b), ['ai', 'b', 'ai', 'ai']);
});
test('房主重新整理後接著當房主', async () => {
  const [w, a, b] = await table(6, 'ab'); await w.run(8000);
  const snap = JSON.parse(JSON.stringify(a.snapshot())); a.closed = true; w.bus.delete('a'); await w.run(1500);
  const a2 = w.room('a', 'a', { key: 'a2' }); await a2.resume(snap); await w.run(9000); assert.ok(a2.isHost); assert.equal(b.hostId, 'a'); assert.deepEqual([...a2.errs, ...b.errs], []);
  const n = a2.state.n; await w.run(60000); assert.ok(a2.state.n > n || a2.state.win); await w.finish();
});
test('找不到房間會回報；不能替別人出手', async () => {
  const w = new World(), x = w.room('x', '路人'); await x.join(); await w.run(10000); assert.deepEqual(x.errs, []); await w.run(6000); assert.deepEqual(x.errs, ['noroom']);
  const y = w.room('y', '離線'); y.openRelay = async () => ({ up: 0, send() {}, close() {} }); await y.join(); await w.run(28000); assert.deepEqual(y.errs, []); await w.run(4000); assert.deepEqual(y.errs, ['offline']);
  const [, a] = await table(7, 'ab'), q = a.state.pending.p, n = a.state.n, other = (q + 1) % 4;
  assert.equal(a.act(other, { type: 'roll' }, n), false); assert.equal(a.act(q, { type: 'roll', aim: '__proto__' }, n - 1), false);
  assert.equal(a.act(q, { type: 'buy', l: 9 }, n), false); assert.equal(a.state.n, n);
});
test('滿四位真人時第五人先觀戰；有人離開後，下一局由他補位', async () => {
  const w = new World(8), r = 'abcde'.split('').map(k => w.room(k)); await r[0].host({ rounds: 15 }); for (const x of r.slice(1)) { await x.join(); await w.run(500); } await w.run(1000);
  assert.deepEqual(names(r[0]), ['a', 'b', 'c', 'd']); assert.equal(r[4].seat, -1); assert.deepEqual(r[4].seats, r[0].seats, '觀戰的人也看得到名單');
  r[0].start(); await w.run(20000); await w.settle('觀戰'); assert.equal(r[4].state.n, r[0].state.n); r[2].leave(); await w.finish();
  host(w).again(); await w.run(5000); assert.ok(r[4].seat >= 0, '補上空位'); host(w).start(); await w.run(5000); await w.settle('下一局'); assert.ok(r[4].state);
});

// ── 換房主與重連 ──
const swaps = {
  '接任當下有人正在出手：那一手轉給新房主': async (w, a, b, c) => {
    b.noplay = c.noplay = true; let who; assert.ok(await w.until(() => (who = [b, c].find(r => r.state.n === a.state.n && r.state.pending?.p === r.seat && a.state.pending?.p === r.seat && w.t > a.readyAt)), 600e3));
    w.cut.add('a'); a.frozen = true; const n = who.state.n; who.play(chooseAction(who.state, 'normal', w.rnd)); const act = who.lastAct;
    assert.ok(await w.until(() => host({ live: () => [b, c] })?.state.n > n, 25000)); const h = host({ live: () => [b, c] }); assert.ok(h.log.every(u => !u.ev.some(e => e.t === 'timeout')), '不必等逾時'); assert.equal(act.n, n);
    b.noplay = c.noplay = false; w.cut.clear(); a.frozen = false;
  },
  '兩人同時接任': async (w, a, b, c) => { w.cut.add('a'); a.frozen = true; await w.run(12000); w.cut.add('b').add('c'); b.takeOver(); c.takeOver(); await w.run(2500); w.cut.clear(); a.frozen = false; },
  '掉包 30% 又連換兩次房主': async (w, a, b, c) => { w.drop = 0.3; await w.run(15000); a.leave(); await w.run(40000); const h = host(w); h.frozen = true; await w.run(35000); h.frozen = false; await w.run(20000); w.drop = 0; },
  '房主手機鎖屏一分鐘再回來': async (w, a) => { a.frozen = true; await w.run(60000); a.frozen = false; await w.run(8000); assert.equal(a.isHost, false); },
  '房主鎖屏一分鐘，醒來一次收到積著的訊息': async (w, a) => { a.frozen = 'hold'; await w.run(60000); a.frozen = false; await w.run(8000); assert.equal(a.isHost, false); },
  '玩家鎖屏一分鐘再回來：不搶房主，進度不倒退': async (w, a, b) => { b.frozen = true; await w.run(60000); const n = a.state.n; b.frozen = false; await w.run(20000); assert.ok(a.isHost); assert.ok(a.state.n >= n); },
  '玩家斷網一分鐘再回來：不搶房主，進度不倒退': async (w, a, b) => { w.cut.add('b'); await w.run(60000); const n = a.state.n; w.cut.clear(); await w.run(20000); assert.ok(a.isHost); assert.ok(a.state.n >= n); },
  '接手的人少一步進度：由進度最新的人來當': async (w, a, b, c) => { await w.until(() => w.same() && w.t > a.readyAt); w.cut.add('b'); const n = a.state.n; await w.until(() => c.state.n > n + 1, 60000); w.cut.clear(); w.cut.add('a'); a.frozen = true; const m = c.state.n; b.takeOver(); await w.run(9000); assert.ok(b.state.n >= m, '不能倒退'); w.cut.clear(); a.frozen = false; },
};
for (const [name, f] of Object.entries(swaps)) test(name, async () => {
  for (const seed of [11, 12]) { const [w, ...r] = await table(seed); await w.run(5000 + seed * 700); await f(w, ...r); await w.run(20000); await w.settle(name); if (seed === 11) await w.finish(); }
});
test('最後一則勝利訊息掉了，房主又離開：結果照樣送到', async () => {
  const [w, a, b, c] = await table(13); assert.ok(await w.until(() => { const s = a.state.win; if (s) w.q = w.q.filter(m => !m.to); return s; }, 3 * 3600e3)); assert.ok(!b.state.win && !c.state.win);
  a.leave(); await w.run(15000); await w.settle('結束'); assert.ok(b.state.win && c.state.win); assert.ok(host(w), '新房主可以開下一局');
});
test('再來一局時有人離線：先由電腦頂替，回來就有座位；漏掉大廳的人也會換到新的一局', async () => {
  const [w, a, b, c] = await table(14); await w.finish(); w.cut.add('c'); await w.run(20000); a.again(); await w.run(1000); assert.equal(names(a).includes('c'), false);
  w.cut.clear(); await w.run(8000); assert.ok(c.seat >= 0); assert.equal(c.phase, 'lobby'); a.start(); await w.finish();
  w.cut.add('b'); a.again(); a.start(); await w.run(2000); w.cut.clear(); await w.run(5000); await w.settle('第三局'); assert.ok(b.log.at(-1).reset || b.log.some(u => u.reset && u.s.n < 20), '換局要整個重畫');
});
test('房主和玩家同時重新整理、房主沒回來：玩家自己接手，不會被踢回首頁', async () => {
  const [w, a, b] = await table(15, 'ab'); await w.run(10000); const snap = JSON.parse(JSON.stringify(b.snapshot())); a.closed = b.closed = true; w.bus.clear();
  const b2 = w.room('b', 'b', { key: 'b2' }); await b2.resume(snap); await w.run(30000); assert.deepEqual(b2.errs, []); assert.ok(b2.isHost); await w.finish();
});
test('亂數搗亂：鎖屏、斷網、重新整理、離開、掉包混在一起，恢復後都能打完', async () => {
  for (let seed = 21; seed < 27; seed++) {
    const [w] = await table(seed, 'abcd'), pick = a => a[Math.floor(w.rnd() * a.length)]; w.drop = pick([0, 0.1, 0.3]); let k = 0;
    for (let i = 0; i < 6; i++) {
      const r = pick(w.live()), ms = 3000 + w.rnd() * 60000, kind = pick(['lock', 'hold', 'cut', 'reload', 'leave']);
      if (kind === 'lock' || kind === 'hold') { r.frozen = kind === 'hold' ? 'hold' : true; w.at(ms, () => { r.frozen = false; }); }
      else if (kind === 'cut') { w.cut.add(r.key); w.at(ms, () => w.cut.delete(r.key)); }
      else if (kind === 'leave') { if (w.live().length > 2) r.leave(); }
      else { const snap = JSON.parse(JSON.stringify(r.snapshot())), key = r.me.id + ++k; r.closed = true; w.bus.delete(r.key); w.at(500 + w.rnd() * 6000, () => w.room(r.me.id, r.me.name, { key }).resume(snap)); }
      await w.run(1000 + w.rnd() * 30000);
    }
    w.drop = 0; await w.run(90000); await w.settle('亂數 ' + seed); assert.deepEqual(w.live().flatMap(r => r.errs), []); await w.finish();
  }
});

// ── 複製分頁 ──
test('同一個身分開兩個分頁：先開的停手並回報一次，後開的接著玩', async () => {
  for (const who of ['a', 'b']) { // 房主、一般玩家
    const [w, ...rs] = await table(31, 'abc'); await w.run(6000); const old = rs.find(r => r.me.id === who), copy = w.room(who, who, { key: who + '2' }); await copy.resume(JSON.parse(JSON.stringify(old.snapshot())));
    await w.run(12000); assert.deepEqual(old.errs, ['dup']); assert.ok(old.closed); assert.deepEqual(copy.errs, []); const n = old.log.length; old.leave(); old.play({ type: 'roll' });
    await w.run(10000); assert.equal(old.log.length, n, '停手後不再動作'); assert.deepEqual(old.errs, ['dup']); await w.settle('複製分頁'); assert.equal(host(w).seats.find(x => x.id === who).online, true); await w.finish();
  }
});
test('重新整理後，舊分頁晚到的訊息不會讓新的停手', async () => {
  const [w, a, b] = await table(32, 'ab'); await w.run(6000); const snap = JSON.parse(JSON.stringify(b.snapshot())), late = []; b.relay.send = m => late.push(JSON.parse(JSON.stringify(m))); b.hello(); b.closed = true; w.bus.delete('b');
  await w.run(1000); const b2 = w.room('b', 'b', { key: 'b2' }); await b2.resume(snap); assert.equal(late.length, 1); late.forEach(m => b2.recv(m)); b2.recv({ ...late[0], x: undefined }); await w.run(5000); assert.deepEqual(b2.errs, []); assert.ok(!b2.closed); await w.settle('重新整理');
});

// ── 託管、逾時、速度、房主失聯 ──
test('託管：單機、房主、一般玩家都由電腦替自己出手，而且等演完才出手', async () => {
  const w = new World(41), s = w.room('s', '單機', { solo: true }); s.noplay = true; await s.host({ rounds: 15 }); s.start(); await w.run(120000); const n = s.state.n; await w.run(60000); assert.equal(s.state.n, n, '沒開託管就等真人');
  const c = s.calls; s.setAuto(true); assert.equal(s.auto, true); assert.ok(s.calls > c); await w.until(() => s.state.win, 3 * 3600e3); assert.ok(s.state.win);
  const [v, a, b] = await table(42, 'ab'); a.noplay = b.noplay = true; a.setAuto(true); b.setAuto(true); const sent = []; const send = b.relay.send; b.relay.send = m => { if (m.t === 'act') sent.push(v.t - b.readyAt); send(m); };
  await v.finish(); assert.ok(sent.length > 10); assert.ok(sent.every(x => x >= 550), '要等演出時間過了'); assert.ok(!a.log.some(u => u.ev.some(e => e.t === 'timeout')));
  b.setAuto(false); assert.equal(b.auto, false);
});
test('想太久由電腦代打並送出 timeout；連續兩次視為離開，不再等滿 40 秒；有動靜就恢復', async () => {
  const [w, a, b] = await table(43, 'ab', { rounds: 40 }); b.noplay = true; const i = a.seat < 0 ? -1 : a.seats.findIndex(x => x.id === 'b'), slow = () => a.log.filter(u => u.ev[0]?.t === 'timeout');
  assert.ok(await w.until(() => slow().length === 1, 400e3)); assert.equal(slow()[0].ev[0].p, i); assert.equal(a.seats[i].away, undefined); assert.ok(await w.until(() => slow().length === 2, 400e3)); await w.run(500);
  assert.equal(a.seats[i].away, true); assert.equal(b.seats[i].away, true, '名單看得出來'); assert.equal(b.log.filter(u => u.ev[0]?.t === 'timeout').length, 2, '其他人也收得到事件');
  let max = 0, since = 0; await w.until(() => { if (a.state.pending?.p === i && w.t > a.readyAt) { since ||= w.t; max = Math.max(max, w.t - since); } else since = 0; return a.state.win; }, 120e3); assert.ok(max > 0 && max < 4000, '之後每次最多等 3 秒，量到 ' + max); assert.equal(slow().length, 2);
  // 自己出手就解除
  assert.ok(await w.until(() => b.state.pending?.p === i && b.state.n === a.state.n && w.t > a.readyAt + 300, 200e3)); b.play(chooseAction(b.state, 'normal', w.rnd)); await w.run(1000); assert.equal(a.seats[i].away, undefined); assert.equal(b.seats[i].away, undefined);
  // 再次離開後，按託管鈕也算回來，思考時間重新起算
  assert.ok(await w.until(() => a.seats[i].away && a.state.pending?.p === i, 600e3)); w.drop = 0.5; b.setAuto(false); await w.run(9000); w.drop = 0; assert.equal(a.seats[i].away, undefined); assert.ok(await w.until(() => a.state.pending?.p === i, 200e3)); assert.ok(a.deadline - w.t > 30000);
});
test('代打強度跟同桌電腦一樣；AI 給了不合法的動作也不會卡住', async () => {
  const [w, a] = await table(44, 'ab', { level: 'hard', rounds: 15 }), real = a.act, tried = []; assert.ok(a.seats.every(x => (x.level || a.cfg.level) === 'hard'));
  a.act = function (i, x, ...r) { tried.push(x.type); return tried.length > 1 && real.call(this, i, x, ...r); }; assert.equal(a.proxy(a.state.pending.p), true); assert.ok(tried.length > 1); a.act = real; await w.finish();
});
test('對局中改演出速度：只有房主能改，只收三種值，大家都會收到', async () => {
  const [w, a, b] = await table(45, 'ab'); await w.run(300); const left = a.readyAt - w.t, c = a.calls; assert.ok(left > 0); a.setSpeed(2.5); assert.equal(a.cfg.speed, 2.5); assert.ok(a.calls > c); assert.ok(Math.abs((a.readyAt - w.t) - left / 2.5) < 1, '還沒演完的部分跟著變快');
  await w.run(1000); assert.equal(b.cfg.speed, 2.5); for (const v of [0, 3, '1', NaN, undefined]) a.setSpeed(v); assert.equal(a.cfg.speed, 2.5); b.setSpeed(1); assert.equal(b.cfg.speed, 2.5); assert.deepEqual(SPEEDS, [1, 1.6, 2.5]);
});
test('hostLost：超過 6 秒沒有房主消息才成立，變化時通知畫面', async () => {
  const [w, a, b] = await table(46, 'ab'); b.noplay = true; await w.run(4000); assert.equal(b.hostLost, false); assert.equal(a.hostLost, false); w.cut.add('a'); a.frozen = true; await w.run(3000); assert.equal(b.hostLost, false); const c = b.calls;
  await w.run(4500); assert.equal(b.hostLost, true); assert.equal(b.calls, c + 1); w.cut.clear(); a.frozen = false; await w.run(4000); assert.equal(b.hostLost, false); assert.ok(b.calls > c + 1); assert.ok(a.isHost);
});

// ── 壞訊息 ──
test('格式不對或惡意的訊息整則丟掉，畫面資料不受影響', async () => {
  const [w, a, b] = await table(51, 'ab'); await w.run(9000); await w.settle('開始'); const ups = [], rooms = []; const send = a.relay.send; a.relay.send = m => { (m.t === 'up' ? ups : rooms).push(structuredClone(m)); send(m); };
  a.beat(); a.push([], { sync: true }); a.relay.send = send; const good = { room: rooms[0], up: ups[0] }, was = JSON.stringify([b.seats, b.cfg, b.state, b.hostId, b.epoch]);
  const bend = (k, path, v) => { const m = structuredClone(good[k]); m.e += 5; m.seq += 5; let o = m; for (const p of path.slice(0, -1)) o = o[p]; o[path.at(-1)] = v; return m; };
  const bad = [null, 5, 'x', [], {}, { t: 'up' }, { t: 'room', f: 'z', e: 9 }, { t: 'up', f: 'z', e: 9, seq: 999 }, { t: 'hi', f: '<img src=x>', e: 1 }, { t: 'emo', f: 'a', e: 1, k: 'length' },
    bend('room', ['cfg', 'map'], '__proto__'), bend('room', ['cfg', 'speed'], 0), bend('room', ['cfg', 'speed'], 1e9), bend('room', ['cfg', 'rounds'], '25'), bend('room', ['cfg', 'level'], 'toString'), bend('room', ['cfg'], null),
    bend('room', ['seats'], null), bend('room', ['seats'], Array(9).fill(null)), bend('room', ['seats', 0, 'char'], 'nobody'), bend('room', ['seats', 0, 'char'], 'constructor'), bend('room', ['seats', 0], 'x'), bend('room', ['phase'], 'x'), bend('room', ['e'], '9'), bend('room', ['seq'], -1), bend('room', ['f'], 7),
    bend('up', ['s'], null), bend('up', ['s', 'map'], 'xx'), bend('up', ['s', 'players'], []), bend('up', ['s', 'players', 0, 'char'], 'x'), bend('up', ['s', 'players', 0, 'pos'], 99), bend('up', ['s', 'players', 0, 'cash'], 'NaN'), bend('up', ['s', 'players', 0, 'name'], 'x'.repeat(5000)), bend('up', ['s', 'players', 0, 'cards'], null),
    bend('up', ['s', 'tiles'], []), bend('up', ['s', 'tiles', 1], { o: 9, l: 0, dark: 0 }), bend('up', ['s', 'tiles', 0], { o: 0, l: 0, dark: 0 }), bend('up', ['s', 'fest'], null), bend('up', ['s', 'pending'], { type: 'buy', p: 0 }), bend('up', ['s', 'pending'], { type: 'roll', p: 7 }), bend('up', ['s', 'win'], { p: 9 }), bend('up', ['s', 'queue'], 5), bend('up', ['s', 'turn'], 4), bend('up', ['s', 'last'], ['a', 1]), bend('up', ['seats', a.seat, 'id'], '')];
  for (const m of bad) for (const r of [a, b]) assert.doesNotThrow(() => r.recv(structuredClone(m)));
  assert.equal(JSON.stringify([b.seats, b.cfg, b.state, b.hostId, b.epoch]), was); assert.ok(a.isHost);
  // 名字太長、事件不合格式：整理過再用
  const s = bend('room', ['seats', 0, 'name'], '很長'.repeat(50) + '\u202e'); s.e = a.epoch; s.seq = a.seq; b.recv(s); assert.equal(b.seats[0].name.length, 8);
  const u = structuredClone(good.up); Object.assign(u, { seq: b.seq + 1, sync: undefined, left: 1e99, ev: [null, { t: 5 }, { t: 'move', p: 0 }, { t: 'move', p: 0, path: Array(1e4).fill(1) }, { t: 'turn', p: 8 }, { t: 'poor', p: 0, i: 1 }] }); b.recv(u); assert.deepEqual(b.log.at(-1).ev, [{ t: 'poor', p: 0, i: 1 }]); assert.ok(b.log.at(-1).left <= 3e5);
  for (const act of [null, 5, { type: 5 }, { type: 'roll', aim: {} }, { type: 'skill', x: '__proto__' }, { type: 'pick', i: 'x' }]) assert.doesNotThrow(() => a.recv({ t: 'act', f: 'b', e: a.epoch, act, n: a.state.n }));
  await w.run(5000); await w.finish();
});

// ── 連線層：假的 WebSocket ──
class FakeSocket {
  static all = []; static auto = true; // auto：正常的中繼站，馬上回應
  readyState = 0; sent = [];
  constructor(url) { this.url = url; FakeSocket.all.push(this); if (FakeSocket.auto) queueMicrotask(() => this.open()); }
  open() { if (this.readyState) return; this.readyState = 1; this.onopen?.(); }
  get mute() { return !FakeSocket.auto; }
  say(...b) { this.onmessage?.({ data: Uint8Array.from(b).buffer }); }
  ack() { this.say(0x20, 2, 0, 0); this.say(0x90, 3, 0, 1, 0); }
  send(b) { this.sent.push(b); if (this.mute) return; const k = b[0] >> 4; if (k === 1) this.say(0x20, 2, 0, 0); else if (k === 8) this.say(0x90, 3, 0, 1, 0); else if (k === 12) this.say(0xd0, 0); else if (k === 3) this.say(...b); }
  close() { if (this.readyState < 2) this.readyState = 2; } // 停在「關閉中」，不通知 onclose：最壞的情況
  fail() { this.readyState = 3; this.onclose?.({ code: 1006 }); }
}
const wire = f => async () => { // 換上假的 WebSocket 與時鐘；go 每 250 毫秒 tick 一次
  const real = globalThis.WebSocket; globalThis.WebSocket = FakeSocket; FakeSocket.all = []; FakeSocket.auto = false; mock.timers.enable({ apis: ['Date'], now: 1e9 });
  const ups = [], make = () => new Mqtt('wss://x', 't', { onMessage() {}, onState: () => ups.push(1) }), go = (c, ms, alone = true) => { for (let k = 0; k < ms; k += 250) { mock.timers.tick(250); c.tick(alone); } };
  try { await f({ make, go, all: FakeSocket.all, stall: ms => mock.timers.tick(ms) }); } finally { mock.timers.reset(); globalThis.WebSocket = real; }
};
test('MQTT 封包：拆開或黏在一起都解得回來', () => {
  const big = new Uint8Array(5000).map((_, i) => i), a = publishPacket('t/1', big), b = publishPacket('t/2', new Uint8Array([7]));
  const all = new Uint8Array(a.length + b.length); all.set(a); all.set(b, a.length);
  const p = new Parser(), out = []; for (let i = 0; i < all.length; i += 777) out.push(...p.feed(all.slice(i, i + 777)));
  assert.equal(out.length, 2); assert.deepEqual(out[0].payload, big); assert.equal(out[1].topic, 't/2'); assert.equal(connectPacket('x')[0], 0x10);
});
test('連線卡在任何一關都會換一條重來，不靠 onclose 通知', wire(({ make, go, all }) => {
  const c = make(); go(c, 7500); assert.equal(all.length, 1); go(c, 1500); assert.equal(all.length, 2, '卡在連線中'); assert.equal(all[0].readyState, 2);
  all[1].open(); go(c, 11000); assert.equal(all.length, 2); go(c, 2000); assert.equal(all.length, 3, '開了但沒有回應 CONNECT');
  all[0].onclose?.(); all[0].onmessage?.({ data: new Uint8Array([0x20, 2, 0, 0]).buffer }); assert.equal(c.ws, all[2], '舊連線的通知不影響新的');
  all[2].open(); all[2].say(0x20, 2, 0, 0); all[2].say(0x90, 3, 0, 1, 0x80); assert.equal(c.up, false, '訂閱被拒絕不能算連上'); go(c, 3000); assert.equal(all.length, 4);
  all[3].open(); all[3].ack(); assert.equal(c.up, true); all[3].readyState = 2; go(c, 3000); assert.equal(all.length, 5, '卡在關閉中');
  all[4].fail(); go(c, 2750); assert.equal(all.length, 6, '一條都沒連上時，兩秒半內重試'); c.close(); go(c, 60000); assert.equal(all.length, 6, '關掉之後不再重連');
}));
test('頁面被卡住十幾秒時，不會把正常的連線砍掉', wire(({ make, go, all, stall }) => {
  const c = make(); go(c, 500); all[0].open(); stall(16000); c.tick(true); go(c, 1000); assert.equal(all.length, 1); all[0].ack(); assert.equal(c.up, true);
  stall(9000); c.tick(); assert.equal(all[0].sent.at(-1)[0], 0xc0, '醒來先問一聲'); all[0].say(0xd0, 0); go(c, 7000); assert.equal(all.length, 1);
}));
test('看似連著其實斷了：醒來後四秒內換一條；睡超過一分鐘直接重連；安靜時定期確認', wire(({ make, go, all, stall }) => {
  const c = make(); all[0].open(); all[0].ack(); stall(20000); c.tick(); go(c, 4500); assert.equal(all.length, 2); all[1].open(); all[1].ack(); stall(61000); c.tick(); assert.equal(all.length, 3); all[2].open(); all[2].ack();
  go(c, 19000); assert.equal(all.length, 3); assert.ok(all[2].sent.filter(b => b[0] === 0xc0).length >= 1); go(c, 2000); assert.equal(all.length, 4, '二十秒沒有任何聲音');
}));
test('kick：回到前景或網路恢復時馬上重試，不等退避；剛開始連的不打斷', wire(({ make, go, all }) => {
  const c = make(); for (let k = 0; k < 6; k++) { c.ws?.fail(); go(c, 2750); } const n = all.length; c.ws?.fail(); c.kick(); assert.equal(all.length, n + 1); c.kick(); assert.equal(all.length, n + 1); go(c, 5000); c.kick(); assert.equal(all.length, n + 2);
  c.ws.open(); c.ws.ack(); c.kick(); assert.equal(c.ws.sent.at(-1)[0], 0xc0); go(c, 4500); assert.equal(all.length, n + 3, '沒回應就換一條');
}));
test('中繼站：去重複、濾掉自己的、聽得到回音才算通；網路恢復事件會觸發重連', async () => {
  const real = globalThis.WebSocket, on = globalThis.addEventListener, off = globalThis.removeEventListener, ev = new EventTarget(), wait = ms => new Promise(r => setTimeout(r, ms)), open = [];
  const till = async f => { for (let k = 0; k < 500 && !f(); k++) await wait(10); }, join = async o => { const r = await openRelay('AAAAAA', o); open.push(r); return r; }; // 機器再慢也等到條件成立；失敗時 finally 會關掉連線，不然計時器會讓程式停不下來
  globalThis.WebSocket = FakeSocket; FakeSocket.all = []; FakeSocket.auto = true; globalThis.addEventListener = ev.addEventListener.bind(ev); globalThis.removeEventListener = ev.removeEventListener.bind(ev);
  try {
    const got = [], st = [], a = await join({ onMessage: m => got.push(m), onStatus: n => st.push(n), brokers: ['wss://1', 'wss://2'] }); await till(() => a.up === 2 && st.at(-1) === 2); assert.equal(a.up, 2); assert.equal(st.at(-1), 2); assert.equal(a.fresh, false);
    const m = { t: 'hi', k: 1 }; a.send(m); m.k = 2; await till(() => a.fresh); assert.equal(a.fresh, true, '自己的回音'); assert.deepEqual(got, []);
    const got2 = [], b = await join({ onMessage: x => got2.push(x), brokers: [] }), raw = FakeSocket.all[0].sent.at(-1); b.close();
    const c = await join({ onMessage: x => got2.push(x), brokers: ['wss://1', 'wss://2'] }); await till(() => c.up === 2); for (const s of FakeSocket.all.slice(2)) s.say(...raw); await till(() => got2.length); await wait(50); assert.deepEqual(got2, [{ t: 'hi', k: 1 }], '兩個中繼站各來一次只算一次，內容是送出當下的');
    FakeSocket.all[0].fail(); FakeSocket.all[1].fail(); assert.equal(a.up, 0); ev.dispatchEvent(new Event('online')); await till(() => a.up === 2); assert.equal(a.up, 2);
    a.close(); c.close(); await wait(200); const n = FakeSocket.all.length; ev.dispatchEvent(new Event('online')); assert.equal(FakeSocket.all.length, n, '關掉後不再理會');
  } finally { open.forEach(r => r.close()); globalThis.WebSocket = real; globalThis.addEventListener = on; globalThis.removeEventListener = off; }
});
test('還在連線時就按離開：連線會關掉，不會留著', async () => {
  let closed = 0, go; const r = new Room({ me: { id: 'a', name: 'a', char: 'granny' }, code: 'AAAAAA', openRelay: () => new Promise(f => { go = () => f({ up: 0, send() {}, close: () => closed++ }); }) });
  const p = r.join(); r.leave(); go(); await p; assert.equal(closed, 1);
});
test('入座的訊息掉了，看到名單上沒有自己就馬上再送一次', async () => {
  const w = new World(), a = w.room('a', '甲'), b = w.room('b', '乙'); await a.host(); w.run(3000);
  const real = b.openRelay; let lost = 0; // 乙送的第一則掉了，但聽得到房主
  b.openRelay = async (c, o) => { const r = await real(c, o), send = r.send; return Object.assign(r, { send: m => { if (lost++) send(m); } }); };
  await b.join(); b.lastBeat = w.t; a.beat(); await w.run(1500); // 一趟最多 400 毫秒，來回三趟
  assert.ok(b.seat >= 0); assert.ok(a.seats.some(x => x?.id === 'b'));
});
