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
const FIPS = 'al01ak02az04ar05ca06co08ct09de10fl12ga13hi15id16il17in18ia19ks20ky21la22me23md24ma25mi26mn27ms28mo29mt30ne31nv32nh33nj34nm35ny36nc37nd38oh39ok40or41pa42ri44sc45sd46tn47tx48ut49vt50va51wa53wv54wi55wy56';
const ID = { tw: ['world', '158'], jp: ['world', '392'], kr: ['world', '410'], ...Object.fromEntries(FIPS.match(/[a-z]{2}\d\d/g).map(x => [x.slice(0, 2), ['us', x.slice(2)]])) };
const GAP = 15; // 圖釘中心的最小距離，靠太近的互相推開
const W = 600, PAD = 34, EPS = 0.9; // EPS：簡化輪廓時容許的誤差
const simplify = p => { // Douglas-Peucker
  const keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, l = Math.hypot(dx, dy); let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) { const x = p[i][0] - ax, y = p[i][1] - ay, d = l ? Math.abs(x * dy - y * dx) / l : Math.hypot(x, y); if (d > m) { m = d; k = i; } }
    if (m > EPS) { keep.add(k); todo.push([a, k], [k, b]); }
  }
  return p.filter((_, i) => keep.has(i));
};
const path = p => { // 整數相對座標
  let [x, y] = p[0].map(Math.round), d = `M${x} ${y}l`, n = 0;
  for (const q of p.slice(1)) { const u = Math.round(q[0]) - x, v = Math.round(q[1]) - y; if (!u && !v) continue; d += (n++ && u >= 0 ? ' ' : '') + u + (v < 0 ? '' : ' ') + v; x += u; y += v; }
  return n > 2 ? d + 'z' : '';
};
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
    d += path(simplify(pts));
  }
  const at = pins.map(t => xy([t.lon, t.lat]));
  for (let k = 0; k < 400; k++) at.forEach((a, i) => at.forEach((b, j) => {
    if (j <= i) return; const dx = b[0] - a[0] || 0.1, dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l >= GAP) return;
    const m = (GAP - l) / 4 / l; a[0] -= dx * m; a[1] -= dy * m; b[0] += dx * m; b[1] += dy * m;
  }));
  out[id] = { d, pins: Object.fromEntries(pins.map((t, i) => [t.i, at[i].map(Math.round)])) };
}
writeFileSync(new URL('../js/geo.js', import.meta.url), '// 由 tools/build-geo.mjs 產生，海岸線資料：Natural Earth、U.S. Census Bureau（公有領域）\nexport const GEO = ' + JSON.stringify(out) + ';\n');
console.log(Object.entries(out).map(([id, g]) => id + ' ' + g.d.length).join('  '));
