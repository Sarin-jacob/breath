// Text-to-speech engines for generating voice packs on the developer machine.
//
//   azure  — Microsoft Azure Speech (official API, same neural voices as Edge).
//            Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (free tier is plenty).
//   piper  — Piper, free neural TTS that runs fully offline. `npm run piper:setup` installs
//            it plus the preset voices into tools/piper. Presets choose model + speaker.
//   edge   — the open-source `edge-tts` CLI, if you have it installed (pip install edge-tts).
//            Set EDGE_TTS_BIN if it isn't on PATH. Unofficial; check the terms before publishing.
//
// Settings can live in a git-ignored `.env.local` file at the project root.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Mp3Encoder } from '@breezystack/lamejs';

const ROOT = path.resolve(import.meta.dirname, '../..');

function loadEnvFile() {
  const file = path.join(ROOT, '.env.local');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
loadEnvFile();

const env = (k) => process.env[k]?.trim() || '';

function run(bin, args, { input, timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true });
    let err = '';
    const t = setTimeout(() => { p.kill(); reject(new Error(`${path.basename(bin)} timed out`)); }, timeout);
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => {
      clearTimeout(t);
      code === 0 ? resolve() : reject(new Error(`${path.basename(bin)} exited ${code}: ${err.trim().split('\n').pop()}`));
    });
    if (input != null) p.stdin.end(input);
  });
}

async function canRun(bin, args) {
  try { await run(bin, args, { timeout: 15000 }); return true; } catch { return false; }
}

const escapeXml = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
const tmpFile = (ext) => path.join(os.tmpdir(), `breath-tts-${process.pid}-${Math.random().toString(36).slice(2)}.${ext}`);

// ------------------------------------------------------------------ azure

