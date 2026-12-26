// 電腦玩家。替每一格估分（單位是萬），再依分數決定瞄準、買地、收購、用技能。
import { MAPS, N, CORNER, PROPS, GROUPS, RESORTS, LINES } from './maps.js';
import { CHAR } from './characters.js';
import { toll, buildCost, takeoverCost, canSkill, skillTargets, propsOf, alive, worth, invested, landPrice, setsWith, blockedSet, winsWith, AIMS, BAIL, FARE, SALARY, GOLD } from './engine.js';

export const AI_LEVELS = { easy: '輕鬆', normal: '普通', hard: '強敵' };
// 估分的權重，用大量對打調出來的。技能名稱那幾項是「值多少才出手」，體力快滿時不管這個門檻
export const W = {
  land: 400, landP: 0.8, up: 200, upP: 0.6, mark: 1.5, // 買空地、替自己的城市加蓋
  set: 450, group: 1.5, full: 1, deny: 0.35, over: 500, // 湊組、湊滿時、已有整組時、擋對手、收購太貴要扣的
  fear: 1.2, broke: 2, jail: 550, fest: 0.18, station: 550, start: 0.2, luck: 125, lap: 0.6, // 過路費與特殊格
  keep: 0.6, blind: 100, take: 350, bail: 0, stay: 3, // 保留多少現金、硬買的門檻、收購門檻、出來走值不值得、慶典能留幾回合
  granny: 400, conductor: 900, builder: 500, idol: 500, thief: 300, hacker: 600, banker: 500, taoist: 450,
};
const def = (s, i) => MAPS[s.map].tiles[i];
const WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];
const best = (arr, f) => arr.reduce((b, x) => { const v = f(x); return v > b.v ? { x, v } : b; }, { x: undefined, v: -Infinity });
const left = s => s.rounds - s.round + 1;
const hits = (s, q, i, rounds) => { // q 在接下來幾回合踩到 i 的期望次數：下一次擲骰看距離，之後當作平均
  const n = Math.min(rounds, left(s)), w = WAYS[(i - s.players[q].pos + N) % N] || 0;
  return (s.players[q].jail ? 0.4 : 1) * w / 36 + Math.max(0, n - 1) * 0.033;
};

function progress(s, p, i) { // 離湊齊還差多少
  let v = 0; const full = GROUPS.filter(g => g.every(k => s.tiles[k]?.o === p)).length;
  for (const x of setsWith(i)) {
    if (blockedSet(s, p, x, i)) continue;
    const rest = x.length - 1, mine = x.filter(k => k !== i && s.tiles[k]?.o === p).length, g = x !== RESORTS && x.length < 4;
    v += W.set * (mine / rest) ** 2 * (g ? 1 + W.full * full : 1);
    if (g && mine === rest) v += W.group * landPrice(s, i);
  }
  return v;
}
function setValue(s, p, i) { // 湊組、擋對手的加分
  if (winsWith(s, p, i)) return 45000;
  const foes = alive(s).filter(q => q !== p);
  if (foes.some(q => winsWith(s, q, i))) return 7500;
  return progress(s, p, i) + W.deny * Math.max(...foes.map(q => progress(s, q, i)));
}
function reserve(s, p) { // 下一趟可能要付的錢
  let avg = 0, worst = 0;
  for (let k = 2; k <= 12; k++) {
    const i = (s.players[p].pos + k) % N, t = s.tiles[i];
    if (t && t.o !== p) { const v = toll(s, i); avg += v * WAYS[k] / 36; worst = Math.max(worst, v); }
  }
  return Math.min(avg * 1.2 + worst * 0.15, s.players[p].cash * 0.7);
}
const plain = (s, i) => toll(s, i) / (s.fest.i === i ? s.fest.m : 1); // 不算慶典的過路費
export function tileScore(s, p, i) { return landScore(s, p, i) + (s.gold === i ? GOLD : 0); }
const inStorm = (s, i) => s.storm >= 0 && LINES[s.storm].includes(i); // 下一回合颶風要經過
function landScore(s, p, i) {
  const me = s.players[p], d = def(s, i), t = s.tiles[i];
  if (d.kind === 'city' || d.kind === 'resort') {
    if (!t) return me.cash >= buildCost(s, p, i, -1, 0) ? W.land + d.price * W.landP + setValue(s, p, i) : 0;
    if (t.o === p) return d.kind === 'city' && t.l < 4 && me.cash > buildCost(s, p, i, t.l, t.l + 1) ? W.up + d.price * W.upP * (t.l === 3 ? W.mark : 1) : 50;
    const c = toll(s, i); let v = -c * W.fear;
    if (d.kind === 'city' && t.l < 4 && me.cash >= c + takeoverCost(s, i)) v += Math.max(0, setValue(s, p, i) - W.over);
    return c > me.cash ? v * W.broke : v;
  }
  if (i === CORNER.JAIL) { const danger = PROPS.filter(k => s.tiles[k] && s.tiles[k].o !== p).length; return danger > 13 ? 300 : -W.jail; }
  if (i === CORNER.FEST) return propsOf(s, p).length ? 150 + Math.max(...propsOf(s, p).map(k => toll(s, k))) * W.fest : 0;
  if (i === CORNER.STATION) return W.station;
  if (i === 0) return SALARY * s.stock * W.start;
  return d.kind === 'tax' ? -me.cash * 0.1 : W.luck;
}
const at = (s, p, k) => tileScore(s, p, (s.players[p].pos + k) % N);
const income = (s, p, i, rounds, v) => v * alive(s).reduce((a, q) => a + (q === p ? 0 : hits(s, q, i, rounds)), 0); // 每次收 v，這段時間預計多收多少
const festGain = (s, p, i) => income(s, p, i, W.stay, plain(s, i) * Math.min(3, 1 + (s.festN || 0))); // 慶典搬到 i 多收的錢，很快會被別人搬走所以只看幾回合
const due = (s, p, pos) => WAYS.reduce((a, w, k) => { const i = (pos + k) % N; return a + (w && s.tiles[i]?.o === p ? toll(s, i) * w / 36 : 0); }, 0); // 從 pos 擲骰，平均要付我多少

