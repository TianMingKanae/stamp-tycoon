// 房間：單機與連線共用同一套流程。房主執行引擎並廣播結果，其他人送出決定。
// 房主斷線時，順位最前的在線玩家用手上的最新狀態接任房主。
import { createGame, apply } from './engine.js';
import { chooseAction, AI_LEVELS } from './ai.js';
import { CHARS, CHAR } from './characters.js';
import { MAPS, N, PROPS } from './maps.js';
import { total } from './timing.js';

export const SEATS = 4, BEAT = 3000, LOST = 6000, GONE = 13000, THINK = 40000, NAP = 3000, SPEEDS = [1, 1.6, 2.5];
export const EMOTES = ['讚啦', '哈哈哈', '拜託不要', '快一點', '太扯了', '對不起'];
const clean = s => (typeof s === 'string' ? s : '').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 8).replace(/[\ud800-\udbff]$/, '') || '旅客';
const AI_NAMES = ['站務員', '便當哥', '月台貓', '剪票機'];
export const newCode = () => { const a = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; return [...crypto.getRandomValues(new Uint32Array(6))].map(v => a[v % a.length]).join(''); };

// ── 檢查收到的內容 ──
// 格式不對就整則丟掉，別人的畫面才不會壞。只看畫面和接任房主會用到的欄位，沒看過的欄位放行。
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi, num = v => Number.isFinite(v) && Math.abs(v) < 1e12;
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k), list = (a, f, max = 64) => Array.isArray(a) && a.length <= max && a.every(f);
const isId = v => typeof v === 'string' && /^[\w-]{1,40}$/.test(v), isProp = i => PROPS.includes(i);
const RULE = { map: v => has(MAPS, v), rounds: v => int(v, 1, 99), level: v => has(AI_LEVELS, v), speed: v => SPEEDS.includes(v) };
const tidyCfg = c => Object.fromEntries(Object.keys(RULE).filter(k => RULE[k](c?.[k])).map(k => [k, c[k]]));
function tidySeats(a) { // 回傳整理過的名單；有一席不對就回傳 null
  if (!list(a, x => x === null || (x && typeof x === 'object' && has(CHAR, x.char) && (x.ai || isId(x.id))), SEATS)) return null;
  return a.map(x => x && (x.ai ? { ai: true, char: x.char, name: clean(x.name), level: has(AI_LEVELS, x.level) ? x.level : 'normal' }
    : { id: x.id, name: clean(x.name), char: x.char, online: !!x.online, ...(x.away && { away: true }) }));
}
const ASK = { buy: q => isProp(q.i) && list(q.opts, o => o && int(o.l, 0, 4) && num(o.c)) && q.opts.length, toll: q => isProp(q.i) && num(q.amt), takeover: q => isProp(q.i) && num(q.c), pick: q => list(q.list, isProp), sell: q => list(q.list, isProp) && num(q.amt) };
function okState(s) {
  if (!s || typeof s !== 'object' || !has(MAPS, s.map) || !Array.isArray(s.players) || !int(s.players.length, 2, SEATS)) return false;
  const who = p => int(p, 0, s.players.length - 1), q = s.pending;
  return s.players.every(p => p && typeof p.name === 'string' && p.name.length <= 8 && has(CHAR, p.char) && int(p.pos, 0, N - 1) && [p.cash, p.laps, p.energy, p.jail, p.cards?.pass, p.cards?.half].every(num) && typeof p.threat === 'string')
    && Array.isArray(s.tiles) && s.tiles.length === N && s.tiles.every((t, i) => t === null || (t && isProp(i) && who(t.o) && int(t.l, 0, 4) && num(t.dark)))
    && who(s.turn) && [s.round, s.rounds, s.n].every(v => int(v, 0, 1e6)) && int(s.fest?.i, -1, N - 1) && num(s.fest.m) && int(s.market, -1, N - 1)
    && list(s.queue, x => x && typeof x.k === 'string') && (!s.last || (s.last.length === 2 && list(s.last, d => int(d, 1, 6)))) && (!s.win || who(s.win.p))
    && (!q || (who(q.p) && typeof q.type === 'string' && (!has(ASK, q.type) || !!ASK[q.type](q))))
    && (s.gold === undefined || int(s.gold, -1, N - 1)) && (s.storm === undefined || int(s.storm, -1, 3)) && (s.stock === undefined || num(s.stock)) // 只有部分地圖有
    && (s.hist === undefined || list(s.hist, r => list(r, num, SEATS), 200)) && s.players.every(p => p.st === undefined || (p.st && Object.values(p.st).every(num)));
}
const okEvent = (e, k) => e && typeof e.t === 'string' && (e.p === undefined || int(e.p, 0, k - 1)) && (e.t !== 'move' || (list(e.path, i => int(i, 0, N - 1)) && e.path.length));

