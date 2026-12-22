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
