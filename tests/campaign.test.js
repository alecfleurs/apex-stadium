import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import campaign1 from '../src/tracks/campaign.json';
import campaign2 from '../src/tracks/campaign2.json';
const campaign = [...campaign1, ...campaign2];
import { runAutopilot } from '../src/Autopilot.js';
import { LiveGap } from '../src/LiveGap.js';

describe('campaign', () => {
  it('has 25 tracks, five per tier, unique ids and names', () => {
    expect(campaign.length).toBe(50);
    for (const c of [campaign1, campaign2]) for (let k = 0; k < 5; k++) expect(c.filter(t => t.tier === k).length).toBe(5);
    expect(new Set(campaign.map(t => t.id)).size).toBe(50);
    expect(new Set(campaign.map(t => t.def.name)).size).toBe(50);
  });
  it('every track is finished by the autopilot over its set distance', () => {
    for (const t of campaign) {
      const r = runAutopilot(t.def, { maxTime: 400, laps: t.def.laps || 1 });
      expect(r.ok, t.id).toBe(true);
      expect(Math.abs(r.time - t.author), t.id).toBeLessThan(0.05);
    }
  }, 240000);
  it('blue tier and up use the new pieces', () => {
    for (const t of campaign1.filter(t => t.tier >= 2)) expect(t.def.blocks.some(b => b.surface === 'ice' || /engine_off|slowmo/.test(b.type)), t.id).toBe(true);
  });
});

describe('season 2 themes', () => {
  const n = (t, f) => t.def.blocks.filter(f).length;
  it('each tier is built around its idea', () => {
    for (const t of campaign2) {
      if (t.tier === 0) expect(n(t, b => b.surface === 'dirt'), t.id).toBeGreaterThanOrEqual(6);
      if (t.tier === 1) expect(n(t, b => b.surface === 'ice'), t.id).toBeGreaterThanOrEqual(6);
      if (t.tier === 2) expect(n(t, b => b.type === 'engine_off'), t.id).toBeGreaterThanOrEqual(2);
      if (t.tier === 3) expect(n(t, b => /^(loop|wallride)_/.test(b.type)), t.id).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('live gap', () => {
  it('reads the time difference to a reference run', () => {
    const frames = []; for (let i = 0; i <= 200; i++) frames.push(i * 0.05, 0, 0, i * 0.05 * 30, 0, 0, 0, 1); // 30 m/s along z
    const g = new LiveGap(); g.setRef(frames);
    let gap; for (let t = 0; t <= 5; t += 0.1) gap = g.update(new THREE.Vector3(0, 0, t * 27), t); // 10% slower
    expect(gap).toBeGreaterThan(0.45); expect(gap).toBeLessThan(0.55);
    expect(g.update(new THREE.Vector3(500, 0, 0), 5)).toBe(null);
  });
});
