#!/usr/bin/env node
// Downloads Piper (offline neural TTS) and the voice models the presets use into tools/piper.
//   npm run piper:setup                      → binary + every preset voice
//   npm run piper:setup en_GB-alba-medium    → also fetch extra voices to audition
// Sources: github.com/rhasspy/piper releases and huggingface.co/rhasspy/piper-voices.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { VOICE_PRESETS } from '../src/data/voice-presets.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'tools', 'piper');
const VOICES = path.join(DIR, 'voices');
const RELEASE = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2';
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

const BINARIES = {
  'win32-x64': 'piper_windows_amd64.zip',
  'linux-x64': 'piper_linux_x86_64.tar.gz',
  'linux-arm64': 'piper_linux_aarch64.tar.gz',
  'darwin-x64': 'piper_macos_x64.tar.gz',
  'darwin-arm64': 'piper_macos_aarch64.tar.gz',
};

async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return console.log(`  ✓ ${path.basename(dest)} (already here)`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  const total = +res.headers.get('content-length') || 0;
  let got = 0;
  const tmp = `${dest}.part`;
  const counter = new TransformStream({
    transform(chunk, ctl) {
      got += chunk.length;
      if (total) process.stdout.write(`\r  ↓ ${path.basename(dest)} ${((got / total) * 100).toFixed(0)}% of ${(total / 1e6).toFixed(0)} MB`);
      ctl.enqueue(chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body.pipeThrough(counter)), fs.createWriteStream(tmp));
  await fsp.rename(tmp, dest);
  process.stdout.write('\n');
}

/** "en_US-arctic-medium" → "en/en_US/arctic/medium/en_US-arctic-medium" */
function voicePath(model) {
  const [locale, name, quality] = model.split('-');
  if (!locale || !name || !quality) throw new Error(`Not a Piper voice name: ${model}`);
  return `${locale.split('_')[0]}/${locale}/${name}/${quality}/${model}`;
}

await fsp.mkdir(VOICES, { recursive: true });

const binName = BINARIES[`${process.platform}-${process.arch}`];
if (!binName) throw new Error(`No Piper build for ${process.platform}-${process.arch}`);
const bin = path.join(DIR, 'piper', process.platform === 'win32' ? 'piper.exe' : 'piper');
console.log('Piper engine');
if (!fs.existsSync(bin)) {
  const archive = path.join(DIR, binName);
  await download(`${RELEASE}/${binName}`, archive);
  // Windows' own bsdtar reads zip files and C: paths (a GNU tar from Git Bash does neither).
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || String.raw`C:\Windows`, 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tar, ['-xf', archive, '-C', DIR], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('Could not extract the Piper archive (needs `tar`)');
  await fsp.rm(archive, { force: true });
}
console.log(`  ✓ ${path.relative(ROOT, bin)}`);

const models = new Set([
  ...VOICE_PRESETS.filter((p) => p.engine === 'piper').map((p) => p.piper.model),
  ...process.argv.slice(2),
]);
console.log('\nVoices');
for (const m of models) {
  await download(`${HF}/${voicePath(m)}.onnx.json`, path.join(VOICES, `${m}.onnx.json`));
  await download(`${HF}/${voicePath(m)}.onnx`, path.join(VOICES, `${m}.onnx`));
}
console.log('\nDone. Generate packs with:  npm run voices <preset ids>');
