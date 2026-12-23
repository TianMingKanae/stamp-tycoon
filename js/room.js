// 房間：單機與連線共用同一套流程。房主執行引擎並廣播結果，其他人送出決定。
// 房主斷線時，順位最前的在線玩家用手上的最新狀態接任房主。
import { createGame, apply } from './engine.js';
import { chooseAction, AI_LEVELS } from './ai.js';
import { CHARS, CHAR } from './characters.js';
import { MAPS } from './maps.js';
import { total } from './timing.js';

export const SEATS = 4, BEAT = 3000, GONE = 13000, THINK = 40000;
export const EMOTES = ['讚啦', '哈哈哈', '拜託不要', '快一點', '太扯了', '對不起'];
const clean = s => String(s ?? '').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 8) || '旅客';
const AI_NAMES = ['站務員', '便當哥', '月台貓', '剪票機'];
export const newCode = () => { const a = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; return [...crypto.getRandomValues(new Uint32Array(6))].map(v => a[v % a.length]).join(''); };

export class Room {
  // cb：room() 名單變動、update({ev,s,left}) 遊戲推進、emote(seat,k)、status(n)、error(msg)
  constructor({ me, code = null, cb = {}, now = Date.now, openRelay = null, rnd = Math.random }) {
    Object.assign(this, { me: { ...me, name: clean(me.name) }, code, cb, now, openRelay, rnd });
    this.epoch = 0; this.seq = 0; this.phase = 'lobby'; this.hostId = null; this.seats = []; this.state = null;
    this.cfg = { map: 'tw', rounds: 25, level: 'normal', speed: 1 };
    this.lastHost = 0; this.seenAt = {}; this.lastBeat = 0; this.readyAt = 0; this.deadline = 0; this.closed = false;
  }
  get isHost() { return this.hostId === this.me.id; }
  get seat() { return this.seats.findIndex(x => x?.id === this.me.id); }
  get online() { return !!this.openRelay; }

  // ── 進房 ──
  async connect() {
    if (this.online) this.relay = await this.openRelay(this.code, { onMessage: m => this.recv(m), onStatus: n => { if (this.closed) return; if (n) this.linkAt ??= this.now(); this.cb.status?.(n); if (n) this.hello(); } });
  }
  async host(cfg = {}) {
    Object.assign(this.cfg, cfg); this.hostId = this.me.id; this.epoch = 1;
    this.seats = Array.from({ length: SEATS }, (_, i) => (i ? { ai: true } : { id: this.me.id, name: this.me.name, char: this.me.char, online: true }));
    this.fix(); await this.connect(); this.changed();
  }
  async join() { this.joinAt = this.now(); this.lastHost = this.now(); await this.connect(); this.hello(); }
  // 重新整理後回來：先聽幾秒，沒有新房主才自己接著當
  async resume(snap) {
    Object.assign(this, { epoch: snap.epoch, seq: snap.seq, phase: snap.phase, cfg: snap.cfg, seats: snap.seats, state: snap.state });
    if (snap.host) { this.hostId = null; this.waitHost = this.now() + (this.online ? 5000 : 0); }
    this.joinAt = this.now(); this.lastHost = this.now(); await this.connect(); this.hello(); this.cb.room?.();
  }
  snapshot() { return { code: this.code, epoch: this.epoch, seq: this.seq, phase: this.phase, cfg: this.cfg, seats: this.seats, state: this.state, host: this.isHost || !!this.waitHost, at: this.now() }; }
  leave() { if (this.closed) return; this.send({ t: 'bye' }); this.closed = true; this.relay?.close(); }

  send(m) { this.relay?.send({ ...m, f: this.me.id, e: this.epoch }); }
  hello() { if (!this.isHost) this.send({ t: 'hi', name: this.me.name, char: this.me.char, seq: this.seq }); else this.beat(); }
  beat() { this.send({ t: 'room', cfg: this.cfg, seats: this.seats, phase: this.phase, seq: this.seq }); }
  changed() { this.beat(); this.cb.room?.(); }

