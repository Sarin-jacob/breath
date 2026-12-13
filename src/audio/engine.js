// Audio graph, soundscape playback, cue tones and background-play plumbing.
import { GENERATORS, getSoundscape } from './soundscapes.js';
import { createClock, gain, osc, reverbIR, rng, filter, noiseBuffer, panner } from './synth/util.js';
import { strikeBowl } from './synth/tonal.js';
import { assetUrl, decode, manifest } from './assets.js';
import { db } from '../core/db.js';

/**
 * Build a soundscape's layers into `out`. Used live and by the dev studio's offline recorder.
 * opts: { scapeId, layersOn, params, intensity, brightness, synced, clock, seed }
 */
export function buildScape(ctx, out, opts) {
  const scape = getSoundscape(opts.scapeId);
  const wet = gain(ctx, 0.9);
  const conv = ctx.createConvolver();
  conv.buffer = reverbIR(ctx, 4, 2.2); // shorter tail = much less audio-thread work on phones
  const wetOut = gain(ctx, 0.55);
  wet.connect(conv).connect(wetOut).connect(out);
  const r = rng(opts.seed);
  const layers = scape.layers
    .filter((l) => (opts.layersOn?.[l.gen] ?? l.on))
    .map((l) =>
      GENERATORS[l.gen](ctx, {
        out,
        wet,
        clock: opts.clock,
        rng: r,
        level: l.level,
        intensity: opts.intensity,
        brightness: opts.brightness,
        synced: opts.synced,
        params: { ...l.params, ...opts.params },
      }),
    );
  return {
    breath: (ev) => layers.forEach((l) => l.breath?.(ev)),
    stop(fade = 2) {
      layers.forEach((l) => l.stop(fade));
      setTimeout(() => { try { wetOut.disconnect(); wet.disconnect(); } catch {} }, fade * 1000 + 6000);
    },
  };
}

/** Plays an AudioBuffer as an endless loop with overlapping equal-power crossfades. */
function loopPlayer(ctx, out, buffer, clock, xfade = 3) {
  const bus = gain(ctx, 0);
  bus.connect(out);
  bus.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
  const len = buffer.duration;
  xfade = Math.min(xfade, len / 3);
  const sources = new Set();
  let first = true;
  const cancel = clock.every((t) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = gain(ctx, 0);
    const n = 32;
    const fadeIn = new Float32Array(n).map((_, i) => Math.sin(((i / (n - 1)) * Math.PI) / 2));
    const fadeOut = new Float32Array(n).map((_, i) => Math.cos(((i / (n - 1)) * Math.PI) / 2));
    if (first) g.gain.setValueAtTime(1, t);
    else g.gain.setValueCurveAtTime(fadeIn, t, xfade);
    g.gain.setValueCurveAtTime(fadeOut, t + len - xfade, xfade);
    src.connect(g).connect(bus);
    src.start(t);
    src.stop(t + len);
    sources.add(src);
    src.onended = () => { sources.delete(src); g.disconnect(); };
    first = false;
    return len - xfade;
  });
  return {
    breath() {},
    stop(fade = 2) {
      cancel();
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setTargetAtTime(0, ctx.currentTime, fade / 4);
      setTimeout(() => { sources.forEach((s) => { try { s.stop(); } catch {} }); bus.disconnect(); }, fade * 1000 + 200);
    },
  };
}

/**
 * Plays the user's imported tracks as a looping playlist. Streams through a media element so
 * even hour-long files never get decoded into memory.
 */
function trackPlayer(ctx, out, tracks, startId) {
  let i = Math.max(0, tracks.findIndex((t) => t.id === startId));
  const el = new Audio();
  el.preload = 'auto';
  el.loop = tracks.length === 1;
  const src = ctx.createMediaElementSource(el);
  const bus = gain(ctx, 0);
  src.connect(bus).connect(out);
  bus.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
  let url = null;
  let stopped = false;
  const load = () => {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(tracks[i].blob);
    el.src = url;
    el.play().catch(() => {});
  };
  el.onended = () => { if (!stopped) { i = (i + 1) % tracks.length; load(); } };
  el.onerror = () => { if (!stopped && tracks.length > 1) { i = (i + 1) % tracks.length; load(); } };
  load();
  return {
    breath() {},
    pause() { el.pause(); },
    resume() { if (!stopped) el.play().catch(() => {}); },
    stop(fade = 2) {
      stopped = true;
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setTargetAtTime(0, ctx.currentTime, fade / 4);
      setTimeout(() => {
        el.pause();
        el.removeAttribute('src');
        if (url) URL.revokeObjectURL(url);
        try { src.disconnect(); bus.disconnect(); } catch {}
      }, fade * 1000 + 200);
    },
  };
}

