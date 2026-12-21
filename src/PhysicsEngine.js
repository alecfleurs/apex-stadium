import * as THREE from 'three';
import { HALF_W, CAR_HALF, UP, clamp } from './constants.js';

/* ===================== PhysicsEngine ===================== */
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _rh = new THREE.Vector3(), _g = new THREE.Vector3(), _l = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _xA = new THREE.Vector3(1, 0, 0);
export class PhysicsEngine {
  constructor(track, tuning) {
    this.track = track; this.tuning = tuning;
    this.pos = new THREE.Vector3(); this.prevPos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.quat = new THREE.Quaternion(); this.prevQuat = new THREE.Quaternion();
    this.upVis = new THREE.Vector3(0, 1, 0); this.groundN = new THREE.Vector3(0, 1, 0);
    this.yaw = 0; this.wheelSpin = 0; this.events = { boost: false, wall: 0, land: 0 };
    this._clearDyn();
  }
  _clearDyn() { this.steerS = 0; this.drifting = false; this.driftT = 0; this.boostT = 0; this.onBoost = false; this.airPitch = 0; this.vf = 0; this.vl = 0; this.slip = 0; this.braking = false; this.grounded = true; this.groundBlock = null; }
  reset(pos, yaw) {
    this._clearDyn(); this.pos.copy(pos); this.vel.set(0, 0, 0); this.yaw = yaw;
    const g = this.track.query(pos.x, pos.z, pos.y + 0.5, 1.5);
    if (g) { this.pos.y = g.h; this.groundBlock = g.block; this.groundN.copy(g.n); } else this.groundN.copy(UP);
    this._orient(0, true); this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
  }
  step(inp, dt) {
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
    const ev = this.events; ev.boost = false; ev.wall = 0; ev.land = 0;
    const rate = this.grounded ? 6.5 : 9;
    this.steerS += clamp(clamp(inp.steer, -1, 1) - this.steerS, -rate * dt, rate * dt);
    const th = inp.throttle ? 1 : 0, br = inp.brake ? 1 : 0;
    if (this.grounded) this._driveGround(th, br, dt); else this._driveAir(th, br, dt);
    this.pos.addScaledVector(this.vel, dt);
    if (this.grounded) this._walls();
    this._resolveSurface();
    const onB = this.grounded && this.groundBlock && this.groundBlock.type === 'boost';
    if (onB) { if (!this.onBoost) ev.boost = true; this.boostT = 1.1; } else this.boostT = Math.max(0, this.boostT - dt);
    this.onBoost = !!onB;
    this._orient(dt, false);
    this.wheelSpin = (this.wheelSpin + this.vf / 0.37 * dt) % (Math.PI * 2);
  }
  _driveGround(th, br, dt) {
    const T = this.tuning, n = this.groundN, grass = !this.groundBlock;
    _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); _f.addScaledVector(n, -_f.dot(n)).normalize();
    _r.crossVectors(_f, n).normalize();
    let vf = this.vel.dot(_f), vl = this.vel.dot(_r);
    const sp = Math.abs(vf), maxS = T.maxSpeed * (grass ? 0.4 : 1);
    let ax = 0; this.braking = false;
    if (th && !(br && vf <= 0.5)) {
      if (vf < -0.5) ax += T.brake;
      else if (vf < maxS) { const r = vf / maxS; ax += T.accel * (1 - r * r) * (grass ? 0.5 : 1); }
    }
    if (br) {
      if (vf > 0.5) { ax -= T.brake * (this.drifting ? 0.3 : 1); this.braking = true; }
      else if (!th) { if (vf > -T.reverseSpeed) ax -= T.accel * 0.55; this.braking = true; }
    }
    if (!th && !br) ax -= Math.sign(vf) * Math.min(sp / dt, 3 + sp * 0.04);
    if (grass) ax -= vf * 0.9;
    if (this.boostT > 0 && !grass && vf < maxS * 1.45) ax += T.boostForce;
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
    if (!this.drifting && br && Math.abs(this.steerS) > 0.35 && vf > 16 && !grass) { this.drifting = true; this.driftT = 0; }
    if (this.drifting) {
      const ending = Math.abs(this.steerS) < 0.15 || vf < 10 || (Math.abs(vl) < 1.2 && !br);
      this.driftT = ending ? this.driftT + dt : 0;
      if (this.driftT > 0.22) this.drifting = false;
    }
    // lateral grip
    const df = 1 + T.downforce * 0.5 * Math.min(1.5, sp / T.maxSpeed);
    const grip = (this.drifting ? T.driftGrip : T.grip) * df * (grass ? 0.45 : 1);
    const vlN = vl * Math.exp(-grip * dt);
    if (sp > 2) vf += Math.sign(vf) * (Math.abs(vl) - Math.abs(vlN)) * (this.drifting ? 0.35 : 0.6);
    vl = vlN;
    this.vf = vf; this.vl = vl; this.slip = Math.abs(vl);
    this.vel.copy(_f).multiplyScalar(vf).addScaledVector(_r, vl);
    _g.set(0, -T.gravity, 0); _g.addScaledVector(n, -_g.dot(n)); this.vel.addScaledVector(_g, dt);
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
    this.braking = !!br; this.slip = 0; this.drifting = false; this.vl = 0;
    this.vf = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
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
        if (vn < 0) this.vel.addScaledVector(g.n, -vn);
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

