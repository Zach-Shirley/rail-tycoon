// Rail Tycoon sound: small synthesised effects (no samples). Muting is remembered per player.
let ctx: AudioContext | null = null;
let out: GainNode;
let muted = false;
try { muted = localStorage.getItem('rail-tycoon.muted') === '1'; } catch { /* storage blocked: sound on */ }
let lastCoin = 0;

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m; try { localStorage.setItem('rail-tycoon.muted', m ? '1' : '0'); } catch { /* storage blocked: lasts until the page closes */ }
  if (ctx) out.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.05);
}
export function unlock() {
  if (ctx) { if (ctx.state !== 'running' && !document.hidden) void ctx.resume(); return; }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  out = ctx.createGain(); out.gain.value = muted ? 0 : 0.5; out.connect(ctx.destination);
}
export function pauseAudio(hidden: boolean) { if (ctx) void (hidden ? ctx.suspend() : ctx.resume()); }

function tone(f: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine', glide?: number) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  /** cash register-ish: two bright notes, throttled so a busy network doesn't chatter */
  coin(big = false) {
    if (!ctx) return; const now = ctx.currentTime;
    if (now - lastCoin < 0.35) return; lastCoin = now;
    tone(big ? 1320 : 1175, 0, 0.12, 0.05, 'triangle'); tone(big ? 1760 : 1568, 0.06, 0.18, 0.045, 'triangle');
  },
  /** a soft two-tone train whistle for new trains */
  whistle() { tone(587, 0, 0.5, 0.05, 'triangle'); tone(740, 0, 0.5, 0.04, 'triangle'); tone(587, 0.55, 0.35, 0.04, 'triangle'); tone(740, 0.55, 0.35, 0.03, 'triangle'); },
  build() { tone(140, 0, 0.18, 0.12, 'sine', 70); tone(320, 0.04, 0.08, 0.05, 'square'); tone(220, 0.14, 0.18, 0.1, 'sine', 90); },
  ui() { tone(880, 0, 0.06, 0.03); },
  no() { tone(330, 0, 0.12, 0.05, 'triangle'); tone(262, 0.1, 0.16, 0.05, 'triangle'); },
  goal() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.35, 0.05, 'triangle')); },
};