export class Room {
  // cb：room() 名單變動、update({ev,s,left}) 遊戲推進、emote(seat,k)、status(n)、error(msg)
  constructor({ me, code = null, cb = {}, now = Date.now, openRelay = null, rnd = Math.random }) {
    Object.assign(this, { me: { ...me, name: clean(me.name), char: has(CHAR, me.char) ? me.char : CHARS[0].id }, code, cb, now, openRelay, rnd });
    this.epoch = 0; this.seq = 0; this.phase = 'lobby'; this.hostId = null; this.seats = []; this.state = null; this.src = '';
    this.cfg = { map: 'tw', rounds: 25, level: 'normal', speed: 1 }; this.auto = false;
    this.lastHost = 0; this.byeAt = 0; this.seenAt = new Map(); this.peers = new Map(); this.miss = new Map(); this.lastBeat = 0; this.readyAt = 0; this.deadline = 0; this.closed = false;
    this.tickAt = this.earAt = now(); this.deafAt = 0; this.holdTo = 0; this.sent = 0;
    this.x = [now(), crypto.getRandomValues(new Uint32Array(1))[0]]; // 這個分頁的代碼：開啟時刻加亂數
  }
  get isHost() { return this.hostId === this.me.id; }
  get seat() { return this.seats.findIndex(x => x?.id === this.me.id); }
  get online() { return !!this.openRelay; }
  // 真的通：不只連著，最近也聽得到中繼站的聲音（自己送的訊息會繞一圈回來）
  get linked() { return !!this.relay?.up && this.relay.fresh !== false; }
  get hostLost() { return !this.isHost && !!this.joined && !this.waitHost && (!!this.byeAt || this.now() - this.lastHost > LOST); }

  // ── 進房 ──
  async connect() {
    if (!this.online) return; let up = 0;
    const r = await this.openRelay(this.code, { onMessage: m => this.recv(m), onStatus: n => { if (this.closed) return; const more = n > up; up = n; if (n) this.linkAt ??= this.now(); this.cb.status?.(n); if (more) this.hello(); } });
    this.relay = r; if (this.closed) r.close(); // 還在連的時候就按了離開
  }
  async host(cfg = {}) {
    Object.assign(this.cfg, tidyCfg(cfg)); this.hostId = this.me.id; this.epoch = 1;
    this.seats = Array.from({ length: SEATS }, (_, i) => (i ? { ai: true } : { id: this.me.id, name: this.me.name, char: this.me.char, online: true }));
    this.fix(); await this.connect(); this.changed();
  }
  async join() { this.joinAt = this.now(); this.lastHost = this.now(); await this.connect(); this.hello(); }
  // 重新整理後回來：先聽幾秒，沒有新房主才自己接著當
  async resume(snap) {
    Object.assign(this, { epoch: snap.epoch, seq: snap.seq, phase: snap.phase, cfg: { ...this.cfg, ...tidyCfg(snap.cfg) }, seats: snap.seats, state: snap.state });
    if (snap.host) { this.hostId = null; this.waitHost = this.now() + (this.online ? 5000 : 0); }
    else this.joined = this.seat >= 0; // 手上有名單和進度，房主也不在的話可以接手，不必當成找不到房間
    this.joinAt = this.now(); this.lastHost = this.now(); await this.connect(); this.hello(); this.cb.room?.();
  }
  snapshot() { return { code: this.code, epoch: this.epoch, seq: this.seq, phase: this.phase, cfg: this.cfg, seats: this.seats, state: this.state, host: this.isHost || !!this.waitHost, at: this.now() }; }
  leave() {
    if (this.closed) return;
    if (this.isHost && this.phase === 'play') this.push([], { sync: true }); // 接手的人要有最後的進度
    this.send({ t: 'bye', seq: this.seq }); this.closed = true; this.relay?.close();
  }