const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** A few seconds of digital silence as a WAV blob URL (for the background keep-alive element). */
let silentUrl = null;
function silence() {
  if (silentUrl) return silentUrl;
  const rate = 8000;
  const n = rate * 6;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, n, true);
  new Uint8Array(buf, 44).fill(128); // 8-bit PCM silence
  silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  return silentUrl;
}

/** A small, clear bell note (sine partials with a soft strike). */
function ding(ctx, dest, t, f, vel = 1, decay = 1.1) {
  const out = gain(ctx, 0);
  out.connect(dest);
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(0.32 * vel, t + 0.004);
  out.gain.setTargetAtTime(0, t + 0.01, decay / 4);
  for (const [ratio, amp] of [[1, 1], [2.76, 0.22], [5.4, 0.06]]) {
    const x = osc(ctx, 'sine', f * ratio);
    const g = gain(ctx, amp);
    g.gain.setTargetAtTime(0, t + 0.01, (decay / 4) / ratio ** 0.5);
    x.connect(g).connect(out);
    x.start(t);
    x.stop(t + decay * 1.6);
  }
  setTimeout(() => out.disconnect(), (t - ctx.currentTime + decay * 1.6 + 0.5) * 1000);
}

// Each phase has its own short, recognisable chime (C# pentatonic, so it blends with the music):
// in-breath rises, out-breath falls, the full hold is one mid note, the empty pause one low note.
const CHIMES = {
  inhale: [[830.6, 0], [1108.7, 0.14]],
  inhale2: [[1244.5, 0]],
  hold: [[659.3, 0, 1.6]],
  exhale: [[1108.7, 0], [830.6, 0.14]],
  rest: [[415.3, 0, 1.4]],
};

class AudioEngine {
  ctx = null;
  scape = null;
  mediaEl = null;
  background = false;
  owner = null; // the Session currently using the audio, or 'preview'
  previewing = null; // prefs.sound snapshot being previewed

  get ready() { return !!this.ctx; }
  now() { return this.ctx ? this.ctx.currentTime : performance.now() / 1000; }

