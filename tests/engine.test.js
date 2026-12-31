import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, apply, toll, propsOf, skillTargets, threatsOf, autoSell, sellValue, worth, START_CASH, SALARY, GOLD, STOCKS, landPrice, invested } from '../js/engine.js';
import { chooseAction } from '../js/ai.js';
import { CHARS, CHAR } from '../js/characters.js';
import { MAPS, MAP_IDS, REGIONS, CORNER, PROPS, GROUPS, RESORTS, LINES } from '../js/maps.js';
import { GEO } from '../js/geo.js';
import { dur } from '../js/timing.js';

const two = (a = 'granny', b = 'banker', o = {}) => createGame({ map: 'tw', seed: 1, players: [{ name: 'A', char: a }, { name: 'B', char: b }], ...o });
const give = (s, i, o, l = 0) => { s.tiles[i] = { o, l, dark: 0 }; };
const skip = (s, ...queue) => { s.queue = queue; s.pending = { type: 'takeover', p: 0, i: 31, c: 9999 }; return apply(s, { type: 'pass' }); }; // 借一個可跳過的決定來推進佇列
const ruleMap = id => MAP_IDS.find(k => MAPS[k].rule.id === id);
const RULES = ['market', 'bloom', 'surge', 'gold', 'oil', 'stock', 'storm', 'wave'];
const toRound = (s, r) => { s.round = r - 1; s.turn = s.players.length - 1; return skip(s, { k: 'end', p: s.turn }); }; // 直接換到第 r 回合

test('每張地圖格局完整，名稱不重複，都有地圖座標與特殊規則', () => {
  for (const id of MAP_IDS) {
    const m = MAPS[id]; assert.ok(RULES.includes(m.rule.id), m.rule.id);
    assert.equal(m.tiles.length, 32);
    const names = PROPS.map(i => m.tiles[i].name);
    assert.equal(new Set(names).size, 23);
    for (const i of PROPS) { assert.ok(m.tiles[i].name && GEO[m.id].pins[i]); if (m.tiles[i].kind === 'city') assert.ok(m.tiles[i].mark); }
  }
  assert.deepEqual(REGIONS.flatMap(r => r.maps).sort(), [...MAP_IDS].sort(), '選單分區剛好涵蓋所有地圖');
  assert.equal(MAP_IDS.length, 53, '三個國家加美國 50 州'); assert.deepEqual(new Set(MAP_IDS.map(id => MAPS[id].rule.id)), new Set(RULES));
  LINES.forEach((ln, k) => ln.forEach(i => MAP_IDS.forEach(id => { const x = MAPS[id].tiles[i].name; assert.ok([...x].length <= (k % 2 ? 5 : 3), `${id} ${x} 太長，格子放不下`); })));
  assert.equal(GROUPS.flat().length + RESORTS.length, 23);
  assert.equal(LINES.flat().length, 23);
});

test('隨機亂按也不會壞：不變量全程成立', () => {
  for (let g = 0; g < 320; g++) {
    const np = 2 + g % 3, map = ruleMap(RULES[g % 8]);
    const s = createGame({ map, seed: g, players: CHARS.slice(g % 5, g % 5 + np).map(c => ({ name: c.id, char: c.id })) });
    let k = 0; const log = []; if (g % 2) s.players.forEach(p => { p.cash = 3000; }); // 一半的局錢少，破產才會常發生
    while (!s.win) {
      assert.ok(++k < 4000, '沒有無限迴圈');
      const lv = ['easy', 'normal', 'hard'][k % 3], act = chooseAction(s, lv);
      const json = JSON.stringify(s);
      assert.throws(() => apply(s, { type: 'nonsense' }));
      assert.equal(JSON.stringify(s), json, '非法動作不改變狀態');
      const view = s.players.map(p => p.cash), ev = apply(s, act); log.push(...ev);
      const flow = {}; ev.filter(e => e.t === 'cash').forEach(e => { flow[e.why] = (flow[e.why] || 0) + e.d; });
      assert.ok(!flow.takeover && !flow.steal, '收購與偷錢是玩家之間轉手，總和為零');
      if (!ev.some(e => e.t === 'bankrupt')) assert.ok(!flow.toll, '過路費有付就有收');
      ev.filter(e => e.t === 'cash').forEach(e => { view[e.p] += e.d; });
      s.players.forEach((p, i) => {
        assert.ok(Number.isInteger(p.cash) && p.cash >= 0, '現金是非負整數');
        assert.equal(view[i], p.cash, '現金事件加總等於實際現金，破產歸零也算');
        if (p.out) assert.equal(propsOf(s, i).length, 0);
        assert.ok(p.energy >= 0 && p.energy <= 8 && p.pos >= 0 && p.pos < 32);
      });
      s.tiles.forEach(t => t && assert.ok(!s.players[t.o].out && t.l >= 0 && t.l <= 4));
      if (s.pending) assert.ok(!s.players[s.pending.p].out && (s.pending.type === 'sell' || s.pending.p === s.turn), '輪到還在場上的人');
      if (s.win) assert.equal(ev.at(-1).t, 'win', '獲勝是最後一件事');
    }
    assert.ok(!s.players[s.win.p].out);
    assert.equal(s.hist.length, Math.min(s.round, s.rounds) + 1, '每回合一列，結束再一列');
    assert.deepEqual(s.hist.at(-1), s.players.map((p, i) => (p.out ? 0 : worth(s, i))));
    const sum = (k, f = () => true) => log.filter(e => f(e)).reduce((a, e) => a + e[k], 0), st = k => s.players.reduce((a, p) => a + p.st[k], 0);
    assert.equal(st('got'), st('paid') + sum('d', e => e.why === 'fans'), '收到的等於付出的加上粉絲應援');
    assert.equal(st('skills'), log.filter(e => e.t === 'skill').length);
    s.players.forEach(p => { assert.ok(p.st.top <= p.st.got); assert.equal(p.st.top > 0, p.st.topI >= 0); });
  }
});

