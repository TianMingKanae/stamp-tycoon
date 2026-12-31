import { MAPS, MAP_IDS, REGIONS, GROUP_COLORS, GROUPS, N, CORNER } from './maps.js';
import { CHARS, CHAR } from './characters.js';
import { apply, toll, canSkill, skillTargets, landPrice, invested, sellValue, takeoverCost, worth, propsOf, alive, threatsOf, surge, lastCall, bloomGroup, LEVEL_NAMES, SALARY, BAIL, FARE, MAX_ENERGY, AIMS, LUCK } from './engine.js';
import { AI_LEVELS, chooseAction } from './ai.js';
import { Room, newCode, EMOTES } from './room.js';
import { openRelay } from './relay.js';
import { Board, wan, brief, SIDES } from './board.js';
import { INKS, MARKS, ICON, avatar, mapShape, mapStamp, trend } from './art.js';
import { sfx, muted, toggleMute } from './sfx.js';
import { h, $, toast, store, ticker } from './dom.js';

const app = $('#app'); let room = null, board = null, screen = '', stopTick = null, pick = null, ui = {}, left = 0, leftAt = 0;
let myId = store.get('id', null, sessionStorage) || '';
const newId = () => { myId = [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('id', myId, sessionStorage); };
if (!myId) newId();
const prefs = { name: '', char: 'granny', map: 'tw', rounds: 25, level: 'normal', speed: 1, ...store.get('prefs', {}) };
if (!CHAR[prefs.char]) prefs.char = 'granny'; if (!MAPS[prefs.map]) prefs.map = 'tw';
const save = p => { Object.assign(prefs, p); store.set('prefs', prefs); };
const pic = (id, ink, cls = 'pic') => h('span', { class: cls, html: avatar(id, ink) });
const btn = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...extra }, label);
const seg = (label, opts, val, on, off) => h('fieldset', { class: 'seg', disabled: off }, h('legend', {}, label), h('div', {}, opts.map(([v, t]) => h('button', { type: 'button', 'data-k': label + v, 'aria-pressed': String(v === val), onclick: e => { for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); on(v); } }, t))));
function theme(id) {
  const t = MAPS[id].theme, r = document.documentElement.style; for (const k in t) r.setProperty('--' + k, t[k]);
  $('meta[name=theme-color]').content = t.bg;
}

