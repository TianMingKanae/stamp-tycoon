// 規則引擎：純資料、無畫面。createGame 開局，apply 執行一個決定並回傳事件清單。
// 整個 state 可以直接 JSON 序列化，連線時由房主執行，其他人只收結果。
import { MAPS, N, CORNER, PROPS, GROUPS, RESORTS, LINES, lineOf } from './maps.js';
import { CHAR } from './characters.js';

export const START_CASH = 10000, SALARY = 2000, BAIL = 400, FARE = 300, MAX_ENERGY = 8, JAIL_TURNS = 3;
export const LEVEL_NAMES = ['空地', '民宿', '旅館', '飯店', '地標'];
const INVEST = [1, 1.6, 2.5, 3.7, 5.2];     // 累計投入 / 地價
export const TOLL_RATE = [0.4, 0.55, 0.7, 0.85, 1]; // 過路費 / 累計投入，順序同 LEVEL_NAMES
const RESORT_TOLL = 0.3;                          // 景點過路費 / 售價，每多一處加倍
export const GOLD = 1500, OIL = 2, STOCKS = [0.5, 1, 1.5, 2, 2.5]; // 金礦獎金、油井噴發是地價的幾倍、華爾街的薪水倍數
const SELL_RATE = 0.6;
const LUCK = 0.35;                                // 骰子控制成功率
const PV = id => CHAR[id].passive.v, AV = id => CHAR[id].active.v; // 角色的數值寫在 characters.js
export const AIMS = { low: [2, 5], mid: [6, 8], high: [9, 12] };
export const CARD_IDS = ['gift', 'fine', 'birthday', 'repair', 'quake', 'energy', 'upgrade', 'pass', 'half', 'start', 'jail', 'fest', 'station', 'fwd', 'back'];
export const COMMON_CARDS = {
  pass: ['免費通行券', '收進口袋，下次過路費可以全免。'], half: ['半價優待券', '收進口袋，下次過路費打對折。'],
  start: ['直達起點', '搭上回頭車，回起點領薪水。'], jail: ['列車停駛', '前往受困格，停留等待。'],
  fest: ['慶典邀請函', '直接前往慶典會場。'], station: ['轉乘通知', '直接前往車站。'],
  fwd: ['順風車', '往前 3 格。'], back: ['忘了帶東西', '後退 2 格。'],
};
export const cardText = (map, id) => MAPS[map].cards[id] || COMMON_CARDS[id];

