import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, resolvePattern } from '../src/data/patterns.js';
import { GUIDES, getGuide } from '../src/data/guides.js';
import { PHRASES } from '../src/data/phrases.js';

test('every pattern has a guide', () => {
  for (const p of PATTERNS) assert.ok(GUIDES[p.id], `${p.id} has no guide`);
});

test('every phase of every pattern is explained', () => {
  for (const p of PATTERNS) {
    const g = getGuide(p.id);
    for (const [kind] of resolvePattern(p.id, { inhale: 4, hold: 2, exhale: 6, rest: 2 }).phases) {
      assert.ok(g.steps[kind]?.text, `${p.id}: no text for ${kind}`);
    }
    assert.ok(g.purpose && g.position && g.depth && g.facts.length, `${p.id}: incomplete guide`);
    assert.ok(['normal', 'deep'].includes(g.breath));
  }
});

test('spoken instructions exist as phrases', () => {
  for (const [id, g] of Object.entries(GUIDES)) {
    for (const [kind, step] of Object.entries(g.steps)) {
      if (step.say) assert.ok(PHRASES[step.say], `${id}.${kind}: unknown phrase ${step.say}`);
    }
  }
});
