import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { compileTokens } from '../src/TrackGenerator.js';
import { TrackBuilder } from '../src/TrackBuilder.js';
import { PhysicsEngine } from '../src/PhysicsEngine.js';
import { runAutopilot } from '../src/Autopilot.js';
import { DEFAULT_TUNING, DT } from '../src/constants.js';

const load = def => new TrackBuilder(null, null).load(def, { build: false });
const drive = (prog, secs, inp = { throttle: true, brake: false, steer: 0 }) => {
  const tr = load(compileTokens('t', prog + ' F S')), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING }), sp = tr.spawn();
  P.reset(sp.pos, sp.yaw); const log = [];
  for (let i = 0; i < secs * 60; i++) { P.step(typeof inp === 'function' ? inp(i, P) : inp, DT); log.push({ z: P.pos.z, x: P.pos.x, vf: P.vf, eo: P.engineOff, slow: P.slowT, ice: P.onIce, vl: P.vl }); }
  return { P, log };
};

describe('effect pads and ice', () => {
  it('engine off cuts throttle until a reset pad', () => {
    const { log } = drive('ST S S E S S S S S S S S S S S S S S S S S S S S', 12);
    expect(log.some(l => l.eo)).toBe(true);
    const i = log.findIndex(l => l.eo), later = log.slice(i + 60, i + 240);
    expect(later.every((l, k) => k === 0 || l.vf <= later[k - 1].vf + 1e-6)).toBe(true); // only coasting
    const { log: log2 } = drive('ST S S E S S X S S S S S S S S S S S S S S', 12);
    const on = log2.findIndex(l => l.eo), off = log2.findIndex((l, k) => k > on && !l.eo);
    expect(on).toBeGreaterThan(0); expect(off).toBeGreaterThan(on);
  });
  it('slow-motion halves how far the car travels per tick', () => {
    const { log } = drive('ST S S S S S S S S M S S S S S S S S S S S S S S S S S S S S', 14);
    const i = log.findIndex(l => l.slow > 0); expect(i).toBeGreaterThan(0);
    const before = log[i - 1].z - log[i - 11].z, during = log[i + 11].z - log[i + 1].z;
    expect(during / before).toBeGreaterThan(0.4); expect(during / before).toBeLessThan(0.6);
    expect(log.findIndex((l, k) => k > i && l.slow === 0) - i).toBeCloseTo(5 * 60, -1);
  });
  it('ice slides wide where asphalt grips', () => {
    const run = s => { const { log } = drive(`ST S S S S S S${s} S${s} S${s} S${s} S${s} S${s} S${s}`, 8, (i, P) => ({ throttle: true, brake: false, steer: P.pos.z > 150 ? 0.5 : 0 })); const k = log.findIndex(l => l.z > 150); return Math.max(...log.slice(k, k + 30).map(l => Math.abs(l.vl))); };
    expect(run('i')).toBeGreaterThan(run('') * 2.5);
  });
  it('autopilot finishes a track with all new pieces', () => {
        const r = runAutopilot(compileTokens('t', 'ST S S C T S E S S S X S S R2i Si Si L2i S C S M S S L2 S X S S F S S'), { maxTime: 120 });
    expect(r.ok).toBe(true);
  });
});