  send(m) { this.relay?.send({ ...m, f: this.me.id, e: this.epoch, x: this.x }); }
  hello() {
    this.lastBeat = this.now(); if (this.isHost) return this.beat();
    const want = this.phase === 'play' && (!this.state || this.src !== this.epoch + '/' + this.hostId); // 手上的進度不是現任房主給的，要一份新的
    this.send({ t: 'hi', name: this.me.name, char: this.me.char, seq: this.seq, ...(want && { want: 1 }), ...(this.back && { here: 1 }) });
  }
  beat() { this.send({ t: 'room', cfg: this.cfg, seats: this.seats, phase: this.phase, seq: this.seq }); }
  changed() { this.beat(); this.cb.room?.(); }
  // 手機鎖屏、分頁被凍結或自己斷線的那段時間，聽不到別人不代表別人不在。
  // 醒來後重新起算，先聽幾秒再動作，才不會拿舊進度去搶房主。
  pulse(t) {
    const from = this.deafAt || this.tickAt, gap = t - this.tickAt, slept = gap > 5000; this.tickAt = t;
    if (gap > 2500) { this.joinAt += gap - 2500; if (this.linkAt) this.linkAt += gap - 2500; } // 整頁停住的時間不算進「連不上」和「找不到房間」
    if (this.online && !this.linked) { this.deafAt = from; if (!slept) return; } else if (!this.deafAt && !slept) return; else this.deafAt = 0;
    this.earAt = t; this.seenAt.clear(); this.holdTo = t + 3000; this.deadline = Math.max(this.deadline, t + 10000);
  }
  checkLost() { const v = this.hostLost; if (v !== !!this.wasLost) { this.wasLost = v; this.cb.room?.(); } }