const azure = {
  id: 'azure',
  label: 'Azure Speech',
  async available() {
    return env('AZURE_SPEECH_KEY') && env('AZURE_SPEECH_REGION') ? true : 'Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in .env.local';
  },
  async synth(text, { voice, rate = '0%', pitch = '0%' }) {
    const lang = voice.split('-').slice(0, 2).join('-');
    const ssml = `<speak version="1.0" xml:lang="${lang}"><voice name="${voice}"><prosody rate="${rate}" pitch="${pitch}">${escapeXml(text)}</prosody></voice></speak>`;
    const res = await fetch(`https://${env('AZURE_SPEECH_REGION')}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': env('AZURE_SPEECH_KEY'),
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'breath-voicegen',
      },
      body: ssml,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`Azure HTTP ${res.status} ${await res.text().catch(() => '')}`.trim());
    return Buffer.from(await res.arrayBuffer());
  },
  async voices() {
    const res = await fetch(`https://${env('AZURE_SPEECH_REGION')}.tts.speech.microsoft.com/cognitiveservices/voices/list`, {
      headers: { 'Ocp-Apim-Subscription-Key': env('AZURE_SPEECH_KEY') },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Azure HTTP ${res.status}`);
    return (await res.json()).map((v) => ({ id: v.ShortName, name: v.ShortName, locale: v.Locale, gender: v.Gender }));
  },
};

// ------------------------------------------------------------------ edge-tts CLI

const edgeBin = () => env('EDGE_TTS_BIN') || 'edge-tts';
const edge = {
  id: 'edge',
  label: 'edge-tts CLI',
  async available() {
    return (await canRun(edgeBin(), ['--version'])) ? true : 'Install with “pip install edge-tts” (or set EDGE_TTS_BIN)';
  },
  async synth(text, { voice, rate = '+0%', pitch = '0%' }) {
    const out = tmpFile('mp3');
    // edge-tts takes pitch in Hz; ±1% ≈ ±2 Hz for a speaking voice.
    const hz = Math.round(parseFloat(pitch) * 2) || 0;
    const sign = (n) => (n >= 0 ? `+${n}` : `${n}`);
    const r = parseFloat(rate) || 0;
    try {
      await run(edgeBin(), ['--voice', voice, `--rate=${sign(r)}%`, `--pitch=${sign(hz)}Hz`, '--text', text, '--write-media', out]);
      return await fsp.readFile(out);
    } finally {
      fsp.rm(out, { force: true });
    }
  },
  async voices() {
    const res = await fetch('https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=6A5AA1D4EAFF4E9FB37E23D68491D6F4', { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`voice list HTTP ${res.status}`);
    return (await res.json()).map((v) => ({ id: v.ShortName, name: v.ShortName, locale: v.Locale, gender: v.Gender }));
  },
};

// ------------------------------------------------------------------ piper

function wavToMp3(wav) {
  // Minimal PCM WAV reader (piper writes 16-bit mono).
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let off = 12;
  let sr = 22050;
  let channels = 1;
  let data = null;
  while (off + 8 <= wav.length) {
    const id = wav.toString('ascii', off, off + 4);
    const size = dv.getUint32(off + 4, true);
    if (id === 'fmt ') { channels = dv.getUint16(off + 10, true); sr = dv.getUint32(off + 12, true); }
    if (id === 'data') { data = new Int16Array(wav.buffer.slice(wav.byteOffset + off + 8, wav.byteOffset + off + 8 + size)); break; }
    off += 8 + size + (size % 2);
  }
  if (!data) throw new Error('piper produced no audio');
  const mono = channels === 1 ? data : data.filter((_, i) => i % channels === 0);
  const enc = new Mp3Encoder(1, sr, 48);
  const parts = [];
  for (let i = 0; i < mono.length; i += 1152) parts.push(enc.encodeBuffer(mono.subarray(i, i + 1152)));
  parts.push(enc.flush());
  return Buffer.concat(parts.map((p) => Buffer.from(p)));
}

// Piper lives in tools/piper (see `npm run piper:setup`); PIPER_BIN / PIPER_VOICES override.
const PIPER_DIR = path.join(ROOT, 'tools', 'piper');
const piperBin = () => env('PIPER_BIN') || path.join(PIPER_DIR, 'piper', process.platform === 'win32' ? 'piper.exe' : 'piper');
const piperVoices = () => env('PIPER_VOICES') || path.join(PIPER_DIR, 'voices');

/** Resolve a preset's model: a name like "en_US-arctic-medium", or a path to an .onnx file. */
function piperModel(model) {
  model ||= env('PIPER_MODEL');
  if (!model) return null;
  return /[\\/]|\.onnx$/.test(model) ? model : path.join(piperVoices(), `${model}.onnx`);
}

const piper = {
  id: 'piper',
  label: 'Piper (offline)',
  async available() {
    if (!fs.existsSync(piperBin())) return 'Run “npm run piper:setup” (or set PIPER_BIN)';
    return (await canRun(piperBin(), ['--help'])) ? true : `Cannot run ${piperBin()}`;
  },
  /**
   * opts.piper = { model, speaker, noise, noiseW } — noise/noiseW below Piper's defaults
   * (0.667 / 0.8) give a steadier, calmer delivery.
   */
  async synth(text, { rate = '0%', piper: cfg = {} }) {
    const model = piperModel(typeof cfg === 'string' ? cfg : cfg.model);
    if (!model) throw new Error('No Piper voice: give the preset a piper model or set PIPER_MODEL');
    if (!fs.existsSync(model)) throw new Error(`Piper voice not found: ${model} (run “npm run piper:setup”)`);
    const out = tmpFile('wav');
    // Slower speech = larger length scale.
    const lengthScale = (1 / (1 + (parseFloat(rate) || 0) / 100)).toFixed(3);
    const args = ['--model', model, '--length_scale', lengthScale, '--output_file', out];
    if (cfg.speaker != null) args.push('--speaker', String(cfg.speaker));
    if (cfg.noise != null) args.push('--noise_scale', String(cfg.noise));
    if (cfg.noiseW != null) args.push('--noise_w', String(cfg.noiseW));
    try {
      await run(piperBin(), args, { input: text });
      return wavToMp3(await fsp.readFile(out));
    } finally {
      fsp.rm(out, { force: true });
    }
  },
  async voices() {
    if (!fs.existsSync(piperVoices())) return [];
    return fs.readdirSync(piperVoices()).filter((f) => f.endsWith('.onnx')).flatMap((f) => {
      const id = f.replace(/\.onnx$/, '');
      let speakers = {};
      try { speakers = JSON.parse(fs.readFileSync(path.join(piperVoices(), `${f}.json`), 'utf8')).speaker_id_map || {}; } catch {}
      const locale = id.split('-')[0].replace('_', '-');
      const names = Object.keys(speakers);
      return names.length
        ? names.map((s) => ({ id: `${id}#${speakers[s]}`, name: `${id} · ${s}`, locale, gender: '' }))
        : [{ id, name: id, locale, gender: '' }];
    });
  },
};