test('同一個種子、同一串動作，結果相同', () => {
  const a = two(), b = two(); let seq = 0; const rnd = () => ((seq = (seq * 9301 + 49297) % 233280) / 233280);
  for (let k = 0; k < 60 && !a.win; k++) { const x = chooseAction(a, 'hard', rnd); apply(a, x); apply(b, x); }
  assert.deepEqual(a, b);
});

test('過路費：湊齊色組加倍、慶典、停電', () => {
  const s = two(); give(s, 1, 1); const base = toll(s, 1);
  give(s, 2, 1); assert.equal(toll(s, 1), base * 2);
  s.fest = { i: 1, m: 3 }; assert.equal(toll(s, 1), base * 6);
  s.tiles[1].dark = 2; assert.equal(toll(s, 1), 0);
});

test('地圖特殊規則：夜市、櫻花、房市、末班車', () => {
  const s = two(); give(s, 4, 1); const b = toll(s, 4); s.market = 4; assert.equal(toll(s, 4), b * 2);
  const j = two('granny', 'banker', { map: 'jp' }); give(j, 4, 1); const c = toll(j, 4); j.round = 2; assert.equal(toll(j, 4), 450 * 0.4 * 1.5); assert.ok(toll(j, 4) > c);
  const k = two('granny', 'banker', { map: 'kr' }); give(k, 31, 1); const d = toll(k, 31); k.round = 5; assert.ok(toll(k, 31) > d);
  s.market = -1; s.round = 21; assert.equal(toll(s, 4), b * 1.5);
});

test('換回合的規則事件帶名稱，沒用到的狀態維持預設值', () => {
  const s = two(); give(s, 4, 1); assert.deepEqual(toRound(s, 4).find(e => e.t === 'rule'), { t: 'rule', k: 'market', i: 4 });
  assert.deepEqual([s.gold, s.stock, s.storm], [-1, 1, -1]);
  assert.deepEqual(toRound(two('granny', 'banker', { map: 'jp' }), 4).find(e => e.t === 'rule'), { t: 'rule', k: 'bloom', g: 3 });
  assert.deepEqual(toRound(two('granny', 'banker', { map: 'kr' }), 5).find(e => e.t === 'rule'), { t: 'rule', k: 'surge', x: 1.15 });
});

test('淘金熱：第一個停下的人領獎金，付過路費之前先入袋', () => {
  const s = two('granny', 'builder', { map: ruleMap('gold') }); assert.ok(!toRound(s, 3).some(e => e.t === 'rule'));
  const e = toRound(s, 4).find(x => x.t === 'rule'); assert.equal(e.k, 'gold'); assert.ok(PROPS.includes(e.i)); assert.equal(s.gold, e.i);
  for (let r = 7, was = s.gold; r < 25; r += 3) { toRound(s, r); assert.notEqual(s.gold, was, '每次換位置'); was = s.gold; }
  s.gold = 31; give(s, 31, 1, 0); s.players[0].pos = 31; s.players[0].cash = 0;
  const ev = skip(s, { k: 'land', p: 0 }).filter(x => x.t === 'cash');
  assert.deepEqual(ev[0], { t: 'cash', p: 0, d: GOLD, why: 'gold' }); assert.equal(ev[1].why, 'toll'); assert.equal(s.gold, -1);
  s.players[1].pos = 31; assert.ok(!skip(s, { k: 'land', p: 1 }).some(x => x.why === 'gold'), '只發一次');
});