  // ── 收訊息 ──
  recv(m) {
    if (this.closed || !m || typeof m !== 'object' || !isId(m.f) || !int(m.e, 0, 1e9)) return;
    const t = this.now(); this.pulse(t);
    if (m.f === this.me.id) return this.twin(m.x);
    if (m.t === 'room' || m.t === 'up') return this.fromHost(m, t);
    const i = this.seats.findIndex(x => x?.id === m.f);
    if (m.t === 'emo' && i >= 0 && int(m.k, 0, EMOTES.length - 1)) this.cb.emote?.(i, m.k);
    if (!this.isHost) {
      this.company = true;
      if (m.t === 'bye') { this.peers.delete(m.f); if (m.f === this.hostId) { this.byeAt = t; this.byeSeq = m.seq; this.checkLost(); } }
      else if (i >= 0) this.peers.set(m.f, { at: t, e: m.e, seq: int(m.seq, 0, 1e9) ? m.seq : this.peers.get(m.f)?.seq });
      return;
    }
    if (m.t === 'bye') {
      this.seenAt.delete(m.f); if (i < 0) return;
      if (this.phase === 'lobby') { this.seats[i] = { ai: true }; this.fix(); } else this.seats[i].online = false;
      return this.changed();
    }
    const known = this.seenAt.has(m.f); this.seenAt.set(m.f, t);
    if (i < 0) { if (m.t === 'hi' && !this.admit(m) && !known) this.beat(); }
    else if (!this.seats[i].online) { this.seats[i].online = true; this.human(i); this.changed(); }
    if (m.t === 'hi') {
      // 剛送出去的那一步對方可能還沒收到，不急著補
      if (this.phase === 'play' && (m.want || (m.seq !== this.seq && !(m.seq === this.seq - 1 && t - this.pushAt < 1500))) && !(t - this.syncAt < 400)) { this.syncAt = t; this.push([], { sync: true }); }
      if (m.here && i >= 0) this.human(i);
    } else if (i < 0) return;
    else if (m.t === 'set') this.setSeat(i, m);
    else if (m.t === 'act') this.human(i, m.act, m.n);
    else if (m.t === 'emo') this.human(i);
  }
  // 自己的 id 從別的分頁冒出來（複製分頁會連身分一起複製）：後開的留下，先開的停手。
  // 重新整理時舊的那個已經不在，就算它的訊息晚到，也不會讓新的停下來。
  twin(x) {
    if (!list(x, Number.isFinite, 2) || !(x[0] > this.x[0] || (x[0] === this.x[0] && x[1] > this.x[1]))) return;
    this.closed = true; this.relay?.close(); this.cb.error?.('dup');
  }
  admit(m) {
    const name = clean(m.name); let i;
    if (this.phase === 'play') { // 換了分頁或裝置，用同名認回自己的座位
      i = this.seats.findIndex(x => x?.id && !x.online && x.name === name);
      if (i >= 0) { this.seats[i].id = m.f; this.seats[i].online = true; this.human(i); this.changed(); }
    } else {
      i = this.seats.findIndex(x => x?.ai); if (i < 0) i = this.seats.findIndex(x => !x);
      if (i >= 0) { this.seats[i] = { id: m.f, name, char: null, online: true }; this.setSeat(i, m); }
    }
    return i >= 0;
  }
  fromHost(m, t) {
    const up = m.t === 'up', key = m.e + '/' + m.f, full = !up || m.seats !== undefined, seats = full ? tidySeats(m.seats) : null, cfg = full ? tidyCfg(m.cfg) : null;
    if (!int(m.seq, 0, 1e9) || (full && (!seats || Object.keys(cfg).length < 4)) || (up ? !okState(m.s) : m.phase !== 'lobby' && m.phase !== 'play')) return;
    if (m.e < this.epoch) { if (this.isHost) this.beat(); return; }
    if (m.f !== this.hostId) {
      // 有人接任，但他手上的進度比我舊：跟著他整局會倒退，改由我接。現任房主還在的話由房主處理；剛醒來時先聽完再說
      if (this.state && this.seat >= 0 && m.seq < this.seq && (m.e > this.epoch || this.isHost)) { if (t >= this.holdTo && (this.isHost || this.hostLost || this.waitHost)) { this.epoch = m.e; this.takeOver(); } return; }
      // 兩人同時接任，進度一樣：大家都認 id 小的那位，除非他已經沒聲音
      if (m.e === this.epoch && this.hostId && m.f > this.hostId && (this.isHost || t - this.lastHost < LOST)) { if (this.isHost) this.beat(); return; }
      this.hostId = m.f; this.waitHost = 0; this.peers.delete(m.f);
    }
    this.epoch = m.e; this.lastHost = t; this.byeAt = 0; this.joined = true;
    if (full) { this.tempo(cfg.speed); this.cfg = cfg; this.seats = seats; if (!seats[this.seat]?.away) this.back = false; }
    if (!up) {
      this.phase = m.phase; if (m.phase === 'lobby') { this.state = null; this.seq = m.seq; this.src = key; this.sent = 0; }
      this.cb.room?.();
      // 還有空位卻沒有我：入座的訊息掉了，不等下一次廣播
      if (m.phase === 'lobby' && this.seat < 0 && seats.some(x => !x || x.ai)) this.hello();
      if (m.phase === 'play' && (this.src !== key || !this.state || m.seq !== this.seq)) this.hello();
    } else if (this.src !== key || m.seq > this.seq) {
      const old = this.state, s = m.s, jump = !!m.sync || !old || s.n < old.n || (this.src !== key && s.n !== old.n) || (!!old.win && !s.win); // 接不上原本的畫面，要整個重畫
      const ev = jump ? [] : list(m.ev, () => true, 400) ? m.ev.filter(e => okEvent(e, s.players.length)) : [], left = num(m.left) ? Math.min(Math.max(0, m.left), 3e5) : 0, a = this.sent && this.lastAct;
      this.src = key; this.seq = m.seq; this.state = s; this.phase = 'play'; this.readyAt = t + total(ev, this.cfg.speed);
      // 換了房主但還是同一個決定：剛才送出的那一手直接轉給新房主
      if (a && a.n === s.n && a.q === JSON.stringify(s.pending)) { this.sent = t; this.sendAct(); } else this.sent = 0;
      this.cb.update?.({ ev, s, left, reset: jump }); if (full) this.cb.room?.();
    }
    this.checkLost();
  }

