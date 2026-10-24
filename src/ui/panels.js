// Pickers (sound, pattern, guidance, duration) and the full settings sheet.
// Every sheet binds its listeners once in setup(); render() only produces HTML.
import { prefs, setPrefs, exportPrefs, importPrefs, resetPrefs, summary } from '../core/store.js';
import { SOUNDSCAPES, getSoundscape } from '../audio/soundscapes.js';
import { PATTERNS, resolvePattern } from '../data/patterns.js';
import { THEMES } from '../visual/renderer.js';
import { audio } from '../audio/engine.js';
import { voice } from '../audio/voice.js';
import { manifest, packUrls, assetUrl, cachedCount, saveOffline, removeOffline, storageInfo, fmtBytes, persistStorage, decode } from '../audio/assets.js';
import { db } from '../core/db.js';
import { esc, sheet, toggle, slider, segmented, section, bindSliders, actions, icon, toast } from './dom.js';

function setPath(o, path, v) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((a, k) => (a[k] ||= {}), o);
  target[last] = v;
}

/** Inputs whose name is a pref path write straight to prefs. Bind once per sheet. */
function bindForm(body, api, { rerenderOn = [] } = {}) {
  body.addEventListener('change', (e) => {
    const t = e.target;
    if (!t.name || t.dataset.skip != null) return;
    const v = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value;
    setPrefs((p) => setPath(p, t.name, v));
    if (rerenderOn.some((r) => t.name.startsWith(r))) api.rerender();
  });
  // Ranges apply live while dragging.
  body.addEventListener('input', (e) => {
    const t = e.target;
    if (t.type === 'range' && t.name && t.dataset.skip == null) setPrefs((p) => setPath(p, t.name, +t.value));
  });
}

/** Segmented buttons: data-name = pref path, data-value = value (numbers stay numbers). */
function segValue(name, value) {
  if (value === 'null') return null;
  if (name === 'duration') return +value;
  return value;
}

// ------------------------------------------------------------------ guidance

export const GUIDANCE = [
  { id: 'visual', name: 'Visual', icon: '◉', desc: 'Watch the light grow and shrink. Silent guidance — the sound stays pure ambience.' },
  { id: 'audio', name: 'Audio', icon: '◌', desc: 'Close your eyes. A calm voice (or soft tones) guides each breath; the screen dims.' },
  { id: 'both', name: 'Both', icon: '◎', desc: 'Visual and spoken guidance together. Easiest while you are learning a pattern.' },
];

export function applyGuidance(mode) {
  setPrefs((p) => {
    p.guidance = mode;
    if (mode === 'visual') Object.assign(p.cues, { voice: false, tone: false, label: true, ring: true });
    if (mode === 'audio') Object.assign(p.cues, { voice: true, tone: true, label: true });
    if (mode === 'both') Object.assign(p.cues, { voice: true, tone: true, label: true, ring: true });
    if (mode !== 'visual' && p.voice.source === 'off') p.voice.source = 'auto';
  });
}

export function guidanceCards(current) {
  return `<div class="grid gap-3">${GUIDANCE.map((g) => `
    <button data-action="guidance" data-id="${g.id}" aria-pressed="${current === g.id}" class="text-left rounded-2xl p-4 transition flex gap-4 items-start ${current === g.id ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/10'}">
      <span class="text-3xl leading-none w-9 text-center text-accent">${g.icon}</span>
      <span><span class="block font-medium">${g.name}</span><span class="block text-sm text-white/55 mt-1 leading-snug">${g.desc}</span></span>
    </button>`).join('')}</div>`;
}

export function openGuidancePicker() {
  sheet({
    title: 'How to be guided',
    setup(body, api) {
      actions(body, { guidance: (b) => { applyGuidance(b.dataset.id); api.rerender(); } });
    },
    render: () => guidanceCards(prefs.guidance) + `<p class="text-xs text-white/40 mt-4">Fine-tune every cue (voice, tones, counting, vibration) in Settings.</p>`,
  });
}

// ------------------------------------------------------------------ sounds

/** Toggle a short preview of a soundscape. `after` re-renders the caller when it ends. */
export async function togglePreview(id, after) {
  if (audio.previewing?.scape === id) {
    audio.stopPreview();
    return after?.();
  }
  const ok = await audio.preview({ ...prefs.sound, scape: id, mode: 'live' }, 12, after);
  if (!ok) toast('Your session is playing — changes apply to it live');
  after?.();
}

