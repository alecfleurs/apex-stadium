import { DT, DEFAULT_TUNING } from './constants.js';
import { TrackBuilder, detectGateCrossings } from './TrackBuilder.js';
import { PhysicsEngine } from './PhysicsEngine.js';

/* A deliberately cautious robot driver. It follows the centreline of the block sequence and slows for curves.
   Used to prove generated tracks are drivable and to set the Author medal time (beatable by a human). */
export const AUTOPILOT_VERSION = 1;
const CURVE_SPEED = [0, 23, 36, 46, 55];

export function runAutopilot(def, opts = {}) {
  const maxTime = opts.maxTime || 240;
  const track = def instanceof TrackBuilder ? def : new TrackBuilder(null, null).load(def, { build: false });
  const P = new PhysicsEngine(track, { ...DEFAULT_TUNING, ...(opts.tuning || {}) });
  const sp = track.spawn(); P.reset(sp.pos, sp.yaw);
  const blocks = track.blocks;
  let next = 0, tick = 0, lastB = track.startBlock, stuck = 0, finished = null, reason = 'timeout';
  const splits = [];
  while (tick < maxTime * 60 && finished == null) {
    const g = track.query(P.pos.x, P.pos.z, P.pos.y, 1.2);
    if (g.block) lastB = g.block;
    else if (P.grounded) { reason = 'off-track'; break; }
    const b = lastB, [lx, lz] = b.toLocal(P.pos.x, P.pos.z), tt = Math.max(0, Math.min(1, b.frame(lx, lz)[2]));
    const look = Math.max(8, Math.abs(P.vf) * 0.45), rem = (1 - tt) * b.len;
    let bb = b, ta;
    if (look < rem) ta = tt + look / b.len; else { bb = blocks[b.idx + 1] || b; ta = Math.min(1, (look - rem) / bb.len); }
    const [px, pz] = bb.pointAt(ta, 0), [wx, wz] = bb.toWorld(px, pz);
    let err = Math.atan2(wx - P.pos.x, wz - P.pos.z) - P.yaw;
    while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
    let vt = 999;
    for (let k = 0; k < 3; k++) { const nb = blocks[b.idx + k]; if (nb && nb.isCurve) vt = Math.min(vt, CURVE_SPEED[nb.size]); }
    const inp = { throttle: P.vf < vt, brake: P.vf > vt + 3, steer: Math.max(-1, Math.min(1, -err * 2.5)) };
    P.step(inp, DT);
    detectGateCrossings(track, P.prevPos, P.pos, (gb, f) => {
      const t = (tick + f) * DT;
      if (gb.type === 'checkpoint' && gb.cpIndex === next) { next++; splits.push(t); }
      else if (gb.type === 'finish' && next === track.cpCount) finished = t;
    });
    stuck = Math.abs(P.vf) < 2 ? stuck + 1 : 0;
    if (stuck > 180) { reason = 'stuck'; break; }
    tick++;
  }
  return finished != null ? { ok: true, time: finished, splits } : { ok: false, reason, cp: next };
}

/* Medal thresholds derived from the author (autopilot) time. */
export function medalTimes(author) {
  return { author, gold: author * 1.08, silver: author * 1.25, bronze: author * 1.5 };
}
export function medalFor(time, m) {
  if (!m || time == null) return null;
  return time <= m.author ? 'author' : time <= m.gold ? 'gold' : time <= m.silver ? 'silver' : time <= m.bronze ? 'bronze' : null;
}