  // ── 收訊息 ──
  recv(m) {
    if (this.closed || !m || typeof m !== 'object' || typeof m.f !== 'string' || m.f === this.me.id) return;
    if (m.t === 'room' || m.t === 'up') return this.fromHost(m);
    if (m.t === 'emo') { const i = this.seats.findIndex(x => x?.id === m.f); if (i >= 0 && EMOTES[m.k]) this.cb.emote?.(i, m.k); return; }
    if (m.t === 'bye' && m.f === this.hostId) { this.lastHost = -Infinity; const h = this.seats.find(x => x?.id === m.f); if (h) h.online = false; return; }
    if (!this.isHost) return;
    this.seenAt[m.f] = this.now();
    let i = this.seats.findIndex(x => x?.id === m.f);
    if (m.t === 'hi') {
      if (i < 0) i = this.admit(m);
      if (i >= 0 && !this.seats[i].online) { this.seats[i].online = true; this.changed(); }
      if (this.phase === 'play' && m.seq !== this.seq) this.push([], true);
    } else if (i < 0) return;
    else if (m.t === 'bye') { if (this.phase === 'lobby') { this.seats[i] = { ai: true }; this.fix(); } else this.seats[i].online = false; this.changed(); }
    else if (m.t === 'set') this.setSeat(i, m);
    else if (m.t === 'act') this.act(i, m.act, m.n);
  }
  admit(m) {
    const name = clean(m.name); let i;
    if (this.phase === 'play') { // 換了分頁或裝置，用同名認回自己的座位
      i = this.seats.findIndex(x => x?.id && !x.online && x.name === name);
      if (i >= 0) this.seats[i].id = m.f;
    } else {
      i = this.seats.findIndex(x => x?.ai); if (i < 0) i = this.seats.findIndex(x => !x);
      if (i >= 0) { this.seats[i] = { id: m.f, name, char: null, online: true }; this.setSeat(i, m); }
    }
    this.changed(); return i;
  }
  fromHost(m) {
    if (m.e < this.epoch || (m.e === this.epoch && this.isHost && m.f > this.me.id)) { if (this.isHost) this.beat(); return; }
    if (m.f !== this.hostId) { this.hostId = m.f; this.waitHost = 0; }
    const newer = m.e > this.epoch; this.epoch = m.e; this.lastHost = this.now(); this.joined = true;
    if (m.t === 'room') {
      if (!MAPS[m.cfg?.map] || !Array.isArray(m.seats)) return;
      this.cfg = m.cfg; this.seats = m.seats.slice(0, SEATS); this.phase = m.phase;
      if (m.phase === 'lobby') { this.state = null; this.seq = m.seq; }
      this.cb.room?.();
      if (m.phase === 'play' && m.seq !== this.seq) this.hello();
    } else {
      if (!newer && m.seq <= this.seq && !(m.sync && !this.state)) return;
      const jump = m.sync || !this.state; this.seq = m.seq; this.state = m.s; this.phase = 'play'; this.sent = 0;
      this.cb.update?.({ ev: jump ? [] : m.ev, s: m.s, left: m.left, reset: jump });
    }
  }

  // ── 房主：名單 ──
  fix() { // 電腦避開真人選走的角色
    const used = new Set(this.seats.filter(x => x?.id).map(x => x.char)), free = CHARS.map(c => c.id).filter(c => !used.has(c));
    this.seats.forEach((x, i) => {
      if (!x?.ai) return;
      const k = free.indexOf(x.char), c = k >= 0 ? free.splice(k, 1)[0] : free.splice(Math.floor(this.rnd() * free.length), 1)[0];
      this.seats[i] = { ai: true, char: c, name: AI_NAMES[i], level: Object.hasOwn(AI_LEVELS, x.level) ? x.level : this.cfg.level };
    });
  }
  setSeat(i, { name, char }) {
    if (this.phase !== 'lobby') return;
    const x = this.seats[i]; if (!x?.id) return;
    if (name !== undefined) x.name = clean(name);
    const taken = c => this.seats.some((y, k) => k !== i && y?.id && y.char === c);
    if (Object.hasOwn(CHAR, char) && !taken(char)) x.char = char;
    if (!x.char) x.char = CHARS.find(c => !taken(c.id)).id;
    this.fix(); this.changed();
  }
  pickChar(char) { this.me.char = char; if (this.isHost) this.setSeat(this.seat, { char }); else this.send({ t: 'set', char }); }
  setCfg(p) { if (this.isHost && this.phase === 'lobby') { Object.assign(this.cfg, p); if (p.level) this.seats.forEach(x => { if (x?.ai) x.level = p.level; }); this.changed(); } }
  cycleSeat(i) { // 電腦 ↔ 空位
    if (!this.isHost || this.phase !== 'lobby' || this.seats[i]?.id) return;
    if (this.seats[i] && this.seats.filter(Boolean).length <= 2) return;
    this.seats[i] = this.seats[i] ? null : { ai: true }; this.fix(); this.changed();
  }
  start() {
    if (!this.isHost || this.phase !== 'lobby') return;
    this.seats = this.seats.filter(Boolean); if (this.seats.length < 2) return;
    for (let i = this.seats.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [this.seats[i], this.seats[j]] = [this.seats[j], this.seats[i]]; }
    this.phase = 'play'; this.state = createGame({ map: this.cfg.map, rounds: this.cfg.rounds, players: this.seats.map(x => ({ name: x.name, char: x.char })) });
    const ev = this.state.boot; delete this.state.boot;
    this.changed(); this.push(ev);
  }
  again() { // 回到大廳再來一局
    if (!this.isHost) return;
    this.phase = 'lobby'; this.state = null;
    while (this.seats.length < SEATS) this.seats.push({ ai: true });
    this.seats = this.seats.map(x => (x?.id && !x.online ? { ai: true } : x)); this.fix(); this.changed();
  }