function relief(s, p, i, rounds, cut) { // 對手的 i 每次少收 cut：自己快踩到的最優先，別人踩到時少收的也算拉近差距
  const o = s.tiles[i].o, foes = alive(s).filter(q => q !== p);
  return cut * (hits(s, p, i, rounds) + foes.reduce((a, q) => a + (q === o ? 0 : hits(s, q, i, rounds)), 0) / foes.length * (worth(s, o) > worth(s, p) ? 1.2 : 1));
}
const wreck = (s, p, i) => { const l = s.tiles[i].l - 1; return relief(s, p, i, 99, toll(s, i) - toll(s, i, l)) + (invested(s, i) - invested(s, i, l)) / (alive(s).length - 1); }; // 拆掉一層
const grow = (s, p, i) => { const l = s.tiles[i].l + 1; return invested(s, i, l) - invested(s, i) + income(s, p, i, 99, toll(s, i, l) - toll(s, i)); }; // 免費加一層
function skill(s, p, lv, rnd) {
  if (!canSkill(s, p)) return null;
  const me = s.players[p], tg = skillTargets(s, p), full = me.energy >= 7, go = x => ({ type: 'skill', x }), foes = alive(s).filter(q => q !== p);
  if (lv === 'easy') return rnd() < 0.35 ? go(tg[Math.floor(rnd() * tg.length)]) : null;
  const leader = best(foes, q => worth(s, q)).x;
  const use = (min, f) => { const b = best(tg, f); return b.v > min || (full && b.v > 0) ? go(b.x) : null; };
  switch (CHAR[me.char].id) {
    case 'granny': return use(W.granny, () => reserve(s, p));
    case 'conductor': return use(W.conductor, k => at(s, p, k));
    case 'builder': return use(W.builder, i => grow(s, p, i));
    case 'idol': { // 搬到對手馬上要經過的城市；原本那格少收的要扣掉
      const f = s.fest.i, o = f < 0 ? -1 : s.tiles[f].o, now = f < 0 ? 0 : plain(s, f) * (s.fest.m - 1);
      return use(W.idol, i => festGain(s, p, i) - (o === p ? income(s, p, f, W.stay, now) : hits(s, p, f, W.stay) * -now));
    }
    case 'thief': return use(W.thief, i => wreck(s, p, i));
    case 'hacker': return use(W.hacker, i => relief(s, p, i, CHAR.hacker.active.v, toll(s, i)));
    case 'banker': { const b = best(tg, i => { const c = takeoverCost(s, i, CHAR.banker.active.v), v = setValue(s, p, i); return v >= 7500 ? v : c > me.cash - reserve(s, p) ? -1e6 : worthIt(s, v, c - invested(s, i)) + toll(s, i) * 0.3 * Math.min(1, left(s) / 6); }); return b.v > W.banker ? go(b.x) : null; }
    case 'taoist': return use(W.taoist, q => { // 退得多、要從受困格走進我的地盤、快要獲勝的人最值得請走
      const o = s.players[q]; return (o.pos - CORNER.JAIL) * 60 + (o.fly ? 600 : 300) + due(s, p, CORNER.JAIL) - due(s, p, o.pos) + (o.threat ? 600 : 0) + (q === leader ? 300 : 0);
    });
  }
  return null;
}

