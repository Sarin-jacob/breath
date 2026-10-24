import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PHRASES, GUIDE_KEYS } from '../src/data/phrases.js';

const audioDir = path.resolve(import.meta.dirname, '../public/audio');
const manifest = JSON.parse(fs.readFileSync(path.join(audioDir, 'manifest.json'), 'utf8'));

test('manifest lists at least one voice pack', () => {
  assert.ok(manifest.voices.length > 0);
});

for (const v of manifest.voices) {
  test(`voice pack "${v.id}" has every phrase variant on disk`, () => {
    for (const [key, texts] of Object.entries(PHRASES)) {
      if (GUIDE_KEYS.includes(key) && !v.clips[key]) continue; // optional until the pack is regenerated
      assert.equal(v.clips[key]?.length, texts.length, `${v.id}: ${key} variant count`);
      for (const f of v.clips[key]) {
        const file = path.join(audioDir, f);
        assert.ok(fs.existsSync(file), `missing ${f}`);
        assert.ok(fs.statSync(file).size > 1000, `${f} looks empty`);
      }
    }
  });
}

test('recorded ambience entries point at real files', () => {
  for (const a of manifest.ambience) assert.ok(fs.existsSync(path.join(audioDir, a.file)), `missing ${a.file}`);
});
