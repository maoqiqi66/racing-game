// EMBER CIRCUIT — audio.js
// One job: every sound, synthesised live with WebAudio. No audio files.
// Engine hum follows speed, skid noise follows drift, beeps mark the
// countdown and a short arpeggio marks the finish.
let ctx = null;
let engineOsc = null;
let engineOsc2 = null;
let engineGain = null;
let skidSrc = null;
let skidGain = null;
let musicTimer = null;
let muted = false;

function ensureCtx() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc2 = ctx.createOscillator();
  engineOsc2.type = 'square';
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 900;
  engineOsc.connect(filt);
  engineOsc2.connect(filt);
  filt.connect(engineGain);
  engineGain.connect(ctx.destination);
  engineOsc.start();
  engineOsc2.start();
  // Skid: looped noise through a bandpass.
  const len = ctx.sampleRate * 1;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  skidSrc = ctx.createBufferSource();
  skidSrc.buffer = buf;
  skidSrc.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1100;
  bp.Q.value = 0.8;
  skidGain = ctx.createGain();
  skidGain.gain.value = 0;
  skidSrc.connect(bp);
  bp.connect(skidGain);
  skidGain.connect(ctx.destination);
  skidSrc.start();
  return ctx;
}

export function unlockAudio() {
  const c = ensureCtx();
  if (c && c.state === 'suspended') c.resume();
}

function blip(freq, dur, type, vol, when = 0) {
  if (muted) return;
  const c = ensureCtx();
  if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export function beepCountdown(final) {
  blip(final ? 880 : 440, final ? 0.5 : 0.18, 'sine', 0.22);
}

export function beepCheckpoint() {
  blip(660, 0.12, 'triangle', 0.14);
  blip(990, 0.16, 'triangle', 0.12, 0.09);
}

export function jingleFinish() {
  [523, 659, 784, 1047].forEach((f, i) => blip(f, 0.34, 'triangle', 0.2, i * 0.13));
}

// Called every frame while racing: engine pitch follows speed, skid
// follows drift. Silent on the title screen.
export function updateEngine(speed01, throttle, drifting, racing) {
  if (muted) return;
  const c = ensureCtx();
  if (!c || !engineOsc) return;
  const target = racing ? 0.05 + throttle * 0.05 + speed01 * 0.05 : 0;
  engineGain.gain.setTargetAtTime(target, c.currentTime, 0.08);
  const f = 62 + speed01 * 165 + (drifting ? 26 : 0);
  engineOsc.frequency.setTargetAtTime(f, c.currentTime, 0.06);
  engineOsc2.frequency.setTargetAtTime(f * 1.494, c.currentTime, 0.06);
  if (skidGain) skidGain.gain.setTargetAtTime(drifting && racing ? 0.05 : 0, c.currentTime, 0.05);
}

// A quiet two-note bass pulse loop, started on first gesture.
export function startMusic() {
  const c = ensureCtx();
  if (!c || musicTimer) return;
  let step = 0;
  const bass = [110, 0, 130.8, 0, 98, 0, 146.8, 0];
  musicTimer = setInterval(() => {
    if (muted || !ctx) return;
    const f = bass[step % bass.length];
    step++;
    if (f) blip(f, 0.22, 'sine', 0.05);
  }, 300);
}

export function toggleMute() {
  muted = !muted;
  if (engineGain && ctx) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  if (skidGain && ctx) skidGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  return muted;
}