// ───────── 首頁 ─────────
function home() {
  screen = 'home'; closeSheet(); closeRoom(); theme(prefs.map); history.replaceState(null, '', location.pathname);
  const name = h('input', { id: 'name', maxlength: 8, placeholder: '你的名字', value: prefs.name, autocomplete: 'off', onchange: e => save({ name: e.target.value.trim() }) });
  const code = h('input', { id: 'code', maxlength: 6, placeholder: '六碼房號', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': '房號' });
  const go = f => () => { save({ name: name.value.trim() }); f(); };
  app.replaceChildren(h('section', { class: 'home' },
    h('div', { class: 'stamps' }, stamps().map((id, k) => h('span', { class: 's' + k, style: `color:${MAPS[id].theme.bg}`, html: mapStamp(MAPS[id], MAPS[id].sub) }))),
    h('div', { class: 'intro' },
      h('h1', {}, '蓋章大亨'),
      h('p', { class: 'lead' }, `環遊${REGIONS[0].maps.map(id => MAPS[id].name).join('、')}和美國 ${MAP_IDS.length - REGIONS[0].maps.length} 州，買城市、蓋地標，用角色技能搶下對手的地盤。`),
      h('label', { for: 'name' }, '名字'), name,
      btn('單人對電腦', go(solo), 'main'), btn('開房間找朋友', go(create), 'alt'),
      h('form', { class: 'join', onsubmit: e => { e.preventDefault(); const c = code.value.trim().toUpperCase(); if (!/^[2-9A-HJ-NP-Z]{6}$/.test(c)) return toast('房號是六碼英文或數字'); save({ name: name.value.trim() }); join(c); } }, code, btn('加入', null, '', { type: 'submit' })),
      h('button', { type: 'button', class: 'link', onclick: help }, '怎麼玩'))));
}
// 首頁一次放三個印章，正中間是上次選的地圖
const stamps = () => [...MAP_IDS.filter(id => id !== prefs.map).map(id => [Math.random(), id]).sort((a, b) => a[0] - b[0]).slice(0, 2).map(x => x[1]), prefs.map];
const me = () => ({ id: myId, name: prefs.name || '旅客', char: prefs.char });
const cfg = () => ({ map: prefs.map, rounds: prefs.rounds, level: prefs.level, speed: prefs.speed });
function closeRoom(say = true) { stopTick?.(); stopTick = null; if (room && say) room.leave(); room = null; board?.stop(); board = null; pick = null; store.del('room3', sessionStorage); }
function newRoom(code) {
  closeRoom();
  const r = room = new Room({ me: me(), code, openRelay: code ? openRelay : null, cb: {
    room: () => { if (room === r) { keep(); refresh(); } },
    update: u => { if (room !== r) return; keep(); ui.sent = null; if (screen !== 'game' || u.reset) game(u); else { if (u.s.n !== ui.asked) moot(u); board.play(u); } left = u.left; leftAt = Date.now(); },
    emote: (i, k) => bubble(i, EMOTES[k]),
    status: n => { r.links = n; paintLink(); },
    error: k => { if (room === r) k === 'dup' ? dup(r) : failed(k, code); },
  } });
  stopTick = ticker(250, () => { try { r.tick(); clock(); } catch (e) { if (r.resumed && room === r) drop(e); else throw e; } });
  if (code) history.replaceState(null, '', '#' + code);
  return r;
}
const keep = () => { if (room.hostId || room.state || room.waitHost) store.set('room3', room.snapshot(), sessionStorage); };
async function solo() { const r = newRoom(null); await r.host(cfg()); }
async function create() { waiting('正在開房間'); await newRoom(newCode()).host(cfg()); }
async function join(c) { waiting('正在加入房間 ' + c); await newRoom(c).join(); }
function waiting(t) { screen = 'wait'; app.replaceChildren(h('section', { class: 'waiting' }, h('div', { class: 'train' }), h('p', {}, t + '…'), btn('取消', home))); }
function failed(k, code) {
  closeRoom(); screen = 'wait';
  app.replaceChildren(h('section', { class: 'waiting' }, h('p', {}, k === 'offline' ? '連不上連線服務，請檢查網路後再試一次。' : `找不到房間 ${code}，請確認房號，也確認房主還開著遊戲。`), h('div', { class: 'row' }, btn('再試一次', () => join(code), 'main'), btn('回首頁', home))));
}
function dup(r) { // 複製分頁會連身分一起複製，兩邊會互搶座位，所以這一頁直接停下來
  closeSheet(); closeRoom(false); r.closed = true; r.relay?.close(); screen = 'wait';
  app.replaceChildren(h('section', { class: 'waiting' }, h('p', {}, '這個房間已在另一個分頁開著'), h('p', { class: 'more' }, '請到那一頁繼續玩，這一頁已經停下來了。'), h('div', { class: 'row' }, btn('回首頁', () => { newId(); home(); }, 'main'))));
}
function refresh() { if (room.phase === 'lobby') lobby(); else if (screen === 'game') { tools(); players(board.v); if (!board.busy) panel(); else if (ui.auto !== subbed() && room.state) { ui.key = ''; idle(room.state, room.state.pending || { p: room.state.turn }); } } paintLink(); }

// ───────── 大廳 ─────────
let tab = null; // 正在翻看哪一區的地圖；換了地圖就跳到那張所在的區
function lobby() {
  const top = screen === 'lobby' ? scrollY : 0, focus = document.activeElement?.dataset?.k; if (screen !== 'lobby') closeSheet(); screen = 'lobby'; board = null;
  const r = room, host = r.isHost, my = r.seats[r.seat], c = r.cfg; theme(c.map);
  if (host) save({ map: c.map, rounds: c.rounds, level: c.level, speed: c.speed });
  const set = p => { r.setCfg(p); }, mine = CHAR[my?.char] || CHARS[0];
  const taken = id => r.seats.some((x, i) => x?.id && i !== r.seat && x.char === id);
  const area = REGIONS.find(g => (tab?.map === c.map ? g.id === tab.id : g.maps.includes(c.map)));
  app.replaceChildren(h('section', { class: 'lobby' },
    h('header', {}, btn('離開', home, 'small'), r.code ? h('div', { class: 'code' }, h('span', {}, '房號'), h('b', {}, r.code), btn('複製邀請連結', copy, 'small')) : h('b', {}, '單人對電腦'), h('span', { class: 'net' })),
    h('div', { class: 'cols' },
      h('div', { class: 'left' },
        h('h2', {}, '地圖'),
        seg('地區', REGIONS.map(g => [g.id, g.name]), area.id, v => { tab = { map: c.map, id: v }; lobby(); }),
        h('div', { class: 'maps', role: 'group', 'aria-label': area.name },
          area.maps.map(id => { const m = MAPS[id]; return h('button', { type: 'button', 'data-k': 'm' + id, disabled: !host, 'aria-pressed': String(id === c.map), onclick: () => set({ map: id }), style: `--sea:${m.theme.sea};--land:${m.theme.land}` }, h('span', { class: 'mini', html: mapShape(id) }), h('b', {}, m.name)); }),
          host && h('button', { type: 'button', class: 'dice1', 'data-k': 'mrnd', title: '從所有地圖裡抽一張', onclick: () => { const o = MAP_IDS.filter(id => id !== c.map); set({ map: o[Math.floor(Math.random() * o.length)] }); } }, h('span', { class: 'mini', html: ICON.dice }), h('b', {}, '隨機'))),
        h('p', { class: 'hint rule' }, h('b', {}, `${MAPS[c.map].name}・${MAPS[c.map].rule.name}：`), MAPS[c.map].rule.desc),
        h('h2', {}, '座位'),
        h('ul', { class: 'seats' }, r.seats.map((x, i) => h('li', { class: x ? '' : 'empty' }, x ? pic(x.char, INKS[i]) : h('span', { class: 'pic hole' }), h('span', { class: 'who' }, h('b', {}, x ? x.name : '空位'), h('small', {}, !x ? '不加入' : x.ai ? `電腦・${AI_LEVELS[x.level]}` : x.id === r.hostId ? '房主' : '玩家')),
          host && !x?.id && btn(x ? '移除' : '加電腦', () => r.cycleSeat(i), 'small')))),
        r.code && h('p', { class: 'hint' }, '朋友加入時會自動取代一位電腦。')),
      h('div', { class: 'right' },
        h('h2', {}, '選角色'),
        h('div', { class: 'chars' }, CHARS.map(x => h('button', { type: 'button', 'data-k': 'c' + x.id, disabled: !my || taken(x.id), 'aria-pressed': String(my?.char === x.id), 'aria-label': x.name + (taken(x.id) ? '，已被選走' : ''), onclick: () => { save({ char: x.id }); r.pickChar(x.id); } }, pic(x.id), h('span', {}, x.name)))),
        h('div', { class: 'skillcard' }, h('b', {}, mine.name), skillRows(mine)),
        h('h2', {}, '規則'),
        seg('回合數', [[15, '15 短'], [25, '25 標準'], [40, '40 長']], c.rounds, v => set({ rounds: v }), !host),
        seg('電腦強度', Object.entries(AI_LEVELS), c.level, v => set({ level: v }), !host),
        seg('演出速度', [[1, '正常'], [1.6, '快'], [2.5, '飛快']], c.speed, v => set({ speed: v }), !host))),
    h('footer', {}, host ? btn('開始遊戲', () => r.start(), 'main', { 'data-k': 'go' }) : h('p', {}, my ? '等房主開始…' : r.seats.some(x => !x || x.ai) ? '正在入座…' : '座位滿了，你可以留下來觀戰'))));
  scrollTo(0, top); if (focus) $(`[data-k="${focus}"]`)?.focus({ preventScroll: true }); paintLink();
}
const skillRows = c => h('dl', {}, h('dt', {}, '被動・' + c.passive.name), h('dd', {}, c.passive.desc), h('dt', {}, `主動・${c.active.name}（${c.active.cost} 體力）`), h('dd', {}, c.active.desc));
async function copy() { const u = location.origin + location.pathname + '#' + room.code; try { await navigator.clipboard.writeText(u); toast('邀請連結已複製'); } catch { prompt('複製這個連結給朋友', u); } }
function paintLink() { const e = $('.net'); if (e && room?.code) { const lost = room.hostLost && screen === 'lobby'; e.textContent = lost ? '房主斷線，正在交接' : room.links ? '已連線' : '連線中…'; e.classList.toggle('off', lost || !room.links); } }

// ───────── 對局 ─────────
const mySeat = s => (s && !s.win && room.seat >= 0 && !s.players[room.seat]?.out ? s.players[room.seat] : null);
const subbed = () => !!(room?.auto || room?.seats[room.seat]?.away); // 自己按了託管，或太久沒動被房主判定離開
const canAuto = () => typeof room.setAuto === 'function' && !!mySeat(room.state);
const icon = (k, label, f) => h('button', { type: 'button', class: 'icon i-' + k, 'aria-label': label, title: label, onclick: f, html: ICON[k] });
function game(u) {
  closeSheet(); screen = 'game'; pick = null; note = null; theme(u.s.map); ui = { log: [], at: 0, sent: null };
  board?.stop(); board = new Board({ onTile: tileClick, onPlayers: players, speed: () => room?.cfg.speed || 1, mine: p => p === room?.seat && !subbed() });
  board.onLog = t => { ui.log.unshift(t); ui.log.length = Math.min(ui.log.length, 60); for (const e of document.querySelectorAll('.log ol,.recent')) { e.prepend(h('li', {}, t)); while (e.children.length > 60) e.lastChild.remove(); } };
  board.onFloat = (p, d) => { const c = $(`.player[data-p="${p}"]`); if (!c) return; const f = h('i', { class: 'float ' + (d > 0 ? 'up' : 'down') }, (d > 0 ? '+' : '−') + brief(Math.abs(d))); c.append(f); setTimeout(() => f.remove(), 1200); };
  board.onIdle = x => { panel(); if (x.s.win) result(x.s); };
  app.replaceChildren(h('section', { class: 'game' + (room.code ? ' online' : '') },
    h('header', { class: 'top' }, h('div', { class: 'round' }), h('span', { class: 'net' }), h('span', { class: 'grow' }), room.code && icon('chat', '喊話', emotes), icon('sound', '音效開關', () => { toggleMute(); tools(); }), icon('help', '規則與技能', help),
      h('button', { type: 'button', class: 'auto', title: '由電腦替你出手', onclick: () => { room.setAuto(!subbed()); refresh(); } }, '託管'), icon('menu', '選單', menu)),
    h('div', { class: 'players' }, u.s.players.map((p, i) => h('button', { type: 'button', class: 'player', 'data-p': i, style: `--ink:${INKS[i]}`, onclick: () => who(i) }))),
    h('div', { class: 'bwrap' }),
    h('div', { class: 'panel', tabindex: -1, role: 'region', 'aria-label': '操作' }), h('p', { class: 'sr', role: 'status' }),
    h('div', { class: 'log' }, h('div', {}, h('h2', {}, '紀錄'), h('ol', {})))));
  $('.bwrap').append(board.mount(u.s)); tools(); paintLink(); board.play(u);
}
function tools() {
  $('.i-sound')?.classList.toggle('off', muted());
  const b = $('.auto'); if (b) { b.hidden = !canAuto(); b.setAttribute('aria-pressed', String(subbed())); }
}
function menu() {
  const speed = typeof room.setSpeed === 'function' && room.isHost;
  sheet('選單', h('div', { class: 'menu' },
    canAuto() && seg('託管', [[false, '自己玩'], [true, '電腦代打']], subbed(), v => { room.setAuto(v); refresh(); }),
    seg(room.isHost ? '演出速度' : '演出速度（房主決定）', [[1, '正常'], [1.6, '快'], [2.5, '飛快']], room.cfg.speed, v => { save({ speed: v }); room.setSpeed(v); }, !speed),
    seg('音效', [[true, '開'], [false, '關']], !muted(), v => { if (v === muted()) toggleMute(); tools(); }),
    h('div', { class: 'row' }, btn('紀錄', () => sheet('紀錄', h('ol', { class: 'logs' }, ui.log.map(t => h('li', {}, t))))), btn('規則與技能', help)),
    h('div', { class: 'row' }, room.code && btn('複製邀請連結', copy), btn('離開這一局', confirmLeave))));
}
// 地圖特殊規則目前的狀況，放在最上面那一行
function ruleNow(v, m) {
  const R = m.rule, at = i => m.tiles[i].name, k = R.every > 1 ? R.every : 0, nx = k && v.round + k - ((v.round - 1) % k), soon = nx && nx <= v.rounds && `第 ${nx} 回合`;
  switch (R.id) {
    case 'market': return v.market >= 0 && `${R.t}在${at(v.market)}`;
    case 'bloom': return `${R.t}在${GROUPS[bloomGroup(v)].map(at).join('、')}`;
    case 'surge': return surge(v) > 1 && `房價 ×${surge(v).toFixed(2)}`;
    case 'gold': return v.gold >= 0 ? `${R.t}在${at(v.gold)}` : soon && `${soon}${R.v}${R.t}`;
    case 'oil': return soon && soon + R.v;
    case 'stock': return (v.stock ?? 1) !== 1 && `起點薪水 ×${v.stock}`;
    case 'storm': return v.storm >= 0 && `${R.t}將掃過${SIDES[v.storm]}`;
    case 'wave': return soon && soon + R.t;
  }
}
const states = (p, x) => [x.away ? '代打中' : !x.ai && x.id && !x.online && '離線代打', p.jail > 0 && '受困', p.fly && '可直達', p.free && '已殺價', p.cards.pass > 0 && `免費券 ${p.cards.pass}`, p.cards.half > 0 && `半價券 ${p.cards.half}`].filter(Boolean);
function players(v) {
  if (!$('.players')) return; const m = MAPS[v.map], lost = room.hostLost, rule = ruleNow(v, m), now = !lastCall(v) ? [rule, m.name] : rule ? ['末班車', rule] : ['末班車 ×1.5', m.name];
  $('.round').replaceChildren(h('b', { class: lost ? 'lost' : '' }, lost ? '房主斷線，正在交接' : `第 ${Math.min(v.round, v.rounds)} / ${v.rounds} 回合`), h('small', {}, now.filter(Boolean).join('・')));
  v.players.forEach((p, i) => {
    const e = $(`.player[data-p="${i}"]`), x = room.seats[i] || {}; if (!e) return;
    const c = CHAR[p.char], cost = c.active.cost, tags = p.out ? [] : states(p, x), total = brief(worth(v, i)), key = JSON.stringify([p.name, p.cash, p.energy, p.out, tags, total, i === room.seat, x.ai]);
    e.classList.toggle('now', v.turn === i); e.classList.toggle('out', p.out); if (e.dataset.key === key) return; e.dataset.key = key;
    const keepers = [...e.querySelectorAll('.float,.talk')];
    e.replaceChildren(h('span', { class: 'face' }, pic(p.char, INKS[i]), tags[0] && h('small', { class: 'flag' }, tags[0])), h('span', { class: 'info' },
      h('span', { class: 'pn' }, h('i', {}, MARKS[i]), p.name, i === room.seat && h('em', {}, '你'), x.ai && h('small', { class: 'ai' }, '電腦')),
      h('b', { class: 'cash' + (p.cash > 10000 ? ' long' : '') }, p.out ? '破產' : wan(p.cash)),
      h('span', { class: 'en', role: 'img', title: `體力 ${p.energy}，技能需要 ${cost}`, 'aria-label': `體力 ${p.energy}，技能需要 ${cost}` }, Array.from({ length: MAX_ENERGY }, (_, k) => h('i', { class: (k < p.energy ? 'f' : '') + (k === cost - 1 ? ' need' : '') }))),
      h('span', { class: 'tags' }, !p.out && h('small', {}, `總值 ${total}`), tags.map(t => h('small', { class: 'st' }, t)))), ...keepers);
  });
}
function who(i) {
  const v = board.v, p = v.players[i], c = CHAR[p.char], o = propsOf(v, i), t = threatsOf(v, i);
  peek(`${p.name}・${c.name}`, h('p', {}, `名下 ${o.length} 處地產，現金 ${wan(p.cash)}。`, !p.out && t.length > 0 && `只差${MAPS[v.map].tiles[t[0].i].name}就獲勝。`), states(p, room.seats[i] || {}).length > 0 && h('p', {}, states(p, room.seats[i] || {}).join('、')), skillRows(c));
}

// ── 決策要用的數字 ──
const patch = (s, i, t) => ({ ...s, tiles: s.tiles.map((x, k) => (k === i ? { dark: 0, ...t } : x)) }); // 假設第 i 格變成 t
const due = (s, p, i) => { const t = s.tiles[i]; if (!t || t.o === p) return 0; const v = toll(s, i); return s.players[p].free ? Math.ceil(v / 4) : v; }; // 停在那格要付多少
const spot = (s, n) => (s.players[s.pending.p].pos + n) % N;
function edge(s, p, i) { // 拿下第 i 格有什麼特別意義
  if (threatsOf(s, p).some(t => t.i === i)) return '拿下就獲勝';
  const q = alive(s).find(k => k !== p && threatsOf(s, k).some(t => t.i === i)); if (q !== undefined) return `擋下${s.players[q].name}`;
  const g = MAPS[s.map].tiles[i].group; return g !== undefined && GROUPS[g].every(k => k === i || s.tiles[k]?.o === p) ? '湊齊同色組' : '';
}
function effect(s, p, i) { // 停在那格會發生什麼
  const d = MAPS[s.map].tiles[i], t = s.tiles[i], v = due(s, p, i);
  if (d.price !== undefined) return v ? `要付 ${brief(v)}` : !t ? `空地 ${brief(landPrice(s, i))}` : t.o !== p ? '停電，不用付' : t.l < 4 && d.kind === 'city' ? '自己的，可加蓋' : '自己的';
  return { start: `領 ${brief(SALARY * (s.stock ?? 1))}`, jail: '會受困', fest: '可辦慶典', station: '下回合直達', chance: '抽機會卡', tax: '繳現金 10%' }[d.kind];
}
function choice(s, x, how) { // 選單裡的一個選項：名稱、數字、排序用的分數
  const me = s.pending.p, m = MAPS[s.map];
  if (how === 'total') { const i = spot(s, x); return { t: String(x), lv: m.tiles[i].name, sub: effect(s, me, i), bad: due(s, me, i) > 0, v: -x }; }
  if (how === 'fly') return { t: m.tiles[x].name, sub: effect(s, me, x), bad: due(s, me, x) > 0, v: 0 };
  if (how === 'opp') { const p = s.players[x], n = threatsOf(s, x).length; return { mark: x, t: p.name, flag: n > 0 && '差一格獲勝', sub: `總值 ${brief(worth(s, x))}，在${m.tiles[p.pos].name}`, v: worth(s, x) + n * 1e7 }; }
  const t = s.tiles[x], d = m.tiles[x], city = d.kind === 'city', now = toll(s, x), at = q => toll(patch(s, x, { ...t, dark: 0, ...q }), x), base = { mark: t.o, t: d.name, lv: city ? LEVEL_NAMES[t.l] : '景點' };
  const from = b => ({ sub: `過路費 ${t.dark ? '停電' : brief(now)} → ${brief(b)}`, v: Math.abs(b - now) });
  switch (how) {
    case 'up': return { ...base, lv: `${LEVEL_NAMES[t.l]}→${LEVEL_NAMES[t.l + 1]}`, ...from(at({ l: t.l + 1 })) };
    case 'down': return { ...base, lv: `${LEVEL_NAMES[t.l]}→${LEVEL_NAMES[t.l - 1]}`, ...from(at({ l: t.l - 1 })) };
    case 'fest': { const n = (s.festN || 0) + 1, b = toll({ ...patch(s, x, { ...t, dark: 0 }), fest: { i: x, m: Math.min(4, 1 + n) } }, x); return { ...base, ...from(b), v: b }; }
    case 'buy': return { ...base, flag: edge(s, me, x), sub: `花 ${brief(takeoverCost(s, x, CHAR.banker.active.v))} / 過路費 ${brief(at({ o: me }))}`, v: at({ o: me }) + (edge(s, me, x) ? 1e7 : 0) };
    case 'sell': { const g = sellValue(s, x), ok = s.players[me].cash + g >= s.pending.amt; return { ...base, flag: ok && '夠付', sub: `賣 ${brief(g)} / 過路費 ${brief(now)}`, v: ok ? 1e7 - g : g }; }
    default: return { ...base, sub: `過路費 ${brief(now)}`, v: now };
  }
}
const luck = P => Math.round((P.char === 'conductor' ? CHAR.conductor.passive.v : LUCK) * 100); // 力道會中的機率
const HOW = { builder: 'up', idol: 'fest', thief: 'down', hacker: 'dark', banker: 'buy', taoist: 'opp', conductor: 'total', upgrade: 'up', quake: 'down', fest: 'fest' };

// ── 操作面板 ──
function send(a) {
  const s = room.state, q = s.pending;
  if (!ui.open || ui.sent !== null || s.n !== ui.asked || (a.type !== 'roll' || q?.again) && performance.now() - ui.at < 250) return; // 畫面還停在上一題，或剛換題就按到，多半是連點
  pick = null; ui.dest = undefined; ui.sent = room.state.n; ui.key = ''; ui.open = false; unpeek(); board.setTargets(null); board.setReach(); put('…'); room.play(a);
  if (room?.isHost && ui.sent !== null) { ui.sent = null; panel(); } // 沒被接受，把選項還給玩家
}
// 我還沒按，這一題就過了（想太久被代打，或剛開託管）：選到一半的目標作廢，馬上換掉畫面，免得按到過期的按鈕
function moot(u) {
  if (!ui.open) return; const late = u.ev.some(e => e.t === 'timeout' && e.p === room.seat);
  ui.open = false; pick = null; ui.dest = undefined; ui.key = ''; board.setTargets(null); board.setReach(); put(late ? '想太久了，這一步由電腦代打' : '…');
}
// 換掉面板內容。數字鍵依序對應各個按鈕，焦點留在面板裡
function put(q, ...kids) { // 第一個 em 是提示標籤，放在題目旁邊
  const el = $('.panel'), a = document.activeElement, had = el.contains(a), k = a?.dataset?.k, at = el.querySelector('.picks')?.scrollTop; let n = 0;
  el.replaceChildren(h('div', { class: 'head' }, h('p', { class: 'q' }, q), kids.find(k => k?.tagName === 'EM'), h('span', { class: 'clock' })), ...kids.filter(k => k && k.tagName !== 'EM'));
  el.querySelectorAll('button:not([data-go]):not([data-esc])').forEach(b => { b.dataset.n ??= ++n; if (b.dataset.n <= 9 && !b.disabled && b.dataset.n !== b.dataset.x) b.append(h('kbd', { 'aria-hidden': 'true' }, b.dataset.n)); });
  if (had) (k && el.querySelector(`[data-k="${k}"]:not(:disabled)`) || el).focus({ preventScroll: true });
  if (at) { const e = el.querySelector('.picks'); if (e) e.scrollTop = at; } clock();
}
const facts = list => h('dl', { class: 'facts' }, list.map(([k, v, bad]) => h('div', { class: bad ? 'bad' : '' }, h('dt', {}, k), h('dd', {}, v))));
const flag = t => t && h('em', { class: 'hint1' }, t);
function panel() {
  const el = $('.panel'), s = room.state, q = s?.pending; if (!el || !s || board.busy && board.queue.length) return;
  const mine = q && q.p === room.seat, manual = mine && !subbed(); ui.auto = subbed();
  if (manual && ui.sent === s.n) return;
  if (manual && ui.asked !== s.n) { ui.asked = s.n; ui.at = performance.now(); ui.key = ''; pick = null; ui.dest = undefined; if (q.type === 'roll' && !q.again) { sfx('turn'); if (dlg?.open) dlg.prepend(btn('輪到你了，回到棋盤', closeSheet, 'main back')); } if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(30); }
  // 房主每 3 秒會廣播一次名單，內容沒變就不重畫，免得按到一半按鈕被換掉
  const key = JSON.stringify([s.n, !!s.win, manual, room.auto, ui.auto, room.seat, room.isHost, ui.aim, ui.dest, pick && [pick.how, pick.sel]]); if (ui.key === key && el.firstChild) return; ui.key = key;
  board.setTargets(null); board.setReach();
  if (s.win) return put('本局結束', h('div', { class: 'row' }, btn('看結算', () => result(s), 'main'), room.isHost && btn('再來一局', () => room.again())));
  if (!q) return;
  if (!manual) return idle(s, q);
  ui.open = true;
  const P = s.players[q.p], m = MAPS[s.map], T = i => m.tiles[i].name;
  if (q.type === 'pick') pick ??= { forced: true, how: HOW[q.why], list: q.list, title: { fest: `${m.fest}要辦在哪？`, quake: '要拆哪一座？', upgrade: '哪一座要加蓋？' }[q.why], ok: { fest: '辦在這裡', quake: '拆這座', upgrade: '加蓋這座' }[q.why], go: i => send({ type: 'pick', i }) };
  if (q.type === 'sell') pick ??= { forced: true, how: 'sell', list: q.list, title: `要付 ${wan(q.amt)}，還差 ${wan(q.amt - P.cash)}`, sub: '選要賣掉的地產。', ok: '賣掉', go: i => send({ type: 'sell', i }), extra: () => btn('幫我選', () => send({ type: 'auto' }), 'alt') };
  $('.sr').textContent = ''; const tell = t => { $('.sr').textContent = t; return t; };
  if (pick) return tell(pick.title), targeting(s);
  switch (q.type) {
    case 'roll': {
      const c = CHAR[P.char], ok = canSkill(s, q.p), short = c.active.cost - P.energy; ui.aim ??= 'mid'; markReach(s);
      const worst = k => { let v = 0; for (let n = AIMS[k][0]; n <= AIMS[k][1]; n++) v = Math.max(v, due(s, q.p, spot(s, n))); return v; }, any = Object.keys(AIMS).some(worst);
      const tot = P.total && spot(s, P.total);
      put(tell(P.jail ? `受困中，擲出雙數就能脫困（剩 ${P.jail} 回合）` : q.again ? '擲出雙數，再擲一次' : '輪到你了'),
        P.total ? h('p', { class: 'note' }, `這次會擲出 ${P.total} 點，停在${T(tot)}：${effect(s, q.p, tot)}。`)
          : !P.jail && h('div', { class: 'aim', role: 'group', 'aria-label': '力道' }, [['low', '輕輕丟'], ['mid', '普通'], ['high', '用力丟']].map(([k, t]) => { const v = worst(k); return h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(ui.aim === k), onclick: () => { ui.aim = k; panel(); } }, t, h('small', {}, AIMS[k].join('–') + ' 點'), h('small', { class: v ? 'pay' : 'safe' }, !v ? '不用付' : v > P.cash ? `現金不夠 ${brief(v)}` : `最貴 ${brief(v)}`)); })),
        !P.total && !P.jail && h('p', { class: 'note tip' }, any ? [h('i', { class: 'red' }, '7'), '要付過路費', h('i', { class: 'yel' }, '7'), `瞄準的範圍，${luck(P)}% 會中`] : `丟幾點都不用付過路費。力道有 ${luck(P)}% 會中。`),
        h('div', { class: 'acts' }, btn('擲骰子', () => send({ type: 'roll', aim: ui.aim }), 'main', { 'data-go': true, 'data-k': 'go' }),
          h('button', { type: 'button', class: 'btn skill', 'data-n': 4, disabled: !ok, onclick: () => { if (c.active.target === 'none') return send({ type: 'skill', x: null }); pick = { how: HOW[c.id], list: skillTargets(s, q.p), title: c.active.name, sub: c.active.desc, ok: `確定${c.active.name}`, go: x => send({ type: 'skill', x }) }; panel(); } },
            h('b', {}, c.active.name), h('small', {}, s.usedSkill ? '這回合已經用過' : short > 0 ? `還差 ${short} 點體力` : ok ? c.active.desc : '現在沒有可用的目標')),
          P.jail > 0 && btn(`付 ${BAIL} 萬脫困`, () => send({ type: 'bail' }), '', { disabled: P.cash < BAIL, 'data-n': 5 })));
      if (!store.get('tips')) tips(m); break;
    }
    case 'fly': {
      const no = btn('不去了，照常擲骰', () => send({ type: 'pass' }), '', ui.dest === undefined ? {} : { 'data-esc': true });
      if (P.cash < FARE) { put(tell(`交通費要 ${FARE} 萬，現金不夠。`), no); break; }
      board.setTargets(m.tiles.map((_, i) => i).filter(i => ui.dest === undefined ? i !== P.pos : i === ui.dest));
      if (ui.dest !== undefined) { put(tell(`前往${T(ui.dest)}？`), facts([['停在那裡', effect(s, q.p, ui.dest), due(s, q.p, ui.dest) > 0], ['交通費', `${FARE} 萬`], ['經過起點', ui.dest <= P.pos ? `領 ${brief(SALARY * (s.stock ?? 1))}` : '不會']]), h('div', { class: 'row' }, btn('出發', () => send({ type: 'fly', i: ui.dest }), 'main', { 'data-go': true }), btn('再想想', () => { ui.dest = undefined; panel(); }, '', { 'data-esc': true }))); break; }
      const own = propsOf(s, q.p), top = l => l.sort((a, b) => landPrice(s, b) - landPrice(s, a))[0], city = i => m.tiles[i].kind === 'city';
      const quick = [top(m.tiles.flatMap((d, i) => (d.price !== undefined && !s.tiles[i] && landPrice(s, i) <= P.cash - FARE ? [i] : []))), top(own.filter(i => city(i) && s.tiles[i].l < 4)), own.length > 0 && CORNER.FEST, CORNER.START].filter(i => i !== undefined && i !== false && i !== P.pos);
      put(tell(`從${m.station}出發，付 ${FARE} 萬到任何一格`), h('p', { class: 'note sub' }, '點棋盤上的格子，或從這裡選：'), h('div', { class: 'picks' }, quick.map(i => option(s, i, 'fly', () => { ui.dest = i; panel(); }))), no); break;
    }
    case 'buy': {
      const d = m.tiles[q.i], city = d.kind === 'city', f = q.from < 0 && edge(s, q.p, q.i);
      put(tell(q.from < 0 ? `要買下${T(q.i)}嗎？` : q.opts[0].l === 4 ? `在${T(q.i)}蓋地標「${d.mark}」？` : `要加蓋${T(q.i)}嗎？`), flag(f),
        h('div', { class: 'opts' }, q.opts.map(o => h('button', { type: 'button', disabled: o.c > P.cash, onclick: () => send({ type: 'buy', l: o.l }) }, h('b', {}, city ? LEVEL_NAMES[o.l] : '買下景點'), h('span', {}, `${wan(o.c)}`), h('small', {}, `過路費 ${brief(toll(patch(s, q.i, { o: q.p, l: o.l }), q.i))}`)))),
        h('p', { class: 'note' + (P.laps < 1 && city ? '' : ' sub') }, P.laps < 1 && city ? '第一圈最多蓋到民宿，經過起點後開放。' : q.opts[0].l === 4 ? '地標不能被收購，也不會被拆。' : `手上現金 ${wan(P.cash)}。`), btn('不要', () => send({ type: 'pass' }))); break;
    }
    case 'toll': put(tell(`${T(q.i)}要收 ${wan(q.amt)}過路費`), facts([['照付後剩', q.amt > P.cash ? '現金不夠' : brief(P.cash - q.amt), q.amt > P.cash], ['免費券', `${P.cards.pass} 張`], ['半價券', `${P.cards.half} 張`]]),
      h('div', { class: 'row' }, P.cards.pass > 0 && btn('用免費券', () => send({ type: 'card', id: 'pass' }), 'alt'), P.cards.half > 0 && btn(`半價付 ${brief(Math.ceil(q.amt / 2))}`, () => send({ type: 'card', id: 'half' }), 'alt'), btn(`照付 ${brief(q.amt)}`, () => send({ type: 'pay' })))); break;
    case 'takeover': {
      const g = GROUPS[m.tiles[q.i].group];
      put(tell(`要用 ${wan(q.c)}收購${T(q.i)}（${LEVEL_NAMES[s.tiles[q.i].l]}）嗎？`), flag(edge(s, q.p, q.i)), facts([['收購後過路費', brief(toll(patch(s, q.i, { ...s.tiles[q.i], o: q.p }), q.i))], ['同色組', `${g.filter(i => i === q.i || s.tiles[i]?.o === q.p).length} / ${g.length}`], ['付完剩', brief(P.cash - q.c)]]),
        h('div', { class: 'row' }, btn('收購', () => send({ type: 'takeover' }), 'main'), btn('不要', () => send({ type: 'pass' })))); break;
    }
  }
}
function idle(s, q) {
  ui.auto = subbed(); ui.open = false;
  const me = mySeat(s), P = s.players[q.p], gone = room.seat >= 0 && !me, wait = q.p === room.seat ? '快輪到你了' : [h('span', { style: `color:${INKS[q.p]}` }, MARKS[q.p]), ` 等 ${P.name} 出手…`];
  put(ui.auto && me ? (room.auto ? '電腦代打中' : '你一陣子沒出手，電腦先代打') : gone ? '你已經破產，正在觀戰' : wait,
    ui.auto && me && btn('換我自己來', () => { room.setAuto(false); refresh(); }, 'main', { 'data-go': true }),
    gone && room.isHost && !room.code && btn('不看了，再來一局', () => room.again()),
    h('ol', { class: 'recent', 'aria-hidden': 'true' }, ui.log.slice(0, 8).map(t => h('li', {}, t))));
}
// 輪到自己擲骰時，標出每個點數會停在哪、要不要付錢；受困時只有雙數走得了
function markReach(s, all = false) {
  const p = s.pending.p, P = s.players[p], sums = P.total ? [P.total] : Array.from({ length: 11 }, (_, k) => k + 2).filter(n => !P.jail || n % 2 === 0), [lo, hi] = AIMS[ui.aim ?? 'mid'];
  board.setReach(P.pos, sums, n => (typeof all === 'number' ? n === all : all || P.jail || P.total || (n >= lo && n <= hi)), i => due(s, p, i));
}
function option(s, x, how, go) {
  const c = choice(s, x, how), total = how === 'total';
  return h('button', { type: 'button', class: 'pick1', 'data-k': 'x' + x, ...(total ? { 'data-n': x, 'data-x': x } : {}), onclick: go }, h('b', {}, c.mark !== undefined && h('i', { style: `color:${INKS[c.mark]}` }, MARKS[c.mark]), c.t, c.lv && h('span', {}, c.lv), c.flag && h('em', {}, c.flag)), h('small', { class: c.bad ? 'pay' : '' }, c.sub));
}
function targeting(s) {
  const how = pick.how, tile = how !== 'opp' && how !== 'total', back = () => { if (pick.sel !== undefined) pick.sel = undefined; else pick = null; panel(); };
  const esc = t => btn(t, back, 'small', { 'data-esc': true });
  if (how === 'total') markReach(s, pick.sel ?? true); else if (tile) board.setTargets(pick.sel === undefined ? pick.list : [pick.sel]);
  if (pick.sel !== undefined) return put(pick.title, pick.sub && h('p', { class: 'note sub' }, pick.sub), h('div', { class: 'picks one' }, option(s, pick.sel, how, back)), h('div', { class: 'row' }, btn(pick.ok, () => pick.go(pick.sel), 'main', { 'data-go': true }), btn('重選', back, '', { 'data-esc': true })));
  const list = [...pick.list].sort((a, b) => choice(s, b, how).v - choice(s, a, how).v);
  put(pick.title, pick.sub && h('p', { class: 'note sub' }, pick.sub), h('div', { class: 'picks' + (how === 'total' ? ' nums' : '') }, list.map(x => option(s, x, how, () => pick.go(x)))), (!pick.forced || pick.extra) && h('div', { class: 'row' }, pick.extra?.(), !pick.forced && btn('取消', back, '', { 'data-esc': true })));
}
function tileClick(i, keyboard) {
  const s = room.state, q = s?.pending;
  if (q && q.p === room.seat && !subbed() && !board.busy && ui.sent === null) { // 棋盤格子小，容易點錯，先選起來再按確定
    if (pick) { const x = pick.how === 'total' ? pick.list.find(n => spot(s, n) === i) : pick.how !== 'opp' && pick.list.includes(i) ? i : undefined; if (x !== undefined) { pick.sel = x; return panel(); } }
    if (q.type === 'fly' && i !== s.players[q.p].pos && s.players[q.p].cash >= FARE) { ui.dest = i; return panel(); }
  }
  if (note?.tile === i) return unpeek();
  peek(MAPS[board.v.map].tiles[i].name, tileInfo(i)); note.tile = i; if (keyboard) { note.from = board.tiles[i]; $('.x', note.el).focus(); }
}
// 格子與玩家的說明放在棋盤中間，不蓋住操作面板，輪到自己時照樣能擲骰
let note = null;
function unpeek() { const n = note; note = null; n?.el.remove(); n?.from?.focus({ preventScroll: true }); }
function peek(title, ...kids) {
  unpeek(); const el = h('section', { class: 'peek', role: 'region', 'aria-label': title }, h('header', {}, h('h2', {}, title), h('button', { type: 'button', class: 'x', 'aria-label': '關閉', onclick: unpeek }, '×')), ...kids);
  note = { el }; board.el.append(el);
}
function tips() { // 第一次玩才出現，看過就不再顯示
  store.set('tips', 1);
  peek('先知道三件事', h('ol', { class: 'tips' },
    h('li', {}, '停在空地可以買。別人停到你的地，要付你過路費。'),
    h('li', {}, '棋盤邊的數字是各點數會停的格子，', h('b', {}, '紅底'), '要付錢。先選力道再擲。'),
    h('li', {}, '拿下一整排、四個景點或三個色組，馬上獲勝。')), btn('知道了', unpeek, 'alt'));
}
function tileInfo(i) {
  const v = board.v, m = MAPS[v.map], d = m.tiles[i], t = v.tiles[i];
  const txt = { start: `每次經過領 ${wan(SALARY * (v.stock ?? 1))}。經過一次之後，就能蓋旅館和飯店。`, jail: `${m.jailText}。停在這裡會受困最多 3 回合，擲出雙數或付 ${BAIL} 萬可以提早離開。`, fest: `把${m.fest}辦在自己的一塊地，過路費加倍，辦越多次倍數越高，最高 4 倍。`, station: `下一回合付 ${FARE} 萬，可以直達任何一格。`, chance: '抽一張機會卡。', tax: '繳交手上現金的 10%。' }[d.kind];
  if (txt) return h('p', {}, txt);
  const now = [v.gold === i && `這裡有${m.rule.t}，第一個停在這裡的人領獎金。`, d.kind === 'city' && t?.l > 0 && t.l < 4 && Math.floor(i / 8) === v.storm && `下一回合${m.rule.t}掃過，房屋會少一層。`, v.fest.i === i && `${m.fest}在這裡，過路費 ×${v.fest.m}。`, v.market === i && `${m.rule.t}在這裡，過路費 ×2。`, t?.dark > 0 && `停電中，還有 ${t.dark} 回合收不到過路費。`].filter(Boolean).map(x => h('p', {}, x));
  const own = t ? h('p', {}, h('span', { style: `color:${INKS[t.o]}` }, MARKS[t.o]), ` ${v.players[t.o].name} 的${d.kind === 'city' ? LEVEL_NAMES[t.l] : '景點'}，過路費 ${wan(toll(v, i))}。`) : h('p', {}, '還沒有主人。');
  if (d.kind === 'resort') return h('div', {}, own, ...now, h('p', {}, `售價 ${wan(landPrice(v, i))}。同一人擁有的景點越多，過路費越高；四個全拿直接獲勝。`));
  return h('div', {}, own, ...now, h('p', {}, h('span', { class: 'dot', style: `background:${GROUP_COLORS[d.group]}` }), `同色組：${GROUPS[d.group].map(k => m.tiles[k].name).join('、')}，湊齊後過路費加倍。`),
    h('table', {}, h('thead', {}, h('tr', {}, ['單位：萬', '總造價', '過路費', '收購價'].map(x => h('th', {}, x)))), h('tbody', {}, LEVEL_NAMES.map((n, l) => { const c = patch(v, i, { o: t?.o ?? -1, l }); return h('tr', { class: t?.l === l ? 'cur' : '' }, h('th', {}, l === 4 ? d.mark : n), h('td', {}, brief(invested(v, i, l))), h('td', {}, brief(toll(c, i))), h('td', {}, l === 4 ? '不可' : brief(takeoverCost(c, i)))); }))));
}
function clock() { const e = $('.clock'); if (!e) return; const s = Math.ceil((left - (Date.now() - leftAt)) / 1000); e.textContent = left && s > 0 && s <= 30 ? `${s} 秒` : ''; }
function emotes() { sheet('喊話', h('div', { class: 'chips' }, EMOTES.map((t, k) => btn(t, () => { closeSheet(); if (room.seat >= 0) room.emote(k); }, 'small')))); }
function bubble(i, t) { const c = $(`.player[data-p="${i}"]`); if (!c) return; c.querySelectorAll('.talk').forEach(x => x.remove()); const b = h('span', { class: 'talk' }, t); c.append(b); setTimeout(() => b.remove(), 2600); }

