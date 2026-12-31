// 棋盤畫面：依事件一格一格演出，演完再對齊到正式狀態。
import { MAPS, GROUP_COLORS, LINES } from './maps.js';
import { GEO } from './geo.js';
import { CHAR } from './characters.js';
import { toll, landPrice, cardText, bloomGroup, lastCall, surge, LEVEL_NAMES, SALARY } from './engine.js';
import { INKS, MARKS, ICON, LEVEL_ART, avatar, dieFace } from './art.js';
import { dur, STEP_MS } from './timing.js';
import { sfx } from './sfx.js';
import { h, $ } from './dom.js';

const cell = i => (i <= 8 ? [9, 9 - i] : i <= 16 ? [17 - i, 1] : i <= 24 ? [1, i - 15] : [i - 23, 9]);
const mid = k => (k === 1 ? 7.5 : k === 9 ? 92.5 : 15 + (k - 2) * 10 + 5);
const side = i => (i % 8 === 0 ? 'c' : ['b', 'l', 't', 'r'][Math.floor(i / 8)]);
export const SIDES = ['下排', '左排', '上排', '右排']; // 順序同 maps.js 的 LINES
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const num = n => n.toLocaleString('en-US');
// 金額：wan 是完整寫法，brief 給棋盤格子、飄字這些小地方
const wan = n => { const y = Math.floor(n / 10000), r = n % 10000; return y ? `${num(y)} 億${r ? ' ' + num(r) + ' 萬' : ''}` : num(r) + ' 萬'; };
const brief = n => (n < 10000 ? num(n) : `${+(n / 10000).toFixed(n < 1e5 ? 2 : 1)}億`);

