// 極簡 MQTT 3.1.1 客戶端（只有 QoS 0），走瀏覽器內建的 WebSocket。
const enc = new TextEncoder(), dec = new TextDecoder();
const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(head, body) {
  const len = []; let n = body.length;
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; len.push(d); } while (n);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = head; out.set(len, 1); out.set(body, 1 + len.length); return out;
}
export const connectPacket = id => packet(0x10, Uint8Array.from([...str('MQTT'), 4, 2, 0, 40, ...str(id)]));
export const subscribePacket = topic => packet(0x82, Uint8Array.from([0, 1, ...str(topic), 0]));
export function publishPacket(topic, payload) {
  const t = str(topic), b = new Uint8Array(t.length + payload.length); b.set(t); b.set(payload, t.length); return packet(0x30, b);
}
export class Parser { // 封包可能被拆開或黏在一起
  buf = new Uint8Array(0);
  feed(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length); b.set(this.buf); b.set(chunk, this.buf.length); this.buf = b;
    const out = [];
    for (;;) {
      let len = 0, mul = 1, i = 1, d;
      do { if (i >= this.buf.length) return out; d = this.buf[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128 && i < 5);
      if (this.buf.length < i + len) return out;
      const type = this.buf[0] >> 4, qos = (this.buf[0] >> 1) & 3, body = this.buf.slice(i, i + len);
      this.buf = this.buf.slice(i + len);
      if (type === 3) { const n = (body[0] << 8) | body[1]; out.push({ type, topic: dec.decode(body.subarray(2, 2 + n)), payload: body.slice(2 + n + (qos ? 2 : 0)) }); }
      else out.push({ type, body });
    }
  }
}
// 一條連線。時限不靠 setTimeout，也不等 onclose：背景分頁的計時器會被放慢，
// 卡在「連線中」或「關閉中」的 WebSocket 也可能很久都不通知，所以全部由 tick() 比對。
// clock 只算頁面醒著的時間。電腦很忙時背景分頁可能一停就是十幾秒，那不是連線的錯，照時鐘算會把好好的連線砍掉。
const STEP = 8000, QUIET = 8000, DEAD = 20000, PROBE = 4000, GIVEN_UP = 60000, NAP = 2500; // keepalive 是 40 秒，中繼站 60 秒沒聽到就會斷線
export class Mqtt {
  constructor(url, topic, { onMessage, onState }) { Object.assign(this, { url, topic, onMessage, onState, up: false, dead: false, ws: null, tries: 0, clock: 0, tickAt: Date.now() }); this.open(); }
  open() {
    if (this.dead) return;
    const ps = new Parser(), step = Math.min(20000, STEP * 1.5 ** this.tries); let ws; // 一次比一次多等一點，慢的裝置或中繼站才不會每次都差一點
    this.at = Date.now(); this.limit = this.clock + step; this.seen = this.pinged = this.clock; this.probe = 0;
    try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch { return this.drop(); }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { this.limit = this.clock + step; ws.send(connectPacket('st' + Math.random().toString(36).slice(2, 14))); }; // 每過一關重新計時
    ws.onmessage = e => {
      this.seen = this.clock; this.probe = 0;
      for (const p of ps.feed(new Uint8Array(e.data))) {
        if (this.ws !== ws) return;
        if (p.type === 2) { if (p.body[1]) return this.drop(); this.limit = this.clock + step; ws.send(subscribePacket(this.topic)); }
        else if (p.type === 9) { if (p.body[2] & 128) return this.drop(); this.up = true; this.tries = 0; this.onState(); }
        else if (p.type === 3 && p.topic === this.topic) this.onMessage(p.payload);
      }
    };
    ws.onclose = () => this.drop();
  }
  drop() { // 放掉目前這條，排下一次
    const ws = this.ws; this.ws = null; this.up = false;
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; try { ws.close(); } catch { /* 本來就壞了 */ } }
    if (this.dead) return;
    this.downAt = this.clock; this.wait = Math.min(12000, 800 * 1.7 ** this.tries++); this.onState();
  }
  redo() { this.drop(); this.open(); }
  // 常常呼叫，多叫無妨。alone：一條都沒連上，這時不必客氣，兩秒半就重試
  tick(alone = false) {
    if (this.dead) return; const t = Date.now(), gap = t - this.tickAt; this.tickAt = t; this.clock += Math.min(Math.max(0, gap), NAP);
    if (!this.ws) { if (this.clock - this.downAt >= (alone ? Math.min(NAP, this.wait) : this.wait)) this.open(); return; }
    if (this.ws.readyState > 1) return this.drop();
    if (!this.up) { if (this.clock > this.limit) this.redo(); return; }
    if (gap > GIVEN_UP) return this.redo();
    if (gap > 5000) return this.check();
    if (this.probe ? this.clock > this.probe : this.clock - this.seen > DEAD) return this.redo();
    if (this.clock - Math.max(this.seen, this.pinged) > QUIET) this.ping();
  }
  ping() { this.pinged = this.clock; if (this.ws.readyState === 1) this.ws.send(new Uint8Array([0xc0, 0])); }
  check() { this.probe = this.clock + PROBE; this.ping(); } // 看似連著，問一聲，沒回應就重連
  kick() { // 回到前景或網路恢復：不等退避
    if (this.dead) return; const t = Date.now();
    if (this.up) return t - this.tickAt > GIVEN_UP ? this.redo() : this.probe ? undefined : this.check();
    if (this.ws && t - this.at < PROBE) return;
    if (this.ws) this.drop(); this.tries = 0; this.open();
  }
  send(payload) { if (this.up && this.ws.readyState === 1) this.ws.send(publishPacket(this.topic, payload)); }
  close() { this.dead = true; this.drop(); }
}
