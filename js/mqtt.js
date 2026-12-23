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
export class Mqtt {
  constructor(url, topic, { onMessage, onState }) { Object.assign(this, { url, topic, onMessage, onState, up: false, dead: false, wait: 1000 }); this.open(); }
  open() {
    if (this.dead) return;
    const ws = this.ws = new WebSocket(this.url, 'mqtt'), ps = new Parser();
    ws.binaryType = 'arraybuffer'; this.seen = Date.now();
    ws.onopen = () => ws.send(connectPacket('st' + Math.random().toString(36).slice(2, 14)));
    ws.onmessage = e => {
      this.seen = Date.now();
      for (const p of ps.feed(new Uint8Array(e.data))) {
        if (p.type === 2) { if (p.body[1]) return ws.close(); ws.send(subscribePacket(this.topic)); }
        else if (p.type === 9) { this.up = true; this.wait = 1000; this.onState(); }
        else if (p.type === 3 && p.topic === this.topic) this.onMessage(p.payload);
      }
    };
    ws.onclose = () => { if (this.ws !== ws) return; this.up = false; this.onState(); if (!this.dead) { setTimeout(() => this.open(), this.wait); this.wait = Math.min(15000, this.wait * 1.7); } };
    ws.onerror = () => {};
    setTimeout(() => { if (this.ws === ws && !this.up && ws.readyState < 2) ws.close(); }, 9000); // 卡住就重來
  }
  ping() { // 每 15 秒呼叫一次；45 秒沒聲音就重連
    if (this.ws.readyState !== 1) return;
    if (Date.now() - this.seen > 45000) { const w = this.ws; w.onclose = null; w.close(); this.up = false; this.onState(); return this.open(); }
    this.ws.send(new Uint8Array([0xc0, 0]));
  }
  send(payload) { if (this.up && this.ws.readyState === 1) this.ws.send(publishPacket(this.topic, payload)); }
  close() { this.dead = true; this.up = false; this.ws.close(); }
}
