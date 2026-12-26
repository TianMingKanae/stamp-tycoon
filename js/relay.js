// 房間頻道：同時連多個公用 MQTT 中繼站，同一則訊息每個都送，收到後去重複。
// 內容用房號推導出的金鑰做 AES-GCM 加密，中繼站只看得到亂碼。
import { Mqtt } from './mqtt.js';
export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const VER = 'stamp-tycoon/v2/'; // 規則數值改動時加一，新舊版本才不會進到同一間房
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export async function openRelay(code, { onMessage, onStatus, brokers = BROKERS }) {
  const key = await crypto.subtle.importKey('raw', await sha(VER + 'key/' + code), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const topic = VER + [...(await sha(VER + 'topic/' + code)).slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
  const seen = new Set(), cs = []; let chain = Promise.resolve(), out = Promise.resolve(), heard = 0;
  const recv = data => {
    heard = Date.now(); if (data.length < 29 || data.length > 65536) return; // 自己送的也會繞回來，表示這條路真的通
    const id = String.fromCharCode(...data.subarray(0, 12)); if (seen.has(id)) return;
    seen.add(id); if (seen.size > 600) seen.delete(seen.values().next().value);
    chain = chain.then(async () => {
      try { const m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)))); onMessage(m); }
      catch (e) { if (e instanceof SyntaxError || e.name === 'OperationError') return; console.error(e); }
    });
  };
  let told = -1; const count = () => cs.filter(c => c.up).length, status = () => { const n = count(); if (n !== told) onStatus?.(told = n); }; // 壞掉的中繼站會一直重試，數目沒變就不必通知
  for (const b of brokers) cs.push(new Mqtt(b, topic, { onMessage: recv, onState: status }));
  // 房間的 tick 也會呼叫這裡（走 Worker，背景分頁不會被放慢），這個計時器只是保底
  const tick = () => { const alone = !count(); cs.forEach(c => c.tick(alone)); }, timer = setInterval(tick, 1000);
  const kick = () => cs.forEach(c => c.kick()), shown = () => { if (!document.hidden) kick(); };
  globalThis.addEventListener?.('online', kick); globalThis.document?.addEventListener('visibilitychange', shown);
  return {
    get up() { return count(); },
    get fresh() { return Date.now() - heard < 9000; }, // 房間每 3 秒會送一次訊息，這麼久沒聽到回音就是斷了
    tick,
    send(m) {
      const text = enc.encode(JSON.stringify(m)); // 先轉成文字，排隊期間房間狀態再變也不影響這一則
      out = out.then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text));
        const data = new Uint8Array(12 + ct.length); data.set(iv); data.set(ct, 12);
        seen.add(String.fromCharCode(...iv)); cs.forEach(c => c.send(data));
      }); return out;
    },
    close() {
      clearInterval(timer); globalThis.removeEventListener?.('online', kick); globalThis.document?.removeEventListener('visibilitychange', shown);
      out.then(() => setTimeout(() => cs.forEach(c => c.close()), 150));
    },
  };
}