  // ── 房主：名單 ──
  fix() { // 電腦避開真人選走的角色
    const used = new Set(this.seats.filter(x => x?.id).map(x => x.char)), free = CHARS.map(c => c.id).filter(c => !used.has(c));
    this.seats.forEach((x, i) => {
      if (!x?.ai) return;
      const k = free.indexOf(x.char), c = k >= 0 ? free.splice(k, 1)[0] : free.splice(Math.floor(this.rnd() * free.length), 1)[0];
      this.seats[i] = { ai: true, char: c, name: AI_NAMES[i], level: has(AI_LEVELS, x.level) ? x.level : this.cfg.level };
    });
  }
  setSeat(i, { name, char }) {
    if (this.phase !== 'lobby') return;
    const x = this.seats[i]; if (!x?.id) return;
    if (name !== undefined) x.name = clean(name);
    const taken = c => this.seats.some((y, k) => k !== i && y?.id && y.char === c);
    if (has(CHAR, char) && !taken(char)) x.char = char;
    if (!x.char) x.char = CHARS.find(c => !taken(c.id)).id;
    this.fix(); this.changed();
  }
  pickChar(char) { this.me.char = char; if (this.isHost) this.setSeat(this.seat, { char }); else this.send({ t: 'set', char }); }
  setCfg(p) { if (this.isHost && this.phase === 'lobby') { p = tidyCfg(p); Object.assign(this.cfg, p); if (p.level) this.seats.forEach(x => { if (x?.ai) x.level = p.level; }); this.changed(); } }
  setSpeed(v) { if (this.isHost && SPEEDS.includes(v)) { this.tempo(v); this.cfg.speed = v; this.changed(); } }
  tempo(v) { const t = this.now(), cut = Math.max(0, this.readyAt - t) * (1 - this.cfg.speed / v); this.readyAt -= cut; this.deadline -= cut; } // 還沒演完的部分跟著變快或變慢
  cycleSeat(i) { // 電腦 ↔ 空位
    if (!this.isHost || this.phase !== 'lobby' || this.seats[i]?.id) return;
    if (this.seats[i] && this.seats.filter(Boolean).length <= 2) return;
    this.seats[i] = this.seats[i] ? null : { ai: true }; this.fix(); this.changed();
  }
  start() {
    if (!this.isHost || this.phase !== 'lobby' || this.seats.filter(Boolean).length < 2) return;
    this.seats = this.seats.filter(Boolean); this.miss.clear();
    for (let i = this.seats.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [this.seats[i], this.seats[j]] = [this.seats[j], this.seats[i]]; }
    this.phase = 'play'; this.state = createGame({ map: this.cfg.map, rounds: this.cfg.rounds, seed: (this.rnd() * 2 ** 31) | 0, players: this.seats.map(x => ({ name: x.name, char: x.char })) });
    const ev = this.state.boot; delete this.state.boot;
    this.push(ev, { full: true }); this.cb.room?.(); // 座位剛洗過牌，名單跟開局放在同一則，才不會有人只收到一半
  }
  again() { // 回到大廳再來一局
    if (!this.isHost) return;
    this.phase = 'lobby'; this.state = null; this.miss.clear();
    while (this.seats.length < SEATS) this.seats.push({ ai: true });
    this.seats = this.seats.map(x => { if (x?.id && !x.online) return { ai: true }; if (x) delete x.away; return x; }); this.fix(); this.changed();
  }

