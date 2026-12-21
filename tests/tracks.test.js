import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { BUILTIN_TRACKS } from '../src/tracks.js';
import { runAutopilot } from '../src/Autopilot.js';
import { generateTrack, compileTokens } from '../src/TrackGenerator.js';
import { TrackBuilder } from '../src/TrackBuilder.js';
import { PhysicsEngine } from '../src/PhysicsEngine.js';
import { DEFAULT_TUNING, DT } from '../src/constants.js';

const load = def => new TrackBuilder(null, null).load(def, { build: false });

describe('built-in tracks', () => {
  for (const t of BUILTIN_TRACKS) it(`${t.id} is valid and drivable`, () => {
    expect(() => TrackBuilder.validate(t.def)).not.toThrow();
    const tr = load(t.def), laps = tr.closed ? 3 : 1;
    const r = runAutopilot(t.def, { laps });
    expect(r.ok).toBe(true);
    // checkpoints each lap, plus the lap line on circuits (the final crossing is the finish)
    expect(r.splits.length).toBe(tr.closed ? (tr.cpCount + 1) * laps : tr.cpCount);
  });
  it('detects closed circuits', () => {
    const ids = Object.fromEntries(BUILTIN_TRACKS.map(t => [t.id, load(t.def).closed]));
    expect(ids).toEqual({ 'stadium-loop': true, 'skyline-drop': false, 'velocity-ring': true, 'rooftop-rush': false, 'harbor-bridge': true });
  });
});

describe('path blocks', () => {
  const run = (prog, v0, steps = 400) => {
    const tr = load(compileTokens('t', prog)), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING });
    P.reset(new THREE.Vector3(0, 0, 9), 0); P.vel.set(0, 0, v0);
    let entered = false, fell = false, exitBlock = null;
    for (let i = 0; i < steps; i++) {
      const was = !!P.path; P.step({ throttle: true, brake: false, steer: 0 }, DT);
      if (P.path) entered = true; if (P.events.fall) fell = true;
      if (was && !P.path && !exitBlock) exitBlock = P.groundBlock;
    }
    return { entered, fell, P, exitBlock };
  };
  it('fast car completes a loop and lands on the next block', () => {
    const r = run('ST OR S S S F', 36); // ~125 km/h at entry
    expect(r.entered).toBe(true); expect(r.fell).toBe(false);
    expect(r.P.path).toBe(null); expect(r.exitBlock && r.exitBlock.type).toBe('straight');
  });
  it('slow car falls off the top of a loop', () => {
    const r = run('ST OR S S S F', 25); // ~95 km/h at entry: not enough
    expect(r.entered).toBe(true); expect(r.fell).toBe(true);
  });
  it('wall-ride carries the car round the corner', () => {
    const r = run('ST WR S S F', 35, 300);
    expect(r.entered).toBe(true); expect(r.P.path).toBe(null); expect(r.exitBlock && r.exitBlock.type).toBe('straight');
    expect(Math.abs(Math.abs(r.P.yaw) - Math.PI / 2)).toBeLessThan(0.3);
  });
});

