// A running meditation: ties the breath engine to audio, voice, tones, haptics,
// media-session controls, wake lock and stats.
//
// All cues are scheduled a few seconds ahead on the audio clock, so they stay exact even when
// the screen is off and timers are throttled. Pausing suspends the audio clock itself, so
// anything already scheduled simply resumes in place.
import { BreathEngine } from './breath-engine.js';
import { resolvePattern } from '../data/patterns.js';
import { getGuide } from '../data/guides.js';
import { NUMBER_KEYS } from '../data/phrases.js';
import { audio } from '../audio/engine.js';
import { voice } from '../audio/voice.js';
import { getSoundscape } from '../audio/soundscapes.js';
import { logSession } from './store.js';

const LOOKAHEAD = 6; // seconds of cues scheduled ahead (survives background timer throttling)
const HAPTIC = { inhale: [40, 60, 40], inhale2: [30], hold: [15], exhale: [120], rest: [10] };

export class Session extends EventTarget {
  constructor(prefs) {
    super();
    this.prefs = prefs;
    this.pattern = resolvePattern(prefs.pattern, prefs.custom);
    this.guide = getGuide(this.pattern.id);
    const out = this.guide.steps.exhale?.say;
    this.mouthExhale = out === 'how_exhale_mouth' || out === 'how_exhale_sigh';
    this.pending = new Map(); // haptic timers: id → { time, fn }
    this.ended = false;
    this.engine = null;
  }

  get audible() {
    return this.prefs.guidance !== 'visual';
  }

  async start() {
    const p = this.prefs;
    audio.owner = this;
    audio.stopPreview();
    const hasAudio = await audio.ensure({ background: p.background });
    if (this.ended) return;
    audio.setVolumes({ music: p.sound.volume, voice: p.voice.volume, cues: 0.5 });
    await this.prepareVoice();
    if (this.ended) return;

    const now = audio.now();
    const intro = p.cues.intro && this.voiceMode !== 'off';
    let lead = 2.5;
    if (intro) {
      const tWelcome = now + 0.8;
      const welcome = voice.say('welcome', tWelcome, p.voice);
      const begin = voice.say('begin', tWelcome + welcome + 0.8, p.voice);
      lead = Math.min(16, 0.8 + welcome + 0.8 + begin + 1.2);
    }
    this.engine = new BreathEngine(this.pattern, now + lead);
    this.startedAt = now;
    // Timed sessions finish at the end of a full breath, never mid-inhale.
    this.endAt = p.duration > 0 ? this.engine.boundaryAfter(now + lead + p.duration * 60) : Infinity;
    this.scheduledUntil = now;
    this.settleAt = this.pattern.phases.length ? now + lead + 75 : null;

    if (hasAudio) await audio.playScape(p.sound, { synced: this.pattern.phases.length > 0 });
    if (this.ended) return;

    this.pump = this.pump.bind(this);
    this.interval = setInterval(this.pump, 250);
    this.pump();
    this.setupMediaSession();
    this.acquireWakeLock();
    this.onVis = () => { if (document.visibilityState === 'visible') this.acquireWakeLock(); };
    document.addEventListener('visibilitychange', this.onVis);
    // The OS can suspend audio on its own (phone call, iOS interruption): reflect that as paused.
    this.onAudioState = () => {
      if (!this.ended && !this.paused && !this.suspending && audio.ctx.state !== 'running') this.pause();
    };
    audio.ctx?.addEventListener('statechange', this.onAudioState);
    this.dispatchEvent(new Event('change'));
  }

  /** (Re)decide how spoken guidance is delivered; called at start and when settings change. */
  async prepareVoice() {
    const p = this.prefs;
    const wantsVoice = p.cues.voice && this.audible;
    this.voiceMode = wantsVoice ? await voice.prepare(p.voice) : 'off';
    // Voice requested but nothing can speak → soft tones instead, so audio guidance never goes silent.
    this.toneFallback = wantsVoice && this.voiceMode === 'off';
  }

  now() { return audio.now(); }
  get started() { return !!this.engine; }
  get paused() { return !!this.engine?.paused; }

  /** What to show: the breath state at the moment the sound is actually heard. */
  state() {
    const now = audio.heardNow();
    if (now < this.engine.t0) return { kind: 'lead', level: 0.06, p: 0, remaining: this.engine.t0 - now, elapsed: 0 };
    return this.engine.stateAt(now);
  }

  remaining() {
    if (this.endAt === Infinity) return Infinity;
    return Math.max(0, this.endAt - this.now());
  }

  pump() {
    if (this.ended || this.paused) return;
    const now = this.now();
    const until = Math.min(now + LOOKAHEAD, this.endAt);
    const p = this.prefs;
    for (const ev of this.engine.eventsBetween(this.scheduledUntil, until)) {
      audio.breath(ev);
      this.cue(ev);
    }
    // One gentle reminder a little way in, when the mind tends to wander.
    if (this.settleAt && now + LOOKAHEAD > this.settleAt) {
      if (this.voiceMode !== 'off' && p.cues.intro && this.audible) {
        const from = Math.max(this.settleAt, until); // only exhales not scheduled yet
        const ev = this.engine.eventsBetween(from, from + 40).find((e) => e.kind === 'exhale' && e.dur >= 4.5);
        if (ev) this.settleCue = ev.time; // spoken inside cue() when that exhale is scheduled
      }
      this.settleAt = null;
    }
    // Optional heads-up a minute before a timed session ends.
    if (p.cues.warn && !this.warned && this.endAt !== Infinity && this.endAt - this.engine.t0 > 150 && now + LOOKAHEAD > this.endAt - 60) {
      audio.warn(this.endAt - 60);
      this.warned = true;
    }
    this.scheduledUntil = Math.max(this.scheduledUntil, until);
    if (now >= this.endAt) this.finish(true);
  }