export function soundCards(selected) {
  const canPreview = !audio.sessionActive;
  return `<div class="grid gap-3 sm:grid-cols-2">${SOUNDSCAPES.map((s) => {
    const playing = audio.previewing?.scape === s.id;
    return `
    <div class="rounded-2xl p-4 transition relative ${selected === s.id ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/[0.08]'}" style="--accent-h:${s.hue}">
      <button data-action="pick-sound" data-id="${s.id}" class="absolute inset-0 rounded-2xl" aria-label="Choose ${esc(s.name)}" aria-pressed="${selected === s.id}"></button>
      <div class="flex items-start gap-3 pointer-events-none">
        <span class="text-2xl leading-none w-8 text-center text-accent mt-0.5">${s.icon}</span>
        <div class="min-w-0 flex-1">
          <div class="font-medium">${esc(s.name)}</div>
          <div class="text-sm text-white/60 mt-1 leading-snug">${esc(s.desc)}</div>
          <div class="italic font-serif text-[15px] text-white/50 mt-2 leading-snug">${esc(s.feels)}</div>
          <div class="text-[11px] uppercase tracking-wider mt-2" style="color:hsl(${s.hue} 70% 72% / .8)">${esc(s.suits)}</div>
          ${s.note ? `<div class="text-xs text-amber-200/70 mt-2">⚠ ${esc(s.note)}</div>` : ''}
        </div>
      </div>
      ${canPreview && s.layers.length ? `<button data-action="preview-sound" data-id="${s.id}" class="relative mt-3 ml-11 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs ${playing ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}">${playing ? icon.stop : icon.play}<span>${playing ? 'Stop' : 'Preview'}</span></button>` : ''}
    </div>`;
  }).join('')}</div>`;
}

const soundIntro = () => audio.sessionActive
  ? '<p class="text-sm text-white/50 mb-4">Your session switches to the sound you choose.</p>'
  : '<p class="text-sm text-white/50 mb-4">Every sound is generated live on your device, so it never loops the same way twice. Tap preview to listen.</p>';

export function openSoundPicker({ back } = {}) {
  sheet({
    title: 'Soundscape',
    wide: true,
    onClose: (replaced) => { audio.stopPreview(); if (!replaced) back?.(); },
    setup(body, api) {
      actions(body, {
        'pick-sound': (b) => {
          setPrefs((p) => (p.sound.scape = b.dataset.id));
          if (b.dataset.id === 'mine') return openSettings('music');
          if (audio.previewing && audio.previewing.scape !== b.dataset.id) audio.stopPreview();
          api.rerender();
        },
        'preview-sound': (b) => togglePreview(b.dataset.id, () => api.rerender()),
      });
    },
    render: () => soundIntro() + soundCards(prefs.sound.scape),
  });
}

// ------------------------------------------------------------------ patterns

export function patternCards(selected, { custom = true } = {}) {
  return `<div class="grid gap-2">${PATTERNS.filter((p) => custom || p.id !== 'custom').map((p) => {
    const r = resolvePattern(p.id, prefs.custom);
    return `<button data-action="pick-pattern" data-id="${p.id}" aria-pressed="${selected === p.id}" class="text-left rounded-2xl p-4 transition ${selected === p.id ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/10'}">
      <span class="flex items-baseline justify-between gap-3"><span class="font-medium">${esc(p.name)}</span><span class="text-xs tabular-nums text-white/50">${esc(r.tag)}</span></span>
      <span class="block text-sm text-white/55 mt-1 leading-snug">${esc(p.desc)}</span>
    </button>`;
  }).join('')}</div>`;
}

const fmtS = (v) => (v ? v + 's' : 'off');
const CUSTOM_LABELS = { inhale: 'Breathe in', hold: 'Hold (full)', exhale: 'Breathe out', rest: 'Rest (empty)' };
const customSliders = () => `<div class="rounded-2xl bg-white/5 p-4">
  ${['inhale', 'hold', 'exhale', 'rest'].map((k) => slider(`custom.${k}`, prefs.custom[k], { min: k === 'inhale' || k === 'exhale' ? 1 : 0, max: k === 'inhale' || k === 'exhale' ? 12 : 10, step: 0.5, label: CUSTOM_LABELS[k], fmt: fmtS })).join('')}
</div>`;

export function openPatternPicker({ back } = {}) {
  sheet({
    title: 'Breathing pattern',
    onClose: (replaced) => { if (!replaced) back?.(); },
    setup(body, api) {
      bindSliders(body, sliderFmts);
      bindForm(body, api);
      actions(body, {
        'pick-pattern': (b) => { setPrefs((p) => (p.pattern = b.dataset.id)); api.rerender(); },
        'open-guide': () => openGuideScreen(),
      });
    },
    render: () => (audio.sessionActive ? '<p class="text-sm text-white/50 mb-4">A new pattern starts with your next session.</p>' : '')
      + patternCards(prefs.pattern)
      + (prefs.pattern === 'custom' ? `<div class="mt-4">${customSliders()}</div>` : '')
      + (!audio.sessionActive && prefs.pattern !== 'free' ? `<button class="mt-4 w-full rounded-full px-4 py-2.5 text-sm bg-white/10 hover:bg-white/20 inline-flex items-center justify-center gap-2" data-action="open-guide">${icon.info} How to do ${esc(resolvePattern(prefs.pattern, prefs.custom).name)}</button>` : ''),
  });
}

/** The exercise guide lives on its own screen (main.js). */
const openGuideScreen = () => document.dispatchEvent(new Event('breath:guide'));

