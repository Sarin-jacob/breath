# Breath

A calm, captivating breathing and meditation app. It's a static PWA that installs to your home screen and works fully offline.

- **Guided breathing:** Coherent, Long exhale, Box, 4-7-8, Physiological sigh, Deep trance, Wake up, Free, or Custom
- **Guidance your way:** visual, audio or both. Options include on-screen words, a progress ring, a countdown, natural recorded voices, device text-to-speech, your own recorded voice, an audible breath to pace with, and vibration.
- **Phase chimes:** each stage has its own short chime (rising in, falling out, a mid note for a full hold, a low note for an empty pause), so you can follow with your eyes closed. A rising **time's-up chime** marks the end of a timed session in every mode, with an optional one-minute warning.
- **Exercise guide:** before a pattern's first session (or every time), a skippable screen explains what it's for, the position to take, how deep to breathe and what to do at each stage, with facts and a live "hear the pace" demo. The first cycle of a session is then talked through, with tips on screen.
- **Soundscapes generated live on the device** (they never loop): Deep Drone, Mantra/Om (chant flows on the out-breath, with tanpura and singing bowls), Singing Bowls, Lo-fi, Rainfall, Ocean (waves build as you breathe in), Forest Stream, Campfire, Dark/Metal Ambient, Brainwave (binaural/isochronic), Pure Noise, Silence, and **My Music** (import your own files). Each one describes what it feels like and who it suits. Layers, intensity, tone and breath-sync are all adjustable.
- **Trance visuals:** Aurora Orb, Nebula, Mandala, Moonlit Sea, Hypnotic Tunnel, Void. Nothing ever flashes, and they respect reduced motion.
- **Background play:** sound goes straight to the speakers, and a silent looping media element holds the Media Session (lock-screen controls) and keeps the page alive with the screen off (iOS uses the Audio Session API instead). Cues are scheduled ahead on the audio clock, so they stay in time when the screen is off. Wake lock is optional.
- **Updates never interrupt a session.** A new version waits and installs the next time you're back on the home screen.
- All preferences and stats are stored on the device (localStorage / IndexedDB).

## Scripts

```bash
npm install
npm run dev       # app at http://localhost:5173, studio at http://localhost:5173/dev/
npm run build     # production build in dist/
npm run preview   # serve the build (test offline / install)
npm run deploy    # build and push dist/ to the gh-pages branch
npm test          # timing-model and bundled-asset tests
npm run voices    # (re)generate every voice pack (needs a TTS engine, see below)
npm run voices aria guy   # only these presets
npm run icons     # re-render the app icons
```

`npm run deploy` needs a GitHub remote (`git remote add origin …`). Then set **Settings → Pages → Branch: gh-pages**. The build uses relative paths, so it works at `https://<user>.github.io/breath/`.

## Breath Studio (dev only)

`npm run dev` then open `/dev/`. The studio is never shipped.

- **Voice packs:** audition every clip, try voices with custom rate and pitch, and generate or rebuild packs. Each pack contains every cue from `src/data/phrases.js`, with several phrasings per cue that the app rotates through. A failed generation never touches the existing pack.
- **Recorded ambience:** listen to any soundscape live, adjust layers, intensity, tone and seed, then **record** seamless MP3 loops (rendered offline, with a pre-roll so there's no fade-in). You can save several variants per soundscape. In the app, *Sound → Playback → Recorded loop* plays them. They use less battery and are more reliable in the background on phones.

Files go to `public/audio/`, and `public/audio/manifest.json` indexes them. The app only plays the saved files, so no TTS service is involved at runtime.

### Text-to-speech engines (for generating voice packs)

Put the settings in a `.env.local` file at the project root (it's git-ignored), then restart `npm run dev`.

| Engine | Setup | Notes |
|---|---|---|
| **Azure Speech** (recommended) | `AZURE_SPEECH_KEY=…`, `AZURE_SPEECH_REGION=eastus` | Official API with the same neural voices as the bundled packs (Aria, Guy, Sonia…). The free tier is 500k characters a month, and one pack is about 600. |
| **Piper** | `npm run piper:setup` | Free neural TTS that runs fully offline. Installs the engine and the preset voices into `tools/piper` (git-ignored, about 350 MB). The **Arjun**, **Meera**, **Kristin** and **Cori** packs use it, so `npm run voices arjun meera kristin cori` rebuilds them with no account or internet. |
| **edge-tts CLI** | `pip install edge-tts` (or `EDGE_TTS_BIN=…`) | Third-party tool for Edge's online voices. Unofficial, so check the terms before publishing clips. |
| **System voice** | `TTS_ENGINE=system` | Windows/macOS built-in voices. Zero setup but robotic. Only used when chosen explicitly. |

Piper presets always use Piper. The cloud presets (Aria, Guy, Sonia, Ryan, Neerja, Natasha) need Azure or edge-tts, and a rebuild without one leaves them untouched. `TTS_ENGINE=azure|piper|edge|system` picks the engine for presets that don't name one.

**Voice credits:** Piper (MIT). Arjun and Meera come from the CMU ARCTIC corpus (speakers `ksp` and `axb`, free licence). Kristin and Cori were trained on LibriVox public-domain recordings. The studio's Voice tab shows which engine is active.

## Offline strategy

- The app shell, fonts and icons are precached by Workbox on the first visit.
- Generated soundscapes need no files at all.
- The selected voice pack (and recorded loop, if used) is cached automatically in the background. *Settings → Offline* can save everything.
- Voice fallback order: recorded clips → device TTS → soft tones.

## Structure

```
src/
  audio/synth/     instruments: tonal (drone, om, tanpura, bowls, binaural), nature, beats (lofi, metal)
  audio/           engine (graph, background, loops), soundscapes catalogue, voice, assets/cache
  core/            breath engine (timing model), session (scheduling, cues, media session), store, db
  visual/          canvas renderer + themes
  ui/              home/session (main.js), onboarding, settings & pickers
dev/               Breath Studio
scripts/           voice generation + TTS engines, dev-server API, icon generator
test/              node:test suites (npm test)
```

## Care

Breathe gently and never strain. Don't use breathwork or brainwave audio while driving or in water. If you have a seizure, heart or lung condition, or are pregnant, choose soft patterns and check with your doctor.