  // ── 房主：推進 ──
  push(ev, { sync = false, full = sync } = {}) {
    const t = this.now(), q = this.state.pending;
    if (!sync) { this.seq++; this.pushAt = t; this.readyAt = t + total(ev, this.cfg.speed); this.deadline = this.readyAt + (this.seats[q?.p]?.away ? NAP : THINK); }
    const { rng, ...s } = this.state, left = this.online ? Math.max(0, this.deadline - t) : 0;
    this.send({ t: 'up', seq: this.seq, ev, s, left, ...(sync && { sync }), ...(full && { cfg: this.cfg, seats: this.seats }) });
    if (!sync) this.cb.update?.({ ev, s: structuredClone(s), left });
  }
  act(i, act, n, pre = []) {
    const q = this.state?.pending; if (!q || this.phase !== 'play' || q.p !== i || n !== this.state.n) return false;
    const s = structuredClone(this.state); let ev;
    try { ev = apply(s, act); } catch { return false; }
    this.state = s; this.push([...pre, ...ev]); return true;
  }
  human(i, act, n) { // 真人有動靜就解除代打；輪到他但這一手沒成立的話，思考時間重新起算
    const x = this.seats[i]; if (!x?.id) return; const was = x.away; this.miss.delete(x.id);
    if (was) { delete x.away; this.changed(); }
    if (!(act && this.act(i, act, n)) && was && this.state?.pending?.p === i) this.push([]);
  }
  proxy(i, pre) { // 電腦代打，強度跟同桌的電腦一樣。萬一 AI 給了不合法的動作，退回最保守的選擇，對局才不會卡住
    const s = this.state, q = s.pending; let a;
    try { a = chooseAction(s, this.seats[i].level || this.cfg.level, this.rnd); } catch (e) { console.error(e); }
    return [a, { type: 'pass' }, { type: 'roll' }, { type: 'pay' }, { type: 'auto' }, { type: 'pick', i: q.list?.[0] }].some(x => x && this.act(i, x, s.n, pre));
  }
  expire(i) { // 想太久。連續兩次就當作人不在，之後只等一下下，直到他自己有動靜
    const x = this.seats[i]; if (x.away) return this.proxy(i);
    const k = (this.miss.get(x.id) || 0) + 1; this.miss.set(x.id, k); if (k > 1) x.away = true;
    this.proxy(i, [{ t: 'timeout', p: i }]); if (x.away) this.changed();
  }
  // 玩家自己的決定
  play(act) {
    const s = this.state; if (!s?.pending || s.pending.p !== this.seat) return;
    if (this.isHost) return this.human(this.seat, act, s.n);
    this.lastAct = { act, n: s.n, q: JSON.stringify(s.pending) }; this.sent = this.now(); this.sendAct();
  }
  sendAct() { this.send({ t: 'act', act: this.lastAct.act, n: this.lastAct.n }); }
  setAuto(v) { // 託管。自己被判定離開時，按開或關都算回來了；back 會跟著 hi 一直送，直到房主的名單上解除
    this.auto = !!v; if (this.isHost) this.human(this.seat); else if (this.seat >= 0) { delete this.seats[this.seat].away; this.back = true; this.hello(); }
    this.cb.room?.();
  }
  emote(k) { this.send({ t: 'emo', k }); this.cb.emote?.(this.seat, k); if (this.isHost) this.human(this.seat); }