/** Play the four phase chimes in order: in, hold, out, rest. */
export async function hearChimes() {
  if (!(await audio.ensure())) return;
  audio.setVolumes({ cues: 0.5 });
  const t = audio.now() + 0.05;
  ['inhale', 'hold', 'exhale', 'rest'].forEach((k, i) => audio.tone(k, t + i * 0.9, 2, prefs.toneStyle));
}

// ------------------------------------------------------------------ duration

export const DURATIONS = [3, 5, 10, 15, 20, 30, 45, 0];
export const fmtDuration = (d) => (d ? `${d} min` : 'Open');

export function openDurationPicker() {
  sheet({
    title: 'Session length',
    setup(body, api) {
      actions(body, { dur: (b) => { setPrefs((p) => (p.duration = +b.dataset.v)); api.rerender(); setTimeout(api.close, 250); } });
    },
    render: () => `<div class="grid grid-cols-4 gap-2">${DURATIONS.map((d) => `
        <button data-action="dur" data-v="${d}" aria-pressed="${prefs.duration === d}" class="rounded-2xl py-4 text-center transition ${prefs.duration === d ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/10'}">
          <span class="block font-serif text-2xl">${d || '∞'}</span><span class="block text-[11px] text-white/50">${d ? 'min' : 'open'}</span>
        </button>`).join('')}</div>
        <p class="text-xs text-white/40 mt-4">Timed sessions finish after a complete breath, with a soft bell. Open sessions continue until you stop them.</p>`,
  });
}

// ------------------------------------------------------------------ voices

async function voicePackCards() {
  const m = await manifest();
  if (!m.voices.length) return '<p class="text-sm text-white/45">No recorded voice packs are bundled. Device text-to-speech will be used.</p>';
  const active = (id) => prefs.voice.pack === id && (prefs.voice.source === 'auto' || prefs.voice.source === 'clips');
  return `<div class="grid grid-cols-2 gap-2">${m.voices.map((v) => `
    <div class="relative rounded-2xl p-3 transition ${active(v.id) ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/10'}">
      <button class="absolute inset-0 rounded-2xl" data-action="pick-pack" data-id="${v.id}" aria-label="Use ${esc(v.label)}" aria-pressed="${active(v.id)}"></button>
      <div class="font-medium text-sm pointer-events-none">${esc(v.label)}</div>
      <div class="text-xs text-white/50 leading-snug pointer-events-none">${esc(v.desc)}</div>
      <button class="relative mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs bg-white/10 hover:bg-white/20" data-action="hear-pack" data-id="${v.id}">${icon.play} Hear</button>
    </div>`).join('')}</div>`;
}

/** Play "breathe in · hold · breathe out" from a voice pack. */
export async function hearPack(id) {
  if (!(await audio.ensure())) return;
  audio.setVolumes({ voice: prefs.voice.volume });
  const m = await manifest();
  const pack = m.voices.find((v) => v.id === id);
  if (!pack) return;
  try {
    let t = audio.now() + 0.05;
    for (const key of ['inhale', 'hold', 'exhale']) {
      const buf = await decode(audio.ctx, assetUrl(pack.clips[key][0]));
      audio.playBuffer(buf, t);
      t += buf.duration + 0.5;
    }
  } catch {
    toast('This voice isn’t available offline yet');
  }
}

function hearTts() {
  if (!('speechSynthesis' in window)) return toast('Text-to-speech isn’t supported here');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance('Breathe in… and breathe out.');
  const v = speechSynthesis.getVoices().find((x) => x.voiceURI === prefs.voice.ttsVoice);
  if (v) u.voice = v;
  u.rate = prefs.voice.rate;
  u.pitch = prefs.voice.pitch;
  u.volume = prefs.voice.volume;
  speechSynthesis.speak(u);
}

// ------------------------------------------------------------------ my voice (recordings)

const RECORD_KEYS = [
  ['inhale', 'Breathe in'], ['hold', 'Hold'], ['exhale', 'Breathe out'], ['rest', 'Rest'],
  ['inhale2', 'And a little more'], ['welcome', 'Welcome…'], ['begin', 'Let us begin'], ['settle', 'Let your thoughts drift by…'], ['end', 'Session complete'],
];
let recorder = null;

async function myVoiceSection() {
  if (!('MediaRecorder' in window) || !navigator.mediaDevices?.getUserMedia) {
    return '<p class="text-sm text-white/50">Recording isn’t supported in this browser.</p>';
  }
  const recs = await db.all('recordings').catch(() => []);
  const have = new Set(recs.map((r) => r.key.split('#')[0]));
  return `<p class="text-xs text-white/45 mb-3 leading-relaxed">Record the cues in your own voice — or a loved one’s. Speak slowly and softly. Anything you skip uses the natural voice you picked.</p>
    <div class="grid gap-2">${RECORD_KEYS.map(([k, label]) => `
      <div class="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2">
        <span class="flex-1 text-sm">${esc(label)} ${have.has(k) ? `<span class="text-accent ml-1 inline-block align-middle">${icon.check}</span>` : ''}</span>
        ${have.has(k) ? `<button class="rounded-full p-2 hover:bg-white/10" data-action="rec-play" data-key="${k}" aria-label="Play ${esc(label)}">${icon.play}</button>
          <button class="rounded-full p-2 hover:bg-white/10 text-white/60" data-action="rec-del" data-key="${k}" aria-label="Delete ${esc(label)}">${icon.trash}</button>` : ''}
        <button class="rounded-full px-3 py-1.5 text-xs inline-flex items-center gap-1.5 ${recorder?.key === k ? 'bg-red-500/80' : 'bg-white/10 hover:bg-white/20'}" data-action="rec" data-key="${k}">${icon.mic} ${recorder?.key === k ? 'Stop' : have.has(k) ? 'Redo' : 'Record'}</button>
      </div>`).join('')}</div>`;
}

