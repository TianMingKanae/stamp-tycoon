// 平衡度模擬：讓電腦對打，看角色、順位、難度的相對勝率（1.00 = 平均）。
// node tests/sim.mjs [局數] [mix|normal|easy] [map=ny,hi] [rounds=25] [np=2]
// map 可以填地圖或特殊規則的 id；不填就是全部地圖輪流，超過 8 張時依特殊規則合併統計。預設全部強敵。
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { createGame, apply } from '../js/engine.js';
import { chooseAction } from '../js/ai.js';
import { CHARS } from '../js/characters.js';
import { MAPS, MAP_IDS } from '../js/maps.js';

const LV = ['easy', 'normal', 'hard'], shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mapOf = id => { // 找不到地圖就當成規則 id，借台灣的盤面來測
  if (MAPS[id]) return id;
  const m = MAP_IDS.find(k => MAPS[k].rule.id === id); if (m) return m;
  MAPS[id] = { ...MAPS.tw, rule: { id } }; return id;
};
function batch({ G, lv, maps, rounds, only, from }) {
  const r = { n: 0, rounds: 0, acts: 0, t: {} };
  const add = (tab, row, col, w, e) => { const c = (((r.t[tab] ||= {})[row] ||= {})[col] ||= [0, 0]); c[0] += w; c[1] += e; };
  maps = maps.map(mapOf); const tag = m => (maps.length > 8 ? MAPS[m].rule.id : m);
  for (let g = from; g < from + G; g++) {
    const np = only || 2 + g % 3, map = maps[Math.floor(g / 3) % maps.length], order = shuffle(CHARS.map(c => c.id));
    const levels = Array.from({ length: np }, () => (lv === 'mix' ? LV[Math.floor(Math.random() * 3)] : lv));
    const s = createGame({ map, rounds, players: order.slice(0, np).map(c => ({ name: c, char: c })) });
    let k = 0; while (!s.win) { if (++k > 5000) throw Error('endless'); apply(s, chooseAction(s, levels[s.pending.p])); }
    r.n++; r.acts += k; r.rounds += Math.min(s.round, s.rounds);
    for (const col of ['全部', np + '人', tag(map)]) add('結局', s.win.kind, col, 1, 0), add('結局', '局數', col, 1, 0);
    s.players.forEach((p, i) => { const w = +(i === s.win.p); for (const col of ['全部', np + '人', tag(map)]) { add('角色', p.char, col, w, 1 / np); add('順位', '第' + (i + 1), col, w, 1 / np); add('難度', levels[i], col, w, 1 / np); } });
  }
  return r;
}
if (!isMainThread) parentPort.postMessage(batch(workerData));
else {
  const arg = process.argv.slice(2), opt = k => arg.find(a => a.startsWith(k + '='))?.slice(k.length + 1);
  const T = 4, G = Math.ceil((+arg[0] || 3000) / T), lv = arg.find(a => a === 'mix' || LV.includes(a)) || 'hard', maps = opt('map')?.split(',') || MAP_IDS;
  const rs = await Promise.all(Array.from({ length: T }, (_, i) => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { G, lv, maps, rounds: +opt('rounds') || 25, only: +opt('np') || 0, from: i * G } }); w.on('message', ok); w.on('error', no);
  })));
  const ord = c => (c === '全部' ? 0 : /^\d/.test(c) ? 1 : 2), sum = f => rs.reduce((a, r) => a + f(r), 0), n = sum(r => r.n);
  console.log(lv === 'mix' ? '混合難度' : `全部 ${lv}`, n, '局', '平均回合', (sum(r => r.rounds) / n).toFixed(1), '決定數', (sum(r => r.acts) / n).toFixed(0));
  const cols = [...new Set(rs.flatMap(r => Object.keys(r.t['結局']['局數'])))].sort((a, b) => ord(a) - ord(b)), cell = (t, k, c, j) => sum(r => r.t[t]?.[k]?.[c]?.[j] || 0);
  for (const t of ['結局', '角色', '順位', '難度']) {
    console.log(`\n${t}\t${cols.join('\t')}${t === '結局' ? '' : '\t±誤差（全部）'}`);
    for (const k of [...new Set(rs.flatMap(r => Object.keys(r.t[t])))].sort()) {
      if (t === '結局') { console.log(k, '\t' + cols.map(c => (k === '局數' ? cell(t, k, c, 0) : (100 * cell(t, k, c, 0) / cell(t, '局數', c, 0)).toFixed(0) + '%')).join('\t')); continue; }
      const e = cell(t, k, '全部', 1); console.log(k.padEnd(9), '\t' + cols.map(c => (cell(t, k, c, 1) ? (cell(t, k, c, 0) / cell(t, k, c, 1)).toFixed(2) : '-')).join('\t') + '\t' + Math.sqrt(0.66 / e).toFixed(2));
    }
  }
}
