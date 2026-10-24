// Dev-server-only API backing the /dev/ studio page. Never included in the build.
import fs from 'node:fs';
import path from 'node:path';
import { AUDIO_DIR, generateVoicePack, listVoices, readManifest, removeAsset, saveAmbience, synth } from './lib/voicegen.js';
import { engineStatus } from './lib/tts-engines.js';

const MAX_BODY = 40 * 1024 * 1024;

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

const json = (res, data, status = 200) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
};

/**
 * These endpoints write and delete files, so only the studio itself may call them:
 * same-origin requests carrying a custom header (which other sites can't send without CORS).
 */
function allowed(req) {
  if (req.headers['x-breath-dev'] !== '1') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin GET/HEAD
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

export function devTools() {
  let voiceCache;
  return {
    name: 'breath-dev-tools',
    apply: 'serve',
    configureServer(server) {
      // Serve generated audio straight from disk: the watcher ignores public/audio (so saving
      // doesn't reload the page), which means Vite wouldn't know about newly created files.
      server.middlewares.use((req, res, next) => {
        const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        if (req.method !== 'GET' || !pathname.startsWith('/audio/')) return next();
        const rel = pathname.slice('/audio/'.length);
        const file = path.resolve(AUDIO_DIR, rel);
        if (!file.startsWith(AUDIO_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'audio/mpeg');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(file).pipe(res);
      });
      server.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith('/__dev/')) return next();
        if (!allowed(req)) return json(res, { error: 'forbidden' }, 403);
        const url = new URL(req.url, 'http://x');
        try {
          switch (`${req.method} ${url.pathname}`) {
            case 'GET /__dev/manifest':
              return json(res, await readManifest());
            case 'GET /__dev/engines':
              return json(res, await engineStatus());
            case 'GET /__dev/voices':
              voiceCache ||= await listVoices();
              return json(res, voiceCache);
            case 'POST /__dev/tts': {
              const { text, voice, rate, pitch, piper } = JSON.parse(await readBody(req));
              const mp3 = await synth(String(text).slice(0, 500), { voice, rate, pitch, piper });
              res.setHeader('Content-Type', 'audio/mpeg');
              return res.end(mp3);
            }
            case 'POST /__dev/voice-pack':
              return json(res, await generateVoicePack(JSON.parse(await readBody(req))));
            case 'POST /__dev/ambience':
              return json(res, await saveAmbience(Object.fromEntries(url.searchParams), await readBody(req)));
            case 'DELETE /__dev/asset':
              return json(res, await removeAsset(url.searchParams.get('kind'), url.searchParams.get('id')));
            default:
              return json(res, { error: 'not found' }, 404);
          }
        } catch (e) {
          console.error('[dev-tools]', e.message);
          return json(res, { error: e.message }, 500);
        }
      });
    },
  };
}
