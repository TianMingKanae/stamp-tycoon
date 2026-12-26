// 電腦玩家。替每一格估分，再依分數決定瞄準、買地、收購、用技能。
import { MAPS, N, CORNER, PROPS, GROUPS, RESORTS, LINES } from './maps.js';
import { CHAR } from './characters.js';
import { toll, buildCost, takeoverCost, canSkill, skillTargets, propsOf, alive, worth, invested, AIMS, BAIL, FARE, SALARY, GOLD } from './engine.js';

export const AI_LEVELS = { easy: '輕鬆', normal: '普通', hard: '強敵' };
const def = (s, i) => MAPS[s.map].tiles[i];
const U = 5; // 評分用的金額單位（萬），跟著地價的級距走
const WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];
const setsWith = i => [...LINES, RESORTS, ...GROUPS].filter(x => x.includes(i));

function wins(s, p, i) { // 拿到 i 之後會不會直接獲勝
  const t = s.tiles[i]; s.tiles[i] = { o: p, l: 0, dark: 0 };
  const own = x => x.every(k => s.tiles[k]?.o === p);
  const w = LINES.some(own) || own(RESORTS) || GROUPS.filter(own).length >= 3;
  s.tiles[i] = t; return w;
}
function setValue(s, p, i) { // 湊組、擋對手的加分
  if (wins(s, p, i)) return 9000 * U;
  if (alive(s).some(q => q !== p && wins(s, q, i))) return 1500 * U;
  let v = 0;
  for (const x of setsWith(i)) {
    const rest = x.filter(k => k !== i), mine = rest.filter(k => s.tiles[k]?.o === p).length;
    v += 60 * U * (mine / Math.max(1, rest.length)) ** 2;
    if (GROUPS.includes(x) && mine === rest.length) v += def(s, i).price;
  }
  return v;
}
function reserve(s, p) { // 下一趟可能要付的錢
  let avg = 0, worst = 0;
  for (let k = 2; k <= 12; k++) {
    const i = (s.players[p].pos + k) % N, t = s.tiles[i];
    if (t && t.o !== p) { const v = toll(s, i); avg += v * WAYS[k] / 36; worst = Math.max(worst, v); }
  }
  return Math.min(avg * 1.2 + worst * 0.15, s.players[p].cash * 0.7);
}
export function tileScore(s, p, i) { return landScore(s, p, i) + (s.gold === i ? GOLD : 0); }
const inStorm = (s, i) => s.storm >= 0 && LINES[s.storm].includes(i); // 下一回合颶風要經過
function landScore(s, p, i) {
  const me = s.players[p], d = def(s, i), t = s.tiles[i];
  if (d.kind === 'city' || d.kind === 'resort') {
    if (!t) return me.cash >= buildCost(s, p, i, -1, 0) ? 60 * U + d.price * 0.5 + setValue(s, p, i) : 0;
    if (t.o === p) return d.kind === 'city' && t.l < 4 && me.cash > buildCost(s, p, i, t.l, t.l + 1) ? 40 * U + d.price * (t.l === 3 ? 1.2 : 0.6) : 10 * U;
    const c = toll(s, i); let v = -c;
    if (d.kind === 'city' && t.l < 4 && me.cash >= c + takeoverCost(s, i)) v += Math.max(0, setValue(s, p, i) - 100 * U);
    return c > me.cash ? v * 2 : v;
  }
  if (i === CORNER.JAIL) { const danger = PROPS.filter(k => s.tiles[k] && s.tiles[k].o !== p).length; return danger > 13 ? 60 * U : -110 * U; }
  if (i === CORNER.FEST) return propsOf(s, p).length ? 30 * U + Math.max(...propsOf(s, p).map(k => toll(s, k))) * 0.4 : 0;
  if (i === CORNER.STATION) return 110 * U;
  if (i === 0) return SALARY * s.stock * 0.3;
  return d.kind === 'tax' ? -me.cash * 0.1 : 25 * U;
}
const best = (arr, f) => arr.reduce((b, x) => { const v = f(x); return v > b.v ? { x, v } : b; }, { x: undefined, v: -Infinity });
const at = (s, p, k) => tileScore(s, p, (s.players[p].pos + k) % N);