  // 每 250 毫秒左右呼叫一次
  tick() {
    if (this.closed) return;
    const t = this.now(); this.relay?.tick?.(); this.pulse(t);
    if (t - this.lastBeat >= BEAT) this.hello();
    const others = this.online && this.seats.some(x => x?.id && x.id !== this.me.id && x.online);
    if (this.waitHost) { // 有別人在的話，要真的連上並聽過幾秒才算數
      if (others && !this.linked) this.waitHost = t + 5000; else if (t > this.waitHost) { if (this.behind(t)) { this.waitHost = 0; this.joined = true; this.lastHost = t; } else this.takeOver(); } // 別人的進度比較新就讓給別人
      return;
    }
    const q = this.phase === 'play' && this.state?.pending, x = q && this.seats[q.p], shown = t >= this.readyAt + 550 / this.cfg.speed;
    if (!this.isHost) {
      if (this.sent) { if (t - this.sent > 2500) { this.sent = t; this.sendAct(); } }
      else if (this.auto && q && q.p === this.seat && shown) this.play(chooseAction(this.state, this.cfg.level, this.rnd));
      if (!this.joined && !this.failed) { // 從連上中繼站才開始算，連線慢不會被當成沒房間；聽得到其他玩家就多等一下，可能正在換房主
        if (this.linkAt && t - this.linkAt > (this.company ? 30000 : 14000)) { this.failed = true; this.cb.error?.('noroom'); }
        else if (!this.linkAt && t - this.joinAt > 30000) { this.failed = true; this.cb.error?.('offline'); }
      }
      if (this.joined && this.linked && (this.byeAt ? t - this.byeAt : t - Math.max(this.lastHost, this.earAt) - GONE) >= this.line(t)) this.takeOver();
      return this.checkLost();
    }
    // 自己斷線或剛醒來時先停一下：這時判斷不了誰還在，也可能已經有人接手
    if (others && (!this.linked || t < this.holdTo)) return;
    if (this.online) for (const [i, y] of this.seats.entries()) if (y?.id && y.id !== this.me.id && y.online) {
      if (!this.seenAt.has(y.id)) this.seenAt.set(y.id, t); if (t - this.seenAt.get(y.id) <= GONE) continue;
      if (this.phase === 'lobby') { this.seats[i] = { ai: true }; this.fix(); } else y.online = false;
      this.changed();
    }
    if (!x) return;
    if (x.ai || !x.online || (this.auto && q.p === this.seat)) { if (shown) this.proxy(q.p); }
    else if (this.online && t >= this.deadline) this.expire(q.p);
  }
  // 房主不見後，還要等多久才輪到我接手：照座位順序，只算最近有聲音的人；手上進度比別人舊就讓別人先
  line(t) {
    const all = this.seats.filter(x => x?.id && x.id !== this.hostId && (x.id === this.me.id || (x.online && this.near(x.id, t)))), k = all.findIndex(x => x.id === this.me.id);
    return k < 0 ? Infinity : (k + ((this.byeAt && this.byeSeq > this.seq) || this.behind(t) ? all.length : 0)) * 5000;
  }
  near(id, t) { return t - (this.peers.get(id)?.at ?? -Infinity) < 10000; }
  behind(t) { return (this.phase === 'play' && !this.state) || [...this.peers].some(([id, p]) => this.near(id, t) && p.e === this.epoch && p.seq > this.seq); }
  takeOver() {
    const old = this.hostId, a = this.sent && this.lastAct; this.epoch++; this.hostId = this.me.id; this.joined = true;
    this.waitHost = this.byeAt = this.sent = this.holdTo = 0; this.src = ''; this.back = false; this.seenAt.clear(); this.miss.clear();
    const o = this.seats.findIndex(x => x?.id === old && old !== this.me.id);
    if (o >= 0) { if (this.phase === 'lobby') { this.seats[o] = { ai: true }; this.fix(); } else this.seats[o].online = false; }
    const mine = this.seats[this.seat]; if (mine) mine.online = true;
    if (this.phase === 'play' && !this.state) return this.again(); // 還沒拿到盤面就換我當房主，只能回大廳重來
    if (this.phase === 'lobby') return this.changed();
    this.state.rng ??= (this.rnd() * 2 ** 31) | 0;
    this.push([], { full: true }); this.cb.room?.();
    if (a) this.act(this.seat, a.act, a.n); // 我剛才那一手，舊房主沒來得及處理
    this.checkLost();
  }
}
