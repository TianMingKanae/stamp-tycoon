import { MAPS, MAP_IDS, GROUP_COLORS, GROUPS } from './maps.js';
import { CHARS, CHAR } from './characters.js';
import { toll, canSkill, skillTargets, landPrice, invested, sellValue, takeoverCost, worth, propsOf, surge, lastCall, bloomGroup, LEVEL_NAMES, SALARY, BAIL, FARE, MAX_ENERGY, AIMS } from './engine.js';
import { AI_LEVELS } from './ai.js';
import { Room, newCode, EMOTES } from './room.js';
import { openRelay } from './relay.js';
import { Board, wan, brief } from './board.js';
import { INKS, MARKS, ICON, avatar, mapShape, mapStamp } from './art.js';
import { sfx, muted, toggleMute } from './sfx.js';
import { h, $, toast, store, ticker } from './dom.js';

const app = $('#app'); let room = null, board = null, screen = '', stopTick = null, pick = null, ui = {}, left = 0, leftAt = 0;
const myId = store.get('id', null, sessionStorage) || [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(16).padStart(2, '0')).join('');
store.set('id', myId, sessionStorage);
const prefs = { name: '', char: 'granny', map: 'tw', rounds: 25, level: 'normal', speed: 1, ...store.get('prefs', {}) };
if (!CHAR[prefs.char]) prefs.char = 'granny'; if (!MAPS[prefs.map]) prefs.map = 'tw';
const save = p => { Object.assign(prefs, p); store.set('prefs', prefs); };
const pic = (id, ink, cls = 'pic') => h('span', { class: cls, html: avatar(id, ink) });
const btn = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...extra }, label);
const seg = (label, opts, val, on, off) => h('fieldset', { class: 'seg', disabled: off }, h('legend', {}, label), h('div', {}, opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === val), onclick: () => on(v) }, t))));
function theme(id) {
  const t = MAPS[id].theme, r = document.documentElement.style; for (const k in t) r.setProperty('--' + k, t[k]);
  $('meta[name=theme-color]').content = t.bg;
}