  /** During the first cycle each stage is explained (spoken and subtitled). */
  teaching(cycle) {
    return cycle === 0 && this.prefs.cues.firstCycle && !!this.guide.steps && this.pattern.phases.length > 0;
  }

  cue(ev) {
    const p = this.prefs;
    let spoke = 0;
    const step = this.teaching(ev.cycle) ? this.guide.steps[ev.kind] : null;
    if (this.audible && this.voiceMode !== 'off') {
      spoke = step?.say
        ? voice.say(step.say, ev.time, p.voice, { fallback: ev.kind })
        : voice.say(ev.kind, ev.time, p.voice, { maxDur: ev.dur - 0.2 });
      if (p.cues.count && ev.dur >= 3) {
        // Count the seconds after the phrase has finished: "Breathe in … three, four, five".
        let free = ev.time + spoke + 0.1;
        for (let k = 2; k <= Math.min(10, Math.floor(ev.dur)); k++) {
          const t = ev.time + k - 1;
          if (t < free) continue;
          free = t + voice.say(NUMBER_KEYS[k - 1], t, p.voice) + 0.05;
        }
      } else if (this.settleCue && Math.abs(ev.time - this.settleCue) < 0.01) {
        voice.say('settle', ev.time + spoke + 0.6, p.voice, { maxDur: ev.dur - spoke - 0.8 });
        this.settleCue = null;
      }
    }
    if (this.audible && (p.cues.tone || (this.toneFallback && !spoke))) audio.tone(ev.kind, ev.time, ev.dur, p.toneStyle);
    // An audible breath shows the pace and depth — always during the teaching cycle.
    if (this.audible && (p.cues.breathSound || step)) {
      audio.breathe(ev.kind, ev.time, ev.dur, { depth: this.guide.breath, mouth: this.mouthExhale });
    }
    if (p.cues.haptic && navigator.vibrate) this.later(ev.time, () => navigator.vibrate(HAPTIC[ev.kind] || [20]));
    this.dispatchEvent(new CustomEvent('phase', { detail: ev }));
  }

  later(time, fn) {
    const id = setTimeout(() => { this.pending.delete(id); fn(); }, Math.max(0, (time - this.now()) * 1000));
    this.pending.set(id, { time, fn });
  }

  async pause() {
    if (!this.started || this.paused || this.ended) return;
    this.engine.pause(this.now());
    voice.hold();
    this.held = [...this.pending.values()];
    this.pending.forEach((_, id) => clearTimeout(id));
    this.pending.clear();
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
    this.dispatchEvent(new Event('change'));
    this.suspending = true;
    await audio.suspend();
    this.suspending = false;
  }

  async resume() {
    if (!this.paused || this.ended) return;
    await audio.ensure();
    const now = this.now();
    // The audio clock stands still while suspended; any small drift shifts everything equally.
    const drift = now - this.engine.pausedAt;
    this.engine.resume(now);
    this.endAt += drift;
    this.scheduledUntil += drift;
    voice.release(drift);
    for (const { time, fn } of this.held || []) this.later(time + drift, fn);
    this.held = null;
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
    this.acquireWakeLock();
    this.pump();
    this.dispatchEvent(new Event('change'));
  }

  toggle() { return this.paused ? this.resume() : this.pause(); }

  /** End the session. natural = timer ran out (closing words + bell). */
  async finish(natural = false) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.interval);
    this.pending.forEach((_, id) => clearTimeout(id));
    this.pending.clear();
    voice.cancel();
    audio.cancelCues();
    audio.ctx?.removeEventListener('statechange', this.onAudioState);
    const wasPaused = this.paused;
    const now = this.now();
    const elapsed = this.engine ? this.engine.elapsed(now) : 0;
    if (wasPaused) await audio.ensure(); // let the fade-out actually play
    if (natural) {
      // The time's-up chime plays in every guidance mode — you always know when you're done.
      const chime = this.prefs.cues.endChime ? audio.timeUp(this.now() + 0.2) : 0;
      if (this.voiceMode !== 'off' && this.prefs.cues.intro && this.audible) voice.say('end', this.now() + 0.6 + chime, this.prefs.voice);
      audio.stopScape(9);
    } else {
      audio.stopScape(2.5);
    }
    logSession(elapsed, { pattern: this.pattern.id, scape: this.prefs.sound.scape });
    this.releaseWakeLock();
    document.removeEventListener('visibilitychange', this.onVis);
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
      for (const a of ['play', 'pause', 'stop']) try { navigator.mediaSession.setActionHandler(a, null); } catch {}
    }
    // Let the closing bell ring out, then release the audio device unless something else took over.
    setTimeout(() => { if (audio.owner === this) { audio.owner = null; audio.suspend(); } }, natural ? 14000 : 4000);
    this.dispatchEvent(new CustomEvent('end', { detail: { elapsed, natural } }));
  }

  setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const scape = getSoundscape(this.prefs.sound.scape);
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: `${this.pattern.name} breathing`,
        artist: scape.name,
        album: 'Breath',
        artwork: [
          { src: new URL('icons/icon-192.png', document.baseURI).href, sizes: '192x192', type: 'image/png' },
          { src: new URL('icons/icon-512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch {}
    navigator.mediaSession.playbackState = 'playing';
    const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch {} };
    set('play', () => this.resume());
    set('pause', () => this.pause());
    set('stop', () => this.finish(false));
  }

  async acquireWakeLock() {
    if (!this.prefs.wakeLock || !('wakeLock' in navigator) || this.ended || this.wakeLock) return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLock.addEventListener('release', () => (this.wakeLock = null));
    } catch {}
  }

  releaseWakeLock() {
    this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
  }
}