// ── 鍵盤 ──
document.addEventListener('click', e => { if (e.detail && !dlg) document.activeElement?.closest?.('button')?.blur(); }, true); // 滑鼠點過的按鈕不留焦點，接著按 Enter 才會是擲骰
document.addEventListener('keydown', e => {
  const go = e.key === 'Enter' || e.key === ' '; let b = document.activeElement?.closest?.('button,a,input,summary');
  if (go && e.repeat && b?.tagName === 'BUTTON') return e.preventDefault(); // 按住不放不會連續送出
  if (screen !== 'game' || dlg || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (e.key === 'Escape') { if (note) unpeek(); else $('.panel [data-esc]')?.click(); }
  else if (go && (!b || (b.closest('.aim') && !b.matches(':focus-visible')))) { // 用滑鼠選完力道，按 Enter 就是要擲，不是再選一次
    e.preventDefault(); $('.panel [data-go]:not(:disabled)')?.click(); }
  else if (/^[1-9]$/.test(e.key)) $(`.panel [data-n="${e.key}"]:not(:disabled)`)?.click();
});

// ── 結算 ──
const WIN = { line: '獨佔一整排', resort: '集滿四大景點', color: '湊滿三個色組', last: '撐到最後一人', worth: '總資產第一' };
function result(s) {
  const rank = s.players.map((p, i) => i).sort((a, b) => (b === s.win.p) - (a === s.win.p) || (s.players[a].out - s.players[b].out) || worth(s, b) - worth(s, a)), w = s.players[s.win.p], st = s.players.every(p => p.st);
  const best = st ? rank.reduce((a, i) => (s.players[i].st.top > s.players[a].st.top ? i : a)) : 0, top = st && s.players[best].st;
  sheet(null, h('div', { class: 'result', style: `--ink:${INKS[s.win.p]}` }, pic(w.char, INKS[s.win.p], 'pic huge'), h('h2', { tabindex: -1, autofocus: true }, `${w.name} 獲勝`), h('p', { class: 'why' }, WIN[s.win.kind]),
    h('table', { class: 'rank' }, h('thead', {}, h('tr', {}, ['玩家', '總資產', ...(st ? ['收過路費', '付過路費'] : [])].map(t => h('th', {}, t)))),
      h('tbody', {}, rank.map(i => { const p = s.players[i]; return h('tr', {}, h('th', {}, h('span', { style: `color:${INKS[i]}` }, MARKS[i]), ' ' + p.name), h('td', {}, p.out ? '破產' : brief(worth(s, i))), st && h('td', {}, brief(p.st.got)), st && h('td', {}, brief(p.st.paid))); }))),
    top?.top > 0 && h('p', { class: 'top1' }, '最貴的一次：', h('b', {}, `${s.players[best].name}在${MAPS[s.map].tiles[top.topI]?.name ?? ''}收了 ${wan(top.top)}`)),
    s.hist?.length > 2 && history1(s),
    h('div', { class: 'row' }, room.isHost ? btn('再來一局', () => { closeSheet(); room.again(); }, 'main') : h('p', { class: 'note' }, '等房主開下一局…'), btn('回首頁', () => { closeSheet(); home(); }))));
}
function history1(s) { // 資產走勢：滑過或按住可看每一回合的數字，下面有同樣內容的表格
  const names = s.players.map(p => p.name), W = Math.min(480, innerWidth - 24) - 40, c = trend(s.hist, names, W, 190, brief), box = h('div', { class: 'plot', html: c.svg }), hair = $('.hair', box), n = c.n;
  const when = k => (k === 0 ? '開局' : k === n ? '結束' : `第 ${k + 1} 回合`), read = h('p', { class: 'read' }, '滑過圖可看各回合的數字');
  const mark = i => h('i', { style: `color:${INKS[i]}` }, MARKS[i]);
  const at = e => { const b = box.getBoundingClientRect(), k = Math.max(0, Math.min(n, Math.round(((e.clientX - b.left) * W / b.width - c.L) / (c.R - c.L) * n))); hair.removeAttribute('hidden'); hair.setAttribute('transform', `translate(${c.x(k)} 0)`); read.replaceChildren(h('b', {}, when(k)), ...names.map((_, i) => h('span', {}, mark(i), s.hist[k][i] ? brief(s.hist[k][i]) : '破產'))); };
  box.addEventListener('pointermove', at); box.addEventListener('pointerdown', at);
  return h('div', { class: 'recap' }, h('h3', {}, '資產走勢', h('small', {}, '沒寫「億」的單位是萬')), box, read, h('details', {}, h('summary', {}, '看數字'), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '時間'), names.map((t, i) => h('th', {}, mark(i), t)))), h('tbody', {}, s.hist.map((row, k) => h('tr', {}, h('th', {}, when(k)), row.map(v => h('td', {}, v ? brief(v) : '破產')))))))));
}
// ───────── 對話框 ─────────
let dlg = null;
function closeSheet() { dlg?.close(); dlg?.remove(); dlg = null; }
function sheet(title, ...kids) {
  closeSheet(); const d = dlg = h('dialog', { class: 'sheet', onclick: e => { if (e.target === d) closeSheet(); }, onclose: () => { if (dlg === d) { d.remove(); dlg = null; } }, 'aria-label': title || '結算' }, title && h('header', {}, h('h2', { tabindex: -1, autofocus: true }, title), h('button', { type: 'button', class: 'x', 'aria-label': '關閉', onclick: closeSheet }, '×')), ...kids);
  document.body.append(d); d.showModal();
}
function confirmLeave() { sheet('離開這一局？', h('p', {}, room.code ? '離開後由電腦接手你的位置，用同一個房號可以再回來。' : '這局進度不會保留。'), h('div', { class: 'row' }, btn('離開', () => { closeSheet(); home(); }, 'main'), btn('繼續玩', closeSheet))); }
function help() {
  const here = MAPS[board?.v.map || room?.cfg.map || prefs.map];
  sheet('怎麼玩', h('div', { class: 'help' },
    h('p', {}, '擲骰前進，停在沒人的城市就能買下來蓋房子。別人踩到要付過路費，付完還可以加價收購那座城市。'),
    h('h3', {}, '獲勝方法'), h('ul', {}, ['對手全部破產', '獨佔棋盤的任一整排', '集滿四個景點', '湊滿三個完整色組', '回合結束時總資產最高'].map(x => h('li', {}, x))),
    h('h3', {}, '小技巧'), h('ul', {}, [`擲骰前選力道，${LUCK * 100}% 機率落在你要的範圍。`, '蓋到飯店後再踩一次，就能蓋不會被收購的地標。', '每回合恢復 1 點體力，付過路費再多 1 點，存夠就能放技能。', '擲出雙數可以再擲一次，連三次會受困。', '先走的人先挑地，所以第二位起手有 1 張半價券，第三、四位有 2 張。', '輪到你時，棋盤上的 2 到 12 就是各點數會停的格子：紅底方塊要付過路費，黃色是目前力道瞄準的範圍。', '可以用鍵盤玩：Enter 或空白鍵擲骰，數字鍵選選項，Esc 取消或關閉視窗。', '過路費以總造價計算：空地 40%、民宿 55%、旅館 70%、飯店 85%、地標 100%。', '最後 5 回合是末班車，過路費 ×1.5。'].map(x => h('li', {}, x))),
    h('h3', {}, '地圖規則'), h('p', {}, h('b', {}, `${here.name}・${here.rule.name}：`), here.rule.desc), h('p', {}, '每張地圖都有自己的規則，選地圖時會寫在下面。'),
    h('h3', {}, '角色技能'), CHARS.map(c => h('div', { class: 'hc' }, pic(c.id), h('div', {}, h('b', {}, c.name), skillRows(c))))));
}

