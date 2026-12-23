// 平衡度模擬：node tests/sim.mjs [局數] [mix]，自動分給多個執行緒。
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { createGame, apply } from '../js/engine.js';
import { chooseAction } from '../js/ai.js';
import { CHARS } from '../js/characters.js';

function batch({ G, mix }) {
  const r = { chars: {}, lv: {}, kinds: {}, rounds: 0, acts: 0 };
  const add = (o, k, w, e) => { const c = o[k] ||= [0, 0]; c[0] += w; c[1] += e; };
  for (let g = 0; g < G; g++) {
    const np = 2 + g % 3, order = CHARS.map(c => c.id).sort(() => Math.random() - 0.5);
    const levels = Array.from({ length: np }, () => (mix ? ['easy', 'normal', 'hard'][Math.floor(Math.random() * 3)] : 'hard'));
    const s = createGame({ map: ['tw', 'jp', 'kr'][Math.floor(g / 3) % 3], players: order.slice(0, np).map(c => ({ name: c, char: c })) });
    let k = 0;
    while (!s.win) { if (++k > 5000) throw Error('endless'); apply(s, chooseAction(s, levels[s.pending.p])); }
    r.acts += k; r.rounds += Math.min(s.round, s.rounds); r.kinds[s.win.kind] = (r.kinds[s.win.kind] || 0) + 1;
    s.players.forEach((p, i) => { const w = +(i === s.win.p); add(r.chars, p.char, w, 1 / np); add(r.lv, levels[i], w, 1 / np); });
  }
  return r;
}
if (!isMainThread) parentPort.postMessage(batch(workerData));
else {
  const G = +process.argv[2] || 3000, T = 8, mix = process.argv[3] === 'mix';
  const rs = await Promise.all(Array.from({ length: T }, () => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { G: Math.ceil(G / T), mix } }); w.on('message', ok); w.on('error', no);
  })));
  const sum = f => rs.reduce((a, r) => a + f(r), 0), n = Math.ceil(G / T) * T;
  const tab = key => [...new Set(rs.flatMap(r => Object.keys(r[key])))].map(k => `${k}:${(sum(r => r[key][k]?.[0] || 0) / sum(r => r[key][k]?.[1] || 0)).toFixed(2)}`).join('  ');
  console.log(mix ? '混合難度' : '全部強敵', '回合', (sum(r => r.rounds) / n).toFixed(1), '決定', (sum(r => r.acts) / n).toFixed(0),
    [...new Set(rs.flatMap(r => Object.keys(r.kinds)))].map(k => `${k} ${(100 * sum(r => r.kinds[k] || 0) / n).toFixed(0)}%`).join(' '));
  console.log(' ', tab('chars')); console.log(' ', tab('lv'));
}