describe('surfaces and traps', () => {
  it('water puddles slow the car down', () => {
    const top = prog => { const tr = load(compileTokens('t', prog)), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING }); P.reset(new THREE.Vector3(0, 0, 0), 0);
      for (let i = 0; i < 150; i++) P.step({ throttle: true, brake: false, steer: 0 }, DT); return P.vel.length(); };
    // puddles alternate sides; a car steering the centre line still crosses their inner halves
    const wet = top('ST Sw Sw Sw Sw Sw Sw Sw Sw F'), dry = top('ST S S S S S S S S F');
    expect(wet).toBeLessThan(dry * 0.97);
  });
  it('driving around a puddle keeps full speed', () => {
    // in 'ST Sw S Sw S Sw S F' every puddle sits on odd block indices, i.e. the right-hand side (off +3.2)
    const run = prog => { const tr = load(compileTokens('t', prog)), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING }); let wet = false;
      P.reset(new THREE.Vector3(3.5, 0, 0), 0); // left lane (local x +3.5 = offset -3.5)
      for (let i = 0; i < 150; i++) { P.step({ throttle: true, brake: false, steer: 0 }, DT); if (P.onWater) wet = true; }
      return { v: P.vel.length(), wet }; };
    const around = run('ST Sw S Sw S Sw S F'), dry = run('ST S S S S S S F');
    expect(around.wet).toBe(false);
    expect(Math.abs(around.v - dry.v)).toBeLessThan(0.01);
  });
  it('a missed rooftop jump drops below the trap height', () => {
    const tr = load(compileTokens('t', 'ST U G G G v S S F', { theme: 'rooftop' })), P = new PhysicsEngine(tr, { ...DEFAULT_TUNING });
    P.reset(new THREE.Vector3(0, 0, 0), 0);
    for (let i = 0; i < 400; i++) P.step({ throttle: true, brake: false, steer: 0 }, DT);
    expect(P.pos.y).toBeLessThan(tr.theme.trapBelow);
  });
});

describe('generator', () => {
  const combos = [];
  for (const d of ['easy', 'medium', 'hard']) for (const l of ['short', 'medium', 'long']) for (const s of ['ALPHA', 'K7Q2Z', '12345']) combos.push([s, d, l]);
  const seen = new Set();
  for (const [s, d, l] of combos) it(`${s} ${d} ${l}`, () => {
    const g = generateTrack(s, d, l);
    expect(g.author).toBeGreaterThan(5);
    const blocks = g.def.blocks;
    blocks.forEach(b => seen.add(b.surface === 'dirt' ? 'dirt' : b.type));
    expect(blocks.filter(b => b.type === 'start').length).toBe(1);
    expect(blocks.filter(b => b.type === 'finish').length).toBe(1);
    expect(() => TrackBuilder.validate(g.def)).not.toThrow();
  });
  it('uses every new piece somewhere', () => {
    for (const k of ['dirt', 'turbo']) expect(seen.has(k)).toBe(true);
    expect([...seen].some(t => t.startsWith('loop_'))).toBe(true);
    expect([...seen].some(t => t.startsWith('wallride_'))).toBe(true);
  });
  it('builds closed, drivable circuits', () => {
    for (const [s, d, l] of [['ALPHA', 'easy', 'short'], ['K7Q2Z', 'medium', 'medium'], ['12345', 'hard', 'long'], ['ZEBRA', 'medium', 'long']]) {
      const g = generateTrack(s, d, l, 'circuit'), tr = load(g.def);
      expect(tr.closed).toBe(true);
      expect(g.def.blocks.some(b => b.type === 'finish')).toBe(false);
      const overlaps = [...tr.hash.values()].filter(v => new Set(v.map(b => b.gy)).size !== v.length).length;
      expect(overlaps).toBe(0);
      expect(runAutopilot(g.def, { laps: 2 }).ok).toBe(true);
    }
  });
  it('sprint and circuit from the same seed differ', () => {
    expect(JSON.stringify(generateTrack('SAME', 'medium', 'short').def.blocks)).not.toBe(JSON.stringify(generateTrack('SAME', 'medium', 'short', 'circuit').def.blocks));
  });
  it('builds themed tracks with real gaps the autopilot can clear', () => {
    for (const [type, theme] of [['sprint', 'rooftop'], ['circuit', 'harbor'], ['sprint', 'harbor']]) {
      const g = generateTrack('THEME', 'medium', 'medium', type, theme);
      expect(g.def.theme).toBe(theme);
      expect(runAutopilot(g.def, { laps: 1 }).ok).toBe(true);
    }
  });
  it('is deterministic', () => {
    expect(JSON.stringify(generateTrack('SAME', 'hard', 'short').def)).toBe(JSON.stringify(generateTrack('SAME', 'hard', 'short').def));
  });
});
