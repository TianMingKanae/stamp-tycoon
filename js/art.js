// 所有圖案都是手寫 SVG，不用外部圖檔。
import { GEO } from './geo.js';
import { CHAR } from './characters.js';
export const INKS = ['#d63a2c', '#2458c5', '#c98400', '#128060'];
export const MARKS = ['●', '▲', '■', '◆'];

const SK = '#f6cfa8', LN = '#2a2a35';
const eyes = (y = 33) => `<circle cx="26" cy="${y}" r="2" fill="${LN}"/><circle cx="38" cy="${y}" r="2" fill="${LN}"/>`;
const smile = `<path d="M27 39q5 4 10 0" fill="none" stroke="${LN}" stroke-width="2" stroke-linecap="round"/>`;
const head = (c = SK) => `<ellipse cx="32" cy="32" rx="14" ry="15" fill="${c}"/>`;
const body = (c, extra = '') => `<path d="M8 66q2-19 24-19t24 19z" fill="${c}"/>${extra}`;
const FACE = {
  granny: `${body('#7a4fa8', '<path d="M25 47l7 8 7-8" fill="#fff"/>')}<circle cx="32" cy="11" r="7" fill="#c9ccd6"/><path d="M15 33q-2-20 17-20t17 20q-5-11-17-11t-17 11z" fill="#dfe1e8"/>${head()}<path d="M17 29q3-13 15-13t15 13q-8-8-15-8t-15 8z" fill="#dfe1e8"/>${eyes(33)}<g fill="none" stroke="#7a4fa8" stroke-width="2"><circle cx="26" cy="33" r="5"/><circle cx="38" cy="33" r="5"/><path d="M31 33h2"/></g>${smile}`,
  builder: `${body('#e8742c', '<path d="M20 50v16M44 50v16" stroke="#fbe36a" stroke-width="5"/>')}${head('#e5ad7c')}<path d="M20 38q12 14 24 0v5q-12 10-24 0z" fill="#8a6a52" opacity=".55"/>${eyes()}${smile}<path d="M15 26q0-17 17-17t17 17z" fill="#ffd23f"/><rect x="11" y="24" width="42" height="5" rx="2.5" fill="#f0b400"/><rect x="29" y="8" width="6" height="16" rx="3" fill="#f0b400"/>`,
  conductor: `${body('#22417e', '<path d="M32 48v18" stroke="#ffd766" stroke-width="2" stroke-dasharray="2 4"/>')}${head()}${eyes(34)}${smile}<path d="M17 24q0-14 15-14t15 14z" fill="#22417e"/><rect x="16" y="20" width="32" height="6" fill="#d63a2c"/><path d="M15 26h34q-3 5-17 5t-17-5z" fill="#152a55"/><circle cx="32" cy="17" r="3.4" fill="#ffd766"/>`,
  thief: `<path d="M12 40q-2-32 20-32t20 32l-4 14H16z" fill="#3b3f55"/>${body('#2c3044')}${head()}<path d="M17 28h30v8q-8 4-15 0-7 4-15 0z" fill="#23263a"/><circle cx="26" cy="32" r="2.6" fill="#fff"/><circle cx="38" cy="32" r="2.6" fill="#fff"/><circle cx="27" cy="32" r="1.3" fill="${LN}"/><circle cx="39" cy="32" r="1.3" fill="${LN}"/><path d="M28 41q5 2 9-2" fill="none" stroke="${LN}" stroke-width="2" stroke-linecap="round"/><path d="M17 27q2-14 15-14t15 14q-7-6-15-6t-15 6z" fill="#4a4f69"/>`,
  idol: `<path d="M9 48q-4-20 7-27l5 4q-6 12-3 26zM55 48q4-20-7-27l-5 4q6 12 3 26z" fill="#e0508c"/>${body('#fff0f6', '<path d="M22 50l10 6 10-6" fill="none" stroke="#e0508c" stroke-width="3"/>')}${head()}<path d="M16 32q-1-21 16-21t16 21q-3-9-9-11-10 6-20 2-2 3-3 9z" fill="#f277aa"/>${eyes(34)}<circle cx="22" cy="38" r="2.4" fill="#ff9fb5"/><circle cx="42" cy="38" r="2.4" fill="#ff9fb5"/>${smile}<path d="M45 12l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z" fill="#ffd23f"/>`,
  hacker: `<path d="M12 44q-2-34 20-34t20 34l-4 10H16z" fill="#1f7d5b"/>${body('#1f7d5b', '<path d="M27 49v9M37 49v9" stroke="#d5f5e6" stroke-width="2"/>')}${head()}<path d="M18 27q3-11 14-11t14 11l-6-3-5 3-5-4-5 4z" fill="#22303a"/><rect x="18" y="29" width="28" height="8" rx="4" fill="#0f1b22"/><path d="M22 33h8M34 33h4" stroke="#5dffb0" stroke-width="2"/>${smile}`,
  banker: `${body('#2f3542', '<path d="M24 47l8 12 8-12z" fill="#fff"/><path d="M30 50h4l2 12-4 4-4-4z" fill="#c4982a"/>')}${head()}<path d="M17 29q-1-17 15-17t15 17q-2-6-6-8-9 1-17-2-5 3-7 10z" fill="#3a2c24"/>${eyes()}<path d="M24 39q4-4 8 0 4-4 8 0-4 3-8 1-4 2-8-1z" fill="#3a2c24"/><circle cx="38" cy="33" r="5" fill="none" stroke="#c4982a" stroke-width="1.8"/><path d="M43 34v9" stroke="#c4982a" stroke-width="1.3"/>`,
  taoist: `${body('#b8352b', '<path d="M22 48l10 11 10-11" fill="none" stroke="#ffe9a8" stroke-width="4"/>')}${head()}<path d="M17 28q1-13 15-13t15 13q-7-6-15-6t-15 6z" fill="#24222c"/><path d="M20 19l3-12h18l3 12z" fill="#24222c"/><rect x="20" y="15" width="24" height="4" fill="#ffcf4a"/>${eyes(34)}${smile}<path d="M28 41q4 14 8 0l-4 2z" fill="#24222c"/>`,
};
export const avatar = (id, ring = 'none') => `<svg viewBox="0 0 64 64" class="av" aria-hidden="true"><defs><clipPath id="avc"><circle cx="32" cy="32" r="30"/></clipPath></defs><circle cx="32" cy="32" r="31" fill="${CHAR[id].color}"/><circle cx="32" cy="32" r="31" fill="#fff" opacity=".55"/><g clip-path="url(#avc)">${FACE[id]}</g><circle cx="32" cy="32" r="30" fill="none" stroke="${ring}" stroke-width="4"/></svg>`;

