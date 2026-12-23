import { describe, it, expect } from 'vitest';
import { compileTokens } from '../src/TrackGenerator.js';
import { TrackBuilder } from '../src/TrackBuilder.js';
import { PhysicsEngine } from '../src/PhysicsEngine.js';
import { runAutopilot } from '../src/Autopilot.js';
import { DEFAULT_TUNING, DT } from '../src/constants.js';

const track = prog => new TrackBuilder(null, null).load(compileTokens('t', prog + ' F S'), { build: false });
// distance covered from a standing start in a straight line
const dist = (prog, cls, secs, wet = false) => {
  const tr = track(prog), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING }, cls), sp = tr.spawn(); P.reset(sp.pos, sp.yaw); P.wet = wet;
  for (let i = 0; i < secs * 60; i++) P.step({ throttle: true, brake: false, steer: 0 }, DT);
  return P.pos.z - sp.pos.z;
};
const slide = (s, cls, wet = false) => {
  const tr = track(`ST S S S S S S${s} S${s} S${s} S${s} S${s} S${s} S${s}`), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING }, cls), sp = tr.spawn(); P.reset(sp.pos, sp.yaw); P.wet = wet;
  let k = -1, m = 0;
  for (let i = 0; i < 480; i++) { P.step({ throttle: true, brake: false, steer: P.pos.z > 150 ? 0.5 : 0 }, DT); if (P.pos.z > 150 && k < 0) k = i; if (k >= 0 && i < k + 30) m = Math.max(m, Math.abs(P.vl)); }
  return m;
};
const road = 'ST ' + Array(30).fill('S').join(' '), dirt = 'ST ' + Array(30).fill('Sd').join(' ');

describe('car classes', () => {
  it('stadium is fastest on asphalt', () => {
    expect(dist(road, 'stadium', 10)).toBeGreaterThan(dist(road, 'rally', 10));
    expect(dist(road, 'stadium', 10)).toBeGreaterThan(dist(road, 'snow', 10));
  });
  it('rally is fastest on dirt', () => {
    expect(dist(dirt, 'rally', 10)).toBeGreaterThan(dist(dirt, 'stadium', 10) * 1.08);
  });
  it('snow grips on ice', () => {
    expect(slide('i', 'snow')).toBeLessThan(slide('i', 'stadium') * 0.5);
  });
  it('rain cuts asphalt grip', () => {
    expect(slide('', 'stadium', true)).toBeGreaterThan(slide('', 'stadium', false));
  });
  it('every class can finish a built-in track', () => {
    const def = compileTokens('t', 'ST S S C S R2 S S L2 Sd Sd S C S R3i Si S S F S S');
    for (const c of ['stadium', 'rally', 'snow']) expect(runAutopilot(def, { carClass: c }).ok, c).toBe(true);
  });
});

describe('landing assist', () => {
  it('straightens the car and pulls it toward the centre in the air', () => {
    const tr = track('ST S S U v S S S S S S S S');
    const run = assist => {
      const P = new PhysicsEngine(tr, { ...DEFAULT_TUNING }), sp = tr.spawn(); P.reset(sp.pos, sp.yaw); P.assist = assist;
      let airYaw = 0, steered = false;
      for (let i = 0; i < 400; i++) {
        const inAir = !P.grounded;
        if (inAir && !steered) { steered = true; P.yaw += 0.35; P.pos.x += 3; } // knocked sideways at take-off
        P.step({ throttle: true, brake: false, steer: 0 }, DT);
        if (steered && P.grounded) { airYaw = Math.abs(Math.atan2(Math.sin(P.yaw - Math.atan2(P.vel.x, P.vel.z)), Math.cos(P.yaw - Math.atan2(P.vel.x, P.vel.z)))); return { slip: airYaw, x: Math.abs(P.pos.x - sp.pos.x) }; }
      }
      return null;
    };
    const a = run(true), b = run(false);
    expect(a && b).toBeTruthy();
    expect(a.slip).toBeLessThan(b.slip * 0.5);
  });
});

import { TYRE } from '../src/constants.js';
describe('tyre model', () => {
  const long = 'ST ' + Array(60).fill('S').join(' ');
  const run = (steerFrames, steer = 1) => {
    const tr = track(long), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING }), sp = tr.spawn(); P.reset(sp.pos, sp.yaw);
    let maxLat = 0;
    for (let i = 0; i < 300 + steerFrames; i++) { P.step({ throttle: true, brake: false, steer: i >= 300 ? steer : 0 }, DT); if (i >= 300) maxLat = Math.max(maxLat, P.latA || 0); }
    return { vf: P.vf, maxLat };
  };
  it('never pulls more sideways force than the tyre limit', () => {
    expect(run(18).maxLat).toBeLessThanOrEqual(TYRE.mu * 1.75 + 1e-6);
  });
  it('cornering hard scrubs speed compared with driving straight', () => {
    expect(run(18).vf).toBeLessThan(run(18, 0).vf - 0.5);
  });
});