export class Board {
  constructor({ onTile, onPlayers, speed, mine }) { Object.assign(this, { onTile, onPlayers, speed, mine }); this.queue = []; this.busy = false; this.stops = new Map(); }
  get map() { return MAPS[this.v.map]; }
  mount(s) {
    this.v = structuredClone(s);
    const m = this.map, g = GEO[m.id];
    this.tiles = m.tiles.map((t, i) => {
      const [r, c] = cell(i), sd = side(i);
      const el = h('button', { class: `tile s-${sd} k-${t.kind}`, type: 'button', style: `grid-area:${r}/${c}`, onclick: e => this.onTile(i, e.detail === 0), onanimationend: () => el.classList.remove('hit') },
        h('span', { class: 'band' }), h('span', { class: 'ico' }), h('span', { class: 'nm' }, t.name), h('span', { class: 'lv' }), h('span', { class: 'pr' }), h('span', { class: 'fx' }));
      if (t.kind === 'city') el.style.setProperty('--g', GROUP_COLORS[t.group]);
      if (ICON[t.kind]) $('.ico', el).innerHTML = ICON[t.kind];
      return el;
    });
    this.tokens = s.players.map((p, i) => { const e = h('div', { class: 'token' }); e.innerHTML = avatar(p.char, INKS[i]); return e; });
    this.dice = h('div', { class: 'dice', hidden: true }); this.cap = h('p', { class: 'cap', 'aria-live': 'polite' }); this.stage = h('div', { class: 'stage' });
    const sea = h('div', { class: 'sea' });
    sea.innerHTML = `<svg viewBox="0 0 600 600" aria-hidden="true"><path class="land" d="${g.d}"/>${Object.entries(g.pins).map(([i, [x, y]]) => `<g class="pin" data-i="${i}" transform="translate(${x} ${y})"><circle r="7"/><path d="M0-15l4.4 9.2 10 1.4-7.2 7 1.8 10L0 7.8l-9 4.8 1.8-10-7.2-7 10-1.4z"/></g>`).join('')}</svg>`;
    this.pins = Object.fromEntries([...sea.querySelectorAll('.pin')].map(e => [e.dataset.i, e]));
    this.el = h('div', { class: 'board' }, ...this.tiles, h('div', { class: 'mid' }, sea, h('div', { class: 'hud' }, this.dice, this.cap)), this.reach = h('div', { class: 'reach', 'aria-hidden': 'true' }), h('div', { class: 'tokens' }, ...this.tokens), this.stage);
    new ResizeObserver(() => this.fit()).observe(this.el); document.fonts?.ready.then(() => this.fit());
    this.sync(s); return this.el;
  }
  fit() { // 地名太長就壓窄，不換行也不切掉
    this.tiles.map(el => { const n = $('.nm', el), c = getComputedStyle(el); return [n, el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - 3, n.offsetWidth]; })
      .forEach(([n, room, w]) => { n.style.scale = w > room && room > 0 ? `${(room / w).toFixed(3)} 1` : ''; });
  }
  sync(s) { this.v = structuredClone(s); this.paint(); }
  paint() { this.tiles.forEach((_, i) => this.paintTile(i)); this.place(); this.onPlayers(this.v); }
  paintTile(i) {
    const v = this.v, d = this.map.tiles[i], t = v.tiles[i], el = this.tiles[i], fx = [];
    if (d.kind === 'start') fx.push(...((v.stock ?? 1) !== 1 ? [`薪水 ×${v.stock}`] : []));
    if (d.price !== undefined) {
      const own = !!t; el.classList.toggle('own', own); el.style.setProperty('--ink', own ? INKS[t.o] : '');
      el.classList.toggle('mark', own && t.l === 4);
      $('.pr', el).textContent = own ? (t.dark ? '停電' : brief(toll(v, i))) : brief(landPrice(v, i));
      $('.lv', el).innerHTML = own ? (t.l && d.kind === 'city' ? LEVEL_ART[t.l] : `<i>${MARKS[t.o]}</i>`) : '';
      el.classList.toggle('dark', !!t?.dark);
      if (v.gold === i) fx.push(this.map.rule.t); if (v.fest.i === i) fx.push(`×${v.fest.m}`); if (v.market === i) fx.push(this.map.rule.t);
      if (d.kind === 'city' && bloomGroup(v) === d.group) fx.push(this.map.rule.t);
      const pin = this.pins[i]; pin.style.color = own ? INKS[t.o] : ''; pin.setAttribute('class', `pin${own ? ' own l' + t.l : ''}`);
    }
    const storm = !!LINES[v.storm]?.includes(i); if (d.kind === 'chance' && Math.floor(i / 8) === v.storm) fx.push(this.map.rule.t); // 整排畫斜線，字只寫在那排的機會格，才不會蓋到地名
    $('.fx', el).textContent = fx[0] || ''; el.classList.toggle('hot', fx.length > 0); el.classList.toggle('gold', v.gold === i); el.classList.toggle('storm', storm);
    this.label(i, storm ? [...fx, `在${this.map.rule.t}路徑上`] : fx);
  }
  label(i, fx = this.tiles[i].fx || []) { // 報讀軟體聽到的說明，內容和格子上看到的一樣
    const v = this.v, d = this.map.tiles[i], t = v.tiles[i], n = this.stops.get(i); this.tiles[i].fx = fx;
    this.tiles[i].setAttribute('aria-label', [d.name, d.price !== undefined && (t ? `${v.players[t.o].name} 的${d.kind === 'city' ? LEVEL_NAMES[t.l] : '景點'}，過路費 ${wan(toll(v, i))}` : `地價 ${wan(landPrice(v, i))}`), ...fx, n && `擲 ${n} 點會停在這裡`].filter(Boolean).join('，'));
  }
  place() {
    const by = {}; this.v.players.forEach((p, i) => { if (!p.out) (by[p.pos] ||= []).push(i); });
    this.v.players.forEach((p, i) => {
      const e = this.tokens[i]; e.classList.toggle('out', p.out); if (p.out) return;
      const [r, c] = cell(p.pos), g = by[p.pos], o = (g.indexOf(i) - (g.length - 1) / 2) * 2.9, sd = side(p.pos);
      // 棋子靠外緣站，才不會蓋住城市名稱
      const x = sd === 'l' ? 3.6 : sd === 'r' ? 96.4 : mid(c), y = sd === 't' ? 3.6 : sd === 'b' ? 96.4 : sd === 'c' ? mid(r) + 5 : mid(r), wide = sd === 'b' || sd === 't' || sd === 'c';
      e.style.left = `${x + (wide ? o : 0)}%`; e.style.top = `${y + (wide ? 0 : o)}%`; e.classList.toggle('now', i === this.v.turn);
    });
  }
  setTargets(list) { this.tiles.forEach((e, i) => e.classList.toggle('target', !!list?.includes(i))); this.el.classList.toggle('aiming', !!list); }
  // 標出從 pos 擲出 2～12 點會停的格子；near 判斷哪些點數要加強顯示，due 是停在那格要付的錢
  setReach(pos, sums = [], near = () => true, due = () => 0) {
    const old = [...this.stops.keys()]; this.stops = new Map(sums.map(n => [(pos + n) % this.tiles.length, n]));
    this.tiles.forEach((e, i) => { const n = this.stops.get(i); e.classList.toggle('can', n !== undefined); e.classList.toggle('near', n !== undefined && near(n)); });
    new Set([...old, ...this.stops.keys()]).forEach(i => this.label(i));
    this.reach.replaceChildren(...[...this.stops].map(([i, n]) => {
      const [r, c] = cell(i), e = h('b', { class: `${near(n) ? 'near' : ''}${due(i) > 0 ? ' bad' : ''}` }, String(n)); // 貼在格子靠棋盤內側的邊上
      const k = i % 8 ? 15.8 : 12.8, at = v => (v === 1 ? k : v === 9 ? 100 - k : mid(v)); e.style.left = `${at(c)}%`; e.style.top = `${at(r)}%`; return e;
    }));
  }
  focusTile(i) { Object.entries(this.pins).forEach(([k, e]) => e.classList.toggle('here', +k === i)); }

