import { describe, it, expect, beforeAll } from 'vitest';
import { BUILTIN_TRACKS } from '../src/tracks.js';
import { runAutopilot } from '../src/Autopilot.js';
import { generateTrack } from '../src/TrackGenerator.js';
import { TrackBuilder } from '../src/TrackBuilder.js';

describe('built-in tracks', () => {
  for (const t of BUILTIN_TRACKS) it(`${t.id} is valid and drivable`, () => {
    expect(() => TrackBuilder.validate(t.def)).not.toThrow();
    const r = runAutopilot(t.def);
    expect(r.ok).toBe(true);
    expect(r.splits.length).toBe(new TrackBuilder(null, null).load(t.def, { build: false }).cpCount);
  });
});

describe('generator', () => {
  const combos = [];
  for (const d of ['easy', 'medium', 'hard']) for (const l of ['short', 'medium', 'long']) for (const s of ['ALPHA', 'K7Q2Z', '12345']) combos.push([s, d, l]);
  for (const [s, d, l] of combos) it(`${s} ${d} ${l}`, () => {
    const g = generateTrack(s, d, l);
    expect(g.author).toBeGreaterThan(5);
    const blocks = g.def.blocks;
    expect(blocks.filter(b => b.type === 'start').length).toBe(1);
    expect(blocks.filter(b => b.type === 'finish').length).toBe(1);
    expect(() => TrackBuilder.validate(g.def)).not.toThrow();
  });
  it('is deterministic', () => {
    expect(JSON.stringify(generateTrack('SAME', 'hard', 'short').def)).toBe(JSON.stringify(generateTrack('SAME', 'hard', 'short').def));
  });
});