async function toggleRecord(key, rerender) {
  if (recorder) {
    const r = recorder;
    recorder = null;
    r.rec.stop();
    if (r.key === key) return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return toast('Microphone permission is needed to record');
  }
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: rec.mimeType });
    if (blob.size) await db.put('recordings', { key: `${key}#0`, blob });
    voice.packId = null; // reload on next session
    rerender();
  };
  recorder = { key, rec };
  rec.start();
  rerender();
}

async function playRecording(key) {
  const r = await db.get('recordings', `${key}#0`);
  if (!r || !(await audio.ensure())) return;
  try {
    const buf = await audio.ctx.decodeAudioData(await r.blob.arrayBuffer());
    audio.playBuffer(buf, audio.now());
  } catch {
    toast('That recording could not be played');
  }
}

// ------------------------------------------------------------------ my music

async function musicSection() {
  const tracks = await db.all('tracks').catch(() => []);
  return `<p class="text-xs text-white/45 mb-3 leading-relaxed">Import audio files from this device. They stay private in this browser and work offline. With <b>My Music</b> as the soundscape they play as a looping playlist, starting from the one you pick.</p>
    <div class="grid gap-2 mb-3">${tracks.map((t) => `
      <div class="flex items-center gap-2 rounded-xl px-3 py-2 ${prefs.sound.track === t.id ? 'bg-accent-soft ring-accent' : 'bg-white/5'}">
        <button class="flex-1 min-w-0 text-left text-sm truncate" data-action="track-pick" data-id="${t.id}">${esc(t.name)} <span class="text-white/40 text-xs">${fmtBytes(t.size)}</span></button>
        <button class="rounded-full p-2 hover:bg-white/10 text-white/60" data-action="track-del" data-id="${t.id}" aria-label="Remove ${esc(t.name)}">${icon.trash}</button>
      </div>`).join('') || '<p class="text-sm text-white/40">No tracks yet.</p>'}</div>
    <label class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm bg-white/10 hover:bg-white/20 cursor-pointer">
      ${icon.install} Import audio files<input type="file" accept="audio/*" multiple class="hidden" data-skip data-import-tracks>
    </label>`;
}

// ------------------------------------------------------------------ offline

async function offlineSection() {
  const m = await manifest();
  const packs = await Promise.all(m.voices.map(async (v) => {
    const urls = packUrls(v);
    return { v, urls, have: await cachedCount(urls) };
  }));
  const amb = m.ambience;
  const ambHave = await cachedCount(amb.map((a) => assetUrl(a.file)));
  const ambBytes = amb.reduce((s, a) => s + a.bytes, 0);
  const { used, quota } = await storageInfo();
  return `<p class="text-xs text-white/45 mb-3 leading-relaxed">The app, visuals and every generated sound always work offline. Your chosen voice is saved automatically; save the others here.</p>
    <div class="grid gap-2">
      ${packs.map(({ v, urls, have }) => `
        <div class="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
          <span class="flex-1 text-sm">${esc(v.label)} voice <span class="text-white/40 text-xs">${fmtBytes(v.bytes)}</span></span>
          ${have >= urls.length ? `<span class="text-xs text-accent inline-flex items-center gap-1">${icon.check} Saved</span>
            <button class="text-xs text-white/40 hover:text-white" data-action="off-remove" data-id="${v.id}">Remove</button>`
          : `<button class="rounded-full px-3 py-1.5 text-xs bg-white/10 hover:bg-white/20" data-action="off-save" data-kind="voice" data-id="${v.id}">Save${have ? ` (${have}/${urls.length})` : ''}</button>`}
        </div>`).join('')}
      ${amb.length ? `<div class="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
          <span class="flex-1 text-sm">Recorded ambience (${amb.length}) <span class="text-white/40 text-xs">${fmtBytes(ambBytes)}</span></span>
          ${ambHave >= amb.length ? `<span class="text-xs text-accent inline-flex items-center gap-1">${icon.check} Saved</span>` : `<button class="rounded-full px-3 py-1.5 text-xs bg-white/10 hover:bg-white/20" data-action="off-save" data-kind="ambience">Save</button>`}
        </div>` : ''}
    </div>
    <div class="flex items-center justify-between mt-3 text-xs text-white/40">
      <span>Using ${fmtBytes(used)}${quota ? ` of ${fmtBytes(quota)}` : ''}</span>
      <button class="rounded-full px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white" data-action="off-all">Save everything</button>
    </div>`;
}

