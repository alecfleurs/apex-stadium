import * as THREE from 'three';
import { CAR_HALF, HALF_W, UP, PAD_TYPES, SLOWMO, TYRE, clamp } from './constants.js';
import { CAR_CLASSES } from './Cars.js';

/* ===================== PhysicsEngine ===================== */
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _rh = new THREE.Vector3(), _g = new THREE.Vector3(), _l = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _xA = new THREE.Vector3(1, 0, 0);
export class PhysicsEngine {
  constructor(track, tuning, carClass = 'stadium') {
    this.track = track; this.tuning = tuning; this.setClass(carClass); this.wet = false; this.assist = false;
    this.pos = new THREE.Vector3(); this.prevPos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.quat = new THREE.Quaternion(); this.prevQuat = new THREE.Quaternion();
    this.upVis = new THREE.Vector3(0, 1, 0); this.groundN = new THREE.Vector3(0, 1, 0);
    this.yaw = 0; this.wheelSpin = 0; this.events = { boost: false, wall: 0, land: 0 };
    this._clearDyn();
  }
  _clearDyn() { this.onWater = false; this.path = null; this.boostMul = 1; this.onDirt = false; this.steerS = 0; this.drifting = false; this.driftT = 0; this.boostT = 0; this.onBoost = false; this.airPitch = 0; this.vf = 0; this.vl = 0; this.slip = 0; this.braking = false; this.grounded = true; this.groundBlock = null; this.engineOff = false; this.slowT = 0; this.onIce = false; this.onEffect = null; }
  reset(pos, yaw) {
    this._clearDyn(); this.pos.copy(pos); this.vel.set(0, 0, 0); this.yaw = yaw;
    const g = this.track.query(pos.x, pos.z, pos.y + 0.5, 1.5);
    if (g) { this.pos.y = g.h; this.groundBlock = g.block; this.groundN.copy(g.n); } else this.groundN.copy(UP);
    this._orient(0, true); this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
  }
  setClass(k) { this.cls = CAR_CLASSES[k] || CAR_CLASSES.stadium; this.clsKey = CAR_CLASSES[k] ? k : 'stadium'; }
  // Effects end at the next checkpoint (engine off) or on a reset pad; the controller and autopilot call this on checkpoints.
  clearEffects(all) { this.engineOff = false; if (all) { this.slowT = 0; this.boostT = 0; this.boostMul = 1; } }
  step(inp, dt) {
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
    const ev = this.events; ev.boost = false; ev.wall = 0; ev.land = 0; ev.fall = false; ev.effect = null;
    if (this.slowT > 0) { this.slowT = Math.max(0, this.slowT - dt); dt *= SLOWMO.scale; } // the world slows, the clock doesn't
    if (this.engineOff) inp = { ...inp, throttle: false };
    // steering winds on more slowly at speed (like a real rack with speed-sensitive assistance) and self-centres quickly
    const tgt = clamp(inp.steer, -1, 1), centring = Math.abs(tgt) < Math.abs(this.steerS) || tgt * this.steerS < 0;
    const rate = !this.grounded ? 9 : centring ? 8 : 7 - 3.2 * Math.min(1, Math.abs(this.vf) / this.tuning.maxSpeed);
    this.steerS += clamp(tgt - this.steerS, -rate * dt, rate * dt);
    const th = inp.throttle ? 1 : 0, br = inp.brake ? 1 : 0;
    if (this.path) { this._stepPath(th, br, dt); }
    else {
      if (this.grounded) this._driveGround(th, br, dt); else this._driveAir(th, br, dt);
      this.pos.addScaledVector(this.vel, dt);
      if (!(this.grounded && this._tryEnterPath())) {
        if (this.grounded) this._walls();
        this._resolveSurface();
      }
    }
    const pad = this.grounded && !this.path && this.groundBlock && PAD_TYPES[this.groundBlock.type];
    if (pad) { if (this.onBoost !== this.groundBlock.type) ev.boost = this.groundBlock.type; this.boostT = pad.time; this.boostMul = pad.mul; }
    else { this.boostT = Math.max(0, this.boostT - dt); if (this.boostT === 0) this.boostMul = 1; }
    this.onBoost = pad ? this.groundBlock.type : false;
    const eff = this.grounded && !this.path && this.groundBlock && /^(engine_off|slowmo|reset)$/.test(this.groundBlock.type) ? this.groundBlock.type : null;
    if (eff && eff !== this.onEffect) {
      if (eff === 'engine_off') { if (!this.engineOff) ev.effect = eff; this.engineOff = true; }
      else if (eff === 'slowmo') { if (this.slowT <= 0) ev.effect = eff; this.slowT = SLOWMO.time; }
      else { if (this.engineOff || this.slowT > 0 || this.boostT > 0) ev.effect = eff; this.clearEffects(true); }
    }
    this.onEffect = eff;
    if (this.path) this._orientPath(dt); else this._orient(dt, false);
    this.wheelSpin = (this.wheelSpin + this.vf / 0.37 * dt) % (Math.PI * 2);
  }
  _driveGround(th, br, dt) {
    const T = this.tuning, C = this.cls, n = this.groundN, grass = !this.groundBlock, dirt = !grass && this.groundBlock.surface === 'dirt', ice = !grass && this.groundBlock.surface === 'ice', water = !grass && this.groundBlock.surface === 'water' && this.groundBlock.inPuddle(...this.groundBlock.toLocal(this.pos.x, this.pos.z));
    this.onWater = water;
    this.onDirt = dirt; this.onIce = ice;
    const Sf = C.surf[grass ? 'grass' : dirt ? 'dirt' : water ? 'water' : ice ? 'ice' : 'road'];
    const wetK = this.wet && !grass && !dirt && !ice && !water ? 0.8 : 1; // rain: asphalt loses a fifth of its grip
    _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); _f.addScaledVector(n, -_f.dot(n)).normalize();
    _r.crossVectors(_f, n).normalize();
    let vf = this.vel.dot(_f), vl = this.vel.dot(_r);
    const sp = Math.abs(vf), maxS = T.maxSpeed * C.top * Sf.top;
    let ax = 0; this.braking = false;
    if (th && !(br && vf <= 0.5)) {
      if (vf < -0.5) ax += T.brake;
      else if (vf < maxS) { const r = vf / maxS; ax += T.accel * C.accel * (1 - r * r) * Sf.acc; }
    }
    if (br) {
      if (vf > 0.5) { ax -= T.brake * (this.drifting ? 0.3 : 1) * Sf.brake * (wetK < 1 ? 0.88 : 1); this.braking = true; }
      else if (!th) { if (vf > -T.reverseSpeed) ax -= T.accel * 0.55; this.braking = true; }
    }
    if (!th && !br) ax -= Math.sign(vf) * Math.min(sp / dt, (Sf.ca ?? 3) + sp * (Sf.cb ?? 0.04));
    if (grass) ax -= vf * (Sf.drag ?? 0.9);
    if (water) ax -= vf * 0.35; // puddles drag the car down
    if (this.boostT > 0 && !grass && vf < maxS * (1.25 + 0.2 * this.boostMul)) ax += T.boostForce * this.boostMul;
    if (vf > maxS && this.boostT <= 0) ax -= (vf - maxS) * 0.8;
    vf += ax * dt;
    // steering
    const dirS = vf >= 0 ? 1 : -1;
    let yr = T.steerSpeed / (1 + T.steerDamp * Math.pow(Math.min(sp, maxS * 1.5) / T.maxSpeed, 2)) * Math.min(1, sp / 5);
    if (this.drifting) yr *= 1.45;
    let dyaw = -this.steerS * yr * dirS * dt;
    // banked surfaces carry the car around the turn
    _rh.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const tilt = n.dot(_rh);
    if (sp > 4 && Math.abs(tilt) > 0.02) {
      const a = T.gravity * Math.abs(tilt) / Math.sqrt(1 - tilt * tilt) * (1 + T.downforce * Math.min(1, sp / T.maxSpeed));
      dyaw -= Math.sign(tilt) * dirS * a / Math.max(sp, 10) * dt * 0.9;
    }
    this.yaw += dyaw;
    // drift state
    if (!this.drifting && br && Math.abs(this.steerS) > 0.35 && vf > (dirt || ice ? 10 : 16) && !grass) { this.drifting = true; this.driftT = 0; }
    if (this.drifting) {
      const ending = Math.abs(this.steerS) < 0.15 || vf < 10 || (Math.abs(vl) < 1.2 && !br);
      this.driftT = ending ? this.driftT + dt : 0;
      if (this.driftT > 0.22) this.drifting = false;
    }
    // lateral grip
    const df = 1 + T.downforce * 0.5 * Math.min(1.5, sp / T.maxSpeed);
    const grip = (this.drifting ? T.driftGrip : T.grip) * df * Sf.grip * wetK;
    // tyres pull the sideways speed out exponentially, but only up to a lateral-force limit: past it the car slides
    let vlN = vl * Math.exp(-grip * dt);
    const latMax = TYRE.mu * df * Sf.grip * wetK * (this.drifting ? 0.8 : 1) * dt;
    this.latLimit = latMax / dt;
    if (Math.abs(vl - vlN) > latMax) vlN = vl - Math.sign(vl) * latMax;
    this.latA = Math.abs(vl - vlN) / dt;
    // turning the velocity keeps most of its energy (not more than all of it: corners never add speed);
    // the rest is scrubbed off by the tyres, and sliding costs extra
    if (sp > 2) vf = Math.sign(vf) * Math.sqrt(vf * vf + Math.max(0, vl * vl - vlN * vlN) * (this.drifting ? TYRE.carryDrift : TYRE.carry));
    if (sp > 2) vf -= Math.sign(vf) * Math.min(Math.abs(vf), Math.abs(vlN) * TYRE.slideDrag * dt);
    vl = vlN;
    this.vf = vf; this.vl = vl; this.slip = Math.abs(vl);
    this.vel.copy(_f).multiplyScalar(vf).addScaledVector(_r, vl);
    _g.set(0, -T.gravity, 0); _g.addScaledVector(n, -_g.dot(n)); this.vel.addScaledVector(_g, dt);
  }
  /* ---------- path blocks (loops, wall-rides) ---------- */
  _tryEnterPath() {
    const p = this.pos, q = this.prevPos;
    for (const b of this.track.blocksAt(p.x, p.z)) {
      if (!b.isPath || Math.abs(p.y - b.by) > 1.5) continue;
      const [lx, lz] = b.toLocal(p.x, p.z), [, plz] = b.toLocal(q.x, q.z);
      if (!(plz < -10 && lz >= -10 && Math.abs(lx) <= HALF_W)) continue;
      const v = this.vel.x * b.s + this.vel.z * b.c;
      if (v <= 0) continue;
      this.path = { b, d: lz + 10, off: clamp(-lx, -(HALF_W - CAR_HALF), HALF_W - CAR_HALF), voff: 0, v, f: {} };
      this.grounded = true; this.groundBlock = null; this.drifting = false;
      this._pathPose();
      return true;
    }
    return false;
  }
  _pathPose() {
    const P = this.path, f = P.b.pathFrame(clamp(P.d, 0.3, P.b.len - 0.3), P.off, P.f);
    this.pos.set(f.p[0], f.p[1], f.p[2]);
    this.vel.set(f.T[0] * P.v + f.C[0] * P.voff, f.T[1] * P.v + f.C[1] * P.voff, f.T[2] * P.v + f.C[2] * P.voff);
    this.groundN.set(f.n[0], f.n[1], f.n[2]);
    return f;
  }
  _stepPath(th, br, dt) {
    const T = this.tuning, P = this.path, b = P.b, f = b.pathFrame(clamp(P.d, 0.3, b.len - 0.3), P.off, P.f);
    const g = T.gravity, maxS = T.maxSpeed * this.cls.top, lim = HALF_W - CAR_HALF;
    let a = -g * f.T[1]; // gravity along the path
    if (th && P.v < maxS) a += T.accel * this.cls.accel * (1 - (P.v / maxS) ** 2) * (b.isLoop ? 0.25 : 1); // little traction upside down: entry speed matters
    if (br) a -= T.brake * Math.sign(P.v || 1);
    if (this.boostT > 0) a += T.boostForce * this.boostMul;
    if (!th && !br) a -= Math.sign(P.v) * Math.min(Math.abs(P.v) / dt, 2);
    P.v += a * dt;
    // normal force per unit mass: curvature presses into the surface, gravity along n pulls off it, downforce helps at speed
    const kn = f.k[0] * f.n[0] + f.k[1] * f.n[1] + f.k[2] * f.n[2];
    const N = P.v * P.v * kn + g * f.n[1] + T.downforce * 6 * clamp(P.v / maxS, 0, 1.2);
    this.braking = !!br; this.vf = P.v;
    if (N < 0 && b.isLoop) { // too slow at the top of a loop: the car drops off
      this.vel.set(f.T[0] * P.v + f.C[0] * P.voff, f.T[1] * P.v + f.C[1] * P.voff, f.T[2] * P.v + f.C[2] * P.voff);
      this.pos.addScaledVector(this.groundN, 0.2);
      this.path = null; this.grounded = false; this.groundBlock = null; this.events.fall = true;
      this.yaw = Math.atan2(b.s, b.c);
      return;
    }
    // lateral: gravity slides the car down tilted surfaces, grip (scaled by load) resists, steering nudges
    P.voff += (-g * f.C[1] + this.steerS * 16) * dt;
    // wall-rides: grip depends on how hard the car is pressed into the wall, so slow cars slide down
    P.voff *= Math.exp(-T.grip * 0.6 * clamp(N / g, b.isWall ? 0.05 : 0.15, 2) * dt);
    P.off += P.voff * dt;
    if (P.off > lim) { P.off = lim; P.voff = Math.min(0, P.voff); } else if (P.off < -lim) { P.off = -lim; P.voff = Math.max(0, P.voff); }
    this.slip = Math.abs(P.voff) * 2; this.vl = P.voff;
    P.d += P.v * dt / Math.max(0.3, f.m);
    if (P.d >= b.len || P.d <= 0) { // hand over to the next block (or back to the previous one)
      const end = P.d >= b.len, fe = b.pathFrame(end ? b.len - 0.3 : 0.3, P.off, {});
      this.pos.set(fe.p[0], fe.p[1], fe.p[2]);
      this.vel.set(fe.T[0] * P.v, 0, fe.T[2] * P.v);
      this.yaw = Math.atan2(fe.T[0], fe.T[2]);
      this.path = null; this.grounded = true;
      this.pos.addScaledVector(this.vel, dt * 0.5);
      const gq = this.track.query(this.pos.x, this.pos.z, this.pos.y + 0.5, 1.2);
      if (gq) { this.pos.y = gq.h; this.groundBlock = gq.block; this.groundN.copy(gq.n); }
      return;
    }
    this._pathPose();
  }
  _orientPath(dt) {
    const f = this.path.f;
    this.upVis.lerp(this.groundN, 1 - Math.exp(-20 * dt)).normalize();
    _f.set(f.T[0], f.T[1], f.T[2]); _f.addScaledVector(this.upVis, -_f.dot(this.upVis)).normalize();
    _l.crossVectors(this.upVis, _f).normalize();
    _m.makeBasis(_l, this.upVis, _f); this.quat.setFromRotationMatrix(_m);
    this.airPitch = 0;
  }
  _driveAir(th, br, dt) {
    const T = this.tuning, ac = T.airControl;
    this.vel.y -= T.gravity * dt;
    const dy = -this.steerS * 1.6 * ac * dt; this.yaw += dy;
    const a = dy * 0.3, c = Math.cos(a), s = Math.sin(a), vx = this.vel.x, vz = this.vel.z;
    this.vel.x = vx * c + vz * s; this.vel.z = -vx * s + vz * c;
    const tp = ((th ? 0.35 : 0) - (br ? 0.35 : 0)) * ac;
    this.airPitch += (tp - this.airPitch) * Math.min(1, 3 * dt);
    this.vel.y += ((br ? 1 : 0) - (th ? 1 : 0)) * 2.5 * ac * dt;
    this.vel.multiplyScalar(1 - 0.02 * dt);
    if (this.assist) this._landingAssist(dt);
    this.braking = !!br; this.slip = 0; this.drifting = false; this.vl = 0;
    this.vf = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
  }
  /* Landing assist (setting, off for the autopilot): with no steering input the nose turns to the direction of
     travel so the car lands straight, and over a straight block the car drifts gently toward the centreline. */
  _landingAssist(dt) {
    const v = this.vel, hv = Math.hypot(v.x, v.z); if (hv < 5) return;
    if (Math.abs(this.steerS) < 0.15) { let d = Math.atan2(v.x, v.z) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, 3 * dt); }
    let best = null;
    for (const b of this.track.blocksAt(this.pos.x, this.pos.z)) if (!b.isCurve && !b.isPath && b.by <= this.pos.y + 0.5 && (!best || b.by > best.by)) best = b;
    if (!best) return;
    const [lx] = best.toLocal(this.pos.x, this.pos.z); if (Math.abs(lx) < 1.5) return;
    const [rx, rz] = best.vecToWorld(1, 0), a = clamp(-lx * 0.9, -4, 4) * dt;
    v.x += rx * a; v.z += rz * a;
  }
  _walls() {
    const p = this.pos, q = this.prevPos, cands = this.track.blocksAt(p.x, p.z).slice();
    if (this.groundBlock && !cands.includes(this.groundBlock)) cands.push(this.groundBlock);
    for (const b of cands) {
      const [lx, lz] = b.toLocal(p.x, p.z), fr = b.frame(lx, lz);
      if (!fr[0]) continue;
      const ld = HALF_W - Math.abs(fr[1]);
      if (ld >= CAR_HALF || ld < -3) continue;
      if (Math.abs(b.by + b.heightL(lx, lz) - p.y) > 1.6) continue;
      const inside = b.latRawW(q.x, q.z) > -0.25;
      const target = inside ? CAR_HALF + 0.005 : -CAR_HALF - 0.005;
      if (!inside && ld <= target) continue;
      const e = 0.2, gx = (b.latRawW(p.x + e, p.z) - b.latRawW(p.x - e, p.z)) / (2 * e), gz = (b.latRawW(p.x, p.z + e) - b.latRawW(p.x, p.z - e)) / (2 * e);
      const gl = Math.hypot(gx, gz); if (gl < 1e-6) continue;
      const nx = gx / gl, nz = gz / gl, push = target - ld;
      p.x += nx * push; p.z += nz * push;
      const vn = this.vel.x * nx + this.vel.z * nz;
      if (inside ? vn < 0 : vn > 0) {
        this.vel.x -= nx * vn * 1.2; this.vel.z -= nz * vn * 1.2;
        const imp = Math.abs(vn); this.events.wall = Math.max(this.events.wall, imp);
        const k = 1 - Math.min(0.3, imp * 0.012); this.vel.x *= k; this.vel.z *= k;
      }
    }
  }
  _resolveSurface() {
    const T = this.tuning, p = this.pos, tr = this.track;
    if (this.grounded) {
      const sp = this.vel.length(), g = tr.query(p.x, p.z, p.y, 1.2);
      const snap = 0.45 + T.downforce * 0.9 * Math.min(1, sp / Math.max(1, T.maxSpeed));
      if (g && p.y - g.h <= snap) {
        p.y = g.h; this.groundBlock = g.block; this.groundN.copy(g.n);
        this.vel.addScaledVector(g.n, -this.vel.dot(g.n));
        const l = this.vel.length(); if (l > 1e-5) this.vel.multiplyScalar(sp / l);
      } else { this.grounded = false; this.groundBlock = null; }
    } else {
      const g = tr.query(p.x, p.z, this.prevPos.y, 0.35);
      if (g && p.y <= g.h) {
        const vn = this.vel.dot(g.n); p.y = g.h;
        if (vn < 0) { this.vel.addScaledVector(g.n, -vn); this.vel.multiplyScalar(1 - Math.min(0.12, Math.max(0, -vn - 6) * 0.005)); } // hard landings cost a little speed
        this.grounded = true; this.groundBlock = g.block; this.groundN.copy(g.n);
        this.events.land = Math.max(0, -vn); this.drifting = false;
      }
    }
  }
  _orient(dt, snap) {
    const tgt = this.grounded ? this.groundN : UP;
    if (snap) this.upVis.copy(tgt); else this.upVis.lerp(tgt, 1 - Math.exp(-(this.grounded ? 14 : 2.2) * dt)).normalize();
    if (this.grounded) this.airPitch *= Math.exp(-10 * dt);
    _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); _f.addScaledVector(this.upVis, -_f.dot(this.upVis)).normalize();
    _l.crossVectors(this.upVis, _f).normalize();
    _m.makeBasis(_l, this.upVis, _f); this.quat.setFromRotationMatrix(_m);
    if (Math.abs(this.airPitch) > 1e-4) { _q.setFromAxisAngle(_xA, this.airPitch); this.quat.multiply(_q); }
  }
}