test('油井噴發：隨機一座有主人的城市，地主領兩倍地價', () => {
  const s = two('granny', 'banker', { map: ruleMap('oil') }); assert.ok(!toRound(s, 4).some(e => e.t === 'rule'), '還沒有人買地就不噴');
  give(s, 3, 0); give(s, 31, 1, 2); const c = s.players[1].cash, ev = toRound(s, 7), k = ev.findIndex(e => e.t === 'rule');
  assert.deepEqual(ev[k], { t: 'rule', k: 'oil', i: 31, p: 1 }, '景點不算城市'); assert.deepEqual(ev[k + 1], { t: 'cash', p: 1, d: 2 * landPrice(s, 31), why: 'oil' }); assert.equal(s.players[1].cash, c + 3600);
});

test('華爾街：每四回合換一個倍數，薪水照乘', () => {
  const s = two('banker', 'granny', { map: ruleMap('stock') }); assert.equal(s.stock, 1); assert.ok(!toRound(s, 4).some(e => e.t === 'rule'));
  for (let r = 5, was = 1; r < 41; r += 4) { s.rounds = 40; const e = toRound(s, r).find(x => x.t === 'rule'); assert.deepEqual(e, { t: 'rule', k: 'stock', x: s.stock }); assert.ok(STOCKS.includes(s.stock)); assert.notEqual(s.stock, was); was = s.stock; }
  s.round = 5; s.stock = 2.5; s.turn = 0; s.pending = { type: 'roll', p: 0 }; s.players[0].pos = 30; s.players[0].total = 4;
  assert.ok(apply(s, { type: 'roll' }).some(e => e.why === 'salary' && e.d === SALARY * 2.5 * 1.2));
});

test('颶風季：先預告，下一回合該排一到三級各降一級', () => {
  const s = two('granny', 'hacker', { map: ruleMap('storm') }), all = l => PROPS.forEach(i => { if (MAPS.tw.tiles[i].kind === 'city') give(s, i, 1, l); });
  assert.ok(!toRound(s, 4).some(e => e.t === 'rule'));
  const a = toRound(s, 5).find(e => e.t === 'rule'); assert.equal(a.on, 0); assert.equal(a.line, s.storm); assert.ok(a.line >= 0 && a.line < 4);
  const line = s.storm, [x, y, z] = LINES[line].filter(i => MAPS.tw.tiles[i].kind === 'city'), other = LINES[(line + 1) % 4].find(i => MAPS.tw.tiles[i].kind === 'city');
  give(s, x, 0, 3); give(s, y, 1, 4); give(s, z, 1, 0); give(s, other, 1, 2);
  const ev = toRound(s, 6), k = ev.findIndex(e => e.t === 'rule'); assert.deepEqual(ev[k], { t: 'rule', k: 'storm', line, on: 1 });
  assert.deepEqual(ev.filter(e => e.why === 'storm'), [{ t: 'tile', i: x, o: 0, l: 2, why: 'storm' }]); assert.equal(s.storm, -1);
  assert.deepEqual([x, y, z, other].map(i => s.tiles[i].l), [2, 4, 0, 2]);
  s.tiles.fill(null); all(0); toRound(s, 25); assert.equal(s.storm, -1, '最後一回合不預告不會登陸的颶風');
});

test('小飛摸錢：走過、後退、搭車停在對手身上都算，每人每次只摸一次', () => {
  const s = createGame({ seed: 1, players: ['thief', 'granny', 'idol'].map(c => ({ name: c, char: c })) }), [a, b, c] = s.players, got = ev => ev.filter(e => e.why === 'steal' && e.p === 0).map(e => e.d);
  a.pos = 20; b.pos = 23; c.pos = 23; a.fly = true; s.pending = { type: 'fly', p: 0 }; b.cash = 1000; c.cash = 9000;
  assert.deepEqual(got(apply(s, { type: 'fly', i: 23 })), [80, 500], '搭車停在對手身上'); assert.equal(b.cash, 920);
  b.pos = 28; c.pos = 2; b.cash = 100; a.pos = 29; s.map = 'tw'; let tries = 0; // 後退 2 格會經過 28
  for (s.rng = 1; ; s.rng = ++tries) { const t = structuredClone(s), ev = skip(Object.assign(t, { turn: 0 }), { k: 'land', p: 0 }); if (ev.find(e => e.t === 'card')?.id === 'back') { assert.deepEqual(got(ev), [8]); break; } }
});