export const mapShape = (id, cls = '') => `<svg viewBox="0 0 600 600" class="${cls}" aria-hidden="true"><path d="${GEO[id].d}"/></svg>`;
export const mapStamp = (m, sub) => `<svg viewBox="0 0 200 200" class="stamp" aria-hidden="true"><g fill="none" stroke="currentColor"><circle cx="100" cy="100" r="95" stroke-width="6"/><circle cx="100" cy="100" r="85" stroke-width="2"/></g><svg x="48" y="26" width="104" height="104" viewBox="0 0 600 600"><path d="${GEO[m.id].d}" fill="currentColor"/></svg><text x="100" y="152" text-anchor="middle" font-size="25" font-weight="900" fill="currentColor">${m.name}</text><text x="100" y="170" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${sub}</text></svg>`;

const I = d => `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">${d}</svg>`;
export const ICON = {
  start: I('<path d="M4 3v18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M5 4h14l-4 5 4 5H5z" fill="currentColor"/>'),
  jail: I('<path d="M7 14a5 5 0 1 1 1-9.9A6 6 0 0 1 19 7a3.7 3.7 0 0 1-1 7z" fill="currentColor"/><path d="M8 17l-1.5 4M13 17l-1.5 4M18 17l-1.5 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  fest: I('<path d="M12 1v4M12 19v4M8 5h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><ellipse cx="12" cy="12" rx="8" ry="7" fill="currentColor"/>'),
  station: I('<path d="M5 17V8q0-5 7-5t7 5v9q0 2-2 2H7q-2 0-2-2z" fill="currentColor"/><path d="M8 8h8v4H8z" fill="var(--paper)"/><path d="M7 22l2-3M17 22l-2-3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  chance: I('<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z" fill="currentColor"/><path d="M12 7.5l1.2 3 3.2.2-2.5 2 .9 3.1-2.8-1.8-2.8 1.8.9-3.1-2.5-2 3.2-.2z" fill="var(--paper)"/>'),
  tax: I('<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z" fill="currentColor"/><path d="M8 7h8M8 11h8M8 15h5" stroke="var(--paper)" stroke-width="2"/>'),
  resort: I('<path d="M1 20L9 6l4 7 3-4 7 11z" fill="currentColor"/>'),
  sound: I('<path d="M3 9v6h4l6 5V4L7 9z" fill="currentColor"/><path class="on" d="M16 8q3 4 0 8M19 5q5 7 0 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  help: I('<path d="M8 9a4 4 0 1 1 5.5 3.7Q12 13.5 12 15.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="20" r="1.7" fill="currentColor"/>'),
  menu: I('<path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'),
  dice: I('<rect x="3" y="3" width="18" height="18" rx="4.5" fill="currentColor"/><g fill="var(--paper)"><circle cx="8" cy="8" r="1.8"/><circle cx="16" cy="8" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="8" cy="16" r="1.8"/><circle cx="16" cy="16" r="1.8"/></g>'),
  chat: I('<path d="M3 4h18v13H11l-5 4v-4H3z" fill="currentColor"/>'),
};
const house = (x, w, h) => `<path d="M${x} ${14}v${-h}l${w / 2} -4l${w / 2} 4v${h}z"/>`;
export const LEVEL_ART = ['', `<svg viewBox="0 0 30 15">${house(10, 10, 6)}</svg>`, `<svg viewBox="0 0 30 15">${house(4, 10, 6)}${house(15, 10, 9)}</svg>`, `<svg viewBox="0 0 30 15">${house(0, 9, 5)}${house(10, 10, 10)}${house(21, 9, 7)}</svg>`,
  '<svg viewBox="0 0 30 15"><path d="M15 0l2.2 4.6 5 .7-3.6 3.5.9 5L15 11.4l-4.5 2.4.9-5-3.6-3.5 5-.7z"/></svg>'];
const PIP = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export const dieFace = n => `<svg viewBox="0 0 60 60"><rect x="2" y="2" width="56" height="56" rx="13" fill="#fff"/>${PIP[n].map(k => `<circle cx="${15 + 15 * (k % 3)}" cy="${15 + 15 * Math.floor(k / 3)}" r="${n === 1 ? 8 : 5.5}" fill="${n === 1 ? '#d63a2c' : '#23303a'}"/>`).join('')}</svg>`;

// 結算的資產走勢。hist 每回合一列，破產後為 0，線畫到那裡為止；標名放右側，太近就錯開並用細線連回去。
export const MARK_PATH = ['<circle r="5"/>', '<path d="M0-6l5.8 10.4H-5.8z"/>', '<path d="M-4.8-4.8h9.6v9.6h-9.6z"/>', '<path d="M0-6.4L6.4 0 0 6.4-6.4 0z"/>'];
const esc = t => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
export function trend(hist, names, W, H, unit) {
  const max = Math.max(...hist.flat(), 1), step = [1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000].find(x => max / x <= 4) || 500000, top = Math.ceil(max / step) * step;
  const L = 44, R = W - 78, T = 10, B = H - 22, n = hist.length - 1, x = k => L + (R - L) * k / n, y = v => B - (B - T) * v / top;
  const lines = names.map((name, p) => { const dead = hist.findIndex(row => !row[p]), end = dead < 0 ? n : dead; return { p, name, end, pts: hist.slice(0, end + 1).map((row, k) => [x(k), y(row[p])]) }; });
  const tags = lines.map(l => ({ ...l, ty: l.pts.at(-1)[1] })).sort((a, b) => a.ty - b.ty), gap = 16;
  tags.forEach((t, k) => { t.ty = Math.max(t.ty, k ? tags[k - 1].ty + gap : T + 4); });
  for (let k = tags.length - 1, lim = B; k >= 0; k--, lim -= gap) tags[k].ty = Math.min(tags[k].ty, lim);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, k) => k * step), xs = [...new Set([0, Math.round(n / 2), n])];
  return { x, n, L, R, svg: `<svg viewBox="0 0 ${W} ${H}" class="trend" aria-hidden="true">${ticks.map(v => `<path class="grid" d="M${L} ${y(v)}H${R}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${unit(v)}</text>`).join('')}
    ${xs.map(k => `<text x="${x(k)}" y="${H - 5}" text-anchor="middle">${k === 0 ? '開局' : k === n ? '結束' : `第 ${k + 1} 回合`}</text>`).join('')}<path class="hair" d="M0 ${T}V${B}" hidden/>
    ${lines.map(l => `<g style="color:${INKS[l.p]}"><path class="ln" d="M${l.pts.map(q => q.map(a => a.toFixed(1)).join(' ')).join('L')}"/></g>`).join('')}
    ${tags.map(t => { const [ex, ey] = t.pts.at(-1); return `${Math.abs(t.ty - ey) > 3 || ex < R - 3 ? `<path class="lead" d="M${ex} ${ey}L${R + 9} ${t.ty}"/>` : ''}<g class="dot" style="color:${INKS[t.p]}" transform="translate(${ex} ${ey})">${MARK_PATH[t.p]}</g><text class="who" x="${R + 12}" y="${t.ty + 4}">${esc([...t.name].slice(0, 5).join(''))}</text>`; }).join('')}</svg>` };
}
