// Short tones for hands-free billing, so he knows what happened without looking:
// a bill opened, a line was added, something needs him, the bill was saved.
// Tones, not words: the microphone is listening, and a beep never turns into text.
// Browsers only allow sound after a tap, so the first tap anywhere unlocks it.

let ctx = null;
let on = true;

function audio() {
  if (!ctx) {
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    try { ctx = new AC(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => audio(), { once: true, capture: true, passive: true });
}

// [frequency Hz, start s, length s]
const TUNES = {
  start: [[660, 0, 0.09], [880, 0.1, 0.12]],
  add: [[1040, 0, 0.06]],
  ask: [[440, 0, 0.12], [440, 0.18, 0.12]],
  saved: [[660, 0, 0.08], [880, 0.09, 0.08], [1320, 0.18, 0.16]],
  cancel: [[600, 0, 0.1], [400, 0.12, 0.16]],
};

export function setCues(enabled) { on = !!enabled; }

export function cue(name) {
  if (!on) return;
  const tune = TUNES[name];
  const a = tune && audio();
  if (!a || a.state !== 'running') return;
  const t0 = a.currentTime + 0.01;
  for (const [f, at, len] of tune) {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, t0 + at);
    gain.gain.exponentialRampToValueAtTime(0.35, t0 + at + 0.015); // loud enough over the chakki
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
    osc.connect(gain).connect(a.destination);
    osc.start(t0 + at);
    osc.stop(t0 + at + len + 0.02);
  }
}
