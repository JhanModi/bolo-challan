// Free speech-to-text: the browser's built-in Web Speech API (Chrome uses
// Google's recogniser, Gujarati = "gu-IN"). No API key, no cost. It needs
// internet; when it fails the app still works through typing and tapping.

const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

export const speechSupported = () => !!Recognition;

/**
 * Tap-to-talk recogniser. One utterance per tap; Chrome stops by itself when
 * he pauses. Several alternatives come back so the parser can pick the one
 * that fits the catalog best.
 */
export function createRecognizer({ lang = 'gu-IN', onStart, onInterim, onFinal, onError, onEnd }) {
  if (!Recognition) return null;
  let rec = null;
  let finals = [];
  let active = false;

  function build() {
    const r = new Recognition();
    r.lang = lang;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.continuous = false;
    r.onstart = () => { active = true; onStart?.(); };
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finals[i] = [...res].map((a) => a.transcript.trim());
        else interim += res[0].transcript;
      }
      const sofar = finals.filter(Boolean).map((f) => f[0]).join(' ');
      onInterim?.((sofar + ' ' + interim).trim());
    };
    r.onerror = (e) => onError?.(e.error);
    r.onend = () => {
      active = false;
      const parts = finals.filter(Boolean);
      if (parts.length) {
        // alternative k = k-th guess of every segment (falling back to the best)
        const n = Math.max(...parts.map((p) => p.length));
        const alts = [];
        for (let k = 0; k < n; k++) alts.push(parts.map((p) => p[k] ?? p[0]).join(' '));
        onFinal?.(alts);
      }
      onEnd?.();
    };
    return r;
  }

  return {
    get active() { return active; },
    setLang(l) { lang = l; },
    start() {
      finals = [];
      rec = build();
      try { rec.start(); } catch { /* already started */ }
    },
    stop() { rec?.stop(); },
    abort() { rec?.abort(); },
  };
}
