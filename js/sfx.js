// 音效全部即時合成，不載入音檔。
let ctx, mute = localStorage.getItem('st-mute') === '1';
export const muted = () => mute;
export const toggleMute = () => { mute = !mute; localStorage.setItem('st-mute', mute ? '1' : '0'); return mute; };
function tone(f, t = 0, d = 0.12, type = 'triangle', v = 0.12, to = f) {
  const o = ctx.createOscillator(), g = ctx.createGain(), s = ctx.currentTime + t;
  o.type = type; o.frequency.setValueAtTime(f, s); o.frequency.exponentialRampToValueAtTime(to, s + d);
  g.gain.setValueAtTime(v, s); g.gain.exponentialRampToValueAtTime(0.0001, s + d); o.connect(g).connect(ctx.destination); o.start(s); o.stop(s + d);
}
function noise(t, d, v, f) {
  const n = ctx.sampleRate * d, b = ctx.createBuffer(1, n, ctx.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ctx.createBufferSource(), q = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; q.type = 'lowpass'; q.frequency.value = f; g.gain.value = v; s.connect(q).connect(g).connect(ctx.destination); s.start(ctx.currentTime + t);
}
const S = {
  dice: () => [0, .09, .17, .28, .42, .6].forEach(t => noise(t, .05, .35, 2600)),
  step: () => tone(520, 0, .06, 'sine', .08),
  gain: () => { tone(880, 0, .08, 'square', .04); tone(1320, .07, .16, 'square', .04); },
  lose: () => tone(330, 0, .22, 'triangle', .1, 180),
  stamp: () => { noise(0, .12, .7, 420); tone(120, 0, .14, 'sine', .25, 60); },
  card: () => { tone(660, 0, .1); tone(880, .1, .18); },
  skill: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * .06, .2, 'sawtooth', .05)),
  bad: () => { tone(220, 0, .25, 'sawtooth', .06, 110); tone(207, .05, .3, 'sawtooth', .05, 98); },
  turn: () => { tone(784, 0, .1, 'sine', .12); tone(1047, .1, .2, 'sine', .12); },
  win: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * .13, .3, 'triangle', .13)),
};
export function sfx(k) {
  if (mute || document.hidden) return;
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') { ctx.resume(); if (ctx.state === 'suspended') return; } S[k](); } catch { /* 沒有音效裝置也能玩 */ }
}
addEventListener('pointerdown', () => { try { ctx ??= new AudioContext(); ctx.resume(); } catch { /* 同上 */ } }, { once: true });
