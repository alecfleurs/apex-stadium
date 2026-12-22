import * as THREE from 'three';

/* ===================== Rain =====================
   Streaks in a box that follows the camera. Each drop has a fixed seed; the vertex shader moves it down with
   time and wraps it around the camera, so there is no per-frame CPU work. */
export class Rain {
  constructor(scene, n = 2600) {
    const seed = new Float32Array(n * 6), end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); seed.set([x, y, z, x, y, z], i * 6); end[i * 2] = 0; end[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(seed, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { time: { value: 0 }, cam: { value: new THREE.Vector3() }, box: { value: new THREE.Vector3(70, 36, 70) }, speed: { value: 30 }, col: { value: new THREE.Color(0xc8d4e2) }, alpha: { value: 0.45 } },
      vertexShader: `attribute float end; uniform float time, speed; uniform vec3 cam, box; varying float vE;
        void main() {
          vec3 o = cam - box * 0.5, s = position * box;
          s.y -= time * speed;
          vec3 w = o + mod(s - o, box);
          w.y += end * 1.8; w.x += end * 0.18; vE = end;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `uniform vec3 col; uniform float alpha; varying float vE; void main() { gl_FragColor = vec4(col, alpha * (1.0 - vE * 0.7)); }`
    });
    this.mesh = new THREE.LineSegments(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
    scene.add(this.mesh);
  }
  set(on, night) { this.mesh.visible = on; this.mat.uniforms.col.value.setHex(night ? 0x7d8aa0 : 0xc8d4e2); this.mat.uniforms.alpha.value = night ? 0.3 : 0.45; }
  update(dt, cam) { if (!this.mesh.visible) return; const u = this.mat.uniforms; u.time.value = (u.time.value + dt) % 1000; u.cam.value.copy(cam.position); }
}