const r10 = x => Math.max(10, Math.round(x / 10) * 10); // 金額取到十萬
export function rand(s) { // mulberry32
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const die = s => 1 + Math.floor(rand(s) * 6);
const tileOf = (s, i) => MAPS[s.map].tiles[i];
export const alive = s => s.players.flatMap((p, i) => (p.out ? [] : [i]));

// ───────── 查詢 ─────────
export const lastCall = s => s.round > s.rounds - 5; // 末班車：最後 5 回合過路費 ×1.5
export const ruleOf = s => MAPS[s.map].rule.id; // 地圖特殊規則一律看 rule.id，加地圖不用改引擎
export const surge = s => (ruleOf(s) === 'surge' ? 1 + 0.15 * Math.floor((s.round - 1) / 4) : 1);
export const landPrice = (s, i) => r10(tileOf(s, i).price * surge(s));
export const invested = (s, i, l = s.tiles[i].l) => (tileOf(s, i).kind === 'resort' ? landPrice(s, i) : r10(landPrice(s, i) * INVEST[l]));
export const buildCost = (s, p, i, from, to) =>
  r10((invested(s, i, to) - (from < 0 ? 0 : invested(s, i, from))) * (s.players[p].char === 'granny' ? PV('granny') : 1));
export const sellValue = (s, i) => r10(invested(s, i) * SELL_RATE);
export const takeoverCost = (s, i, mul = 2) => r10(invested(s, i) * mul);
export const ownsGroup = (s, p, g) => GROUPS[g].every(i => s.tiles[i]?.o === p);
const SETS = [...LINES, RESORTS, ...GROUPS], SETS_AT = Array.from({ length: N }, (_, i) => SETS.filter(x => x.includes(i)));
export const setsWith = i => SETS_AT[i]; // 這一格屬於哪些整排、景點、色組
export const blockedSet = (s, p, x, but = -1) => x.some(k => k !== but && s.tiles[k] && s.tiles[k].o !== p && (s.tiles[k].l === 4 || tileOf(s, k).kind === 'resort')); // 有別人的地標或景點，湊不齊了
export const bloomGroup = s => (ruleOf(s) === 'bloom' ? (s.round - 1) % 8 : -1);
export function toll(s, i, level) {
  const t = s.tiles[i], def = tileOf(s, i);
  if (!t || t.dark > 0) return 0;
  let v;
  if (def.kind === 'resort') v = landPrice(s, i) * RESORT_TOLL * 2 ** (RESORTS.filter(r => s.tiles[r]?.o === t.o).length - 1);
  else {
    const l = level ?? t.l; v = landPrice(s, i) * INVEST[l] * TOLL_RATE[l];
    if (ownsGroup(s, t.o, def.group)) v *= 2;
    if (bloomGroup(s) === def.group) v *= 1.5;
  }
  if (s.fest.i === i) v *= s.fest.m;
  if (s.market === i) v *= 2;
  if (lastCall(s)) v *= 1.5;
  return r10(v);
}
export const propsOf = (s, p) => PROPS.filter(i => s.tiles[i]?.o === p);
export const worth = (s, p) => s.players[p].cash + propsOf(s, p).reduce((a, i) => a + invested(s, i), 0);
const maxBuild = p => (p.laps >= 1 ? 3 : 1); // 第一圈最多只能蓋到民宿

export function threatsOf(s, p) { // 差一格就獨佔獲勝的地方
  const out = [];
  LINES.forEach((ln, k) => { const m = ln.filter(i => s.tiles[i]?.o !== p); if (m.length === 1) out.push({ kind: 'line', k, i: m[0] }); });
  const m = RESORTS.filter(i => s.tiles[i]?.o !== p); if (m.length === 1) out.push({ kind: 'resort', i: m[0] });
  const full = GROUPS.filter((_, g) => ownsGroup(s, p, g)).length;
  if (full === 2) GROUPS.forEach((g) => { const q = g.filter(i => s.tiles[i]?.o !== p); if (q.length === 1) out.push({ kind: 'color', i: q[0] }); });
  return out.filter(({ i }) => !s.tiles[i] || (s.tiles[i].l < 4 && tileOf(s, i).kind === 'city')); // 別人的地標和景點拿不走，不算威脅
}
export function skillTargets(s, p) {
  const c = CHAR[s.players[p].char].active, opp = i => s.tiles[i] && s.tiles[i].o !== p;
  const city = i => tileOf(s, i).kind === 'city';
  switch (CHAR[s.players[p].char].id) {
    case 'granny': return s.players[p].free ? [] : [null];
    case 'conductor': return s.players[p].jail ? [] : [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    case 'builder': return PROPS.filter(i => city(i) && s.tiles[i]?.o === p && s.tiles[i].l < 4);
    case 'idol': return PROPS.filter(i => city(i) && s.tiles[i]?.o === p && s.fest.i !== i);
    case 'thief': return PROPS.filter(i => city(i) && opp(i) && s.tiles[i].l > 0 && s.tiles[i].l < 4);
    case 'hacker': return PROPS.filter(i => opp(i) && !s.tiles[i].dark);
    case 'banker': return PROPS.filter(i => city(i) && opp(i) && s.tiles[i].l < 4 && takeoverCost(s, i, AV('banker')) <= s.players[p].cash);
    case 'taoist': return alive(s).filter(q => q !== p && !s.players[q].jail);
  }
  return c ? [] : [];
}
export const canSkill = (s, p) => !s.usedSkill && s.players[p].energy >= CHAR[s.players[p].char].active.cost && skillTargets(s, p).length > 0;

// ───────── 開局 ─────────
export function createGame({ map = 'tw', players, seed = (Math.random() * 2 ** 31) | 0, rounds = 25 }) {
  const s = {
    map, rng: seed | 0, round: 1, rounds, turn: 0, n: 0, usedSkill: false,
    players: players.map((p, i) => ({ name: p.name, char: p.char, cash: START_CASH, pos: 0, laps: 0, energy: 2, jail: 0, fly: false,
      cards: { pass: 0, half: Math.min(i, 2) }, // 先走的人先挑地，後手用半價券補回來：第二位 1 張，第三、四位 2 張
      free: false, total: 0, dbl: 0, out: false, threat: '',
      st: { got: 0, paid: 0, top: 0, topI: -1, buys: 0, skills: 0 } })),
    tiles: Array(N).fill(null), fest: { i: -1, m: 1 }, market: -1, gold: -1, stock: 1, storm: -1, pending: null, queue: [], win: null, last: null, hist: [],
  };
  record(s);
  const ev = [];
  startTurn(s, ev); run(s, ev);
  s.boot = ev;
  return s;
}

// ───────── 流程 ─────────
const push = (s, ...steps) => s.queue.push(...steps);
const next = (s, ...steps) => s.queue.unshift(...steps);

function run(s, ev) {
  let guard = 0;
  while (!s.pending && !s.win && s.queue.length) {
    if (++guard > 500) throw new Error('engine loop');
    const q = s.queue.shift();
    STEP[q.k](s, ev, q);
  }
  s.n++;
}
function ask(s, type, p, extra = {}) { s.pending = { type, p, ...extra }; }

function cash(s, ev, p, d, why) {
  if (!d) return;
  s.players[p].cash += d;
  ev.push({ t: 'cash', p, d, why });
}
function setTile(s, ev, i, o, l, why) {
  const old = s.tiles[i];
  s.tiles[i] = o < 0 ? null : { o, l, dark: old && old.o === o ? old.dark : 0 };
  if (o < 0) { if (s.fest.i === i) s.fest = { i: -1, m: 1 }; if (s.market === i) s.market = -1; }
  ev.push({ t: 'tile', i, o, l, why });
  if (o >= 0) checkWin(s, ev, o);
  if (s.win) return;
  for (const p of alive(s)) {
    const th = threatsOf(s, p), key = th.map(x => x.kind + x.i).join();
    if (key !== s.players[p].threat) {
      const seen = s.players[p].threat.split(',');
      th.filter(x => !seen.includes(x.kind + x.i)).forEach(x => ev.push({ t: 'threat', p, kind: x.kind, i: x.i }));
      s.players[p].threat = key;
    }
  }
}
const record = s => s.hist.push(s.players.map((p, i) => (p.out ? 0 : worth(s, i)))); // 每回合一列總資產，結算畫折線用
function finish(s, ev, p, kind) {
  if (s.win) return;
  s.win = { p, kind }; s.pending = null; s.queue = []; record(s);
  ev.push({ t: 'win', p, kind });
}
function monopoly(s, p, plus = -1) { // plus：假設再拿到這一格
  const own = x => x.every(i => i === plus || s.tiles[i]?.o === p);
  return LINES.some(own) ? 'line' : own(RESORTS) ? 'resort' : GROUPS.filter(own).length >= 3 ? 'color' : null;
}
export const winsWith = (s, p, i) => !!monopoly(s, p, i); // 拿到 i 會不會直接獲勝
function checkWin(s, ev, p) { const kind = monopoly(s, p); if (kind) finish(s, ev, p, kind); }
const passive = (ev, p) => ev.push({ t: 'passive', p });
function blocked(s, ev, p) { // 駭客防火牆
  if (s.players[p].char === 'hacker' && rand(s) < PV('hacker')) { passive(ev, p); ev.push({ t: 'blocked', p }); return true; }
  return false;
}

function startTurn(s, ev) {
  const p = s.turn, me = s.players[p];
  s.usedSkill = false; me.dbl = 0;
  me.energy = Math.min(MAX_ENERGY, me.energy + 1);
  ev.push({ t: 'turn', p, round: s.round, energy: me.energy });
  if (me.fly) ask(s, 'fly', p); else ask(s, 'roll', p);
}
function newRound(s, ev) {
  s.round++;
  s.tiles.forEach((t, i) => { if (t && t.dark > 0 && --t.dark === 0) ev.push({ t: 'dark', i, on: 0 }); });
  if (s.round > s.rounds) {
    const best = alive(s).sort((a, b) => worth(s, b) - worth(s, a))[0];
    return finish(s, ev, best, 'worth');
  }
  if (s.round === s.rounds - 4) ev.push({ t: 'lastcall' });
  RULE[ruleOf(s)]?.(s, ev);
  record(s);
}
const any = (s, list) => list[Math.floor(rand(s) * list.length)];
const every = (s, k) => (s.round - 1) % k === 0;
const RULE = { // 每個新回合開始時執行
  market(s, ev) {
    if (!every(s, 3)) return;
    const c = PROPS.filter(i => s.tiles[i] && tileOf(s, i).kind === 'city' && i !== s.market);
    if (c.length) { s.market = any(s, c); ev.push({ t: 'rule', k: 'market', i: s.market }); }
  },
  bloom(s, ev) { ev.push({ t: 'rule', k: 'bloom', g: bloomGroup(s) }); },
  surge(s, ev) { if (every(s, 4)) ev.push({ t: 'rule', k: 'surge', x: surge(s) }); },
  gold(s, ev) { if (every(s, 3)) { s.gold = any(s, PROPS.filter(i => i !== s.gold)); ev.push({ t: 'rule', k: 'gold', i: s.gold }); } },
  oil(s, ev) {
    const c = every(s, 3) ? PROPS.filter(i => s.tiles[i] && tileOf(s, i).kind === 'city') : []; if (!c.length) return;
    const i = any(s, c), p = s.tiles[i].o; ev.push({ t: 'rule', k: 'oil', i, p }); cash(s, ev, p, landPrice(s, i) * OIL, 'oil');
  },
  stock(s, ev) { if (every(s, 4)) { s.stock = any(s, STOCKS.filter(x => x !== s.stock)); ev.push({ t: 'rule', k: 'stock', x: s.stock }); } },
  storm(s, ev) { // 先讓上一回合預告的登陸，再看要不要預告下一個
    if (s.storm >= 0) {
      const line = s.storm; s.storm = -1; ev.push({ t: 'rule', k: 'storm', line, on: 1 });
      for (const i of LINES[line]) { const x = s.tiles[i]; if (x && x.l > 0 && x.l < 4) setTile(s, ev, i, x.o, x.l - 1, 'storm'); }
    }
    if (every(s, 4) && s.round < s.rounds) { s.storm = Math.floor(rand(s) * LINES.length); ev.push({ t: 'rule', k: 'storm', line: s.storm, on: 0 }); }
  },
  wave(s, ev) { // 只換位置：不算停留，小飛也摸不到錢
    if (!every(s, 3)) return;
    const n = 1 + Math.floor(rand(s) * 3); ev.push({ t: 'rule', k: 'wave', n });
    for (const p of alive(s)) if (!s.players[p].jail) walk(s, ev, p, n, true);
  },
};
function enterJail(s, ev, p, turns = JAIL_TURNS) {
  s.players[p].pos = CORNER.JAIL; s.players[p].jail = turns;
  ev.push({ t: 'move', p, path: [CORNER.JAIL], jump: 1 }, { t: 'jail', p, turns });
}
function walk(s, ev, p, steps, pushed = false) {
  const me = s.players[p], path = [], dir = Math.sign(steps), bumps = [];
  for (let k = 0; k < Math.abs(steps); k++) {
    me.pos = (me.pos + dir + N) % N; path.push(me.pos);
    for (const q of alive(s)) if (q !== p && s.players[q].pos === me.pos && !bumps.includes(q)) bumps.push(q);
  }
  ev.push({ t: 'move', p, path });
  if (dir > 0 && path.includes(0)) salary(s, ev, p);
  if (!pushed) for (const q of bumps) pickpocket(s, ev, p, q);
}
function pickpocket(s, ev, p, q) { // 小飛：往前、後退、搭車過去都算
  const x = s.players[p].char === 'thief' ? Math.min(CHAR.thief.passive.max, Math.floor(s.players[q].cash * PV('thief'))) : 0;
  if (x > 0) { passive(ev, p); cash(s, ev, q, -x, 'steal'); cash(s, ev, p, x, 'steal'); }
}
function salary(s, ev, p) {
  const me = s.players[p]; me.laps++;
  const b = me.char === 'banker'; if (b) passive(ev, p);
  cash(s, ev, p, Math.round(SALARY * s.stock * (b ? PV('banker') : 1)), 'salary');
}
function jumpTo(s, ev, p, i, pay = true) {
  const me = s.players[p], lap = i <= me.pos;
  me.pos = i; ev.push({ t: 'move', p, path: [i], jump: 1 });
  if (lap && pay) salary(s, ev, p);
  for (const q of alive(s)) if (q !== p && s.players[q].pos === i) pickpocket(s, ev, p, q);
}
function built(s, ev, p, i, l) { // 工頭被動
  if (s.players[p].char === 'builder' && l < 3 && tileOf(s, i).kind === 'city' && rand(s) < PV('builder')) {
    passive(ev, p); setTile(s, ev, i, p, l + 1, 'bonus');
  }
}
function festAt(s, ev, i) {
  s.festN = (s.festN || 0) + 1;
  s.fest = { i, m: Math.min(4, 1 + s.festN) }; ev.push({ t: 'fest', i, m: s.fest.m });
}

const STEP = {
  land(s, ev, { p }) {
    const me = s.players[p], i = me.pos, def = tileOf(s, i), t = s.tiles[i];
    if (s.gold === i) { s.gold = -1; cash(s, ev, p, GOLD, 'gold'); }
    if (def.kind === 'city' || def.kind === 'resort') {
      if (!t) {
        const max = def.kind === 'resort' ? 0 : maxBuild(me);
        const costs = Array.from({ length: max + 1 }, (_, l) => buildCost(s, p, i, -1, l));
        if (me.cash >= costs[0]) ask(s, 'buy', p, { i, from: -1, opts: costs.map((c, l) => ({ l, c })) });
        else ev.push({ t: 'poor', p, i });
      } else if (t.o === p) {
        if (def.kind === 'resort' || t.l === 4) return;
        const ls = t.l === 3 ? [4] : [1, 2, 3].filter(l => l > t.l && l <= maxBuild(me));
        const opts = ls.map(l => ({ l, c: buildCost(s, p, i, t.l, l) }));
        if (opts.length && me.cash >= opts[0].c) ask(s, 'buy', p, { i, from: t.l, opts });
      } else {
        next(s, { k: 'toll', p, i }, { k: 'offer', p, i });
      }
    } else if (def.kind === 'jail') { me.jail = JAIL_TURNS; ev.push({ t: 'jail', p, turns: JAIL_TURNS }); }
    else if (def.kind === 'station') { me.fly = true; ev.push({ t: 'station', p }); }
    else if (def.kind === 'fest') { const o = propsOf(s, p); if (o.length) ask(s, 'pick', p, { why: 'fest', list: o }); }
    else if (def.kind === 'tax') {
      if (me.char === 'hacker') { passive(ev, p); return; }
      cash(s, ev, p, -Math.floor(me.cash * 0.1), 'tax');
    } else if (def.kind === 'chance') drawCard(s, ev, p);
  },
  toll(s, ev, { p, i }) {
    const t = s.tiles[i], me = s.players[p]; if (!t || t.o === p) return;
    let amt = toll(s, i);
    if (!amt) return void ev.push({ t: 'free', p, why: 'dark' });
    if (me.free) { me.free = false; ev.push({ t: 'free', p, why: 'skill' }); amt = Math.ceil(amt / AV('granny')); }
    if (me.char === 'taoist' && rand(s) < PV('taoist')) { passive(ev, p); return void ev.push({ t: 'free', p, why: 'escape' }); }
    if (me.cards.pass || me.cards.half) return ask(s, 'toll', p, { i, amt });
    payToll(s, p, i, amt);
  },
  pay(s, ev, q) {
    const { p, to, amt, why, i } = q;
    const me = s.players[p]; if (me.out || amt <= 0) return;
    if (me.cash >= amt) {
      cash(s, ev, p, -amt, why);
      if (to >= 0 && !s.players[to].out) {
        cash(s, ev, to, amt, why);
        if (why === 'toll') {
          me.energy = Math.min(MAX_ENERGY, me.energy + 1);
          let got = amt;
          if (s.players[to].char === 'idol' && rand(s) < PV('idol')) { passive(ev, to); cash(s, ev, to, amt, 'fans'); got *= 2; }
          tally(s, p, to, i, amt, got);
        }
      }
      return;
    }
    const list = propsOf(s, p), total = me.cash + list.reduce((a, i) => a + sellValue(s, i), 0);
    if (total < amt) { if (why === 'toll') tally(s, p, to, i, total, total); return bankrupt(s, ev, p, to, total); }
    next(s, { k: 'pay', ...q });
    ask(s, 'sell', p, { amt, list });
  },
  offer(s, ev, { p, i }) { // 付完過路費後可以收購
    const t = s.tiles[i]; if (!t || t.o === p || t.l === 4 || tileOf(s, i).kind !== 'city' || s.players[p].out) return;
    const c = takeoverCost(s, i); if (s.players[p].cash >= c) ask(s, 'takeover', p, { i, c });
  },
  end(s, ev, { p }) {
    const me = s.players[p];
    if (me.again && !me.out && !me.jail && !me.fly) { me.again = false; return ask(s, 'roll', p, { again: 1 }); }
    me.again = false;
    do { s.turn++; if (s.turn >= s.players.length) { s.turn = 0; newRound(s, ev); if (s.win) return; } } while (s.players[s.turn].out);
    startTurn(s, ev);
  },
};
const payToll = (s, p, i, amt) => next(s, { k: 'pay', p, to: s.tiles[i].o, amt, why: 'toll', i });
function tally(s, p, to, i, paid, got) { // 過路費統計。粉絲應援算在收到的人身上，破產時只算實際付出的
  const a = s.players[p].st, b = s.players[to].st;
  a.paid += paid; b.got += got; if (got > b.top) { b.top = got; b.topI = i; }
}

function bankrupt(s, ev, p, to, total) {
  const me = s.players[p];
  cash(s, ev, p, -me.cash, 'liquid'); ev.push({ t: 'bankrupt', p, to });
  if (to >= 0) cash(s, ev, to, total, 'liquid');
  me.out = true; me.jail = 0; me.fly = false; me.again = false; me.threat = '';
  propsOf(s, p).forEach(i => setTile(s, ev, i, -1, 0, 'liquid'));
  s.queue = s.queue.filter(q => q.p !== p || q.k === 'end');
  const left = alive(s); if (left.length === 1) finish(s, ev, left[0], 'last');
}

function drawCard(s, ev, p) {
  const me = s.players[p], id = CARD_IDS[Math.floor(rand(s) * CARD_IDS.length)];
  ev.push({ t: 'card', p, id });
  switch (id) {
    case 'gift': return cash(s, ev, p, 1000, 'card');
    case 'fine': return push1(s, { k: 'pay', p, to: -1, amt: 400, why: 'card' });
    case 'birthday': return next(s, ...alive(s).filter(q => q !== p).map(q => ({ k: 'pay', p: q, to: p, amt: 300, why: 'card' })));
    case 'repair': { const lv = propsOf(s, p).reduce((a, i) => a + s.tiles[i].l, 0); if (lv) push1(s, { k: 'pay', p, to: -1, amt: lv * 80, why: 'card' }); return; }
    case 'quake': {
      const list = PROPS.filter(i => s.tiles[i] && s.tiles[i].o !== p && tileOf(s, i).kind === 'city' && s.tiles[i].l > 0 && s.tiles[i].l < 4);
      if (list.length) ask(s, 'pick', p, { why: 'quake', list }); return;
    }
    case 'upgrade': {
      const list = propsOf(s, p).filter(i => tileOf(s, i).kind === 'city' && s.tiles[i].l < 3);
      if (list.length) ask(s, 'pick', p, { why: 'upgrade', list }); return;
    }
    case 'energy': me.energy = Math.min(MAX_ENERGY, me.energy + 3); return void ev.push({ t: 'energy', p, energy: me.energy });
    case 'pass': case 'half': me.cards[id]++; return;
    case 'start': jumpTo(s, ev, p, 0); return;
    case 'jail': return enterJail(s, ev, p);
    case 'fest': jumpTo(s, ev, p, CORNER.FEST); return push1(s, { k: 'land', p });
    case 'station': jumpTo(s, ev, p, CORNER.STATION); return push1(s, { k: 'land', p });
    case 'fwd': walk(s, ev, p, 3); return push1(s, { k: 'land', p });
    case 'back': walk(s, ev, p, -2); return push1(s, { k: 'land', p });
  }
}
const push1 = (s, q) => next(s, q);

function useSkill(s, ev, p, x) {
  const me = s.players[p], c = CHAR[me.char];
  me.energy -= c.active.cost; s.usedSkill = true; me.st.skills++;
  ev.push({ t: 'skill', p, x: x ?? null, energy: me.energy });
  switch (c.id) {
    case 'granny': me.free = true; break;
    case 'conductor': me.total = x; break;
    case 'builder': setTile(s, ev, x, p, s.tiles[x].l + 1, 'skill'); break;
    case 'idol': festAt(s, ev, x); break;
    case 'thief': if (!blocked(s, ev, s.tiles[x].o)) setTile(s, ev, x, s.tiles[x].o, s.tiles[x].l - 1, 'skill'); break;
    case 'hacker': if (!blocked(s, ev, s.tiles[x].o)) { s.tiles[x].dark = AV('hacker'); ev.push({ t: 'dark', i: x, on: 1 }); } break;
    case 'banker': {
      const o = s.tiles[x].o; if (blocked(s, ev, o)) break;
      const cost = takeoverCost(s, x, AV('banker'));
      cash(s, ev, p, -cost, 'takeover'); cash(s, ev, o, cost, 'takeover'); me.st.buys++; setTile(s, ev, x, p, s.tiles[x].l, 'takeover'); break;
    }
    case 'taoist': if (!blocked(s, ev, x)) { s.players[x].fly = false; enterJail(s, ev, x, AV('taoist')); } break;
  }
}

function roll(s, ev, p, aim) {
  const me = s.players[p]; let a = die(s), b = die(s), hit = 0;
  if (me.total) {
    const lo = Math.max(1, me.total - 6), hi = Math.min(6, me.total - 1);
    a = lo + Math.floor(rand(s) * (hi - lo + 1)); b = me.total - a; me.total = 0; hit = 1;
  } else if (!me.jail && Object.hasOwn(AIMS, aim) && rand(s) < (me.char === 'conductor' ? PV('conductor') : LUCK)) {
    const [lo, hi] = AIMS[aim]; hit = 1;
    while (a + b < lo || a + b > hi) { a = die(s); b = die(s); }
  }
  s.last = [a, b];
  ev.push({ t: 'dice', p, d: [a, b], hit, aim: aim || null });
  if (me.jail > 0) {
    if (a === b) { me.jail = 0; ev.push({ t: 'freed', p }); } // 擲出雙數脫困，不再加擲
    else { me.jail--; ev.push({ t: 'stuck', p, left: me.jail }); push(s, { k: 'end', p }); return; }
  } else if (a === b) {
    if (++me.dbl >= 3) { ev.push({ t: 'triple', p }); enterJail(s, ev, p); push(s, { k: 'end', p }); return; }
    me.again = true;
  }
  walk(s, ev, p, a + b);
  push(s, { k: 'land', p }, { k: 'end', p });
}

// ───────── 執行決定 ─────────
// 不合法的動作丟出 Error，state 不變。
export function apply(s, act) {
  const q = s.pending, ev = [];
  if (!q || s.win) throw new Error('no decision');
  if (!act || typeof act.type !== 'string') throw new Error('bad action');
  const p = q.p, me = s.players[p], bad = () => { throw new Error('illegal ' + act.type); };
  const done = () => { s.pending = null; };
  switch (q.type) {
    case 'roll':
      if (act.type === 'roll') { done(); roll(s, ev, p, act.aim); }
      else if (act.type === 'skill') {
        if (!canSkill(s, p) || !skillTargets(s, p).includes(act.x ?? null)) bad();
        useSkill(s, ev, p, act.x);
      } else if (act.type === 'bail') {
        if (!me.jail || me.cash < BAIL) bad();
        me.jail = 0; cash(s, ev, p, -BAIL, 'bail'); ev.push({ t: 'freed', p });
      } else bad();
      break;
    case 'fly':
      if (act.type === 'pass') { me.fly = false; done(); ask(s, 'roll', p); }
      else if (act.type === 'fly') {
        if (!Number.isInteger(act.i) || act.i < 0 || act.i >= N || act.i === me.pos || me.cash < FARE) bad();
        me.fly = false; done(); cash(s, ev, p, -FARE, 'fare');
        jumpTo(s, ev, p, act.i); push(s, { k: 'land', p }, { k: 'end', p });
      } else bad();
      break;
    case 'buy':
      if (act.type === 'pass') done();
      else if (act.type === 'buy') {
        const o = q.opts.find(x => x.l === act.l); if (!o || o.c > me.cash) bad();
        done(); cash(s, ev, p, -o.c, 'buy'); if (q.from < 0) me.st.buys++; setTile(s, ev, q.i, p, o.l, 'buy'); if (!s.win) built(s, ev, p, q.i, o.l);
      } else bad();
      break;
    case 'toll':
      if (act.type === 'pay') { done(); payToll(s, p, q.i, q.amt); }
      else if (act.type === 'card') {
        if (!['pass', 'half'].includes(act.id) || !me.cards[act.id]) bad();
        me.cards[act.id]--; done(); ev.push({ t: 'use', p, id: act.id });
        if (act.id === 'half') payToll(s, p, q.i, Math.ceil(q.amt / 2));
      } else bad();
      break;
    case 'takeover':
      if (act.type === 'pass') done();
      else if (act.type === 'takeover') {
        const o = s.tiles[q.i].o; done();
        cash(s, ev, p, -q.c, 'takeover'); cash(s, ev, o, q.c, 'takeover'); me.st.buys++; setTile(s, ev, q.i, p, s.tiles[q.i].l, 'takeover');
      } else bad();
      break;
    case 'pick':
      if (act.type !== 'pick' || !q.list.includes(act.i)) bad();
      done();
      if (q.why === 'fest') festAt(s, ev, act.i);
      else if (q.why === 'upgrade') setTile(s, ev, act.i, p, s.tiles[act.i].l + 1, 'card');
      else if (!blocked(s, ev, s.tiles[act.i].o)) setTile(s, ev, act.i, s.tiles[act.i].o, s.tiles[act.i].l - 1, 'card');
      break;
    case 'sell': {
      const list = act.type === 'auto' ? autoSell(s, p, q.amt) : act.type === 'sell' && q.list.includes(act.i) ? [act.i] : bad();
      done();
      for (const i of list) { const v = sellValue(s, i); setTile(s, ev, i, -1, 0, 'sell'); cash(s, ev, p, v, 'sell'); }
      break;
    }
    default: bad();
  }
  run(s, ev);
  return ev;
}
export function autoSell(s, p, amt) { // 賠最少的賣法：盡量留住快湊齊的組，也不放出會讓對手直接獲勝的地
  const need = amt - s.players[p].cash, foes = alive(s).filter(q => q !== p);
  const best = [{ c: 0, l: [] }], K = Math.ceil(need / 10); // best[k]：至少換到 k 個十萬時，損失最少的組合
  for (const i of propsOf(s, p)) {
    let c = invested(s, i) - sellValue(s, i) + toll(s, i) * 0.03 * foes.length * (s.rounds - s.round + 1) + (foes.some(q => winsWith(s, q, i)) ? 9000 : 0);
    for (const x of setsWith(i)) if (!blockedSet(s, p, x)) c += 600 * ((x.filter(k => s.tiles[k]?.o === p).length - 1) / (x.length - 1)) ** 2;
    for (let k = K; k > 0; k--) { const o = best[Math.max(0, k - sellValue(s, i) / 10)]; if (o && !(best[k]?.c <= o.c + c)) best[k] = { c: o.c + c, l: [...o.l, i] }; }
  }
  return best[K].l;
}
export { lineOf };
