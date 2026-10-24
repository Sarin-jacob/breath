// Text-to-speech → MP3 clips, used by both `npm run voices` and the /dev studio.
// Runs only on the developer machine; the shipped app just plays the saved files.
// See tts-engines.js for the supported engines and how to configure them.
import fs from 'node:fs/promises';
import path from 'node:path';
import { PHRASES } from '../../src/data/phrases.js';
import { ENGINES, getEngine } from './tts-engines.js';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const AUDIO_DIR = path.join(ROOT, 'public', 'audio');
const MANIFEST = path.join(AUDIO_DIR, 'manifest.json');

export async function readManifest() {
  try {
    return JSON.parse(await fs.readFile(MANIFEST, 'utf8'));
  } catch {
    return { version: 1, voices: [], ambience: [] };
  }
}

export async function writeManifest(m) {
  m.voices.sort((a, b) => a.label.localeCompare(b.label));
  m.ambience.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  await fs.writeFile(MANIFEST, JSON.stringify(m, null, 2) + '\n');
  return m;
}

/** Voices offered by the active engine (for the studio's picker). */
export async function listVoices() {
  return (await getEngine()).voices();
}

/** Synthesize one utterance with the active engine, returning an MP3 Buffer. */
export async function synth(text, opts) {
  // A preset can pin its engine (e.g. Piper voices); otherwise the configured one is used.
  const engine = opts.engine ? ENGINES[opts.engine] : await getEngine();
  if (!engine) throw new Error(`Unknown TTS engine "${opts.engine}"`);
  if (opts.engine) {
    const ok = await engine.available();
    if (ok !== true) throw new Error(`${engine.label}: ${ok}`);
  }
  if (engine.id === 'piper' && !opts.piper) {
    throw new Error(`uses the cloud voice ${opts.voice}; set up Azure Speech or edge-tts to rebuild it`);
  }
  const buf = await engine.synth(text, opts);
  if (!buf?.length) throw new Error('empty audio');
  return buf;
}

/**
 * Generate a full voice pack (every phrase × every variant) and register it in the manifest.
 * preset: { id, label, desc, voice, rate, pitch }
 */
export async function generateVoicePack(preset, { onProgress = () => {}, phrases = PHRASES } = {}) {
  const id = safeId(preset.id);
  if (!id) throw new Error('invalid pack id');
  const dir = path.join(AUDIO_DIR, 'voice', id);
  // Build into a scratch folder and swap it in only when every clip succeeded,
  // so a failing engine never destroys a pack the app already uses.
  const tmp = `${dir}.tmp-${process.pid}`;
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.mkdir(tmp, { recursive: true });

  const jobs = Object.entries(phrases).flatMap(([key, texts]) => texts.map((text, i) => ({ key, i, text })));
  const clips = {};
  let bytes = 0;
  let done = 0;
  // Small concurrency keeps the service happy.
  const queue = [...jobs];
  async function worker() {
    while (queue.length) {
      const job = queue.shift();
      let buf;
      for (let attempt = 0; ; attempt++) {
        try {
          buf = await synth(job.text, preset);
          break;
        } catch (e) {
          if (attempt >= 2) throw new Error(`"${job.text}": ${e.message}`);
        }
      }
      const file = `${job.key}-${job.i}.mp3`;
      await fs.writeFile(path.join(tmp, file), buf);
      (clips[job.key] ||= [])[job.i] = `voice/${id}/${file}`;
      bytes += buf.length;
      onProgress(++done, jobs.length, job);
    }
  }
  try {
    await Promise.all([worker(), worker(), worker()]);
  } catch (e) {
    queue.length = 0;
    await fs.rm(tmp, { recursive: true, force: true });
    throw e;
  }
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rename(tmp, dir);

  const entry = {
    id,
    label: preset.label || id,
    desc: preset.desc || '',
    voice: preset.voice,
    engine: preset.engine,
    piper: preset.piper,
    rate: preset.rate,
    pitch: preset.pitch,
    bytes,
    clips,
  };
  const m = await readManifest();
  m.voices = m.voices.filter((v) => v.id !== id).concat(entry);
  await writeManifest(m);
  return entry;
}

const safeId = (id) => String(id || '').replace(/[^a-z0-9_-]/gi, '').toLowerCase();

export async function removeAsset(kind, id) {
  id = safeId(id);
  if (!id) throw new Error('invalid id');
  const m = await readManifest();
  if (kind === 'voice') {
    m.voices = m.voices.filter((v) => v.id !== id);
    await fs.rm(path.join(AUDIO_DIR, 'voice', id), { recursive: true, force: true });
  } else {
    const entry = m.ambience.find((a) => a.id === id);
    m.ambience = m.ambience.filter((a) => a.id !== id);
    if (entry && /^ambience\/[a-z0-9_-]+\.mp3$/.test(entry.file)) await fs.rm(path.join(AUDIO_DIR, entry.file), { force: true });
  }
  return writeManifest(m);
}

export async function saveAmbience({ id, soundscape, label, duration }, mp3) {
  id = safeId(id);
  if (!id) throw new Error('invalid ambience id');
  if (!mp3?.length) throw new Error('empty recording');
  const file = `ambience/${id}.mp3`;
  await fs.mkdir(path.join(AUDIO_DIR, 'ambience'), { recursive: true });
  await fs.writeFile(path.join(AUDIO_DIR, file), mp3);
  const m = await readManifest();
  const entry = { id, soundscape, label, duration: Number(duration), bytes: mp3.length, file };
  m.ambience = m.ambience.filter((a) => a.id !== id).concat(entry);
  await writeManifest(m);
  return entry;
}