async function doSave(urls, rerender) {
  if (!navigator.onLine) return toast('You’re offline — connect once to download');
  await persistStorage();
  try {
    await saveOffline(urls, (d, n) => toast(`Saving for offline… ${d}/${n}`, 1500));
    toast('Saved — available offline');
  } catch (e) {
    toast(`Could not save: ${e.message}`);
  }
  rerender();
}

// ------------------------------------------------------------------ settings

const TABS = [
  ['guide', 'Guidance'], ['voice', 'Voice'], ['sound', 'Sound'], ['breath', 'Breathing'],
  ['visual', 'Visuals'], ['device', 'Device'], ['music', 'My music'], ['offline', 'Offline'], ['data', 'Data'],
];

const sliderFmts = {
  'sound.volume': (v) => Math.round(v * 100) + '%',
  'voice.volume': (v) => Math.round(v * 100) + '%',
  'sound.intensity': (v) => (v < 0.34 ? 'Gentle' : v < 0.67 ? 'Medium' : 'Rich'),
  'sound.brightness': (v) => (v < 0.34 ? 'Dark' : v < 0.67 ? 'Warm' : 'Bright'),
  'voice.rate': (v) => v.toFixed(2) + '×',
  'voice.pitch': (v) => v.toFixed(2),
  'custom.inhale': fmtS, 'custom.hold': fmtS, 'custom.exhale': fmtS, 'custom.rest': fmtS,
  hue: (v) => `${v}°`,
};

