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
  const seen = new Set(); let chain = Promise.resolve(), out = Promise.resolve();
  const recv = data => {
    if (data.length < 29) return;
    const id = String.fromCharCode(...data.subarray(0, 12)); if (seen.has(id)) return;
    seen.add(id); if (seen.size > 600) seen.delete(seen.values().next().value);
    chain = chain.then(async () => {
      try { const m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)))); onMessage(m); }
      catch (e) { if (e instanceof SyntaxError || e.name === 'OperationError') return; console.error(e); }
    });
  };
  const status = () => onStatus?.(cs.filter(c => c.up).length);
  const cs = []; for (const b of brokers) cs.push(new Mqtt(b, topic, { onMessage: recv, onState: status }));
  const timer = setInterval(() => cs.forEach(c => c.ping()), 15000);
  return {
    get up() { return cs.filter(c => c.up).length; },
    send(m) {
      out = out.then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(m))));
        const data = new Uint8Array(12 + ct.length); data.set(iv); data.set(ct, 12);
        seen.add(String.fromCharCode(...iv)); cs.forEach(c => c.send(data));
      }); return out;
    },
    close() { clearInterval(timer); out.then(() => setTimeout(() => cs.forEach(c => c.close()), 150)); },
  };
}
