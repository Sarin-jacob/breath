// Spoken guidance. Resolution order: your own recordings → bundled neural-voice clips →
// the device's text-to-speech → (the session falls back to tones).
import { PHRASES } from '../data/phrases.js';
import { assetUrl, decode, voicePack } from './assets.js';
import { audio } from './engine.js';
import { db } from '../core/db.js';
import { gain } from './synth/util.js';

const rotation = {};
/** Rotate through variants so guidance never sounds repetitive; prefer ones that fit `maxDur`. */
function chooseVariant(key, durations, maxDur) {
  const n = durations.length;
  const start = ((rotation[key] ?? Math.floor(Math.random() * n)) + 1) % n;
  let pick = start;
  if (maxDur) {
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n;
      if (durations[i] <= maxDur) { pick = i; break; }
      if (durations[i] < durations[pick]) pick = i;
    }
  }
  rotation[key] = pick;
  return pick;
}

// Every clip is brought to the same speech loudness with headroom to spare, so a phrase sits
// clearly over the music without driving the master limiter (packs arrive peak-normalised to
// ~0 dBFS, and home recordings can be anything).
const SPEECH_RMS = 10 ** (-17 / 20);
const SPEECH_PEAK = 10 ** (-4 / 20);

/**
 * Remove leading/trailing silence so a cue starts exactly when its phase does, and level the
 * loudness.
 */
function trim(ctx, buf) {
  const ch = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (!peak) return buf;
  const thr = Math.max(0.003, peak * 0.03);
  let a = 0;
  let b = ch.length - 1;
  while (a < b && Math.abs(ch[a]) < thr) a++;
  while (b > a && Math.abs(ch[b]) < thr) b--;
  a = Math.max(0, a - Math.floor(buf.sampleRate * 0.015));
  b = Math.min(ch.length, b + Math.floor(buf.sampleRate * 0.12));
  if (b - a < buf.sampleRate * 0.1) { a = 0; b = ch.length; }
  // Loudness of the voiced part only (pauses between words would drag a plain RMS down).
  let sum = 0;
  let n = 0;
  for (let i = a; i < b; i++) {
    const x = ch[i];
    if (Math.abs(x) > peak * 0.05) { sum += x * x; n++; }
  }
  const rms = n ? Math.sqrt(sum / n) : peak;
  const k = Math.min(SPEECH_RMS / rms, SPEECH_PEAK / peak);
  const out = ctx.createBuffer(buf.numberOfChannels, b - a, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c).slice(a, b);
    for (let i = 0; i < d.length; i++) d[i] *= k;
    out.copyToChannel(d, c);
  }
  return out;
}

const ttsSeconds = (text, rate) => 0.4 + text.length / (13 * rate);

class Voice {
  buffers = {}; // key → AudioBuffer[] (trimmed)
  packId = null;
  mode = 'off'; // what actually works right now: clips | tts | off
  pending = new Map(); // timeout id → { time, fn } (TTS cues waiting to be spoken)
  sources = new Set(); // scheduled clip sources
  current = null; // { g, src, end } — the clip speaking now / next

  ttsVoices() {
    if (!('speechSynthesis' in window)) return Promise.resolve([]);
    const list = speechSynthesis.getVoices();
    if (list.length) return Promise.resolve(list);
    return new Promise((res) => {
      const done = () => res(speechSynthesis.getVoices());
      speechSynthesis.addEventListener('voiceschanged', done, { once: true });
      setTimeout(done, 1500);
    });
  }

  /** Load what the chosen source needs. Returns the effective mode. */
  async prepare(v) {
    this.mode = 'off';
    if (v.source === 'off') return this.mode;
    if (v.source !== 'tts') {
      const ok = await this.loadClips(v.source === 'mine' ? 'mine' : v.pack, v.pack);
      if (ok) return (this.mode = 'clips');
    }
    if (v.source !== 'clips' && (await this.ttsVoices()).length) return (this.mode = 'tts');
    return this.mode;
  }

