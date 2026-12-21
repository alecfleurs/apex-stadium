import * as THREE from 'three';

/* ===================== Effects =====================
   One pooled point cloud for all particles (dust, smoke, sparks, exhaust, checkpoint bursts),
   a ring buffer of skid-mark quads that fade with age, 2D speed streaks on an overlay canvas,
   and a decaying camera shake. Everything is allocation-free per frame. */

const PRESETS = {
  dust:   { c: [0.62, 0.47, 0.30], s0: 1.2, s1: 4.5, life: 1.3, a: 0.55, up: 1.6, spread: 1.4, drag: 1.8, grav: -0.4 },
  grass:  { c: [0.42, 0.55, 0.28], s0: 0.9, s1: 3.0, life: 0.9, a: 0.45, up: 1.2, spread: 1.0, drag: 2.0, grav: -0.2 },
  smoke:  { c: [0.86, 0.87, 0.89], s0: 0.9, s1: 4.0, life: 1.1, a: 0.32, up: 1.0, spread: 0.8, drag: 1.5, grav: -0.6 },
  spark:  { c: [1.0, 0.75, 0.25], s0: 0.32, s1: 0.12, life: 0.45, a: 1.0, up: 3, spread: 9, drag: 0.6, grav: 22 },
  flame:  { c: [1.0, 0.55, 0.12], s0: 0.75, s1: 0.15, life: 0.22, a: 0.85, up: 0.2, spread: 0.6, drag: 3, grav: 0 },
  tflame: { c: [1.0, 0.25, 0.75], s0: 0.95, s1: 0.2, life: 0.28, a: 0.9, up: 0.2, spread: 0.7, drag: 3, grav: 0 },
  burst:  { c: [0.25, 0.95, 0.75], s0: 0.55, s1: 0.1, life: 0.9, a: 1.0, up: 4, spread: 10, drag: 1.4, grav: 6 },
  splash: { c: [0.85, 0.93, 1.0], s0: 0.9, s1: 3.2, life: 1.1, a: 0.85, up: 9, spread: 9, drag: 1.2, grav: 16 },
  spray:  { c: [0.80, 0.90, 1.0], s0: 0.5, s1: 1.8, life: 0.55, a: 0.6, up: 2.6, spread: 2.2, drag: 1.5, grav: 9 },
  land:   { c: [0.80, 0.80, 0.78], s0: 1.0, s1: 3.5, life: 0.8, a: 0.4, up: 0.8, spread: 7, drag: 3.5, grav: 0 }
};