const worthIt = (s, v, extra) => v * Math.min(1, (left(s) - 1) / 6) - extra * 0.3; // 收購多付的錢是白花的，越接近終局湊組越沒用
const aimAt = (s, p) => best(Object.keys(AIMS), a => { // 哪種力道平均最好
  let v = 0, w = 0; for (let k = AIMS[a][0]; k <= AIMS[a][1]; k++) { v += at(s, p, k) * WAYS[k]; w += WAYS[k]; } return v / w;
});
export function chooseAction(s, lv = 'normal', rnd = Math.random) {
  const q = s.pending, p = q.p, me = s.players[p], easy = lv === 'easy', hard = lv === 'hard';
  switch (q.type) {
    case 'roll': {
      const k = skill(s, p, lv, rnd); if (k) return k;
      if (me.jail && me.cash >= BAIL + 500 && (easy || aimAt(s, p).v > W.bail)) return { type: 'bail' };
      if (easy || (!hard && rnd() < 0.6)) return { type: 'roll', aim: ['low', 'mid', 'high'][Math.floor(rnd() * 3)] };
      return { type: 'roll', aim: aimAt(s, p).x };
    }
    case 'fly': {
      if (me.cash < FARE) return { type: 'pass' };
      const c = [...Array(N).keys()].filter(i => i !== me.pos);
      if (easy) { const f = c.filter(i => tileScore(s, p, i) > 0); if (f.length) return { type: 'fly', i: f[Math.floor(rnd() * f.length)] }; }
      const b = best(c, i => tileScore(s, p, i) + (i <= me.pos ? SALARY * s.stock * W.lap : 0));
      return b.v > 0 ? { type: 'fly', i: b.x } : { type: 'pass' };
    }
    case 'buy': {
      const keep = easy ? me.cash * 0.45 : hard ? reserve(s, p) * W.keep : Math.max(600, me.cash * 0.2);
      const can = q.opts.filter(o => o.c <= me.cash && (easy || !inStorm(s, q.i) || o.l === 0 || o.l === 4)), ok = can.filter(o => me.cash - o.c >= keep);
      if (easy && rnd() < 0.2) return { type: 'pass' };
      if (ok.length) return { type: 'buy', l: ok.at(-1).l };
      return q.from < 0 && setValue(s, p, q.i) > (hard ? W.blind : 5000) && can.length ? { type: 'buy', l: can[0].l } : { type: 'pass' };
    }
    case 'toll': {
      if (me.cards.pass && (q.amt >= (hard ? 800 : 450) || q.amt > me.cash)) return { type: 'card', id: 'pass' };
      if (me.cards.half && (q.amt >= 400 || q.amt > me.cash)) return { type: 'card', id: 'half' };
      return { type: 'pay' };
    }
    case 'takeover': {
      if (easy) return { type: rnd() < 0.15 && me.cash > q.c * 2 ? 'takeover' : 'pass' };
      const v = setValue(s, p, q.i);
      if (v >= 7500) return { type: 'takeover' };
      return { type: me.cash - q.c > (hard ? reserve(s, p) : me.cash * 0.4) && worthIt(s, v, q.c / 2) > (hard ? W.take : 550) ? 'takeover' : 'pass' };
    }
    case 'pick': {
      if (easy) return { type: 'pick', i: q.list[Math.floor(rnd() * q.list.length)] };
      return { type: 'pick', i: best(q.list, i => ({ upgrade: grow, quake: wreck, fest: festGain })[q.why](s, p, i)).x };
    }
    case 'sell': return { type: 'auto' };
  }
}