  /** Must be called from a user gesture the first time. */
  async ensure({ background = this.background } = {}) {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      // iOS 16.4+: play even with the silent switch on and keep going when locked.
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
      this.ctx = new AC({ latencyHint: 'playback' });
      const c = this.ctx;
      this.clock = createClock(c, { lookahead: 4 });
      // ~2 dB of headroom: even the loudest scape at full volume with a voice on top peaks
      // below the limiter's knee.
      this.master = gain(c, 0.8);
      // A safety limiter only. It must stay idle in normal use: as a compressor (the old
      // -10 dB threshold) every spoken cue pushed the whole mix down ~4 dB within 10 ms,
      // so the music audibly cut out whenever two sounds overlapped.
      this.limiter = c.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 2;
      this.limiter.ratio.value = 12;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.25;
      this.master.connect(this.limiter);
      this.limiter.connect(c.destination);
      this.music = gain(c, 0.7);
      this.duckGain = gain(c, 1);
      this.cues = gain(c, 0.5);
      this.voice = gain(c, 0.85);
      this.music.connect(this.duckGain).connect(this.master);
      this.cues.connect(this.master);
      this.cueSub = gain(c, 1);
      this.cueSub.connect(this.cues);
      this.voice.connect(this.master);
      this.setBackground(background);
    }
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch {}
    }
    if (this.background && this.mediaEl) this.mediaEl.play().catch(() => {});
    this.scape?.resume?.();
    return true;
  }

  /**
   * Background mode plays a silent looping media element alongside Web Audio. That gives the OS
   * a real "media session" (lock-screen controls) and keeps the page alive with the screen off.
   *
   * The sound itself always goes straight to the speakers. It used to be routed through a
   * MediaStream into that element instead, which adds a second buffer between Web Audio and the
   * device: on phones it underran whenever the mix got busier (dropouts) and added latency.
   */
  setBackground(on) {
    this.background = on;
    if (!this.ctx) return;
    if (on && !IS_IOS) {
      if (!this.mediaEl) {
        this.mediaEl = document.createElement('audio');
        this.mediaEl.setAttribute('playsinline', '');
        this.mediaEl.loop = true;
        this.mediaEl.src = silence();
      }
      this.mediaEl.play().catch(() => {});
    } else {
      this.mediaEl?.pause();
    }
  }

  /**
   * The audio-clock time of the sound reaching the speakers right now. Visuals follow this, so
   * the ring and labels change exactly when you hear the cue, not one output buffer earlier.
   */
  heardNow() {
    const c = this.ctx;
    if (!c) return this.now();
    if (c.state === 'running' && c.getOutputTimestamp) {
      const ts = c.getOutputTimestamp();
      if (ts.contextTime > 0 && ts.performanceTime > 0) {
        const t = ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
        return Math.min(c.currentTime, Math.max(0, t));
      }
    }
    return Math.max(0, c.currentTime - (c.outputLatency || c.baseLatency || 0));
  }

  setVolumes({ music, voice, cues }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (music != null) this.music.gain.setTargetAtTime(music, t, 0.1);
    if (voice != null) this.voice.gain.setTargetAtTime(voice, t, 0.1);
    if (cues != null) this.cues.gain.setTargetAtTime(cues, t, 0.1);
  }

  async suspend() {
    this.mediaEl?.pause();
    this.scape?.pause?.();
    if (this.ctx?.state === 'running') await this.ctx.suspend();
  }

  /** Start (or switch to) a soundscape. s = prefs.sound; synced = pattern paces the breath. */
  async playScape(s, { synced = true } = {}) {
    await this.ensure();
    this.stopScape(2.5);
    const scape = getSoundscape(s.scape);
    const token = (this.token = Symbol());
    if (scape.id === 'silence') return;
    if (scape.id === 'mine') {
      const tracks = await db.all('tracks').catch(() => []);
      if (!tracks.length || token !== this.token) return;
      this.scape = trackPlayer(this.ctx, this.music, tracks, s.track);
      return;
    }
    if (s.mode === 'recorded') {
      const m = await manifest();
      const options = m.ambience.filter((a) => a.soundscape === scape.id);
      const pick = options.find((a) => a.id === s.variant) || options[0];
      if (pick) {
        try {
          const buf = await decode(this.ctx, assetUrl(pick.file));
          if (token !== this.token) return;
          this.scape = loopPlayer(this.ctx, this.music, buf, this.clock, 3);
          return;
        } catch { /* not downloaded / offline → fall through to live synthesis */ }
      }
    }
    this.scape = buildScape(this.ctx, this.music, {
      scapeId: scape.id,
      layersOn: s.layers[scape.id],
      params: s.params[scape.id],
      intensity: s.intensity,
      brightness: s.brightness,
      synced: synced && s.breathSync,
      clock: this.clock,
    });
  }

  stopScape(fade = 2) {
    this.token = null;
    this.scape?.stop(fade);
    this.scape = null;
  }

  breath(ev) {
    this.scape?.breath(ev);
  }

  get sessionActive() {
    return this.owner && this.owner !== 'preview' && !this.owner.ended;
  }

  /**
   * Short preview of a soundscape (onboarding / settings). Never interrupts a running session.
   * Returns false if it could not preview.
   */
  async preview(s, seconds = 10, onEnd) {
    if (this.sessionActive) return false;
    await this.ensure();
    this.owner = 'preview';
    this.previewing = s;
    this.previewEnd = onEnd;
    this.setVolumes({ music: s.volume });
    await this.playScape(s, { synced: false });
    clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => this.stopPreview(2), seconds * 1000);
    return true;
  }

  /** Re-apply changed settings to a running preview. */
  refreshPreview(s) {
    if (!this.previewing || this.sessionActive) return;
    this.previewing = s;
    this.setVolumes({ music: s.volume });
    this.playScape(s, { synced: false });
  }

  stopPreview(fade = 1) {
    if (!this.previewing) return;
    clearTimeout(this.previewTimer);
    this.previewing = null;
    const cb = this.previewEnd;
    this.previewEnd = null;
    if (!this.sessionActive) this.stopScape(fade);
    cb?.();
  }

  /** Dip the music under speech. */
  duck(time, dur) {
    // Gentle and slow on purpose: a deep, fast dip on every cue makes steady textures
    // like ocean or rain sound like they hiccup.
    const g = this.duckGain.gain;
    g.setTargetAtTime(0.8, Math.max(this.ctx.currentTime, time - 0.25), 0.25);
    g.setTargetAtTime(1, time + dur, 0.9);
  }

  playBuffer(buffer, time, bus = this.voice) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(bus);
    src.start(Math.max(time, this.ctx.currentTime));
    return src;
  }

  /** Silence every phase tone already scheduled ahead (on stop). */
  cancelCues() {
    if (!this.ctx) return;
    const old = this.cueSub;
    old.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    setTimeout(() => old.disconnect(), 300);
    this.cueSub = gain(this.ctx, 1);
    this.cueSub.connect(this.cues);
  }

  /** Phase-change tone. style: chime | glide | bell | soft */
  tone(kind, time, dur, style = 'chime') {
    const c = this.ctx;
    if (!c) return;
    const t = Math.max(time, c.currentTime);
    const up = kind === 'inhale' || kind === 'inhale2';
    const down = kind === 'exhale';
    if (style === 'chime') {
      for (const [f, at, decay] of CHIMES[kind] || CHIMES.hold) ding(c, this.cueSub, t + at, f, kind === 'rest' ? 0.75 : 0.9, decay);
      return;
    }
    if (style === 'bell') {
      const f = { inhale: 392, inhale2: 440, hold: 330, exhale: 262, rest: 196 }[kind] || 262;
      strikeBowl(c, this.cueSub, t, f, 0.5, 0.35);
      return;
    }
    const g = gain(c, 0);
    const lp = filter(c, 'lowpass', 1400);
    g.connect(lp).connect(this.cueSub);
    if (style === 'soft') {
      const x = osc(c, 'sine', up ? 660 : down ? 440 : 550);
      x.connect(g);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.25, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      x.start(t); x.stop(t + 0.4);
      return;
    }
    // Glide: a soft tone that rises through the in-breath and falls through the out-breath.
    const len = Math.min(dur * 0.9, up || down ? 3 : 0.8);
    const [f1, f2] = up ? [196, 294] : down ? [294, 196] : kind === 'hold' ? [262, 262] : [147, 147];
    for (const [type, mul, amp] of [['sine', 1, 0.22], ['triangle', 2, 0.04]]) {
      const x = osc(c, type, f1 * mul);
      x.frequency.setValueAtTime(f1 * mul, t);
      x.frequency.exponentialRampToValueAtTime(f2 * mul, t + len);
      const xg = gain(c, amp);
      x.connect(xg).connect(g);
      x.start(t); x.stop(t + len + 0.6);
    }
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + Math.min(0.4, len / 3));
    g.gain.setTargetAtTime(0, t + len * 0.7, len / 5);
  }

  bell(time, vel = 0.9) {
    if (!this.ctx) return;
    strikeBowl(this.ctx, this.cues, Math.max(time, this.ctx.currentTime), 277.2, vel, 1.2);
  }

  /** "Time's up": a gentle rising arpeggio resolving into a singing bowl. Returns its length. */
  timeUp(time) {
    if (!this.ctx) return 0;
    const t = Math.max(time, this.ctx.currentTime);
    [415.3, 554.4, 659.3, 830.6].forEach((f, i) => ding(this.ctx, this.cues, t + i * 0.32, f, 0.8, 1.8));
    this.bell(t + 1.3, 0.9);
    return 3;
  }

  /** Soft two-note heads-up, e.g. one minute before the end. */
  warn(time) {
    if (!this.ctx) return;
    const t = Math.max(time, this.ctx.currentTime);
    ding(this.ctx, this.cueSub, t, 659.3, 0.55, 1.4);
    ding(this.ctx, this.cueSub, t + 0.35, 554.4, 0.55, 1.6);
  }

  /**
   * An audible breath to pace with: airy noise that swells through the in-breath and
   * releases through the out-breath. depth: normal | deep. mouth: exhale through the mouth.
   */
  breathe(kind, time, dur, { depth = 'normal', mouth = false } = {}) {
    const c = this.ctx;
    if (!c || !['inhale', 'inhale2', 'exhale'].includes(kind)) return;
    const t = Math.max(time, c.currentTime);
    const len = Math.max(0.5, (kind === 'inhale2' ? Math.min(dur, 1.2) : dur) * 0.94);
    const amp = (depth === 'deep' ? 0.9 : 0.6) * (kind === 'inhale2' ? 0.8 : 1);
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c, 'pink', 6);
    src.loop = true;
    const hp = filter(c, 'highpass', 300);
    const bp = filter(c, 'bandpass', 1500, 0.6);
    const air = filter(c, 'highshelf', 3000);
    air.gain.value = kind === 'exhale' && mouth ? -6 : 4;
    const g = gain(c, 0);
    src.connect(hp).connect(bp).connect(air).connect(g).connect(panner(c, 0)).connect(this.cueSub);
    g.gain.setValueAtTime(0, t);
    if (kind === 'exhale') {
      // Out-breath: a quick release that tails away; mouth breaths are lower and warmer.
      bp.frequency.setValueAtTime(mouth ? 900 : 1500, t);
      bp.frequency.exponentialRampToValueAtTime(mouth ? 500 : 900, t + len);
      g.gain.linearRampToValueAtTime(amp, t + Math.min(0.35, len * 0.15));
      g.gain.linearRampToValueAtTime(amp * 0.55, t + len * 0.7);
      g.gain.linearRampToValueAtTime(0, t + len);
    } else {
      // In-breath: builds as the lungs fill, rising slightly in pitch.
      bp.frequency.setValueAtTime(1300, t);
      bp.frequency.exponentialRampToValueAtTime(2300, t + len);
      g.gain.linearRampToValueAtTime(amp * 0.6, t + len * 0.2);
      g.gain.linearRampToValueAtTime(amp, t + len * 0.75);
      g.gain.linearRampToValueAtTime(0, t + len);
    }
    src.start(t, Math.random() * 5);
    src.stop(t + len + 0.1);
  }
}

export const audio = new AudioEngine();