export class Effects {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer; this.enabled = true; this.time = 0;
    // ---- particles
    const N = this.N = 900;
    this.P = { pos: new Float32Array(N * 3), vel: new Float32Array(N * 3), col: new Float32Array(N * 3), a: new Float32Array(N), size: new Float32Array(N),
      life: new Float32Array(N), max: new Float32Array(N), s0: new Float32Array(N), s1: new Float32Array(N), a0: new Float32Array(N), drag: new Float32Array(N), grav: new Float32Array(N) };
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.P.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.P.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.P.a, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.BufferAttribute(this.P.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.pmat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 400 } },
      vertexShader: `attribute float alpha; attribute float psize; attribute vec3 color; varying float vA; varying vec3 vC;
        uniform float scale; void main(){ vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0);
        gl_PointSize = psize * scale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d) * 4.0;
        if (r > 1.0 || vA <= 0.003) discard; gl_FragColor = vec4(vC, vA * (1.0 - r) ); }`,
      transparent: true, depthWrite: false
    });
    this.points = new THREE.Points(g, this.pmat); this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
    // ---- skid marks: ring buffer of quads
    const S = this.S = 1800;
    this.sk = { pos: new Float32Array(S * 12), birth: new Float32Array(S * 4).fill(-1e9), next: 0, last: [null, null] };
    const idx = new Uint32Array(S * 6);
    for (let i = 0; i < S; i++) { const v = i * 4, o = i * 6; idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], o); }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sk.pos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('birth', new THREE.BufferAttribute(this.sk.birth, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setIndex(new THREE.BufferAttribute(idx, 1));
    this.smat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: `attribute float birth; uniform float time; varying float vA; void main(){ vA = clamp(1.0 - (time - birth) / 30.0, 0.0, 1.0) * 0.55; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying float vA; void main(){ if (vA <= 0.01) discard; gl_FragColor = vec4(0.06, 0.06, 0.07, vA); }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6
    });
    this.skids = new THREE.Mesh(sg, this.smat); this.skids.frustumCulled = false; this.skids.renderOrder = 1; scene.add(this.skids);
    this.skDirty = false;
    // ---- streak overlay
    this.canvas = document.getElementById('fx'); this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.streaks = Array.from({ length: 44 }, () => ({ a: Math.random() * Math.PI * 2, r: Math.random(), v: 0.6 + Math.random() * 0.8, w: 1 + Math.random() * 2 }));
    this.streakA = 0; this.shake = 0; this.shakeT = 0;
    this.resize();
  }
  resize() {
    const pr = this.renderer.getPixelRatio();
    this.pmat.uniforms.scale.value = innerHeight * pr * 0.9;
    if (this.canvas) { this.canvas.width = Math.round(innerWidth * Math.min(pr, 1.5)); this.canvas.height = Math.round(innerHeight * Math.min(pr, 1.5)); }
  }
  setEnabled(on) { this.enabled = on; this.points.visible = on; this.skids.visible = on; if (!on) this.clear(); }
  clear() {
    this.P.life.fill(0); this.P.a.fill(0); this.sk.birth.fill(-1e9); this.sk.last = [null, null]; this.skDirty = true;
    this.shake = 0; this.streakA = 0; if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
  emit(type, x, y, z, count = 1, vx = 0, vy = 0, vz = 0) {
    if (!this.enabled) return;
    const pr = PRESETS[type], P = this.P;
    for (let k = 0; k < count; k++) {
      const i = this.next; this.next = (this.next + 1) % this.N; const i3 = i * 3;
      P.pos[i3] = x + (Math.random() - 0.5) * 0.4; P.pos[i3 + 1] = y + Math.random() * 0.2; P.pos[i3 + 2] = z + (Math.random() - 0.5) * 0.4;
      const sp = pr.spread;
      P.vel[i3] = vx + (Math.random() - 0.5) * sp; P.vel[i3 + 1] = vy + pr.up * (0.5 + Math.random()); P.vel[i3 + 2] = vz + (Math.random() - 0.5) * sp;
      const j = 0.9 + Math.random() * 0.2;
      P.col[i3] = Math.min(1, pr.c[0] * j); P.col[i3 + 1] = Math.min(1, pr.c[1] * j); P.col[i3 + 2] = Math.min(1, pr.c[2] * j);
      P.life[i] = P.max[i] = pr.life * (0.7 + Math.random() * 0.6); P.s0[i] = pr.s0; P.s1[i] = pr.s1; P.a0[i] = pr.a; P.drag[i] = pr.drag; P.grav[i] = pr.grav;
    }
  }
  // Extend the skid ribbon of rear wheel w (0/1) to point p, lying on the surface with normal n; side is a unit vector across the tyre.
  skid(w, p, n, side, on) {
    if (!this.enabled) return;
    const sk = this.sk;
    if (!on) { sk.last[w] = null; return; }
    const q = [p.x + n.x * 0.04, p.y + n.y * 0.04, p.z + n.z * 0.04], hw = 0.2;
    const L = sk.last[w];
    if (L && Math.hypot(q[0] - L[0], q[1] - L[1], q[2] - L[2]) < 0.35) return;
    if (L && Math.hypot(q[0] - L[0], q[2] - L[2]) < 4) {
      const i = sk.next; sk.next = (sk.next + 1) % this.S; const o = i * 12;
      sk.pos.set([L[0] - side.x * hw, L[1], L[2] - side.z * hw, L[0] + side.x * hw, L[1], L[2] + side.z * hw,
        q[0] - side.x * hw, q[1], q[2] - side.z * hw, q[0] + side.x * hw, q[1], q[2] + side.z * hw], o);
      sk.birth.fill(this.time, i * 4, i * 4 + 4); this.skDirty = true;
    }
    sk.last[w] = q;
  }
  addShake(a) { if (this.enabled) this.shake = Math.min(1.2, Math.max(this.shake, a)); }
  // Apply shake to a camera that has already been positioned for this frame.
  applyShake(cam, dt) {
    if (this.shake < 0.002) return;
    this.shakeT += dt * 38; const s = this.shake * 0.22;
    cam.position.x += Math.sin(this.shakeT * 1.3) * s; cam.position.y += Math.sin(this.shakeT * 1.7 + 1) * s * 0.7; cam.position.z += Math.cos(this.shakeT * 1.1) * s;
    cam.rotateZ(Math.sin(this.shakeT * 0.9) * this.shake * 0.012);
    this.shake *= Math.exp(-5 * dt);
  }
  update(dt, speedKmh) {
    this.time += dt;
    const P = this.P, N = this.N;
    for (let i = 0; i < N; i++) {
      if (P.life[i] <= 0) { if (P.a[i] !== 0) P.a[i] = 0; continue; }
      P.life[i] -= dt; const i3 = i * 3, t = 1 - Math.max(0, P.life[i]) / P.max[i], dr = Math.exp(-P.drag[i] * dt);
      P.vel[i3] *= dr; P.vel[i3 + 1] = P.vel[i3 + 1] * dr - P.grav[i] * dt; P.vel[i3 + 2] *= dr;
      P.pos[i3] += P.vel[i3] * dt; P.pos[i3 + 1] += P.vel[i3 + 1] * dt; P.pos[i3 + 2] += P.vel[i3 + 2] * dt;
      P.size[i] = P.s0[i] + (P.s1[i] - P.s0[i]) * t; P.a[i] = P.life[i] > 0 ? P.a0[i] * (1 - t) * Math.min(1, t * 8) : 0;
    }
    const at = this.points.geometry.attributes;
    at.position.needsUpdate = true; at.alpha.needsUpdate = true; at.psize.needsUpdate = true; at.color.needsUpdate = true;
    this.smat.uniforms.time.value = this.time;
    if (this.skDirty) { const sa = this.skids.geometry.attributes; sa.position.needsUpdate = true; sa.birth.needsUpdate = true; this.skDirty = false; }
    this._streaks(dt, speedKmh);
  }
  _streaks(dt, kmh) {
    const c = this.ctx; if (!c) return;
    const target = this.enabled ? Math.max(0, Math.min(1, (kmh - 240) / 160)) : 0;
    this.streakA += (target - this.streakA) * Math.min(1, dt * 4);
    const W = this.canvas.width, H = this.canvas.height;
    c.clearRect(0, 0, W, H);
    if (this.streakA < 0.02) return;
    const cx = W / 2, cy = H * 0.45, R = Math.hypot(W, H) * 0.55;
    c.lineCap = 'round';
    for (const s of this.streaks) {
      s.r += s.v * dt * (1.2 + kmh / 250);
      if (s.r > 1.1) { s.r = 0.38 + Math.random() * 0.2; s.a = Math.random() * Math.PI * 2; }
      const r0 = s.r * R, r1 = r0 + R * 0.12 * (0.5 + kmh / 400), ca = Math.cos(s.a), sa = Math.sin(s.a);
      c.strokeStyle = `rgba(255,255,255,${(0.22 * this.streakA * Math.min(1, (s.r - 0.38) * 5)).toFixed(3)})`;
      c.lineWidth = s.w;
      c.beginPath(); c.moveTo(cx + ca * r0, cy + sa * r0); c.lineTo(cx + ca * r1, cy + sa * r1); c.stroke();
    }
  }
}
