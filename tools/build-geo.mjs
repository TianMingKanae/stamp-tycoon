// 產生 js/geo.js。各國海岸線來自 Natural Earth，美國各州來自美國普查局，都是公有領域。
// 用法：npm i --no-save world-atlas us-atlas topojson-client && node tools/build-geo.mjs [node_modules 路徑]
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { MAPS } from '../js/maps.js';
const nm = resolve(process.argv[2] || 'node_modules');
const { feature } = createRequire(nm + '/x.js')('topojson-client');
const load = f => JSON.parse(readFileSync(nm + '/' + f, 'utf8'));
const SRC = { world: [load('world-atlas/countries-10m.json'), 'countries'], us: [load('us-atlas/states-10m.json'), 'states'] };
// 國家用 ISO 數字碼，美國各州用 FIPS 碼
const ID = { tw: ['world', '158'], jp: ['world', '392'], kr: ['world', '410'], ca: ['us', '06'], tx: ['us', '48'], ny: ['us', '36'], fl: ['us', '12'], hi: ['us', '15'] };
const GAP = 15; // 圖釘中心的最小距離，靠太近的互相推開
const W = 600, PAD = 34;
const out = {};
for (const [id, map] of Object.entries(MAPS)) {
  const [topo, key] = SRC[ID[id][0]], f = feature(topo, topo.objects[key].geometries.find(g => g.id === ID[id][1]));
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const pins = map.tiles.filter(t => t.lat);
  const k = Math.cos(pins.reduce((a, t) => a + t.lat, 0) / pins.length * Math.PI / 180);
  const pr = ([lon, lat]) => [lon * k, -lat];
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = ([x, y]) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
  pins.forEach(t => grow(pr([t.lon, t.lat])));
  const area = r => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  polys.filter(p => area(p[0]) > 0.3).forEach(p => p[0].forEach(c => grow(pr(c))));
  const s = (W - 2 * PAD) / Math.max(box[2] - box[0], box[3] - box[1]);
  const ox = (W - s * (box[2] - box[0])) / 2, oy = (W - s * (box[3] - box[1])) / 2;
  const xy = c => { const [x, y] = pr(c); return [(x - box[0]) * s + ox, (y - box[1]) * s + oy]; };
  let d = '';
  for (const p of polys) {
    const pts = p[0].map(xy);
    if (area(pts) < 6 || pts.some(([x, y]) => x < -5 || y < -5 || x > W + 5 || y > W + 5)) continue;
    let last = null; const keep = [];
    for (const q of pts) if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 2.2) { keep.push(q); last = q; }
    if (keep.length > 3) d += 'M' + keep.map(q => q.map(v => v.toFixed(1)).join(' ')).join('L') + 'Z';
  }
  const at = pins.map(t => xy([t.lon, t.lat]));
  for (let k = 0; k < 400; k++) at.forEach((a, i) => at.forEach((b, j) => {
    if (j <= i) return; const dx = b[0] - a[0] || 0.1, dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l >= GAP) return;
    const m = (GAP - l) / 4 / l; a[0] -= dx * m; a[1] -= dy * m; b[0] += dx * m; b[1] += dy * m;
  }));
  out[id] = { d, pins: Object.fromEntries(pins.map((t, i) => [t.i, at[i].map(v => +v.toFixed(1))])) };
}
writeFileSync(new URL('../js/geo.js', import.meta.url), '// 由 tools/build-geo.mjs 產生，海岸線資料：Natural Earth、U.S. Census Bureau（公有領域）\nexport const GEO = ' + JSON.stringify(out) + ';\n');
for (const id in out) console.log(id, out[id].d.length, JSON.stringify(out[id].pins));