test('大浪：推沒受困的人，照領薪水，不觸發停留效果，小飛摸不到錢', () => {
  for (let seed = 0; seed < 60; seed++) {
    const s = createGame({ map: ruleMap('wave'), seed, players: ['thief', 'granny', 'idol', 'banker'].map(c => ({ name: c, char: c })) });
    const [a, b, c, d] = s.players; Object.assign(a, { pos: 6 }); Object.assign(b, { pos: 7 }); Object.assign(c, { pos: CORNER.JAIL, jail: 2 }); Object.assign(d, { pos: CORNER.STATION, fly: true });
    s.round = 3; s.turn = 3; const ev = skip(s, { k: 'end', p: 3 }), n = ev.find(e => e.t === 'rule').n; assert.ok(n >= 1 && n <= 3);
    assert.deepEqual([a.pos, b.pos, c.pos, d.pos], [6 + n, 7 + n, 8, 24 + n]); assert.equal(ev.filter(e => e.t === 'move').length, 3); assert.ok(!ev.some(e => e.t === 'cash' || e.t === 'jail'));
    assert.equal(a.jail + b.jail, 0, '推到受困格不算受困'); assert.ok(d.fly, '候車還在'); assert.equal(s.pending.type, 'roll');
    b.out = true; a.pos = 31; s.round = 6; s.turn = 3; const e2 = skip(s, { k: 'end', p: 3 }); assert.ok(e2.some(e => e.why === 'salary' && e.p === 0)); assert.equal(a.laps, 1); assert.ok(!e2.some(e => e.t === 'move' && e.p === 1));
  }
});

test('三種獨佔都會立刻獲勝', () => {
  const run = (list, kind) => {
    const s = two(); list.slice(1).forEach(i => give(s, i, 0));
    s.pending = { type: 'buy', p: 0, i: list[0], from: -1, opts: [{ l: 0, c: 10 }] };
    const ev = apply(s, { type: 'buy', l: 0 });
    assert.deepEqual(s.win, { p: 0, kind }); assert.equal(ev.at(-1).t, 'win');
  };
  run(LINES[3], 'line'); run(RESORTS, 'resort'); run([...GROUPS[0], ...GROUPS[3], ...GROUPS[5]], 'color');
});

test('付不出來要賣地，賣光還不夠就破產', () => {
  const s = two('builder', 'banker'); give(s, 31, 1, 3); give(s, 1, 0, 1);
  s.players[0].cash = 10; skip(s, { k: 'pay', p: 0, to: 1, amt: 50, why: 'toll', i: 31 });
  assert.equal(s.pending.type, 'sell'); apply(s, { type: 'sell', i: 1 });
  assert.equal(s.tiles[1], null); assert.equal(s.players[1].cash, START_CASH + 50);
  skip(s, { k: 'pay', p: 0, to: 1, amt: 50000, why: 'toll', i: 31 }); assert.deepEqual(s.win, { p: 1, kind: 'last' });
});

test('幫我選要賣的地：留住快湊齊的組，不放出讓對手獲勝的地', () => {
  const s = two(); s.players[0].cash = 0; s.round = 10;
  give(s, 1, 0); give(s, 2, 0); give(s, 9, 0); assert.deepEqual(autoSell(s, 0, 200), [9], '拆掉散地，不拆整組'); // 9 是 700 萬的散地，1 和 2 湊成一組
  give(s, 31, 0, 4); LINES[3].filter(i => i !== 31).forEach(i => give(s, i, 1)); const l = autoSell(s, 0, 500); assert.ok(!l.includes(31), '賣掉 31 對手就能獨佔一排');
  for (let g = 0; g < 300; g++) {
    const r = two('thief', 'idol', { seed: g }); PROPS.forEach((i, k) => { if ((g * 31 + k * 17) % 5 < 2) give(r, i, 0, MAPS.tw.tiles[i].kind === 'city' ? (g + k) % 5 : 0); }); r.players[0].cash = 100;
    const mine = propsOf(r, 0), all = 100 + mine.reduce((a, i) => a + sellValue(r, i), 0), amt = 110 + (g * 997) % (all - 110), x = autoSell(r, 0, amt), sum = x.reduce((a, i) => a + sellValue(r, i), 100);
    assert.ok(sum >= amt && new Set(x).size === x.length && x.every(i => mine.includes(i))); assert.ok(x.every(i => sum - sellValue(r, i) < amt), '不多賣');
  }
});

