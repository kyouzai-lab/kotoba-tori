// 音。ファイルは使わず、その場で作る（Web Audio）。
let ac = null, muted = false;
try { muted = localStorage.getItem('kt_mute') === '1'; } catch (_) {}

export const SC = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];   // ド・レ・ミ・ソ・ラ…

export function tone(f, d = .12, type = 'triangle', v = .16, when = 0) {
  if (muted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + when;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + d + .03);
  } catch (_) {}
}
// iPad は、画面にさわってからでないと音が出ない。スリープからもどったあとも止まったままのことがある
export function unlock() {
  if (!ac || ac.state === 'running') return;
  try { const p = ac.resume(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
}
export const isMuted = () => muted;
export function setMuted(v) { muted = v; try { localStorage.setItem('kt_mute', v ? '1' : '0'); } catch (_) {} }