// ───────── 首頁 ─────────
function home() {
  screen = 'home'; closeRoom(); theme(prefs.map); history.replaceState(null, '', location.pathname);
  const name = h('input', { id: 'name', maxlength: 8, placeholder: '你的名字', value: prefs.name, autocomplete: 'off', onchange: e => save({ name: e.target.value.trim() }) });
  const code = h('input', { id: 'code', maxlength: 6, placeholder: '六碼房號', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': '房號' });
  const go = f => () => { save({ name: name.value.trim() }); f(); };
  app.replaceChildren(h('section', { class: 'home' },
    h('div', { class: 'stamps' }, MAP_IDS.map(id => h('span', { class: 'st-' + id, html: mapStamp(MAPS[id], MAPS[id].sub) }))),
    h('div', { class: 'intro' },
      h('h1', {}, '蓋章大亨'),
      h('p', { class: 'lead' }, '搭火車環遊台灣、日本、韓國，買城市、蓋地標，用角色技能搶下對手的地盤。'),
      h('label', { for: 'name' }, '名字'), name,
      btn('單人對電腦', go(solo), 'main'), btn('開房間找朋友', go(create), 'alt'),
      h('form', { class: 'join', onsubmit: e => { e.preventDefault(); const c = code.value.trim().toUpperCase(); if (!/^[2-9A-HJ-NP-Z]{6}$/.test(c)) return toast('房號是六碼英文或數字'); save({ name: name.value.trim() }); join(c); } }, code, btn('加入', null, '', { type: 'submit' })),
      h('button', { type: 'button', class: 'link', onclick: help }, '怎麼玩'))));
}
const me = () => ({ id: myId, name: prefs.name || '旅客', char: prefs.char });
const cfg = () => ({ map: prefs.map, rounds: prefs.rounds, level: prefs.level, speed: prefs.speed });
function closeRoom(say = true) { stopTick?.(); stopTick = null; if (room && say) room.leave(); room = null; board = null; pick = null; store.del('room2', sessionStorage); }
function newRoom(code) {
  closeRoom();
  const r = room = new Room({ me: me(), code, openRelay: code ? openRelay : null, cb: {
    room: () => { if (room === r) { keep(); refresh(); } },
    update: u => { if (room !== r) return; keep(); if (screen !== 'game' || u.reset) game(u); else board.play(u); left = u.left; leftAt = Date.now(); },
    emote: (i, k) => bubble(i, EMOTES[k]),
    status: n => { r.links = n; paintLink(); },
    error: k => { if (room === r) failed(k, code); },
  } });
  stopTick = ticker(250, () => { r.tick(); clock(); });
  if (code) history.replaceState(null, '', '#' + code);
  return r;
}
const keep = () => { if (room.hostId || room.state || room.waitHost) store.set('room2', room.snapshot(), sessionStorage); };
async function solo() { const r = newRoom(null); await r.host(cfg()); }
async function create() { waiting('正在開房間'); await newRoom(newCode()).host(cfg()); }
async function join(c) { waiting('正在加入房間 ' + c); await newRoom(c).join(); }
function waiting(t) { screen = 'wait'; app.replaceChildren(h('section', { class: 'waiting' }, h('div', { class: 'train' }), h('p', {}, t + '…'), btn('取消', home))); }
function failed(k, code) {
  closeRoom(); screen = 'wait';
  app.replaceChildren(h('section', { class: 'waiting' }, h('p', {}, k === 'offline' ? '連不上連線服務，請檢查網路後再試一次。' : `找不到房間 ${code}，請確認房號，也確認房主還開著遊戲。`), h('div', { class: 'row' }, btn('再試一次', () => join(code), 'main'), btn('回首頁', home))));
}
function refresh() { if (room.phase === 'lobby') lobby(); else if (screen === 'game') { players(board.v); if (!board.busy) panel(); } }

// ───────── 大廳 ─────────
function lobby() {
  const top = screen === 'lobby' ? scrollY : 0, focus = document.activeElement?.dataset?.k; screen = 'lobby'; board = null;
  const r = room, host = r.isHost, my = r.seats[r.seat], c = r.cfg; theme(c.map);
  if (host) save({ map: c.map, rounds: c.rounds, level: c.level, speed: c.speed });
  const set = p => { r.setCfg(p); }, mine = CHAR[my?.char] || CHARS[0];
  const taken = id => r.seats.some((x, i) => x?.id && i !== r.seat && x.char === id);
  app.replaceChildren(h('section', { class: 'lobby' },
    h('header', {}, btn('離開', home, 'small'), r.code ? h('div', { class: 'code' }, h('span', {}, '房號'), h('b', {}, r.code), btn('複製邀請連結', copy, 'small')) : h('b', {}, '單人對電腦'), h('span', { class: 'net' })),
    h('div', { class: 'cols' },
      h('div', { class: 'left' },
        h('h2', {}, '地圖'),
        h('div', { class: 'maps' }, MAP_IDS.map(id => { const m = MAPS[id]; return h('button', { type: 'button', 'data-k': 'm' + id, disabled: !host, 'aria-pressed': String(id === c.map), onclick: () => set({ map: id }), style: `--sea:${m.theme.sea};--land:${m.theme.land}` }, h('span', { class: 'mini', html: mapShape(id) }), h('b', {}, m.name), h('small', {}, m.rule.name)); })),
        h('p', { class: 'hint' }, h('b', {}, MAPS[c.map].rule.name + '：'), MAPS[c.map].rule.desc),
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
    h('footer', {}, host ? btn('開始遊戲', () => r.start(), 'main', { 'data-k': 'go' }) : h('p', {}, my ? '等房主開始…' : '座位滿了，你可以留下來觀戰'))));
  scrollTo(0, top); if (focus) $(`[data-k="${focus}"]`)?.focus({ preventScroll: true }); paintLink();
}
const skillRows = c => h('dl', {}, h('dt', {}, '被動・' + c.passive.name), h('dd', {}, c.passive.desc), h('dt', {}, `主動・${c.active.name}（${c.active.cost} 體力）`), h('dd', {}, c.active.desc));
async function copy() { const u = location.origin + location.pathname + '#' + room.code; try { await navigator.clipboard.writeText(u); toast('邀請連結已複製'); } catch { prompt('複製這個連結給朋友', u); } }
function paintLink() { const e = $('.net'); if (e && room?.code) { e.textContent = room.links ? '已連線' : '連線中…'; e.classList.toggle('off', !room.links); } }

// ───────── 對局 ─────────
function game(u) {
  screen = 'game'; pick = null; theme(u.s.map); ui = { log: [], floats: [] };
  board = new Board({ onTile: tileClick, onPlayers: players, speed: () => room?.cfg.speed || 1 });
  board.onLog = t => { ui.log.unshift(t); ui.log.length = Math.min(ui.log.length, 40); const e = $('.log ol'); if (e) { e.prepend(h('li', {}, t)); while (e.children.length > 40) e.lastChild.remove(); } };
  board.onFloat = (p, d) => { const c = $(`.player[data-p="${p}"]`); if (!c) return; const f = h('i', { class: 'float ' + (d > 0 ? 'up' : 'down') }, (d > 0 ? '+' : '−') + brief(Math.abs(d))); c.append(f); setTimeout(() => f.remove(), 1200); };
  board.onIdle = x => { if (x.s.win) result(x.s); else panel(); };
  const icon = (k, label, f) => h('button', { type: 'button', class: 'icon i-' + k, 'aria-label': label, title: label, onclick: f, html: ICON[k] });
  app.replaceChildren(h('section', { class: 'game' },
    h('header', { class: 'top' }, h('div', { class: 'round' }), h('span', { class: 'net' }), h('span', { class: 'grow' }), icon('chat', '喊話', emotes), icon('sound', '音效開關', e => { e.currentTarget.classList.toggle('off', toggleMute()); }), icon('help', '規則與技能', help), icon('exit', '離開', () => confirmLeave())),
    h('div', { class: 'players' }, u.s.players.map((p, i) => h('div', { class: 'player', 'data-p': i, style: `--ink:${INKS[i]}` }))),
    h('div', { class: 'bwrap' }),
    h('div', { class: 'panel' }),
    h('div', { class: 'log' }, h('h2', {}, '紀錄'), h('ol', {}))));
  $('.bwrap').append(board.mount(u.s)); $('.i-sound').classList.toggle('off', muted()); paintLink(); players(board.v);
  if (u.reset && !u.ev.length) board.play(u); else { // 開場從初始狀態演起
    board.play(u);
  }
}
function players(v) {
  if (!$('.players')) return; const m = MAPS[v.map];
  $('.round').replaceChildren(h('b', {}, `第 ${Math.min(v.round, v.rounds)} / ${v.rounds} 回合`), h('small', {}, [m.name, v.map === 'kr' && surge(v) > 1 && `房價 ×${surge(v).toFixed(2)}`, v.map === 'tw' && v.market >= 0 && `夜市在${m.tiles[v.market].name}`, v.map === 'jp' && `櫻花在${GROUPS[bloomGroup(v)].map(i => m.tiles[i].name).join('、')}`, lastCall(v) && '末班車 ×1.5'].filter(Boolean).join('・')));
  v.players.forEach((p, i) => {
    const e = $(`.player[data-p="${i}"]`), x = room.seats[i] || {}; if (!e) return;
    e.className = `player${v.turn === i ? ' now' : ''}${p.out ? ' out' : ''}`; const c = CHAR[p.char], cost = c.active.cost;
    const keepers = [...e.querySelectorAll('.float,.talk')];
    e.replaceChildren(pic(p.char, INKS[i]), h('div', { class: 'info' },
      h('span', { class: 'pn' }, h('i', {}, MARKS[i]), p.name, i === room.seat && h('em', {}, '你')),
      h('b', { class: 'cash' + (p.cash > 10000 ? ' long' : '') }, p.out ? '破產' : wan(p.cash)), 
      h('span', { class: 'en', title: `體力 ${p.energy}，技能需要 ${cost}`, 'aria-label': `體力 ${p.energy}，技能需要 ${cost}` }, Array.from({ length: MAX_ENERGY }, (_, k) => h('i', { class: (k < p.energy ? 'f' : '') + (k === cost - 1 ? ' need' : '') }))),
      h('span', { class: 'tags' }, [`總值 ${brief(worth(v, i))}`, x.ai && '電腦', !x.ai && x.id && !x.online && '離線代打', p.jail > 0 && '受困', p.fly && '候車', p.cards.pass > 0 && `免費券 ${p.cards.pass}`, p.cards.half > 0 && `半價券 ${p.cards.half}`, p.free && '已殺價'].filter(Boolean).slice(p.out ? 9 : 0).map(t => h('small', {}, t)))), ...keepers);
    e.onclick = () => sheet(c.name, h('p', {}, `${p.name}，名下 ${propsOf(v, i).length} 處地產。`), skillRows(c));
  });
}
const say = (t, ...rest) => h('div', { class: 'ask' }, h('p', { class: 'q' }, t), ...rest);
const send = a => { pick = null; board.setTargets(null); board.setReach(); $('.panel').replaceChildren(h('p', { class: 'idle' }, '…')); room.play(a); };
function panel() {
  const el = $('.panel'), s = room.state, q = s?.pending; if (!el || !q || board.busy && board.queue.length) return;
  const mine = q.p === room.seat, P = s.players[q.p], m = MAPS[s.map], T = i => m.tiles[i].name; board.setTargets(null); board.setReach();
  if (!mine) { ui.asked = null; const x = room.seats[q.p] || {}; return el.replaceChildren(h('p', { class: 'idle' }, h('span', { style: `color:${INKS[q.p]}` }, MARKS[q.p]), ` 等 ${P.name} 出手…`, h('span', { class: 'clock' }))); }
  if (ui.asked !== s.n) { ui.asked = s.n; if (q.type === 'roll' && !q.again) sfx('turn'); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(30); }
  const kids = [];
  if (pick) return targeting(el, s);
  switch (q.type) {
    case 'roll': {
      const c = CHAR[P.char], ok = canSkill(s, q.p), short = c.active.cost - P.energy; ui.aim ??= 'mid';
      markReach(P);
      kids.push(h('p', { class: 'q' }, P.jail ? `受困中，擲出雙數就能脫困（還剩 ${P.jail} 回合）` : q.again ? '擲出雙數，再擲一次' : '輪到你了'));
      if (P.total) kids.push(h('p', { class: 'note' }, `這次會擲出 ${P.total} 點`));
      else if (!P.jail) kids.push(h('div', { class: 'aim', role: 'group', 'aria-label': '力道' }, [['low', '輕輕丟'], ['mid', '普通'], ['high', '用力丟']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(ui.aim === k), onclick: () => { ui.aim = k; panel(); } }, t, h('small', {}, AIMS[k].join('–') + ' 點')))));
      kids.push(btn('擲骰子', () => send({ type: 'roll', aim: ui.aim }), 'main'));
      const row = h('div', { class: 'row' });
      if (P.jail) row.append(btn(`付 ${BAIL} 萬脫困`, () => send({ type: 'bail' }), '', { disabled: P.cash < BAIL }));
      row.append(h('button', { type: 'button', class: 'btn skill', disabled: !ok, onclick: () => { if (c.active.target === 'none') return send({ type: 'skill', x: null }); pick = { kind: c.active.target, list: skillTargets(s, q.p), title: `${c.active.name}：${c.active.desc}`, go: x => send({ type: 'skill', x }) }; panel(); } },
        h('b', {}, c.active.name), h('small', {}, s.usedSkill ? '這回合已經用過' : short > 0 ? `還差 ${short} 點體力` : ok ? c.active.desc : '現在沒有可用的目標')));
      kids.push(row); break;
    }
    case 'fly':
      kids.push(say(`搭${m.station}，想去哪都可以。點棋盤上的格子，車票 ${FARE} 萬。`, btn('不搭了，照常擲骰', () => send({ type: 'pass' }))));
      if (P.cash >= FARE) board.setTargets(m.tiles.map((_, i) => i).filter(i => i !== P.pos)); break;
    case 'buy': {
      const d = m.tiles[q.i], sim = l => { const c = structuredClone(s); c.tiles[q.i] = { o: q.p, l, dark: 0 }; return toll(c, q.i); };
      kids.push(say(q.from < 0 ? `要買下${T(q.i)}嗎？` : q.opts[0].l === 4 ? `在${T(q.i)}蓋地標「${d.mark}」？地標不能被收購。` : `要加蓋${T(q.i)}嗎？`,
        h('div', { class: 'opts' }, q.opts.map(o => h('button', { type: 'button', disabled: o.c > P.cash, onclick: () => send({ type: 'buy', l: o.l }) }, h('b', {}, d.kind === 'resort' ? '買下景點' : LEVEL_NAMES[o.l]), h('span', {}, `${wan(o.c)}`), h('small', {}, `過路費 ${brief(sim(o.l))}`)))),
        P.laps < 1 && d.kind === 'city' && h('p', { class: 'note' }, '第一圈最多蓋到民宿，經過起點後開放。'), btn('不要', () => send({ type: 'pass' })))); break;
    }
    case 'toll': kids.push(say(`${T(q.i)}要收 ${wan(q.amt)}過路費`, h('div', { class: 'row' }, P.cards.pass > 0 && btn('用免費通行券', () => send({ type: 'card', id: 'pass' }), 'alt'), P.cards.half > 0 && btn(`用半價券，付 ${wan(Math.ceil(q.amt / 2))}`, () => send({ type: 'card', id: 'half' }), 'alt')), btn('照付', () => send({ type: 'pay' })))); break;
    case 'takeover': kids.push(say(`要用 ${wan(q.c)}收購${T(q.i)}（${LEVEL_NAMES[s.tiles[q.i].l]}）嗎？`, btn('收購', () => send({ type: 'takeover' }), 'main'), btn('不要', () => send({ type: 'pass' })))); break;
    case 'pick': pick = { kind: 'tile', forced: true, list: q.list, title: { fest: `${m.fest}要辦在哪？`, quake: '要拆哪一座？', upgrade: '哪一座要加蓋？' }[q.why], go: i => send({ type: 'pick', i }) }; return targeting(el, s);
    case 'sell': {
      board.setTargets(q.list);
      kids.push(say(`要付 ${wan(q.amt)}，還差 ${wan(q.amt - P.cash)}。選要賣的地產。`, h('div', { class: 'chips' }, q.list.map(i => btn(`${T(i)} +${brief(sellValue(s, i))}`, () => send({ type: 'sell', i }), 'small'))), btn('幫我選', () => send({ type: 'auto' }), 'main'))); break;
    }
  }
  el.replaceChildren(...kids, h('span', { class: 'clock' }));
}
// 輪到自己擲骰時，標出每個點數會停在哪；受困時只有雙數走得了
function markReach(P, all = false) {
  const sums = P.total ? [P.total] : Array.from({ length: 11 }, (_, k) => k + 2).filter(n => !P.jail || n % 2 === 0), [lo, hi] = AIMS[ui.aim ?? 'mid'];
  board.setReach(P.pos, sums, n => all || P.jail || P.total || (n >= lo && n <= hi));
}
function targeting(el, s) {
  const m = MAPS[s.map], tile = pick.kind !== 'opp' && pick.kind !== 'total'; if (tile) board.setTargets(pick.list); else markReach(s.players[s.pending.p], true);
  el.replaceChildren(say(pick.title, h('div', { class: 'chips' }, pick.list.map(x => btn(tile ? h('span', {}, h('i', { style: `color:${INKS[s.tiles[x].o]}` }, MARKS[s.tiles[x].o]), ` ${m.tiles[x].name}`) : pick.kind === 'opp' ? s.players[x].name : String(x), () => pick.go(x), 'small'))), !pick.forced && btn('取消', () => { pick = null; panel(); })), h('span', { class: 'clock' }));
}
function tileClick(i) {
  const s = room.state, q = s?.pending, my = q && q.p === room.seat && !board.busy;
  if (my && pick && pick.list.includes(i) && pick.kind !== 'total' && pick.kind !== 'opp') return pick.go(i);
  if (my && q.type === 'fly' && i !== s.players[q.p].pos) { const ev = MAPS[s.map].tiles[i]; return sheet(`前往${ev.name}？`, tileInfo(i), h('div', { class: 'row' }, btn('出發', () => { closeSheet(); send({ type: 'fly', i }); }, 'main', { disabled: s.players[q.p].cash < FARE }), btn('再想想', closeSheet))); }
  if (my && q.type === 'sell' && q.list.includes(i)) return send({ type: 'sell', i });
  sheet(MAPS[board.v.map].tiles[i].name, tileInfo(i));
}
function tileInfo(i) {
  const v = board.v, m = MAPS[v.map], d = m.tiles[i], t = v.tiles[i];
  const txt = { start: `每次經過領 ${wan(SALARY)}薪水。經過一次之後，就能蓋旅館和飯店。`, jail: `${m.jailText}。停在這裡會受困最多 3 回合，擲出雙數或付 ${BAIL} 萬可以提早離開。`, fest: `把${m.fest}辦在自己的一塊地，過路費加倍，辦越多次倍數越高，最高 4 倍。`, station: `下一回合付 ${FARE} 萬車票，可以直達任何一格。`, chance: '抽一張機會卡。', tax: '繳交手上現金的 10%。' }[d.kind];
  if (txt) return h('p', {}, txt);
  const own = t ? h('p', {}, h('span', { style: `color:${INKS[t.o]}` }, MARKS[t.o]), ` ${v.players[t.o].name} 的${d.kind === 'city' ? LEVEL_NAMES[t.l] : '景點'}，現在過路費 ${wan(toll(v, i))}。`) : h('p', {}, '還沒有主人。');
  if (d.kind === 'resort') return h('div', {}, own, h('p', {}, `售價 ${wan(landPrice(v, i))}。同一人擁有的景點越多，過路費越高；四個全拿直接獲勝。`));
  const c = structuredClone(v); return h('div', {}, own, h('p', {}, h('span', { class: 'dot', style: `background:${GROUP_COLORS[d.group]}` }), `同色組：${GROUPS[d.group].map(k => m.tiles[k].name).join('、')}，湊齊後過路費加倍。`),
    h('table', {}, h('thead', {}, h('tr', {}, ['單位：萬', '總造價', '過路費', '收購價'].map(x => h('th', {}, x)))), h('tbody', {}, LEVEL_NAMES.map((n, l) => { c.tiles[i] = { o: t?.o ?? 0, l, dark: 0 }; return h('tr', { class: t?.l === l ? 'cur' : '' }, h('th', {}, l === 4 ? d.mark : n), h('td', {}, brief(invested(v, i, l))), h('td', {}, brief(toll(c, i))), h('td', {}, l === 4 ? '不可' : brief(takeoverCost(c, i)))); }))));
}
function clock() { const e = $('.clock'); if (!e) return; const s = Math.ceil((left - (Date.now() - leftAt)) / 1000); e.textContent = left && s > 0 && s <= 30 ? `${s} 秒` : ''; }
function emotes() { sheet('喊話', h('div', { class: 'chips' }, EMOTES.map((t, k) => btn(t, () => { closeSheet(); if (room.seat >= 0) room.emote(k); }, 'small')))); }
function bubble(i, t) { const c = $(`.player[data-p="${i}"]`); if (!c) return; c.querySelectorAll('.talk').forEach(x => x.remove()); const b = h('span', { class: 'talk' }, t); c.append(b); setTimeout(() => b.remove(), 2600); }

const WIN = { line: '獨佔一整排', resort: '集滿四大景點', color: '湊滿三個色組', last: '撐到最後一人', worth: '總資產第一' };
function result(s) {
  const rank = s.players.map((p, i) => i).sort((a, b) => (b === s.win.p) - (a === s.win.p) || (s.players[a].out - s.players[b].out) || worth(s, b) - worth(s, a)), w = s.players[s.win.p];
  $('.panel')?.replaceChildren(h('p', { class: 'idle' }, '本局結束'));
  sheet(null, h('div', { class: 'result', style: `--ink:${INKS[s.win.p]}` }, pic(w.char, INKS[s.win.p], 'pic huge'), h('h2', {}, `${w.name} 獲勝`), h('p', { class: 'why' }, WIN[s.win.kind]),
    h('ol', {}, rank.map(i => h('li', {}, h('span', { style: `color:${INKS[i]}` }, MARKS[i]), h('b', {}, s.players[i].name), h('span', {}, s.players[i].out ? '破產' : `${wan(worth(s, i))}`)))),
    h('div', { class: 'row' }, room.isHost ? btn('再來一局', () => { closeSheet(); room.again(); }, 'main') : h('p', { class: 'note' }, '等房主開下一局…'), btn('回首頁', () => { closeSheet(); home(); }))));
}
// ───────── 對話框 ─────────
let dlg = null;
function closeSheet() { dlg?.close(); dlg?.remove(); dlg = null; }
function sheet(title, ...kids) {
  closeSheet(); const d = dlg = h('dialog', { class: 'sheet', onclick: e => { if (e.target === d) closeSheet(); }, onclose: () => { if (dlg === d) { d.remove(); dlg = null; } } }, title && h('header', {}, h('h2', {}, title), h('button', { type: 'button', class: 'x', 'aria-label': '關閉', onclick: closeSheet }, '×')), ...kids);
  document.body.append(d); d.showModal();
}
function confirmLeave() { sheet('離開這一局？', h('p', {}, room.code ? '離開後由電腦接手你的位置，用同一個房號可以再回來。' : '這局進度不會保留。'), h('div', { class: 'row' }, btn('離開', () => { closeSheet(); home(); }, 'main'), btn('繼續玩', closeSheet))); }
function help() {
  sheet('怎麼玩', h('div', { class: 'help' },
    h('p', {}, '擲骰前進，停在沒人的城市就能買下來蓋房子。別人踩到要付過路費，付完還可以加價收購那座城市。'),
    h('h3', {}, '獲勝方法'), h('ul', {}, ['對手全部破產', '獨佔棋盤的任一整排', '集滿四個景點', '湊滿三個完整色組', '回合結束時總資產最高'].map(x => h('li', {}, x))),
    h('h3', {}, '小技巧'), h('ul', {}, ['擲骰前選力道，35% 機率落在你要的範圍。', '蓋到飯店後再踩一次，就能蓋不會被收購的地標。', '每回合恢復 1 點體力，付過路費再多 1 點，存夠就能放技能。', '擲出雙數可以再擲一次，連三次會受困。', '輪到你時，棋盤上的 2 到 12 就是各點數會停的格子，亮黃色是目前力道瞄準的範圍。', '過路費以總造價計算：空地 40%、民宿 55%、旅館 70%、飯店 85%、地標 100%。', '最後 5 回合是末班車，過路費 ×1.5。'].map(x => h('li', {}, x))),
    h('h3', {}, '各地規則'), h('ul', {}, MAP_IDS.map(id => h('li', {}, h('b', {}, `${MAPS[id].name}・${MAPS[id].rule.name}：`), MAPS[id].rule.desc))),
    h('h3', {}, '角色技能'), CHARS.map(c => h('div', { class: 'hc' }, pic(c.id), h('div', {}, h('b', {}, c.name), skillRows(c))))));
}

addEventListener('beforeunload', () => { if (room) keep(); });
addEventListener('hashchange', () => { const c = location.hash.slice(1).toUpperCase(); if (/^[2-9A-HJ-NP-Z]{6}$/.test(c) && room?.code !== c) join(c); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && room) room.hello(); });
(async () => {
  const c = location.hash.slice(1).toUpperCase(), ok = /^[2-9A-HJ-NP-Z]{6}$/.test(c), snap = store.get('room2', null, sessionStorage);
  if (snap && Date.now() - snap.at < 36e5 && (snap.code || null) === (ok ? c : null)) {
    const r = newRoom(snap.code); if (snap.phase === 'play' && snap.state) { waiting('正在回到對局'); r.cb.update({ ev: [], s: snap.state, left: 0, reset: true }); } else waiting('正在回到房間');
    await r.resume(snap); keep(); return;
  }
  if (ok) return prefs.name ? join(c) : invited(c);
  home();
})();
function invited(c) { home(); history.replaceState(null, '', '#' + c); $('#code').value = c; $('#name').focus(); toast('輸入名字後按「加入」'); }