  // ── 房主：推進 ──
  push(ev, sync = false) {
    const t = this.now();
    if (!sync) { this.seq++; this.readyAt = t + total(ev, this.cfg.speed); this.deadline = this.readyAt + THINK; }
    const { rng, ...s } = this.state, left = this.online ? this.deadline - t : 0;
    this.send({ t: 'up', seq: this.seq, ev, s, left, sync });
    if (!sync) this.cb.update?.({ ev, s: structuredClone(s), left });
  }
  act(i, act, n) {
    const q = this.state?.pending; if (!q || this.phase !== 'play' || q.p !== i || n !== this.state.n) return false;
    const s = structuredClone(this.state); let ev;
    try { ev = apply(s, act); } catch { return false; }
    this.state = s; this.push(ev); return true;
  }
  // 玩家自己的決定
  play(act) {
    if (!this.state?.pending || this.state.pending.p !== this.seat) return;
    if (this.isHost) return this.act(this.seat, act, this.state.n);
    this.lastAct = { t: 'act', act, n: this.state.n }; this.sent = this.now(); this.send(this.lastAct);
  }
  emote(k) { this.send({ t: 'emo', k }); this.cb.emote?.(this.seat, k); }

  // 每 250 毫秒左右呼叫一次
  tick() {
    if (this.closed) return;
    const t = this.now();
    if (t - this.lastBeat > BEAT) { this.lastBeat = t; this.hello(); }
    if (this.waitHost && t > this.waitHost) { this.waitHost = 0; return this.takeOver(); }
    if (!this.isHost) {
      if (this.sent && t - this.sent > 2500) { this.sent = t; this.send(this.lastAct); }
      if (!this.joined && !this.waitHost && !this.failed) { // 從連上中繼站才開始算，連線慢不會被當成沒房間
        if (this.linkAt && t - this.linkAt > 14000) { this.failed = true; this.cb.error?.('noroom'); }
        else if (!this.linkAt && t - this.joinAt > 30000) { this.failed = true; this.cb.error?.('offline'); }
      }
      if (this.joined && t - this.lastHost > GONE) {
        const line = this.seats.filter(x => x?.id && x.online && x.id !== this.hostId), k = line.findIndex(x => x.id === this.me.id);
        const lost = this.lastHost === -Infinity ? t - (this.byeAt ??= t) : t - this.lastHost - GONE;
        if (k >= 0 && this.relay?.up && lost >= k * 5000) this.takeOver();
      } else this.byeAt = undefined;
      return;
    }
    if (this.online) for (const [i, x] of this.seats.entries()) if (x?.id && x.id !== this.me.id && x.online && t - (this.seenAt[x.id] ??= t) > GONE) {
      if (this.phase === 'lobby') { this.seats[i] = { ai: true }; this.fix(); } else x.online = false;
      this.changed();
    }
    const q = this.state?.pending; if (this.phase !== 'play' || !q) return;
    const x = this.seats[q.p], bot = x.ai || !x.online;
    if (bot ? t >= this.readyAt + 550 / this.cfg.speed : this.online && t >= this.deadline) this.act(q.p, chooseAction(this.state, x.level || 'normal', this.rnd), this.state.n);
  }
  takeOver() {
    const old = this.hostId; this.epoch++; this.hostId = this.me.id; this.seenAt = {}; this.joined = true; this.byeAt = undefined; this.sent = 0;
    const o = this.seats.findIndex(x => x?.id === old && old !== this.me.id);
    if (o >= 0) { if (this.phase === 'lobby') { this.seats[o] = { ai: true }; this.fix(); } else this.seats[o].online = false; }
    const mine = this.seats[this.seat]; if (mine) mine.online = true;
    if (this.state) this.state.rng ??= (this.rnd() * 2 ** 31) | 0;
    this.changed(); if (this.phase === 'play') this.push([]);
  }
}