addEventListener('beforeunload', () => { if (room) keep(); });
addEventListener('hashchange', () => { const c = location.hash.slice(1).toUpperCase(); if (/^[2-9A-HJ-NP-Z]{6}$/.test(c) && room?.code !== c) join(c); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && room) room.hello(); });
(async () => {
  const c = location.hash.slice(1).toUpperCase(), ok = /^[2-9A-HJ-NP-Z]{6}$/.test(c), snap = store.get('room3', null, sessionStorage);
  if (snap && Date.now() - snap.at < 36e5 && (snap.code || null) === (ok ? c : null)) {
    const r = newRoom(snap.code), bad = e => { if (room === r) drop(e.reason); }; r.resumed = true; addEventListener('unhandledrejection', bad); setTimeout(() => removeEventListener('unhandledrejection', bad), 8000);
    try {
      if (snap.phase === 'play') { waiting('正在回到對局'); playable(snap.state); r.cb.update({ ev: [], s: snap.state, left: 0, reset: true }); } else waiting('正在回到房間');
      await r.resume(snap); if (room === r) keep();
    } catch (e) { if (room === r) drop(e); }
    return;
  }
  if (ok) return prefs.name ? join(c) : invited(c);
  home();
})();
// 存下來的進度可能是舊版或壞掉的。先拿一份複本讓電腦試走幾步，走不動就別接回去
function playable(s) { s = structuredClone(s); for (let k = 0; k < 24 && !s.win; k++) apply(s, chooseAction(s, 'normal')); }
function drop(e) { console.error(e); const c = room?.code; closeRoom(false); if (c) invited(c); else home(); toast('上次的進度接不回來，請重新開始'); }
function invited(c) { home(); history.replaceState(null, '', '#' + c); $('#code').value = c; $('#name').focus(); toast('輸入名字後按「加入」'); }
