import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BreathEngine } from '../src/core/breath-engine.js';
import { PATTERNS, resolvePattern } from '../src/data/patterns.js';

const box = resolvePattern('box', {});

test('phases follow the pattern in order with correct lung levels', () => {
  const e = new BreathEngine(box, 10);
  assert.equal(e.cycle, 16);
  assert.deepEqual(e.phases.map((p) => [p.kind, p.from, p.to]), [
    ['inhale', 0, 1], ['hold', 1, 1], ['exhale', 1, 0], ['rest', 0, 0],
  ]);
  assert.equal(e.stateAt(10).kind, 'inhale');
  assert.equal(e.stateAt(15).kind, 'hold');
  assert.equal(e.stateAt(19).kind, 'exhale');
  assert.equal(e.stateAt(23).kind, 'rest');
  assert.equal(e.stateAt(26).kind, 'inhale'); // next cycle
  assert.equal(e.stateAt(26).cycleIndex, 1);
  assert.ok(Math.abs(e.stateAt(12).level - 0.5) < 1e-9); // eased midpoint of the inhale
});

test('physiological sigh tops up the second inhale', () => {
  const e = new BreathEngine(resolvePattern('sigh', {}), 0);
  const [a, b, c] = e.phases;
  assert.equal(a.to, 0.78);
  assert.equal(b.from, 0.78);
  assert.equal(b.to, 1);
  assert.equal(c.to, 0);
});

test('eventsBetween lists each phase start exactly once across windows', () => {
  const e = new BreathEngine(box, 5);
  const all = [];
  for (let t = 0; t < 100; t += 3.7) all.push(...e.eventsBetween(t, t + 3.7));
  const times = all.map((x) => x.time);
  assert.equal(new Set(times).size, times.length, 'no duplicates');
  assert.equal(all.length, Math.ceil((100 + 3.7 - 5) / 4) - 0, 'one event per 4s phase');
  assert.equal(all[0].time, 5);
  assert.equal(all[0].kind, 'inhale');
});

test('pause freezes the state and resume shifts the timeline', () => {
  const e = new BreathEngine(box, 0);
  e.pause(3);
  assert.deepEqual(e.eventsBetween(3, 50), []);
  assert.equal(e.stateAt(40).elapsed, 3);
  e.resume(13);
  assert.equal(e.stateAt(13).elapsed, 3);
  assert.equal(e.eventsBetween(13, 20)[0].time, 14); // the hold, 10s later than planned
});

test('timed sessions end on a full-cycle boundary', () => {
  const e = new BreathEngine(box, 2);
  assert.equal(e.boundaryAfter(2 + 600), 2 + 16 * 38); // 600s → 38 full cycles (608s)
  assert.equal(e.boundaryAfter(2 + 32), 2 + 32);
});

test('free pattern produces no cues', () => {
  const e = new BreathEngine(resolvePattern('free', {}), 0);
  assert.deepEqual(e.eventsBetween(0, 100), []);
  assert.equal(e.stateAt(5).kind, 'free');
});

test('custom pattern skips zero-length phases', () => {
  const p = resolvePattern('custom', { inhale: 4, hold: 0, exhale: 6, rest: 0 });
  assert.deepEqual(p.phases, [['inhale', 4], ['exhale', 6]]);
  assert.equal(p.tag, '4 · 6');
});

test('every built-in pattern has positive durations', () => {
  for (const p of PATTERNS) {
    const r = resolvePattern(p.id, { inhale: 4, hold: 2, exhale: 6, rest: 0 });
    for (const [, d] of r.phases) assert.ok(d > 0, `${p.id} has a zero phase`);
  }
});
