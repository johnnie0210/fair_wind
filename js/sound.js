// 효과음 (Web Audio로 합성, 파일 없음)
let ctx = null;
let volume = 0.5;

export function setVolume(v) { volume = Math.max(0, Math.min(1, v)); }
/** 첫 터치 때 오디오 준비 (브라우저 자동재생 정책) */
export function unlockAudio() {
  if (globalThis.navigator?.userActivation && !navigator.userActivation.isActive) return;
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return;
  try { ctx = new AC(); } catch { ctx = null; }
}

function tone(freq, start, dur, type = 'sine', gain = 0.3) {
  if (!ctx || ctx.state !== 'running' || volume <= 0) return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain * volume, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const SOUNDS = {
  coin: () => { tone(1320, 0, 0.12, 'triangle', 0.25); tone(1760, 0.07, 0.18, 'triangle', 0.22); },
  bell: () => { tone(880, 0, 0.9, 'sine', 0.3); tone(1320, 0, 0.6, 'sine', 0.12); },
  alarm: () => { [0, 0.18, 0.36].forEach((s) => tone(330, s, 0.14, 'square', 0.12)); },
  sail: () => { tone(392, 0, 0.25, 'triangle', 0.2); tone(523, 0.15, 0.35, 'triangle', 0.2); },
  thunder: () => { tone(80, 0, 0.6, 'sawtooth', 0.15); tone(60, 0.1, 0.7, 'sawtooth', 0.12); },
  error: () => { tone(220, 0, 0.18, 'square', 0.1); },
  click: () => { tone(660, 0, 0.05, 'triangle', 0.12); },
};
export function play(name) {
  try { SOUNDS[name]?.(); } catch { /* 소리 실패는 무시 */ }
}