function skill(s, p, lv, rnd) {
  if (!canSkill(s, p)) return null;
  const me = s.players[p], tg = skillTargets(s, p), full = me.energy >= 7, go = x => ({ type: 'skill', x });
  if (lv === 'easy') return rnd() < 0.35 ? go(tg[Math.floor(rnd() * tg.length)]) : null;
  const leader = best(alive(s).filter(q => q !== p), q => worth(s, q)).x;
  switch (CHAR[me.char].id) {
    case 'granny': return reserve(s, p) > 60 * U || full ? go(null) : null;
    case 'conductor': { const b = best(tg, k => at(s, p, k)); return b.v > 180 * U || full ? go(b.x) : null; }
    case 'builder': { const b = best(tg, i => def(s, i).price * (s.tiles[i].l === 3 ? 2 : 1 + s.tiles[i].l * 0.3)); return go(b.x); }
    case 'idol': { const b = best(tg, i => toll(s, i)); return b.v > 90 * U || full ? go(b.x) : null; }
    case 'thief': case 'hacker': { const b = best(tg, i => toll(s, i) * (s.tiles[i].o === leader ? 1.2 : 1)); return b.v > 100 * U || full ? go(b.x) : null; }
    case 'banker': { const b = best(tg, i => setValue(s, p, i) + toll(s, i) * 0.3 - (takeoverCost(s, i, 1.3) > me.cash - reserve(s, p) && !wins(s, p, i) ? 1e6 : 0)); return b.v > 170 * U ? go(b.x) : null; }
    case 'taoist': { const b = best(tg, q => worth(s, q) + s.players[q].threat.length * 80 * U); return go(b.x); }
  }
  return null;
}

export function chooseAction(s, lv = 'normal', rnd = Math.random) {
  const q = s.pending, p = q.p, me = s.players[p], easy = lv === 'easy', hard = lv === 'hard';
  switch (q.type) {
    case 'roll': {
      const k = skill(s, p, lv, rnd); if (k) return k;
      if (me.jail && me.cash >= BAIL + 100 * U) { const late = PROPS.filter(i => s.tiles[i] && s.tiles[i].o !== p).length > 13; if (!late || easy) return { type: 'bail' }; }
      if (easy || (!hard && rnd() < 0.4)) return { type: 'roll', aim: ['low', 'mid', 'high'][Math.floor(rnd() * 3)] };
      const b = best(Object.keys(AIMS), a => { let v = 0, w = 0; for (let t = AIMS[a][0]; t <= AIMS[a][1]; t++) { v += at(s, p, t) * WAYS[t]; w += WAYS[t]; } return v / w; });
      return { type: 'roll', aim: b.x };
    }
    case 'fly': {
      if (me.cash < FARE) return { type: 'pass' };
      const c = [...Array(N).keys()].filter(i => i !== me.pos);
      if (easy) { const f = c.filter(i => tileScore(s, p, i) > 0); if (f.length) return { type: 'fly', i: f[Math.floor(rnd() * f.length)] }; }
      const b = best(c, i => tileScore(s, p, i) + (i <= me.pos ? SALARY * s.stock * 0.6 : 0));
      return b.v > 0 ? { type: 'fly', i: b.x } : { type: 'pass' };
    }
    case 'buy': {
      const keep = easy ? me.cash * 0.45 : hard ? reserve(s, p) : Math.max(120 * U, me.cash * 0.2);
      const can = q.opts.filter(o => o.c <= me.cash && (easy || !inStorm(s, q.i) || o.l === 0 || o.l === 4)), ok = can.filter(o => me.cash - o.c >= keep);
      if (easy && rnd() < 0.2) return { type: 'pass' };
      if (ok.length) return { type: 'buy', l: ok.at(-1).l };
      return q.from < 0 && setValue(s, p, q.i) > (hard ? 60 : 1000) * U && can.length ? { type: 'buy', l: can[0].l } : { type: 'pass' };
    }
    case 'toll': {
      if (me.cards.pass && (q.amt >= (hard ? 160 : 90) * U || q.amt > me.cash)) return { type: 'card', id: 'pass' };
      if (me.cards.half && (q.amt >= 80 * U || q.amt > me.cash)) return { type: 'card', id: 'half' };
      return { type: 'pay' };
    }
    case 'takeover': {
      if (easy) return { type: rnd() < 0.15 && me.cash > q.c * 2 ? 'takeover' : 'pass' };
      const v = setValue(s, p, q.i);
      if (v >= 1500 * U) return { type: 'takeover' };
      return { type: me.cash - q.c > (hard ? reserve(s, p) : me.cash * 0.4) && v > (hard ? 70 : 110) * U ? 'takeover' : 'pass' };
    }
    case 'pick': {
      if (easy) return { type: 'pick', i: q.list[Math.floor(rnd() * q.list.length)] };
      return { type: 'pick', i: best(q.list, i => (q.why === 'upgrade' ? def(s, i).price * (1 + s.tiles[i].l) : toll(s, i))).x };
    }
    case 'sell': return { type: 'auto' };
  }
}
export { invested };
