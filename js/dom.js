export const $ = (q, r = document) => r.querySelector(q);
// 文字一律走 textContent，玩家名稱不會被當成 HTML
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false && x !== '')); return e;
}
export function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.k); toast.k = setTimeout(() => e.classList.remove('on'), 2600); }
export const store = {
  get(k, d = null, s = localStorage) { try { return JSON.parse(s.getItem('st-' + k)) ?? d; } catch { return d; } },
  set(k, v, s = localStorage) { try { s.setItem('st-' + k, JSON.stringify(v)); } catch { /* 無痕模式也能玩 */ } },
  del(k, s = localStorage) { try { s.removeItem('st-' + k); } catch { /* 同上 */ } },
};
// 用 Worker 計時：分頁切到背景時也不會被瀏覽器放慢，房主才不會卡住大家
export function ticker(ms, fn) {
  try { const w = new Worker(URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }))); w.onmessage = fn; return () => w.terminate(); }
  catch { const k = setInterval(fn, ms); return () => clearInterval(k); }
}
