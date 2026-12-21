import { describe, it, expect } from 'vitest';
import { encodeGhost, decodeGhost } from '../src/GhostShare.js';
import { runAutopilot } from '../src/Autopilot.js';
import { BUILTIN_TRACKS } from '../src/tracks.js';

describe('ghost share codes', () => {
  it('round-trips a real run with small error and a short code', async () => {
    const def = BUILTIN_TRACKS.find(t => t.id === 'velocity-ring').def;
    const r = runAutopilot(def, { laps: 3, record: true });
    const code = await encodeGhost({ trackRef: { k: 'b', id: 'velocity-ring' }, laps: 3, time: r.time, frames: r.frames });
    expect(code.startsWith('APXG1.')).toBe(true);
    expect(code.length).toBeLessThan(12000);
    const g = await decodeGhost('https://x/apex-stadium/#g=' + code);
    expect(g.trackRef).toEqual({ k: 'b', id: 'velocity-ring' });
    expect(g.laps).toBe(3);
    expect(Math.abs(g.time - r.time)).toBeLessThan(0.001);
    // compare decoded positions with the source at matching times
    let maxErr = 0;
    for (let k = 0; k < g.frames.length / 8 - 1; k++) {
      const src = (k * 2) * 8; maxErr = Math.max(maxErr, Math.hypot(g.frames[k * 8 + 1] - r.frames[src + 1], g.frames[k * 8 + 2] - r.frames[src + 2], g.frames[k * 8 + 3] - r.frames[src + 3]));
    }
    expect(maxErr).toBeLessThan(0.05);
    console.log('code length', code.length, 'for', r.time.toFixed(1), 's');
  });
  it('rejects junk', async () => {
    await expect(decodeGhost('hello')).rejects.toThrow();
    await expect(decodeGhost('APXG1.abcd')).rejects.toThrow();
  });
});
