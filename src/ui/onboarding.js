// First-run journey: guidance → sound → voice → pattern. Everything is changeable later.
import { prefs, setPrefs } from '../core/store.js';
import { audio } from '../audio/engine.js';
import { manifest } from '../audio/assets.js';
import { guidanceCards, applyGuidance, soundCards, togglePreview, patternCards, hearPack } from './panels.js';
import { actions, el, esc, icon } from './dom.js';

export function runOnboarding(host, { onDone }) {
  let step = 0;
  const root = el('<div class="absolute inset-0 overflow-y-auto scroll-thin"></div>');
  host.replaceChildren(root);
  const steps = () => ['welcome', 'guidance', 'sound', ...(prefs.guidance === 'visual' ? [] : ['voice']), 'pattern', 'ready'];
  const head = (t, sub) => `<h2 class="font-serif font-light text-3xl sm:text-4xl leading-tight">${t}</h2><p class="text-sm text-white/50 mt-2 mb-5 leading-relaxed">${sub}</p>`;

  async function render() {
    const list = steps();
    const id = list[step];
    let content = '';
    if (id === 'welcome') {
      content = `<div class="text-center py-6">
        <h1 class="font-serif font-light text-6xl sm:text-7xl tracking-wide">Breath</h1>
        <p class="font-serif italic text-xl text-white/60 mt-3">A quiet place for your mind.</p>
        <p class="text-sm text-white/50 mt-8 max-w-sm mx-auto leading-relaxed">Let’s tune it to you — how you like to be guided and what you like to hear. It takes a minute, and everything stays on this device.</p>
        <div class="mt-10 flex flex-col items-center gap-3">
          <button data-action="next" class="rounded-full bg-white text-black px-8 py-3.5 font-medium hover:bg-white/90 transition">Tune it to me</button>
          <button data-action="skip" class="text-sm text-white/50 hover:text-white py-2">Skip — use gentle defaults</button>
        </div></div>`;
    } else if (id === 'guidance') {
      content = head('How would you like to be guided?', 'You can always mix these later — voice, tones, visuals and even vibration.') + guidanceCards(prefs.guidance);
    } else if (id === 'sound') {
      content = head('What would you like to hear?', 'Each is generated live and never repeats. Preview a few — there’s no wrong answer.') + soundCards(prefs.sound.scape);
    } else if (id === 'voice') {
      const m = await manifest();
      const on = (v) => prefs.voice.source !== 'off' && prefs.cues.voice && prefs.voice.pack === v;
      content = head('Choose a voice', 'Tap one to hear it say “breathe in”, “hold” and “breathe out”.')
        + `<div class="grid grid-cols-2 gap-2">${m.voices.map((v) => `
          <button data-action="voice" data-id="${v.id}" aria-pressed="${on(v.id)}" class="text-left rounded-2xl p-4 transition ${on(v.id) ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/10'}">
            <span class="block font-medium">${esc(v.label)}</span><span class="block text-xs text-white/50 mt-0.5">${esc(v.desc)}</span></button>`).join('')}
          <button data-action="voice" data-id="tones" aria-pressed="${!prefs.cues.voice}" class="text-left rounded-2xl p-4 transition ${!prefs.cues.voice ? 'bg-accent-soft ring-accent' : 'bg-white/5 hover:bg-white/10'}">
            <span class="block font-medium">No voice</span><span class="block text-xs text-white/50 mt-0.5">Soft rising and falling tones instead</span></button>
        </div>`;
    } else if (id === 'pattern') {
      content = head('Pick a rhythm', 'Coherent breathing is a lovely place to start.') + patternCards(prefs.pattern, { custom: false });
    } else if (id === 'ready') {
      content = `<div class="text-center py-8">
        <div class="font-serif font-light text-5xl">You’re ready.</div>
        <p class="text-white/55 mt-4 max-w-sm mx-auto leading-relaxed">Sit or lie comfortably. Let your shoulders drop.<br>When you press begin, simply follow.</p>
        <p class="text-xs text-white/40 mt-6">Tip: add Breath to your home screen — it works with no connection at all.</p>
        <div class="mt-10 flex flex-col items-center gap-3">
          <button data-action="begin" class="rounded-full bg-white text-black px-10 py-3.5 font-medium hover:bg-white/90 transition">Begin my first session</button>
          <button data-action="finish" class="text-sm text-white/50 hover:text-white py-2">Not now</button>
        </div></div>`;
    }
    const showNav = id !== 'welcome' && id !== 'ready';
    const top = root.scrollTop;
    root.innerHTML = `
      <div class="min-h-full flex flex-col items-center justify-center px-4 py-10 safe-top safe-bottom">
        <div class="w-full max-w-lg">
          ${showNav ? `<div class="flex justify-center gap-1.5 mb-6" aria-hidden="true">${list.slice(1, -1).map((_, i) => `<span class="h-1 rounded-full transition-all ${i + 1 === step ? 'w-8 bg-white/80' : 'w-3 bg-white/20'}"></span>`).join('')}</div>` : ''}
          <div class="glass rounded-[28px] p-6 sm:p-8 ${root.dataset.step === id ? '' : 'fade-enter'}">${content}</div>
          ${showNav ? `<div class="flex justify-between items-center mt-5 px-1">
            <button data-action="back" class="inline-flex items-center gap-1 text-sm text-white/55 hover:text-white py-2">${icon.back} Back</button>
            <button data-action="next" class="rounded-full bg-white text-black px-7 py-3 font-medium hover:bg-white/90 transition">Continue</button>
          </div>` : ''}
        </div>
      </div>`;
    root.scrollTop = root.dataset.step === id ? top : 0;
    root.dataset.step = id;
  }

  let finished = false;
  const finish = (begin) => {
    if (finished) return;
    finished = true;
    unbind();
    audio.stopPreview();
    setPrefs({ onboarded: true });
    onDone(begin);
  };
  const go = (d) => {
    audio.stopPreview();
    step = Math.max(0, Math.min(step + d, steps().length - 1));
    render();
  };

  const unbind = actions(root, {
    next: () => go(1),
    back: () => go(-1),
    skip: () => finish(false),
    finish: () => finish(false),
    begin: () => finish(true),
    guidance: (b) => { applyGuidance(b.dataset.id); render(); },
    'pick-sound': (b) => {
      setPrefs((p) => (p.sound.scape = b.dataset.id));
      if (audio.previewing && audio.previewing.scape !== b.dataset.id) audio.stopPreview();
      render();
    },
    'preview-sound': (b) => togglePreview(b.dataset.id, render),
    voice: (b) => {
      const id = b.dataset.id;
      if (id === 'tones') {
        setPrefs((p) => { p.cues.voice = false; p.cues.tone = true; });
      } else {
        setPrefs((p) => { p.voice.source = 'auto'; p.voice.pack = id; p.cues.voice = true; p.cues.tone = false; });
        hearPack(id);
      }
      render();
    },
    'pick-pattern': (b) => { setPrefs((p) => (p.pattern = b.dataset.id)); render(); },
  });
  render();
}