test('統計：過路費、最高一筆、買地與技能次數', () => {
  const s = two('granny', 'idol'), [a, b] = s.players.map(p => p.st); give(s, 31, 1, 1);
  skip(s, { k: 'toll', p: 0, i: 31 });
  assert.equal(a.paid, toll(s, 31)); assert.ok(b.got === a.paid || b.got === a.paid * 2, '粉絲應援算進收入'); assert.equal(b.top, b.got); assert.equal(b.topI, 31); assert.equal(a.topI, -1);
  s.pending = { type: 'buy', p: 0, i: 1, from: -1, opts: [{ l: 0, c: 300 }] }; apply(s, { type: 'buy', l: 0 }); assert.equal(a.buys, 1);
  s.pending = { type: 'buy', p: 0, i: 1, from: 0, opts: [{ l: 1, c: 180 }] }; apply(s, { type: 'buy', l: 1 }); assert.equal(a.buys, 1, '加蓋不算買地');
  s.pending = { type: 'takeover', p: 0, i: 31, c: 100 }; apply(s, { type: 'takeover' }); assert.equal(a.buys, 2);
  s.pending = { type: 'roll', p: 0 }; s.usedSkill = false; s.players[0].energy = 8; s.players[0].free = false; apply(s, { type: 'skill', x: null }); assert.equal(a.skills, 1);
  assert.ok(dur({ t: 'timeout', p: 0 }) >= 800);
});

test('破產時最後一筆過路費只算實際付出的', () => {
  const s = two(); give(s, 31, 1, 3); s.players[0].cash = 70; skip(s, { k: 'pay', p: 0, to: 1, amt: 4000, why: 'toll', i: 31 });
  assert.deepEqual(s.win, { p: 1, kind: 'last' }); assert.equal(s.players[0].st.paid, 70); assert.equal(s.players[1].st.got, 70); assert.equal(s.hist.at(-1)[0], 0);
});

test('差一格的警告只在真的拿得到時出現', () => {
  const s = two(); RESORTS.slice(1).forEach(i => give(s, i, 0)); assert.deepEqual(threatsOf(s, 0), [{ kind: 'resort', i: RESORTS[0] }]);
  give(s, RESORTS[0], 1); assert.deepEqual(threatsOf(s, 0), [], '景點不能收購');
  LINES[3].filter(i => i !== 31).forEach(i => give(s, i, 0)); give(s, 31, 1, 3); assert.equal(threatsOf(s, 0)[0].i, 31);
  s.tiles[31].l = 4; assert.deepEqual(threatsOf(s, 0), [], '地標不能收購');
});

test('每個角色的主動技能都能用，也確實扣體力', () => {
  for (const c of CHARS) {
    const s = two(c.id, 'granny'); s.players[0].energy = 8; s.players[1].char = 'granny';
    give(s, 9, 0, 1); give(s, 14, 1, 2); s.n = 5;
    const tg = skillTargets(s, 0); assert.ok(tg.length, c.id);
    apply(s, { type: 'skill', x: tg[0] });
    assert.equal(s.players[0].energy, 8 - c.active.cost); assert.equal(s.pending.type, 'roll');
    assert.throws(() => apply(s, { type: 'skill', x: tg[0] }), '每回合一次');
  }
});

test('角色說明文字和引擎用的數值一致', () => {
  const pc = x => Math.round(x * 100) + '%', has = (id, part, ...w) => w.forEach(x => assert.ok(CHAR[id][part].desc.includes(x), `${id} 的說明沒寫 ${x}`)), { granny, builder, conductor, thief, idol, hacker, banker, taoist } = CHAR;
  has('granny', 'passive', `打 ${Math.round(granny.passive.v * 100)} 折`); assert.equal(granny.active.v, 4); has('granny', 'active', '四分之一');
  has('builder', 'passive', pc(builder.passive.v)); has('conductor', 'passive', pc(conductor.passive.v), '35%'); has('thief', 'passive', pc(thief.passive.v), `${thief.passive.max} 萬`);
  assert.equal(idol.passive.v, 1); has('idol', 'passive', '每次', '雙倍'); has('hacker', 'passive', pc(hacker.passive.v)); has('hacker', 'active', `${hacker.active.v} 回合`);
  has('banker', 'passive', pc(banker.passive.v - 1)); has('banker', 'active', `${banker.active.v} 倍`); has('taoist', 'passive', pc(taoist.passive.v));
});