  async loadClips(packId, fallbackPack) {
    if (this.packId === packId && this.buffers.inhale?.length) return true;
    if (!(await audio.ensure())) return false;
    const buffers = {};
    try {
      if (packId === 'mine') {
        const recs = await db.all('recordings');
        if (!recs.length) return false;
        await Promise.all(recs.map(async (r) => {
          const [key] = r.key.split('#');
          const buf = await audio.ctx.decodeAudioData(await r.blob.arrayBuffer());
          (buffers[key] ||= []).push(trim(audio.ctx, buf));
        }));
        // Anything not recorded comes from the chosen natural voice so nothing goes silent.
        const pack = await voicePack(fallbackPack);
        if (pack) await this.fill(buffers, pack, true).catch(() => {});
      } else {
        const pack = await voicePack(packId);
        if (!pack) return false;
        await this.fill(buffers, pack, false);
      }
    } catch {
      return false; // e.g. offline and this pack was never downloaded
    }
    if (!buffers.inhale?.length || !buffers.exhale?.length) return false;
    this.buffers = buffers;
    this.packId = packId;
    return true;
  }

  async fill(buffers, pack, onlyMissing) {
    await Promise.all(Object.entries(pack.clips).map(async ([key, files]) => {
      if (onlyMissing && buffers[key]?.length) return;
      const decoded = await Promise.all(files.map((f) => decode(audio.ctx, assetUrl(f))));
      buffers[key] = decoded.map((b) => trim(audio.ctx, b));
    }));
  }

  /** Whether `key` will be heard as itself (not a fallback). */
  has(key) {
    return this.mode === 'tts' ? !!PHRASES[key] : !!this.buffers[key]?.length;
  }

  /** Seconds the phrase for `key` will take (best guess for TTS). */
  duration(key, v) {
    if (this.mode === 'clips') {
      const list = this.buffers[key];
      return list?.length ? Math.min(...list.map((b) => b.duration)) : 0;
    }
    if (this.mode === 'tts') {
      const texts = PHRASES[key];
      return texts ? Math.min(...texts.map((t) => ttsSeconds(t, v.rate))) : 0;
    }
    return 0;
  }

  /**
   * Speak `key` at audio-clock `time`. A new phrase always wins: anything still speaking fades
   * out as it starts. Returns the phrase length in seconds (0 if nothing will be heard).
   */
  say(key, time, v, { maxDur, fallback } = {}) {
    const now = audio.now();
    time = Math.max(time, now);
    if (this.mode === 'clips') {
      // Packs made before a phrase existed don't have it: use the fallback cue in the same voice.
      if (!this.buffers[key]?.length && fallback) key = fallback;
      const list = this.buffers[key];
      if (!list?.length) return 0;
      const buf = list[chooseVariant(key, list.map((b) => b.duration), maxDur)];
      const c = audio.ctx;
      const prev = this.current;
      if (prev && prev.end > time) {
        prev.g.gain.setTargetAtTime(0, Math.max(now, time - 0.06), 0.025);
        try { prev.src.stop(time + 0.15); } catch {}
      }
      const g = gain(c, 1);
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(g).connect(audio.voice);
      src.start(time);
      this.sources.add(src);
      src.onended = () => this.sources.delete(src);
      this.current = { g, src, end: time + buf.duration };
      audio.duck(time, buf.duration);
      return buf.duration;
    }
    if (this.mode === 'tts') {
      const texts = PHRASES[key] || PHRASES[fallback];
      if (!texts) return 0;
      const text = texts[chooseVariant(key, texts.map((t) => ttsSeconds(t, v.rate)), maxDur)];
      const dur = ttsSeconds(text, v.rate);
      this.later(time, () => {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        const voice = speechSynthesis.getVoices().find((x) => x.voiceURI === v.ttsVoice);
        if (voice) u.voice = voice;
        u.rate = v.rate;
        u.pitch = v.pitch;
        u.volume = v.volume;
        audio.duck(audio.now(), dur);
        speechSynthesis.speak(u);
      });
      return dur;
    }
    return 0;
  }

  later(time, fn) {
    const id = setTimeout(() => { this.pending.delete(id); fn(); }, Math.max(0, (time - audio.now()) * 1000));
    this.pending.set(id, { time, fn });
  }

  /** Pause: clips stay scheduled on the (frozen) audio clock; timer-based speech is held. */
  hold() {
    this.held = [...this.pending.values()];
    this.pending.forEach((_, id) => clearTimeout(id));
    this.pending.clear();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  /** Resume after hold(); drift = how far the clock moved while paused. */
  release(drift = 0) {
    for (const { time, fn } of this.held || []) this.later(time + drift, fn);
    this.held = null;
  }

  /** Stop everything scheduled or speaking. */
  cancel() {
    this.pending.forEach((_, id) => clearTimeout(id));
    this.pending.clear();
    this.held = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    for (const src of this.sources) { try { src.stop(); } catch {} }
    this.sources.clear();
    this.current = null;
  }
}

export const voice = new Voice();
