// Web Audio playback of clips the tabs build. One shared context, created on the first
// click (browsers only allow audio after a user gesture). Starting a clip stops the last one.

let ctx = null, current = null;

export function audioContext() {
  if (!ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function sampleRate() {
  return audioContext()?.sampleRate ?? 48000;
}

/** Play a Float32Array at the context's sample rate. Resolves when it ends. */
export function play(data, onEnd) {
  const c = audioContext();
  if (!c) return false;
  stop();
  const buf = c.createBuffer(1, data.length, c.sampleRate);
  buf.copyToChannel(data, 0);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  src.onended = () => { if (current === src) current = null; onEnd?.(); };
  src.start();
  current = src;
  return true;
}

export function stop() {
  if (current) { try { current.stop(); } catch { /* already stopped */ } current = null; }
}

export function playing() { return current !== null; }