  // ── 演出 ──
  stop() { this.gone = true; this.queue = []; this.onPlayers = () => {}; this.onIdle = this.onLog = this.onFloat = null; } // 換新的一盤時，還沒演完的舊動畫不能再動到畫面
  play(u) { this.queue.push(u); if (!this.busy) this.loop(); }
  async loop() {
    this.busy = true;
    while (this.queue.length) {
      const u = this.queue.shift(); this.fast = u.reset || this.queue.length > 1; const turn = u.ev.find(e => e.t === 'turn');
      for (const e of u.ev) { if (this.gone) return; if (e.t === 'rule' && turn) this.v.round = turn.round; // 特殊規則是新回合的事，回合數先換過來
        try { await this.act(e, !this.queue.length && e === u.ev.at(-1)); } catch (x) { console.error(x); } }
      if (this.gone) return; this.sync(u.s); this.stage.replaceChildren(); this.dice.hidden = !u.s.last;
      if (!this.queue.length) this.onIdle?.(u);
    }
    this.busy = false;
  }
  wait(ms) { return this.fast || this.gone || document.hidden ? 0 : new Promise(r => setTimeout(r, ms / this.speed())); }
  say(t) { this.cap.textContent = t; this.onLog?.(t); }
  show(cls, ...kids) { const e = h('div', { class: cls }, ...kids); this.stage.replaceChildren(e); return e; }
  float(p, d) { this.onFloat?.(p, d); }
  async act(e, last = false) {
    const v = this.v, P = e.p !== undefined ? v.players[e.p] : null, nm = P?.name, tn = e.i !== undefined ? this.map.tiles[e.i]?.name : '', ms = dur(e);
    switch (e.t) {
      case 'turn': v.turn = e.p; v.round = e.round; P.energy = e.energy; this.stage.replaceChildren(); this.place(); this.onPlayers(v); this.say(`輪到 ${nm}`); if (last && this.mine?.(e.p)) return; break; // 輪到自己就不等演出，馬上給按鈕
      case 'dice': {
        this.dice.hidden = false; sfx('dice'); this.dice.classList.add('roll');
        for (let k = 0; k < 7; k++) { if (!calm.matches) this.dice.innerHTML = [0, 1].map(() => dieFace(1 + Math.floor(Math.random() * 6))).join(''); await this.wait(80); }
        this.dice.classList.remove('roll'); this.dice.innerHTML = e.d.map(dieFace).join(''); this.say(`${nm} 擲出 ${e.d[0] + e.d[1]}${e.d[0] === e.d[1] ? '，雙數！' : ''}${e.hit && e.aim ? '（控制成功）' : ''}`);
        return this.wait(ms - 560);
      }
      case 'move':
        if (e.jump) { P.pos = e.path[0]; this.tokens[e.p].classList.add('jump'); this.place(); await this.wait(ms); this.tokens[e.p].classList.remove('jump'); }
        else { for (const i of e.path) { P.pos = i; this.place(); sfx('step'); await this.wait(STEP_MS); } await this.wait(150); }
        this.focusTile(P.pos); return;
      case 'cash': {
        P.cash += e.d; this.onPlayers(v); this.float(e.p, e.d); sfx(e.d > 0 ? 'gain' : 'lose');
        if (e.why === 'gold') { const i = v.gold; v.gold = -1; if (i >= 0) this.paintTile(i); }
        const w = { salary: '領薪水', toll: '付過路費', tax: '繳稅', steal: '被摸走', bail: '付脫困費', fare: '付交通費', fans: '粉絲買單', sell: '賣地', buy: '', takeover: '收購', card: '', gold: `拿到${this.map.rule.t}獎金`, oil: `賣${this.map.rule.t}，領`, liquid: '接收破產的人剩下的錢' }[e.why];
        if (w && (e.d < 0 ? e.why !== 'liquid' : ['salary', 'fans', 'sell', 'gold', 'oil', 'liquid'].includes(e.why))) this.say(`${nm} ${w} ${wan(Math.abs(e.d))}`); break;
      }
      case 'tile': {
        const was = v.tiles[e.i]; v.tiles[e.i] = e.o < 0 ? null : { o: e.o, l: e.l, dark: was?.o === e.o ? was.dark : 0 };
        this.map.tiles.forEach((d, i) => d.price !== undefined && this.paintTile(i)); this.onPlayers(v); this.focusTile(e.i);
        const el = this.tiles[e.i]; el.classList.remove('hit'); void el.offsetWidth; if (e.o >= 0) el.classList.add('hit'); sfx(e.o < 0 || (was && e.l < was.l) ? 'bad' : 'stamp');
        const d = this.map.tiles[e.i], who = e.o >= 0 ? v.players[e.o].name : '', by = e.why === 'storm' ? `碰上${this.map.rule.t}，變成` : '被拆成';
        if (e.why !== 'liquid') this.say(e.o < 0 ? `${tn} 重新開放購買` : was && was.o === e.o && e.l < was.l ? `${who} 的${tn}${by}${LEVEL_NAMES[e.l]}` : e.l === 4 ? `${who} 蓋起地標「${d.mark}」` : was?.o === e.o ? `${who} 把${tn}升級成${LEVEL_NAMES[e.l]}` : was ? `${who} 收購了${tn}` : `${who} 買下${tn}`); break;
      }
      case 'card': { const [a, b] = cardText(v.map, e.id); sfx('card'); const s = this.show('ticket', h('small', {}, `${nm} 抽到機會`), h('b', {}, a), h('span', {}, b)); this.say(`${nm} 抽到「${a}」`); await this.wait(ms); s.remove(); return; }
      case 'skill': {
        const c = CHAR[P.char], to = e.x === null ? '' : c.active.target === 'opp' ? v.players[e.x].name : c.active.target === 'total' ? `${e.x} 點` : this.map.tiles[e.x].name;
        P.energy = e.energy; this.onPlayers(v); sfx('skill'); const av = h('div', { class: 'big' }); av.innerHTML = avatar(P.char, '#fff');
        const s = this.show('cutin', av, h('div', {}, h('small', {}, nm), h('b', {}, c.active.name), to && h('span', {}, `目標：${to}`))); s.style.setProperty('--ink', INKS[e.p]);
        this.say(`${nm} 發動「${c.active.name}」${to ? '，目標 ' + to : ''}`); await this.wait(ms); s.remove(); return;
      }
      case 'passive': { const c = CHAR[P.char], b = h('span', { class: 'bubble' }, c.passive.name); this.tokens[e.p].append(b); this.say(`${nm}：「${c.passive.name}」發動`); await this.wait(ms); b.remove(); return; }
      case 'jail': sfx('bad'); P.jail = e.turns; this.onPlayers(v); this.say(`${this.map.jailText}，${nm} 受困`); break;
      case 'freed': P.jail = 0; this.onPlayers(v); this.say(`${nm} 脫困了`); break;
      case 'stuck': P.jail = e.left; this.onPlayers(v); this.say(e.left ? `${nm} 還走不了，剩 ${e.left} 回合` : `${nm} 下回合就能出發`); break;
      case 'triple': sfx('bad'); this.say(`${nm} 連三次雙數，超速被攔下`); break;
      case 'station': this.say(`${nm} 到了${this.map.station}，下回合可以直達任何一格`); break;
      case 'free': this.say(e.why === 'dark' ? '這裡停電中，不收過路費' : e.why === 'skill' ? `${nm} 殺價成功，只付 1/${CHAR.granny.active.v}` : `${nm} 免付過路費`); break;
      case 'blocked': this.say(`${nm} 擋下了這一招`); break;
      case 'use': this.say(`${nm} 用掉一張${cardText(v.map, e.id)[0]}`); break;
      case 'energy': P.energy = e.energy; this.onPlayers(v); break;
      case 'dark': if (v.tiles[e.i]) v.tiles[e.i].dark = e.on ? CHAR.hacker.active.v : 0; this.paintTile(e.i); this.say(e.on ? `${tn} 停電了` : `${tn} 恢復供電`); break;
      case 'fest': v.fest = { i: e.i, m: e.m }; this.paint(); sfx('card'); this.banner(`${this.map.fest}在${tn}舉辦`, `過路費 ×${e.m}`); break;
      case 'rule': return this.rule(e, ms);
      case 'lastcall': sfx('bad'); this.banner('末班車要開了', '最後 5 回合，過路費 ×1.5'); this.paint(); break;
      case 'threat': sfx('bad'); this.banner(`${nm} 差一格就獲勝`, `小心${tn}：${{ line: '快要獨佔一整排', resort: '快要集滿四景點', color: '快要湊滿三個色組' }[e.kind]}`, INKS[e.p]); break;
      case 'bankrupt': sfx('bad'); P.out = true; P.cash = 0; this.place(); this.onPlayers(v); this.banner(`${nm} 破產`, '名下土地全部釋出', INKS[e.p]); break;
      case 'timeout': this.say(`${nm} 想太久，由電腦代打這一步`); break;
      case 'poor': this.say(`${nm} 的現金不夠買下${tn}`); break;
      case 'win': sfx('win'); break;
    }
    await this.wait(ms);
  }
  // 各地圖的特殊規則。沒有 k 的是舊版事件，由欄位判斷
  rule(e, ms) {
    const v = this.v, R = this.map.rule, tn = this.map.tiles[e.i]?.name, k = e.k ?? (e.i !== undefined ? 'market' : e.g !== undefined ? 'bloom' : 'surge');
    switch (k) {
      case 'market': v.market = e.i; this.paint(); this.banner(R.name, `${tn} 過路費 ×2`); break;
      case 'bloom': this.paint(); this.say(`${R.t}往前移動了`); return this.wait(ms / 2);
      case 'surge': this.paint(); this.banner(R.name, `地價與過路費來到 ${e.x.toFixed(2)} 倍`); break;
      case 'gold': v.gold = e.i; this.paint(); this.focusTile(e.i); sfx('card'); this.banner(R.v + R.t, `第一個停在${tn}的人領獎金`); break;
      case 'oil': this.focusTile(e.i); sfx('stamp'); this.banner(`${tn}${R.v}`, `${v.players[e.p]?.name ?? '地主'} 的地，領兩倍地價`, INKS[e.p]); break;
      case 'stock': v.stock = e.x; this.paint(); sfx(e.x < 1 ? 'bad' : 'card'); this.banner(e.x < 1 ? R.v || `${R.t}變差` : `${R.t}變動`, `經過起點領 ${wan(SALARY * e.x)}（${e.x} 倍）`); break;
      case 'storm': v.storm = e.on ? -1 : e.line; this.paint(); sfx('bad'); this.banner(e.on ? `${R.t}來了` : `${R.t}警報`, e.on ? `${SIDES[e.line]}的房屋各少一層` : `下一回合掃過${SIDES[e.line]}，房屋各少一層`); break;
      case 'wave': sfx('bad'); this.banner(R.name, `所有人往前${R.v} ${e.n} 格`); break;
      default: this.paint();
    }
    return this.wait(ms);
  }
  banner(a, b, ink) { const e = this.show('banner', h('b', {}, a), h('span', {}, b)); if (ink) e.style.setProperty('--ink', ink); this.say(`${a}，${b}`); }
}
export { surge, lastCall, wan, brief };