test('車掌指定點數一定開出該點數', () => {
  for (let x = 2; x <= 12; x++) for (let seed = 0; seed < 20; seed++) {
    const s = two('conductor', 'granny', { seed }); s.players[0].energy = 8;
    apply(s, { type: 'skill', x }); const d = apply(s, { type: 'roll' }).find(e => e.t === 'dice').d;
    assert.equal(d[0] + d[1], x); assert.ok(d.every(v => v >= 1 && v <= 6));
  }
});

test('後手起手帶半價券，起始資金一樣', () => {
  const s = createGame({ seed: 1, players: ['granny', 'banker', 'idol', 'thief'].map(c => ({ name: c, char: c })) });
  assert.deepEqual(s.players.map(p => p.cards.half), [0, 1, 2, 2]); assert.ok(s.players.every(p => p.cash === START_CASH && p.cards.pass === 0));
});

test('開局一億；沒有加成時，過路費是總造價的 40% 到 100%', () => {
  const s = two(); assert.equal(s.players[0].cash, 10000);
  [0.4, 0.55, 0.7, 0.85, 1].forEach((r, l) => { give(s, 31, 1, l); assert.ok(Math.abs(toll(s, 31) - invested(s, 31) * r) <= 10); });
});

test('經過起點領薪水，併購總監多 20%', () => {
  const s = two('banker', 'granny'); s.players[0].pos = 30; s.players[0].total = 4; const c = s.players[0].cash;
  const ev = apply(s, { type: 'roll' }); assert.ok(ev.some(e => e.why === 'salary' && e.d === SALARY * 1.2)); assert.ok(s.players[0].cash >= c);
});

test('強敵明顯勝過輕鬆', () => {
  let w = 0; const G = 200;
  for (let g = 0; g < G; g++) {
    const h = g % 2, s = two('builder', 'builder', { seed: g });
    while (!s.win) apply(s, chooseAction(s, s.pending.p === h ? 'hard' : 'easy'));
    if (s.win.p === h) w++;
  }
  assert.ok(w > G * 0.6, `強敵勝 ${w}/${G}`);
});
test('每張地圖的規則週期和說明文字一致', () => {
  for (const m of Object.values(MAPS)) assert.ok(m.rule.desc.includes(m.rule.every === 1 ? '每回合' : `每 ${m.rule.every} 回合`), m.name);
});
test('每張地圖的文字都放得下，顏色看得清楚，圖釘都在圖上', () => {
  const lum = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const len = x => [...x.replace(/[ -~]+/g, w => '字'.repeat(Math.ceil(w.length / 2)))].length;
  for (const m of Object.values(MAPS)) {
    const say = x => `${m.name} ${x}`, { id, t, v } = m.rule;
    for (const x of [m.name, m.sub, m.jail, m.fest, m.station]) assert.ok(x && len(x) <= 5, say(x));
    if (['market', 'bloom', 'gold', 'storm'].includes(id)) assert.ok(len(t) <= 3, say(t));
    if (['gold', 'oil', 'wave'].includes(id)) assert.ok(v, say('少了動作'));
    assert.ok(!m.rule.desc.includes('undefined'), say('規則文字'));
    assert.ok(1.05 / (lum(m.theme.bg) + 0.05) >= 4.5, say('底色太淺')); assert.ok((lum(m.theme.accent) + 0.05) / (lum(m.theme.bg) + 0.05) >= 3, say('強調色不明顯'));
    for (const k of ['gift', 'fine', 'birthday', 'repair', 'quake', 'energy', 'upgrade']) { const c = m.cards[k]; assert.ok(c?.length === 2 && c.every(x => x && !x.includes('undefined')), say(k)); assert.ok(len(c[0]) <= 10 && len(c[1]) <= 32, say(c.join())); }
    const marks = m.tiles.filter(d => d.kind === 'city').map(d => d.mark); assert.equal(new Set(marks).size, 19, say('地標重複')); for (const x of marks) assert.ok(len(x) <= 9, say(x));
    for (const [x, y] of Object.values(GEO[m.id].pins)) assert.ok(x >= 0 && y >= 0 && x <= 600 && y <= 600, say('圖釘跑出去')); assert.match(GEO[m.id].d, /^M[-\d Mlz]+z$/);
  }
});