// ------------------------------------------------------------------ system voices

// Voices built into the OS: zero setup, but noticeably more robotic. A last resort.
const system = {
  id: 'system',
  label: 'System voice (Windows / macOS)',
  async available() {
    if (process.platform === 'win32') return (await canRun('powershell.exe', ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Speech'])) ? true : 'Windows speech is unavailable';
    if (process.platform === 'darwin') return (await canRun('say', ['-v', '?'])) ? true : '`say` is unavailable';
    return 'Only on Windows and macOS';
  },
  async synth(text, { rate = '0%' }) {
    const out = tmpFile('wav');
    const pct = parseFloat(rate) || 0;
    try {
      if (process.platform === 'win32') {
        // SAPI rate runs -10..10; text goes in via stdin so nothing needs shell-escaping.
        const sapiRate = Math.max(-10, Math.min(10, Math.round(pct / 10)));
        const voice = env('SYSTEM_VOICE').replace(/'/g, "''");
        const script = [
          'Add-Type -AssemblyName System.Speech',
          '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
          voice ? `$s.SelectVoice('${voice}')` : '',
          `$s.Rate = ${sapiRate}`,
          `$s.SetOutputToWaveFile('${out.replace(/'/g, "''")}')`,
          '$s.Speak([Console]::In.ReadToEnd())',
          '$s.Dispose()',
        ].filter(Boolean).join('; ');
        await run('powershell.exe', ['-NoProfile', '-Command', script], { input: text });
      } else {
        const wpm = Math.round(175 * (1 + pct / 100));
        const args = ['-r', String(wpm), '--data-format=LEI16@22050', '-o', out];
        if (env('SYSTEM_VOICE')) args.unshift('-v', env('SYSTEM_VOICE'));
        await run('say', [...args, text]);
      }
      return wavToMp3(await fsp.readFile(out));
    } finally {
      fsp.rm(out, { force: true });
    }
  },
  async voices() {
    return [];
  },
};

export const ENGINES = { azure, edge, piper, system };

/** Status of every engine, plus the one that will be used. */
export async function engineStatus() {
  const preferred = env('TTS_ENGINE');
  const list = await Promise.all(Object.values(ENGINES).map(async (e) => {
    const a = await e.available();
    return { id: e.id, label: e.label, ok: a === true, hint: a === true ? '' : a };
  }));
  // The robotic system voice is only used when asked for, so it never silently replaces neural packs.
  const active = list.find((e) => e.ok && e.id === preferred) || list.find((e) => e.ok && e.id !== 'system') || null;
  const sys = list.find((e) => e.id === 'system');
  if (sys.ok && active?.id !== 'system') { sys.ok = false; sys.hint = 'Available — opt in with TTS_ENGINE=system (lower quality)'; }
  return { engines: list, active: active?.id || null };
}

let activeEngine;
export async function getEngine() {
  if (activeEngine) return activeEngine;
  const { active, engines } = await engineStatus();
  if (!active) {
    throw new Error('No text-to-speech engine is set up.\n' + engines.map((e) => `  • ${e.label}: ${e.hint}`).join('\n'));
  }
  return (activeEngine = ENGINES[active]);
}