export function openSettings(tab = 'guide') {
  let current = tab;
  let ttsCache = null;
  const reopen = (t) => () => openSettings(t);

  sheet({
    title: 'Settings',
    wide: true,
    onClose: () => { if (recorder) { recorder.rec.stop(); recorder = null; } },
    setup(body, api) {
      bindSliders(body, sliderFmts);
      bindForm(body, api, { rerenderOn: ['voice.source', 'sound.mode'] });
      actions(body, {
        tab: async (b) => { current = b.dataset.id; await api.rerender(); body.scrollTop = 0; },
        guidance: (b) => { applyGuidance(b.dataset.id); api.rerender(); },
        seg: (b) => {
          const { name, value } = b.dataset;
          if (name === 'hue') setPrefs((p) => (p.hue = value === 'custom' ? getSoundscape(p.sound.scape).hue : null));
          else setPrefs((p) => setPath(p, name, segValue(name, value)));
          api.rerender();
        },
        'pick-pack': (b) => {
          setPrefs((p) => { p.voice.pack = b.dataset.id; if (p.voice.source !== 'clips') p.voice.source = 'auto'; });
          hearPack(b.dataset.id);
          api.rerender();
        },
        'hear-pack': (b) => hearPack(b.dataset.id),
        'hear-tts': hearTts,
        'hear-chimes': () => hearChimes(),
        'hear-end': async () => { if (await audio.ensure()) audio.timeUp(audio.now() + 0.05); },
        'open-guide': () => openGuideScreen(),
        'open-sounds': () => openSoundPicker({ back: reopen('sound') }),
        'open-patterns': () => openPatternPicker({ back: reopen('breath') }),
        'preview-current': () => togglePreview(prefs.sound.scape, () => api.rerender()),
        'pick-theme': (b) => { setPrefs((p) => (p.theme = b.dataset.id)); api.rerender(); },
        rec: (b) => toggleRecord(b.dataset.key, () => api.rerender()),
        'rec-play': (b) => playRecording(b.dataset.key),
        'rec-del': async (b) => { await db.del('recordings', `${b.dataset.key}#0`); voice.packId = null; api.rerender(); },
        'track-pick': (b) => { setPrefs((p) => { p.sound.track = b.dataset.id; p.sound.scape = 'mine'; }); api.rerender(); },
        'track-del': async (b) => {
          await db.del('tracks', b.dataset.id);
          if (prefs.sound.track === b.dataset.id) setPrefs((p) => (p.sound.track = ''));
          api.rerender();
        },
        'off-save': async (b) => {
          const m = await manifest();
          const urls = b.dataset.kind === 'voice' ? packUrls(m.voices.find((v) => v.id === b.dataset.id)) : m.ambience.map((a) => assetUrl(a.file));
          doSave(urls, () => api.rerender());
        },
        'off-remove': async (b) => {
          const m = await manifest();
          await removeOffline(packUrls(m.voices.find((v) => v.id === b.dataset.id)));
          api.rerender();
        },
        'off-all': async () => {
          const m = await manifest();
          doSave([...m.voices.flatMap(packUrls), ...m.ambience.map((a) => assetUrl(a.file))], () => api.rerender());
        },
        export: () => {
          const blob = new Blob([exportPrefs()], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `breath-settings-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        },
        reset: () => {
          if (!confirm('Reset all settings to defaults? Your practice stats are kept.')) return;
          resetPrefs();
          setPrefs({ onboarded: true });
          api.rerender();
          toast('Settings reset');
        },
        onboarding: () => document.dispatchEvent(new Event('breath:onboarding')),
      });
      body.addEventListener('change', async (e) => {
        if (e.target.matches('[data-import-tracks]')) {
          const files = [...e.target.files];
          for (const f of files) {
            const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            await db.put('tracks', { id, name: f.name.replace(/\.[^.]+$/, ''), size: f.size, type: f.type, blob: f });
            if (!prefs.sound.track) setPrefs((p) => (p.sound.track = id));
          }
          if (files.length) toast(`Imported ${files.length} track${files.length === 1 ? '' : 's'}`);
          api.rerender();
        }
        if (e.target.matches('[data-import-settings]')) {
          try {
            importPrefs(await e.target.files[0].text());
            toast('Settings imported');
            api.rerender();
          } catch {
            toast('That file could not be read');
          }
        }
      });
    },
    async render() {
      const content = await renderTab(current);
      return `
        <nav class="flex gap-1.5 overflow-x-auto scroll-thin -mx-6 px-6 pb-3" aria-label="Settings sections" style="mask-image:linear-gradient(90deg,transparent,#000 16px,#000 calc(100% - 16px),transparent)">
          ${TABS.map(([id, label]) => `<button data-action="tab" data-id="${id}" aria-current="${id === current}" class="shrink-0 rounded-full px-3.5 py-1.5 text-sm transition ${id === current ? 'bg-white text-black' : 'bg-white/5 text-white/65 hover:text-white'}">${label}</button>`).join('')}
        </nav>
        <div>${content}</div>`;
    },
  });

  async function renderTab(id) {
    const p = prefs;
    switch (id) {
      case 'guide':
        return section('Guidance mode', guidanceCards(p.guidance))
          + section('On screen', toggle('cues.label', p.cues.label, 'Breath words', '“Breathe in”, “Hold”, “Breathe out”')
            + toggle('cues.ring', p.cues.ring, 'Progress ring', 'A thin ring tracing each phase')
            + toggle('cues.countdown', p.cues.countdown, 'Countdown', 'Seconds left in each phase'))
          + section('Sound cues', toggle('cues.tone', p.cues.tone, 'Phase chimes', 'A distinct chime for each stage: rising as you breathe in, falling as you breathe out, one mid note for a full hold, one low note for an empty pause.')
            + `<div class="flex items-center gap-2 pt-1 pb-2"><div class="flex-1 min-w-0">${segmented('toneStyle', p.toneStyle, [['chime', 'Chimes'], ['glide', 'Glide'], ['bell', 'Bowl'], ['soft', 'Tick']])}</div>
                <button class="shrink-0 rounded-full px-3 py-2 text-xs bg-white/10 hover:bg-white/20 inline-flex items-center gap-1.5" data-action="hear-chimes">${icon.play} Hear</button></div>`
            + toggle('cues.voice', p.cues.voice, 'Spoken guidance', 'A calm voice names each phase')
            + toggle('cues.firstCycle', p.cues.firstCycle, 'Explain the first breath', 'Talks you through each stage of the first cycle, with tips on screen and an example breath sound')
            + toggle('cues.breathSound', p.cues.breathSound, 'Breath sound', 'A soft, audible breath to pace with — handy for deep and slow patterns')
            + toggle('cues.count', p.cues.count, 'Count out loud', 'Counts the seconds after each phrase in longer phases')
            + toggle('cues.intro', p.cues.intro, 'Welcome & closing words', 'A short settling-in, one gentle reminder, and a soft return'),
            p.guidance === 'visual' ? 'Sound cues are silent in <b>Visual</b> mode — switch to Audio or Both to hear them.' : '')
          + section('Timer', toggle('cues.endChime', p.cues.endChime, 'Time’s-up chime', 'A short rising chime and a bowl when a timed session ends. Plays in every mode.')
            + toggle('cues.warn', p.cues.warn, 'One-minute warning', 'Two soft notes a minute before the end')
            + `<button class="mt-1 rounded-full px-3 py-1.5 text-xs bg-white/10 hover:bg-white/20 inline-flex items-center gap-1.5" data-action="hear-end">${icon.play} Hear the time’s-up chime</button>`)
          + section('Touch', toggle('cues.haptic', p.cues.haptic, 'Vibration', 'Gentle pulses at each phase (Android). Great with the screen off.'));
      case 'voice': {
        ttsCache ||= await voice.ttsVoices();
        const tts = ttsCache.filter((v) => /^en/i.test(v.lang)).concat(ttsCache.filter((v) => !/^en/i.test(v.lang)));
        const src = p.voice.source;
        return section('Voice source', segmented('voice.source', src, [['auto', 'Auto'], ['clips', 'Natural'], ['tts', 'Device'], ['mine', 'My voice'], ['off', 'Off']]),
          '<b>Auto</b> uses the natural recorded voice, then your device’s speech, then soft tones. <b>Device</b> uses your system text-to-speech.')
          + (src === 'auto' || src === 'clips' || src === 'mine' ? section(src === 'mine' ? 'Fallback voice' : 'Natural voices', await voicePackCards()) : '')
          + (src === 'mine' ? section('My voice', await myVoiceSection()) : '')
          + (src === 'tts' || src === 'auto' ? section('Device voice', `
              <div class="flex gap-2 items-center"><select name="voice.ttsVoice" aria-label="Device voice" class="flex-1 min-w-0 rounded-xl bg-white/10 px-3 py-2.5 text-sm">
                <option value="">System default</option>
                ${tts.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === p.voice.ttsVoice ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})${v.localService ? '' : ' · online'}</option>`).join('')}
              </select><button class="rounded-full p-2.5 bg-white/10 hover:bg-white/20" data-action="hear-tts" aria-label="Hear device voice">${icon.play}</button></div>
              ${slider('voice.rate', p.voice.rate, { min: 0.5, max: 1.3, step: 0.05, label: 'Speed', fmt: sliderFmts['voice.rate'] })}
              ${slider('voice.pitch', p.voice.pitch, { min: 0.5, max: 1.5, step: 0.05, label: 'Pitch', fmt: sliderFmts['voice.pitch'] })}`,
              tts.length ? (src === 'auto' ? 'Used only if the natural voice can’t load. ' : '') + 'Voices marked “online” need a connection.' : 'No device voices found — the natural voice or tones will be used.') : '')
          + section('Volume', slider('voice.volume', p.voice.volume, { label: 'Voice volume', fmt: sliderFmts['voice.volume'] }));
      }
      case 'sound': {
        const s = getSoundscape(p.sound.scape);
        const m = await manifest();
        const variants = m.ambience.filter((a) => a.soundscape === s.id);
        const layerState = p.sound.layers[s.id] || {};
        const playing = audio.previewing?.scape === s.id;
        return section('Soundscape', `
            <div class="flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 p-4" style="--accent-h:${s.hue}">
              <span class="text-2xl text-accent w-8 text-center">${s.icon}</span>
              <span class="flex-1 min-w-[10rem]"><span class="block font-medium">${esc(s.name)}</span><span class="block text-xs text-white/50 leading-snug">${esc(s.desc)}</span></span>
              <span class="flex gap-2 ml-auto">
              ${s.layers.length && !audio.sessionActive ? `<button class="rounded-full px-3 py-1.5 text-xs inline-flex items-center gap-1 ${playing ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}" data-action="preview-current">${playing ? icon.stop : icon.play}<span>${playing ? 'Stop' : 'Preview'}</span></button>` : ''}
              <button class="rounded-full px-3 py-1.5 text-xs bg-white text-black" data-action="open-sounds">Change</button>
              </span>
            </div>`, audio.sessionActive ? 'Changes apply to your session as you make them.' : 'Start a preview, then adjust below to hear the changes.')
          + (s.layers.length > 1 ? section('Layers', s.layers.map((l) => toggle(`sound.layers.${s.id}.${l.gen}`, layerState[l.gen] ?? l.on, l.label)).join(''), 'Mix and match.') : '')
          + (s.params ? section('Character', Object.entries(s.params).map(([k, opts]) => segmented(`sound.params.${s.id}.${k}`, p.sound.params[s.id]?.[k] ?? opts[0], opts.map((o) => [o, o[0].toUpperCase() + o.slice(1)]))).join('')
              + (s.id === 'brainwave' ? '<p class="text-xs text-white/45 mt-2">Delta ≈ deep sleep · Theta ≈ dreamy trance · Alpha ≈ relaxed focus</p>' : '')) : '')
          + (s.layers.length || s.id === 'mine' ? section('Mix', slider('sound.volume', p.sound.volume, { label: 'Volume', fmt: sliderFmts['sound.volume'] })
            + (s.layers.length ? slider('sound.intensity', p.sound.intensity, { label: 'Intensity', fmt: sliderFmts['sound.intensity'] })
              + slider('sound.brightness', p.sound.brightness, { label: 'Tone', fmt: sliderFmts['sound.brightness'] })
              + toggle('sound.breathSync', p.sound.breathSync, 'Breathe with the music', 'Waves, chants and filters swell with your in-breath') : '')) : '')
          + (variants.length ? section('Playback', segmented('sound.mode', p.sound.mode, [['live', 'Live generative'], ['recorded', 'Recorded loop']])
              + (p.sound.mode === 'recorded' ? `<select name="sound.variant" aria-label="Recorded variant" class="mt-3 w-full rounded-xl bg-white/10 px-3 py-2.5 text-sm">${variants.map((v) => `<option value="${v.id}" ${v.id === (p.sound.variant || variants[0].id) ? 'selected' : ''}>${esc(v.label)} · ${Math.round(v.duration)}s</option>`).join('')}</select>` : ''),
              'Recorded loops use less battery and play more reliably with the screen off; live sound is endless and follows your breath.') : '');
      }
      case 'breath':
        return section('Pattern', `<div class="flex items-center gap-3 rounded-2xl bg-white/5 p-4">
            <span class="flex-1"><span class="block font-medium">${esc(resolvePattern(p.pattern, p.custom).name)}</span><span class="block text-xs text-white/50">${esc(resolvePattern(p.pattern, p.custom).tag)}</span></span>
            <button class="rounded-full px-3 py-1.5 text-xs bg-white text-black" data-action="open-patterns">Change</button></div>`)
          + section('Exercise guide', segmented('guideMode', p.guideMode, [['first', 'First time'], ['always', 'Every time'], ['never', 'Never']])
            + `<button class="mt-3 rounded-full px-3 py-1.5 text-xs bg-white/10 hover:bg-white/20 inline-flex items-center gap-1.5" data-action="open-guide">${icon.info} How to do ${esc(resolvePattern(p.pattern, p.custom).name)}</button>`,
            'Before a session: what the exercise is for, the position to take, what to do at each stage and an example of the pace.')
          + section('Custom pattern', customSliders(), 'Used when the pattern is set to Custom.')
          + section('Session length', segmented('duration', p.duration, DURATIONS.map((d) => [d, d ? String(d) : '∞'])), 'Minutes. ∞ keeps going until you stop.');
      case 'visual':
        return section('Scene', `<div class="grid grid-cols-2 gap-2">${THEMES.map((t) => `
            <button data-action="pick-theme" data-id="${t.id}" aria-pressed="${p.theme === t.id}" class="text-left rounded-2xl p-3 transition ${p.theme === t.id ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/10'}">
              <span class="block text-sm font-medium">${esc(t.name)}</span><span class="block text-xs text-white/50 leading-snug mt-0.5">${esc(t.desc)}</span></button>`).join('')}</div>`)
          + section('Colour', segmented('hue', p.hue == null ? 'null' : 'custom', [['null', 'Follow the sound'], ['custom', 'Choose']])
            + (p.hue != null ? `<div class="mt-3">${slider('hue', p.hue, { min: 0, max: 359, step: 1, label: 'Hue', fmt: sliderFmts.hue })}</div>` : ''))
          + section('Motion', segmented('motion', p.motion, [['auto', 'System'], ['full', 'Full'], ['reduced', 'Reduced']]), 'Reduced slows everything down. Nothing ever flashes.');
      case 'device':
        return section('Background', toggle('background', p.background, 'Keep playing in the background', 'Continues with the screen off or in another app, with lock-screen controls.')
            + toggle('wakeLock', p.wakeLock, 'Keep the screen awake', 'While a session is running'),
            /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
              ? 'On iPhone/iPad, background audio is limited by iOS. Add Breath to your Home Screen and keep the screen on, or use “Recorded loop” playback, for the most reliable results.' : '')
          + section('Install', '<p class="text-sm text-white/55">Install Breath from your browser menu (“Install app” or “Add to Home Screen”). It then opens full-screen and works with no connection.</p>');
      case 'music':
        return section('My music', await musicSection());
      case 'offline':
        return section('Offline', await offlineSection());
      case 'data': {
        const st = summary();
        return section('Your practice', `<div class="grid grid-cols-3 gap-2 text-center">
            ${[['Sessions', st.count], ['Minutes', st.minutes], ['Day streak', st.streak]].map(([l, v]) => `<div class="rounded-2xl bg-white/5 py-4"><div class="font-serif text-3xl">${v}</div><div class="text-[11px] uppercase tracking-wider text-white/45">${l}</div></div>`).join('')}
          </div>`, 'Sessions shorter than 30 seconds aren’t counted.')
          + section('Backup', `<div class="flex flex-wrap gap-2">
              <button class="rounded-full px-4 py-2 text-sm bg-white/10 hover:bg-white/20" data-action="export">Export settings</button>
              <label class="rounded-full px-4 py-2 text-sm bg-white/10 hover:bg-white/20 cursor-pointer">Import<input type="file" accept="application/json" class="hidden" data-skip data-import-settings></label>
              <button class="rounded-full px-4 py-2 text-sm bg-white/10 hover:bg-white/20" data-action="onboarding">Replay intro</button>
              <button class="rounded-full px-4 py-2 text-sm bg-white/10 hover:bg-white/20 text-red-200" data-action="reset">Reset</button>
            </div>`, 'Everything is stored only on this device.')
          + section('About', `<p class="text-sm text-white/55">Breath ${esc(__APP_VERSION__)}</p>
            <p class="text-xs text-white/40 mt-2 leading-relaxed">Arjun, Meera, Kristin and Cori are made with Piper (MIT) from the CMU ARCTIC corpus and LibriVox public-domain recordings. Other voices: Microsoft neural TTS.</p>`)
          + section('Care', '<p class="text-sm text-white/55 leading-relaxed">Breathe gently and never strain. If you feel dizzy, return to normal breathing. Don’t use breathwork or brainwave audio while driving or in water. If you are pregnant or have a heart, lung or seizure condition, choose soft patterns and check with your doctor.</p>');
      }
    }
    return '';
  }
}
