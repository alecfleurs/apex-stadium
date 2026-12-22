import { describe, it, expect } from 'vitest';
import { TrackBuilder } from '../src/TrackBuilder.js';
import { BUILTIN_TRACKS } from '../src/tracks.js';
import { encodeTrack, decodeTrack } from '../src/GhostShare.js';
import { runAutopilot } from '../src/Autopilot.js';

const shuffle = (a, seed) => { a = a.slice(); let s = seed; for (let i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor(s / 233280 * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

describe('editor support', () => {
  for (const t of BUILTIN_TRACKS) it(`recovers driving order of ${t.id} from shuffled blocks`, () => {
    const ordered = TrackBuilder.orderBlocks(shuffle(t.def.blocks, 7));
    expect(ordered.map(b => JSON.stringify(b))).toEqual(t.def.blocks.map(b => JSON.stringify(b)));
  });
  it('a reordered track drives like the original', () => {
    const t = BUILTIN_TRACKS.find(x => x.id === 'rooftop-rush').def;
    const def = { ...t, blocks: TrackBuilder.orderBlocks(shuffle(t.blocks, 3)) };
    expect(runAutopilot(def).ok).toBe(true);
  });
  it('loose validation accepts unfinished tracks', () => {
    const def = { name: 'wip', blocks: [{ type: 'straight', gridPos: [0, 0, 0], rotation: 0 }] };
    expect(() => TrackBuilder.validate(def)).toThrow();
    expect(() => TrackBuilder.validate(def, { loose: true })).not.toThrow();
  });
  it('track links round-trip and stay short', async () => {
    const def = BUILTIN_TRACKS.find(x => x.id === 'velocity-ring').def;
    const code = await encodeTrack(def);
    expect(code.length).toBeLessThan(1200);
    expect(await decodeTrack('https://x/#t=' + code)).toEqual(def);
  });
});

import { transformSegment } from '../src/Editor.js';
import { TUTORIAL_DEF, dailyInfo } from '../src/Menu.js';
import { generateTrack } from '../src/TrackGenerator.js';

describe('menus and extras', () => {
  it('pasting a segment rotated a quarter turn keeps it connected', () => {
    const seg = [{ type: 'straight', gridPos: [0, 0, 1], rotation: 0 }, { type: 'curve_right', gridPos: [0, 0, 2], rotation: 0, size: 1 }];
    const out = transformSegment(seg, { x: 0, y: 0, z: 1, d: 0 }, { x: 5, y: 1, z: 5, d: 1 });
    expect(out[0]).toEqual({ type: 'straight', gridPos: [5, 1, 5], rotation: 90 });
    expect(out[1].gridPos).toEqual([6, 1, 5]); expect(out[1].rotation).toBe(90);
  });
  it('the tutorial track is drivable', () => { expect(runAutopilot(TUTORIAL_DEF).ok).toBe(true); });
  it('daily challenge is deterministic per date and drivable', () => {
    const d = dailyInfo(new Date(2026, 11, 22)), d2 = dailyInfo(new Date(2026, 11, 22, 23, 59));
    expect(d).toEqual(d2);
    const g = generateTrack(d.seed, d.diff, d.len, d.type, d.theme);
    expect(runAutopilot(g.def, { laps: 1 }).ok).toBe(true);
    expect(dailyInfo(new Date(2026, 11, 23)).key).not.toBe(d.key);
  });
});
