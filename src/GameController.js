import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Bloom } from './Bloom.js';
import { Rain } from './Rain.js';
import { CAR_CLASSES, CAR_KEYS, LIVERIES, DEFAULT_CAR } from './Cars.js';
import { LiveGap } from './LiveGap.js';
import * as THREE from 'three';
import { GROUND_Y, HALF_W, DT, GHOST_EVERY, UP, SUN_DIR, SKY, clamp, lerp, mulberry32, fmtTime, fmtDelta, hashStr, b64enc, b64dec, Store, TUNING_SPEC, DEFAULT_TUNING, ICON } from './constants.js';
import { createAssets } from './assets.js';
import { buildCar } from './car.js';
import { BUILTIN_TRACKS, CAMPAIGN } from './tracks.js';
import { generateTrack, randomSeed, GEN_DIFFICULTIES, GEN_LENGTHS, GEN_TYPES } from './TrackGenerator.js';
import { runAutopilot, medalTimes, medalFor, AUTOPILOT_VERSION } from './Autopilot.js';
import { TrackBuilder, detectGateCrossings } from './TrackBuilder.js';
import { PhysicsEngine } from './PhysicsEngine.js';
import { GhostRecorder } from './GhostRecorder.js';
import { Effects } from './Effects.js';
import { THEMES } from './themes.js';
import { encodeGhost, decodeGhost, encodeTrack, decodeTrack } from './GhostShare.js';
import { TrackEditor } from './Editor.js';
import { Menus, Tutorial, TUTORIAL_DEF, dailyInfo } from './Menu.js';
import { Music } from './Music.js';
import { applyTod, resolveTod, TODS } from './TimeOfDay.js';
import { APP_VERSION } from './version.js';
import { AudioEngine } from './AudioEngine.js';
import { InputManager } from './InputManager.js';

/* ===================== GameController ===================== */
const _pos = new THREE.Vector3(), _quat = new THREE.Quaternion(), _gp = new THREE.Vector3(), _gq = new THREE.Quaternion();
const _fwd = new THREE.Vector3(), _vd = new THREE.Vector3(), _tgt = new THREE.Vector3(), _off = new THREE.Vector3();
const _q2 = new THREE.Quaternion(), _qflip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _l = new THREE.Vector3(), _m = new THREE.Matrix4(), _cu = new THREE.Vector3(), _cf = new THREE.Vector3(), _cp = new THREE.Vector3(), _upv = new THREE.Vector3();
const hexVec = h => { const n = parseInt(h.slice(1), 16); return new THREE.Vector3((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };

export class GameController {
  constructor() {
    this.canvas = document.getElementById('gl');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(GameController.pixelRatio()); r.setSize(innerWidth, innerHeight, false);
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
    this.shadowsOn = Store.get('apex.shadows', true) !== false; this.fxOn = Store.get('apex.fx', true) !== false;
    r.shadowMap.enabled = this.shadowsOn; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(SKY.horizon);
    this.scene.fog = new THREE.Fog(new THREE.Color(SKY.horizon), 170, 1250);
    this.camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 4500);
    this.A = createAssets(r);
    this._world();
    this.tuning = Object.assign({}, DEFAULT_TUNING, Store.get('apex.tuning', {}));
    this.track = new TrackBuilder(this.scene, this.A);
    this.physics = new PhysicsEngine(this.track, this.tuning);
    this.ghost = new GhostRecorder(); this.audio = new AudioEngine(); this.input = new InputManager();
    this.carCfg = { ...DEFAULT_CAR, ...Store.get('apex.car', {}) };
    // headlights (only lit at sunset / night); they move with the car model when it is rebuilt
    this.headlights = [-0.55, 0.55].map(x => {
      const l = new THREE.SpotLight(0xfff1d6, 0, 140, 0.42, 0.55, 1); l.position.set(x, 0.55, 2.4); l.target.position.set(x * 2, 0, 34);
      l.visible = false; return l;
    });
    this._buildPlayerCar();
    this.ghostCar = buildCar(this.A, true); this.ghostCar.cls = 'stadium'; this.ghostCar.root.visible = false; this.scene.add(this.ghostCar.root);
    this.rivalCar = buildCar(this.A, true, 0xffa035); this.rivalCar.root.visible = false; this.scene.add(this.rivalCar.root);
    this.rival = null; this.rivalRec = new GhostRecorder();
    this.fx = new Effects(this.scene, r); this.fx.setEnabled(this.fxOn); this.fxQ = []; this.emitAcc = {};
    const sg = new THREE.PlaneGeometry(2.5, 5.6); sg.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: this.A.T.blob, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    this.scene.add(this.shadow);
    this.camMode = Store.get('apex.cam', 0) | 0; this.ghostOn = Store.get('apex.ghost', true) !== false;
    this.touchMode = Store.get('apex.touch', window.matchMedia('(pointer: coarse)').matches);
    this.camOffset = new THREE.Vector3(); this.camFwd = new THREE.Vector3(0, 0, 1); this.camY = 0; this.camRoll = 0; this.fov = 65; this.snapCam = true;
    this.state = 'intro'; this.raceTicks = 0; this.finalTime = null; this.nextCp = 0; this.splits = []; this.lastCp = null; this.pb = null;
    this.msgT = 0; this.deltaT = 0; this.countT = 0; this.lastInp = { throttle: false, brake: false, steer: 0 };
    this.customTracks = Store.get('apex.custom', []);
    this._ui(); this._bind();
    const last = Store.get('apex.lastTrack', 'stadium-loop');
    this.loadTrack(this.findTrack(last) ? last : 'stadium-loop', false);
    this.state = 'intro'; this._msg(''); this.attractA = 0;
    this.editor = new TrackEditor(this); this.menus = new Menus(this); this.tutorial = new Tutorial(this); this.music = new Music(this.audio);
    this.bloom = new Bloom(this.renderer, this.scene, this.camera); this.bloomOn = Store.get('apex.bloom', Store.get('apex.gfx', 'balanced') === 'quality'); this._padGlow(this.bloomOn); this.bloom.set(this.bloomOn);
    this.rainFx = new Rain(this.scene); this.weather = Store.get('apex.weather', 'clear'); this.rain = this.weather === 'rain';
    this.todKey = Store.get('apex.tod', 'auto'); applyTod(this, this.todKey); this._applyFloods();
    this._settingsUI(); this._initBack();
    this.$('spVer').textContent = 'v' + APP_VERSION; this._booted = true;
    addEventListener('resize', () => this._resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'running') this.pause(); // auto-pause when the app is switched away
      this.audio.suspend(document.hidden); if (!document.hidden && this.state !== 'intro') this._wake(true);
    });
    addEventListener('resize', () => { if (this.state === 'running' && this.touchMode && innerHeight > innerWidth) this.pause(); });
    this.last = performance.now(); this.acc = 0; this.frame = this.frame.bind(this); requestAnimationFrame(this.frame);
  }

  /* ---------- static world ---------- */
  _world() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xeaf4ff, 0x6a8f4a, 1.9); s.add(this.hemi); this.sunDir = SUN_DIR.clone();
    const d = this.sun = new THREE.DirectionalLight(0xfff3df, 2.4); d.position.copy(SUN_DIR).multiplyScalar(200); s.add(d); s.add(d.target);
    // shadow camera follows the car (see render), covering ~90 m around it
    d.castShadow = true; d.shadow.mapSize.set(2048, 2048);
    Object.assign(d.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 10, far: 420 }); d.shadow.camera.updateProjectionMatrix();
    d.shadow.bias = -0.0004; d.shadow.normalBias = 0.04;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 16), new THREE.ShaderMaterial({
      uniforms: { top: { value: hexVec(SKY.top) }, hor: { value: hexVec(SKY.horizon) }, bot: { value: hexVec(SKY.bottom) }, sun: { value: SUN_DIR.clone() }, time: { value: 0 }, cloud: { value: new THREE.Vector3(1, 1, 1) }, stars: { value: 0 }, glow: { value: 1 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top, hor, bot, sun, cloud; uniform float time, stars, glow; varying vec3 vD;
        float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float nz(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * nz(p); p *= 2.03; a *= 0.5; } return v; }
        void main() {
          vec3 d = normalize(vD); float h = d.y;
          vec3 c = h > 0.0 ? mix(hor, top, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(hor, bot, clamp(-h * 4.0, 0.0, 1.0));
          if (h > 0.0) { // drifting cumulus layer, thinning toward the horizon
            vec2 uv = d.xz / (h + 0.12) * 0.9 + vec2(time * 0.004, time * 0.002);
            float cl = smoothstep(0.5, 0.78, fbm(uv * 1.3)) * smoothstep(0.0, 0.2, h);
            vec3 cc = mix(vec3(1.0, 1.0, 0.99), vec3(0.74, 0.79, 0.86), smoothstep(0.55, 0.95, fbm(uv * 1.3 + vec2(0.7, 0.4))));
            if (stars > 0.0) { vec3 sd = floor(d * 420.0); float r = fract(sin(dot(sd, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
              c += vec3(0.9, 0.95, 1.0) * step(0.9978, r) * stars * smoothstep(0.02, 0.25, h) * (1.0 - cl); }
            c = mix(c, cc * cloud, cl * 0.9);
          }
          float s = max(dot(d, sun), 0.0); c += vec3(1.0, 0.96, 0.85) * glow * (pow(s, 900.0) * 1.4 + pow(s, 14.0) * 0.16);
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false
    }));
    sky.frustumCulled = false; sky.renderOrder = -10; s.add(sky); this.sky = sky;
    // image-based lighting: prefilter the sky (plus a ground tint) into an environment map for reflections
    const envScene = new THREE.Scene(), envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), sky.material);
    const envGround = new THREE.Mesh(new THREE.CircleGeometry(48, 32), new THREE.MeshBasicMaterial({ color: 0x55703f })); envGround.rotation.x = -Math.PI / 2; envGround.position.y = -2;
    envScene.add(envSky, envGround); this.envScene = envScene; this.envGround = envGround;
    const pm = new THREE.PMREMGenerator(this.renderer); s.environment = pm.fromScene(envScene, 0.02).texture; pm.dispose();
    const gg = new THREE.PlaneGeometry(7000, 7000); gg.rotateX(-Math.PI / 2);
    this.A.T.grass.repeat.set(175, 175);
    const ground = this.ground = new THREE.Mesh(gg, this.A.M.grass); ground.position.y = GROUND_Y; ground.receiveShadow = true; s.add(ground);
    // street texture: one 104 m city block per tile, street centred on x = 0 / z = 0 like the building grid
    { const T = this.A.T.street, k = 7000 / 104; T.repeat.set(k, k); const f = (3500 / 104) % 1; T.offset.set(0.5 - f, 0.5 - f); }
    const rnd = mulberry32(99), n = 170;
    const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
    const skyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2, envMapIntensity: 0.8 });
    // procedural windows in world space (antialiased with fwidth, so they fade to an even tone far away); lit at night
    this.skyLit = { value: 0 };
    skyMat.onBeforeCompile = sh => {
      sh.uniforms.uLit = this.skyLit;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nmat4 im4 = modelMatrix * instanceMatrix; vWP = (im4 * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(im4) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform float uLit;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float side = step(abs(vWN.y), 0.5);
          vec3 t = normalize(vec3(-vWN.z, 0.0, vWN.x));
          vec2 c = vec2(dot(vWP, t) / 4.0, vWP.y / 3.8);
          vec2 f = fract(c), fw = fwidth(c);
          float aa = clamp(1.0 - max(fw.x, fw.y) * 2.0, 0.0, 1.0);
          float win = smoothstep(0.15, 0.2, f.x) * smoothstep(0.85, 0.8, f.x) * smoothstep(0.22, 0.27, f.y) * smoothstep(0.88, 0.83, f.y);
          win = mix(0.42, win, aa) * side;
          diffuseColor.rgb *= 1.0 - 0.38 * win;
          float hsh = fract(sin(dot(floor(c), vec2(12.9898, 78.233))) * 43758.5453);
          totalEmissiveRadiance += win * mix(0.3, step(0.7, hsh), aa) * uLit * vec3(1.0, 0.82, 0.52);`);
    };
    const im = new THREE.InstancedMesh(bg, skyMat, n), m4 = new THREE.Matrix4(), col = new THREE.Color();
    const tints = [0x9fb4c9, 0x8aa0b8, 0xb7c3cf, 0x7f93a8, 0xc9d3dc, 0x93a9a6];
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, rad = 620 + rnd() * 560, w = 22 + rnd() * 50, h = 30 + Math.pow(rnd(), 2) * 260;
      m4.compose(new THREE.Vector3(Math.cos(a) * rad, GROUND_Y, Math.sin(a) * rad), new THREE.Quaternion().setFromAxisAngle(UP, rnd() * 3), new THREE.Vector3(w, h, 20 + rnd() * 50));
      im.setMatrixAt(i, m4); im.setColorAt(i, col.setHex(tints[i % tints.length]).multiplyScalar(0.9 + rnd() * 0.2));
    }
    s.add(im);
    // two hazy hill ranges on the horizon (unfogged, pre-blended toward the sky so they read as distant)
    const hills = (radius, amp, base, color, haze, seed) => {
      const N = 220, pos = [], idx = [], hz = new THREE.Color(SKY.horizon), c = new THREE.Color(color).lerp(hz, haze), r2 = mulberry32(seed);
      const ph = [r2() * 6, r2() * 6, r2() * 6];
      for (let i = 0; i <= N; i++) {
        const a = i / N * Math.PI * 2, y = base + amp * (0.55 + 0.25 * Math.sin(a * 3 + ph[0]) + 0.15 * Math.sin(a * 7 + ph[1]) + 0.08 * Math.sin(a * 17 + ph[2]) + 0.04 * Math.sin(a * 41));
        pos.push(Math.cos(a) * radius, Math.max(0, y), Math.sin(a) * radius, Math.cos(a) * radius, -60, Math.sin(a) * radius);
        if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, fog: false, side: THREE.DoubleSide })); m.renderOrder = -5; m.frustumCulled = false; s.add(m);
      (this.hillMeshes = this.hillMeshes || []).push({ mesh: m, color: new THREE.Color(color), haze });
    };
    hills(1950, 210, 20, 0x6d8cab, 0.62, 5);
    hills(1500, 120, 0, 0x4f7461, 0.45, 9);
    this.standMats = {
      seats: new THREE.MeshLambertMaterial({ map: this.A.T.seats }), conc: new THREE.MeshLambertMaterial({ color: 0x8e99a6 }),
      roof: new THREE.MeshLambertMaterial({ color: 0xe4eaf1 }), pole: new THREE.MeshLambertMaterial({ color: 0x6b7480 }),
      lamp: new THREE.MeshBasicMaterial({ color: 0xfffbe6 })
    };
    this.treeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true, envMapIntensity: 0.3 });
  }
  _buildEnvironment(bd) {
    if (this.env) { this.scene.remove(this.env); this.env.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.userData.ownMat) { o.material.map.dispose(); o.material.dispose(); } else if (o.material && !Array.isArray(o.material) && o.material.userData.own) o.material.dispose(); }); }
    const g = this.env = new THREE.Group(), m = 48, SM = this.standMats, theme = this.track.def.theme || 'stadium', T = THEMES[theme];
    this.ground.material = this.A.M[{ grass: 'grass', street: 'street', water: 'sea' }[T.ground]]; this.ground.position.y = T.groundY;
    this.floods = []; this.floodLamps = []; this.boats = []; this.gulls = null; this.crowdMats = []; this.beacons = null;
    if (theme !== 'stadium') { this._themeScenery(g, bd, theme); this.scene.add(g); this._applyFloods(); return; }
    const x0 = bd.minX - m, x1 = bd.maxX + m, z0 = bd.minZ - m, z1 = bd.maxZ + m, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const stand = (len, x, z, ry) => {
      const s = new THREE.Group();
      for (let i = 0; i < 5; i++) { const h = 1.4 + i * 1.7, b = new THREE.Mesh(new THREE.BoxGeometry(len, h, 4.6), [SM.conc, SM.conc, SM.seats, SM.conc, SM.conc, SM.conc]); b.position.set(0, h / 2, 2.3 + i * 4.6); s.add(b); }
      const back = new THREE.Mesh(new THREE.BoxGeometry(len, 15, 1), SM.conc); back.position.set(0, 7.5, 24); s.add(back);
      this._crowd(s, len);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 0.6, 26), SM.roof); roof.position.set(0, 16, 12); roof.rotation.x = -0.06; s.add(roof);
      const bt = this.A.T.board.clone(); bt.needsUpdate = true; bt.repeat.set(Math.max(1, Math.round(len / 18)), 1);
      const bm = new THREE.MeshBasicMaterial({ map: bt }); const board = new THREE.Mesh(new THREE.BoxGeometry(len, 1.5, 0.3), bm); board.position.set(0, 0.75, -1.5); board.userData.ownMat = true; s.add(board);
      s.position.set(x, GROUND_Y, z); s.rotation.y = ry; g.add(s);
    };
    stand(x1 - x0, cx, z1, 0); stand(x1 - x0, cx, z0, Math.PI); stand(z1 - z0, x1, cz, Math.PI / 2); stand(z1 - z0, x0, cz, -Math.PI / 2);
    // tree belt outside the stands: instanced low-poly crowns and trunks
    const rnd = mulberry32(31), nT = 320, crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), this.treeMat, nT), trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.5, 1, 5), SM.pole, nT);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), tc = new THREE.Color(), greens = [0x3f7d3a, 0x4d8f3f, 0x2f6b35, 0x5a9a48, 0x6b8f3a];
    for (let i = 0; i < nT; i++) {
      let x, z; const side = i % 4, d = 70 + Math.pow(rnd(), 0.7) * 260, t = rnd();
      if (side === 0) { x = lerp(x0 - d, x1 + d, t); z = z1 + 30 + d; } else if (side === 1) { x = lerp(x0 - d, x1 + d, t); z = z0 - 30 - d; }
      else if (side === 2) { z = lerp(z0, z1, t); x = x1 + 30 + d; } else { z = lerp(z0, z1, t); x = x0 - 30 - d; }
      const hgt = 7 + rnd() * 9, rad = 2.6 + rnd() * 2.2;
      m4.compose(new THREE.Vector3(x, GROUND_Y + hgt * 0.62, z), q.setFromAxisAngle(UP, rnd() * 6), new THREE.Vector3(rad, hgt * 0.5, rad)); crowns.setMatrixAt(i, m4);
      crowns.setColorAt(i, tc.setHex(greens[i % greens.length]).multiplyScalar(0.85 + rnd() * 0.3));
      m4.compose(new THREE.Vector3(x, GROUND_Y + hgt * 0.2, z), q.identity(), new THREE.Vector3(1, hgt * 0.4, 1)); trunks.setMatrixAt(i, m4);
    }
    crowns.castShadow = true; g.add(crowns, trunks);
    this.floods = []; this.floodLamps = [];
    [[x0 - 8, z0 - 8], [x1 + 8, z0 - 8], [x0 - 8, z1 + 8], [x1 + 8, z1 + 8]].forEach(([x, z], k) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.0, 44, 8), SM.pole); pole.position.set(x, 22, z); g.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(9, 4.5, 0.8), SM.lamp.clone()); head.material.userData.own = true; head.position.set(x, 45, z); head.lookAt(cx, 0, cz); g.add(head); this.floodLamps.push(head);
      if (k % 3 === 0) { // two diagonal floodlights are enough to light the whole infield
        const l = new THREE.SpotLight(0xfff6e0, 0, 0, 0.75, 0.7, 0); l.position.set(x, 45, z); l.target.position.set(cx, 0, cz);
        g.add(l, l.target); this.floods.push(l);
      }
    });
    this.scene.add(g); this._applyFloods();
  }
  _applyFloods() {
    const k = this.todName ? TODS[this.todName].lights : 0;
    (this.floods || []).forEach(l => { l.intensity = 2.2 * k; l.visible = k > 0.01; });
    (this.floodLamps || []).forEach(m => m.material.color.setScalar(0.55 + 0.45 * k));
  }
  /* Spectators: one instanced mesh per stand, a row per tier at random gaps, shirts in random colours;
     a vertex-shader bob makes some of them jump (cheaper than animating matrices). */
  _crowd(s, len) {
    const rnd = mulberry32(Math.round(len * 7) + this.crowdMats.length * 13), slots = [];
    for (let i = 0; i < 5; i++) for (let x = -len / 2 + 1; x < len / 2 - 1; x += 1.05) if (rnd() < 0.55) slots.push([x + (rnd() - 0.5) * 0.3, 1.4 + i * 1.7, 2.3 + i * 4.6 + (rnd() - 0.5) * 1.6]);
    if (!slots.length) return;
    const geo = new THREE.BoxGeometry(0.55, 1.15, 0.4); geo.translate(0, 0.575, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff }); mat.userData.own = true;
    const time = { value: 0 }; this.crowdMats.push(time);
    mat.onBeforeCompile = sh => {
      sh.uniforms.uT = time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float id = float(gl_InstanceID), ph = fract(sin(id * 12.9898) * 43758.5453);
          if (ph > 0.72) transformed.y += max(0.0, sin(uT * (5.0 + ph * 3.0) + ph * 40.0)) * 0.35;`);
    };
    const im = new THREE.InstancedMesh(geo, mat, slots.length), m4 = new THREE.Matrix4(), c = new THREE.Color();
    const shirts = [0xd23a3a, 0x2f6fd2, 0xf2c230, 0xf2f2f2, 0x2fa36b, 0x1a1d22, 0xff7a1a, 0x8a4fd8, 0x29d3ff];
    slots.forEach(([x, y, z], i) => { m4.makeTranslation(x, y, z); im.setMatrixAt(i, m4); im.setColorAt(i, c.setHex(shirts[Math.floor(rnd() * shirts.length)]).multiplyScalar(0.75 + rnd() * 0.35)); });
    s.add(im);
  }
  /* Roof clutter for the city: parapets, AC units, water tanks and antennas with blinking beacons on the tall
     towers. Everything is merged into one mesh per material, so hundreds of roofs cost four draw calls. */
  _roofDetail(g, roofs, rnd) {
    const conc = [], ac = [], metal = [], lamps = [];
    const put = (arr, geo, x, y, z) => { geo.translate(x, y, z); arr.push(geo); };
    for (const [x, y, z, w, h] of roofs) {
      const hw = w / 2;
      put(conc, new THREE.BoxGeometry(w, 1, 0.5), x, y + 0.5, z - hw + 0.25); put(conc, new THREE.BoxGeometry(w, 1, 0.5), x, y + 0.5, z + hw - 0.25);
      put(conc, new THREE.BoxGeometry(0.5, 1, w - 1), x - hw + 0.25, y + 0.5, z); put(conc, new THREE.BoxGeometry(0.5, 1, w - 1), x + hw - 0.25, y + 0.5, z);
      for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) put(ac, new THREE.BoxGeometry(2.6, 1.4, 1.9), x + (rnd() - 0.5) * (w - 5), y + 0.7, z + (rnd() - 0.5) * (w - 5));
      if (rnd() < 0.35) put(metal, new THREE.CylinderGeometry(1.4, 1.4, 2.6, 10), x + (rnd() - 0.5) * (w - 5), y + 1.3 + 1.5, z + (rnd() - 0.5) * (w - 5));
      if (h > 65) { const ah = 8 + rnd() * 8; put(metal, new THREE.CylinderGeometry(0.15, 0.3, ah, 6), x, y + ah / 2, z); put(lamps, new THREE.SphereGeometry(0.45, 8, 6), x, y + ah + 0.3, z); }
    }
    const mk = (arr, mat) => { if (!arr.length) return; const m = new THREE.Mesh(mergeGeometries(arr), mat); arr.forEach(a => a.dispose()); m.castShadow = m.receiveShadow = true; mat.userData.own = true; g.add(m); };
    mk(conc, new THREE.MeshStandardMaterial({ color: 0x8b9099, roughness: 0.9 }));
    mk(ac, new THREE.MeshStandardMaterial({ color: 0xc8cdd3, roughness: 0.5, metalness: 0.4 }));
    mk(metal, new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.5, metalness: 0.6 }));
    this.beacons = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2020, emissiveIntensity: 1 }); mk(lamps, this.beacons);
  }
  /* Harbor life: small boats sailing slow loops outside the course, and gulls circling overhead. */
  _harborLife(g, bd, gy, rnd, cols) {
    const cx = (bd.minX + bd.maxX) / 2, cz = (bd.minZ + bd.maxZ) / 2, ex = (bd.maxX - bd.minX) / 2, ez = (bd.maxZ - bd.minZ) / 2;
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.4 }), glass = new THREE.MeshStandardMaterial({ color: 0x1d2a3a, roughness: 0.1, metalness: 0.5 });
    const wake = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
    [white, glass, wake].forEach(m => { m.userData.own = true; });
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Group(), L = 7 + rnd() * 6, hull = cols[Math.floor(rnd() * 4)];
      const hullM = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.3, L), hull); hullM.position.y = 0.4; b.add(hullM);
      const bow = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.6, 4), hull); bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.65); bow.position.set(0, 0.4, L / 2 + 1.2); b.add(bow);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, L * 0.35), white); cab.position.set(0, 1.8, -L * 0.1); b.add(cab);
      const win = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.5, L * 0.3), glass); win.position.set(0, 2.1, -L * 0.1); b.add(win);
      const wk = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 14), wake); wk.rotation.x = -Math.PI / 2; wk.position.set(0, -0.15, -L / 2 - 7); b.add(wk);
      b.traverse(o => { if (o.isMesh && o !== wk) o.castShadow = true; });
      g.add(b);
      const r = 1.15 + rnd() * 0.6;
      this.boats.push({ g: b, cx, cz, rx: ex * r + 140 + rnd() * 120, rz: ez * r + 140 + rnd() * 120, a: rnd() * Math.PI * 2, w: (rnd() < 0.5 ? -1 : 1) * (0.012 + rnd() * 0.012), y: gy + 0.1 });
    }
    // gulls: a flattened V, flapping by scaling its height
    const vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.25, -1.1, 0.45, -0.1, 0, 0, -0.25, 0, 0, 0.25, 1.1, 0.45, -0.1, 0, 0, -0.25], 3)); vg.computeVertexNormals();
    const gm = new THREE.MeshBasicMaterial({ color: 0xf4f6f8, side: THREE.DoubleSide }); gm.userData.own = true;
    const n = 22, mesh = new THREE.InstancedMesh(vg, gm, n); mesh.frustumCulled = false; g.add(mesh);
    this.gulls = { mesh, list: Array.from({ length: n }, () => ({ cx: cx + (rnd() - 0.5) * ex * 1.6, cz: cz + (rnd() - 0.5) * ez * 1.6, r: 25 + rnd() * 60, y: gy + 18 + rnd() * 26, a: rnd() * 6.28, w: (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.3), glide: rnd() * 3 })) };
  }
  // per-frame scenery motion: crowd, boats, gulls, antenna beacons
  _animEnv(dt) {
    const t = performance.now() / 1000;
    for (const u of this.crowdMats || []) u.value = t;
    for (const b of this.boats || []) {
      b.a += b.w * dt; const x = b.cx + Math.cos(b.a) * b.rx, z = b.cz + Math.sin(b.a) * b.rz;
      b.g.position.set(x, b.y + Math.sin(t * 1.3 + b.a * 7) * 0.12, z);
      b.g.rotation.y = Math.atan2(-Math.sin(b.a) * b.rx * Math.sign(b.w), Math.cos(b.a) * b.rz * Math.sign(b.w)); b.g.rotation.z = Math.sin(t * 0.9 + b.a * 5) * 0.03;
    }
    const G = this.gulls;
    if (G) {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
      G.list.forEach((o, i) => {
        o.a += o.w * dt; p.set(o.cx + Math.cos(o.a) * o.r, o.y + Math.sin(t * 0.6 + i) * 2, o.cz + Math.sin(o.a) * o.r);
        const sw = Math.sign(o.w); e.set(0, Math.atan2(-Math.sin(o.a) * sw, Math.cos(o.a) * sw), -sw * 0.35); q.setFromEuler(e);
        const flap = o.glide > 0 ? 0.3 : 0.25 + Math.abs(Math.sin(t * 9 + i * 1.7)) * 0.9; sc.set(1, flap, 1);
        o.glide -= dt; if (o.glide < -2.5) o.glide = 1.5 + Math.random() * 2;
        m4.compose(p, q, sc); G.mesh.setMatrixAt(i, m4);
      });
      G.mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.beacons) this.beacons.emissiveIntensity = (t % 1.6) < 0.25 ? 3 : 0.3;
  }
  // Rooftops: a dense block of towers around the course. Harbor: container stacks, cranes and moored ships.
  _themeScenery(g, bd, theme) {
    const rnd = mulberry32(theme === 'rooftop' ? 11 : 23), M = this.A.M, gy = THEMES[theme].groundY;
    const box = (x, y, z, sx, sy, sz, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    const occupied = (x, z, r) => this.track.blocks.some(b => b.cells().some(([cx, cz]) => Math.abs(cx * 20 - x) < r + 12 && Math.abs(cz * 20 - z) < r + 12));
    const x0 = bd.minX - 140, x1 = bd.maxX + 140, z0 = bd.minZ - 140, z1 = bd.maxZ + 140;
    if (theme === 'rooftop') {
      const bt = M.building, roofs = [];
      for (let x = x0; x < x1; x += 26) for (let z = z0; z < z1; z += 26) {
        if ((Math.round(x / 26) % 4) === 0 || (Math.round(z / 26) % 4) === 0) continue; // streets
        if (occupied(x, z, 10)) continue;
        const h = 20 + Math.pow(rnd(), 1.6) * 90, w = 14 + rnd() * 8;
        box(x, gy + h / 2, z, w, h, w, bt);
        roofs.push([x, gy + h, z, w, h]);
      }
      this._roofDetail(g, roofs, rnd);
    } else {
      const cols = [0xd2452f, 0x2f6fd2, 0xe0a72f, 0x2fa36b, 0xe8e8e8].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3 }));
      cols.forEach(c => { c.userData.own = true; });
      for (let i = 0; i < 70; i++) { // container stacks on quays around the course
        const a = rnd() * Math.PI * 2, r = 60 + rnd() * 160, x = (bd.minX + bd.maxX) / 2 + Math.cos(a) * ((bd.maxX - bd.minX) / 2 + r), z = (bd.minZ + bd.maxZ) / 2 + Math.sin(a) * ((bd.maxZ - bd.minZ) / 2 + r);
        if (occupied(x, z, 14)) continue;
        box(x, gy + 0.75, z, 20, 1.5, 14, M.quay);
        for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) box(x + (rnd() - 0.5) * 6, gy + 1.5 + 1.3 + k * 2.6, z, 12, 2.6, 2.5, cols[Math.floor(rnd() * cols.length)]);
      }
      const crane = new THREE.MeshStandardMaterial({ color: 0xf2b134, roughness: 0.5, metalness: 0.4 }); crane.userData.own = true;
      for (let i = 0; i < 4; i++) {
        const x = bd.minX - 70 + i * ((bd.maxX - bd.minX + 140) / 3), z = bd.maxZ + 95;
        box(x - 5, gy + 20, z, 1.4, 40, 1.4, crane); box(x + 5, gy + 20, z, 1.4, 40, 1.4, crane); box(x, gy + 41, z - 12, 2, 2, 46, crane);
      }
      for (let i = 0; i < 3; i++) { const x = bd.minX - 120 + i * 120, z = bd.minZ - 140; box(x, gy + 4, z, 80, 8, 16, cols[i % cols.length]); box(x - 30, gy + 12, z, 12, 10, 12, cols[4]); }
      this._harborLife(g, bd, gy, rnd, cols);
    }
  }
  /* ---------- UI ---------- */
  _ui() {
    const $ = id => document.getElementById(id); this.$ = $;
    this.el = { timer: $('timer'), delta: $('delta'), cp: $('cpInfo'), pb: $('pbInfo'), gauge: $('gauge'), count: $('count'), msg: $('msg'), finish: $('finish'), gap: $('gap'), gapBar: $('gap').querySelector('i'), gapTxt: $('gap').querySelector('b'), effects: $('effects') };
    this.liveGap = new LiveGap();
    $('btnRestart').innerHTML = ICON.restart; $('tbRestart').innerHTML = ICON.restart; $('btnGhost').innerHTML = ICON.ghost;
    $('btnTune').innerHTML = ICON.tune; $('btnShadows').querySelector('i').innerHTML = ICON.shadow; $('btnFx').querySelector('i').innerHTML = ICON.fx; $('btnCode').querySelector('i').innerHTML = ICON.code; $('btnCam').querySelector('i').innerHTML = ICON.cam; $('btnTouch').querySelector('i').innerHTML = ICON.touch;
    this._syncButtons();
    const list = $('tuneList'); this.tuneInputs = {};
    for (const s of TUNING_SPEC) {
      const row = document.createElement('div'); row.className = 'trow';
      row.innerHTML = `<label>${s.label}<span></span></label><input type="range" min="${s.min}" max="${s.max}" step="${s.step}">`;
      const inp = row.querySelector('input'), span = row.querySelector('span');
      const show = () => { const v = this.tuning[s.k]; span.textContent = s.fmt ? s.fmt(v) : (+v).toFixed(s.step < 1 ? 2 : 0); };
      inp.value = this.tuning[s.k]; show();
      inp.addEventListener('input', () => { this.tuning[s.k] = parseFloat(inp.value); show(); Store.set('apex.tuning', this.tuning); });
      this.tuneInputs[s.k] = { inp, show }; list.appendChild(row);
    }
  }
  _syncButtons() {
    const $ = this.$;
    $('btnMute').innerHTML = this.audio && this.audio.muted ? ICON.mute : ICON.sound;
    $('btnGhost').classList.toggle('off', !this.ghostOn);
    $('btnTouch').classList.toggle('active', this.touchMode);
    $('btnCam').classList.toggle('active', this.camMode > 0);
    $('btnCam').querySelector('span').innerHTML = ['Camera: chase', 'Camera: far', 'Camera: cockpit'][this.camMode] + ' <small>(C)</small>';
    $('btnShadows').classList.toggle('active', !!this.shadowsOn); $('btnFx').classList.toggle('active', !!this.fxOn);
    const closed = this.track && this.track.closed; $('btnLaps').classList.toggle('hidden', !closed || !!(this.entry && this.entry.campaign));
    if (closed) $('btnLaps').textContent = this.laps + 'L';
    $('tbAuto').classList.toggle('active', this.input ? this.input.autoAccel : false);
    document.body.classList.toggle('touch', this.touchMode);
  }
  _bind() {
    const $ = this.$, I = this.input;
    const click = (id, f) => $(id).addEventListener('click', e => { e.stopPropagation(); this.audio.init(); f(); e.currentTarget.blur(); });
    click('btnRestart', () => this.quickRestart()); click('tbRestart', () => this.quickRestart()); click('ftRetry', () => this.quickRestart());
    click('ftReplay', () => this.startReplay());
    click('replayExit', () => this.endReplay());
    click('rpPlay', () => this.rpToggle());
    click('rpRate', () => { const R = [0.25, 0.5, 1, 2], rp = this.rp; if (!rp) return; rp.rate = R[(R.indexOf(rp.rate) + 1) % R.length]; this._rpUI(); });
    click('rpCam', () => this.rpCycleCam());
    const seek = $('rpSeek');
    seek.addEventListener('input', e => { e.stopPropagation(); const rp = this.rp; if (!rp || this.state !== 'replay') return; rp.t = seek.value / 1000 * this.lastRun.time; rp.first = true; rp.scrub = true; this.snapCam = true; this._rpUI(true); });
    seek.addEventListener('pointerdown', e => { e.stopPropagation(); if (this.rp) { this.rp.wasPaused = this.rp.paused; this.rp.paused = true; } });
    seek.addEventListener('change', () => { if (this.rp) { this.rp.paused = this.rp.wasPaused; this.rp.scrub = false; this._rpUI(); } });
    // free camera: drag to orbit, pinch or wheel to zoom
    const cv = this.renderer.domElement, ptrs = new Map();
    const freeCam = () => this.state === 'replay' && this.rp && this.rp.camMode === 'free';
    cv.addEventListener('pointerdown', e => { if (!freeCam()) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => {
      if (!freeCam() || !ptrs.has(e.pointerId)) return; const p = ptrs.get(e.pointerId), o = this.rp.orb;
      if (ptrs.size === 1) { o.yaw -= (e.clientX - p.x) * 0.008; o.pitch = clamp(o.pitch + (e.clientY - p.y) * 0.006, -0.15, 1.35); }
      else { const [a, b] = [...ptrs.values()], d0 = Math.hypot(a.x - b.x, a.y - b.y); p.x = e.clientX; p.y = e.clientY; const [c, d] = [...ptrs.values()]; const d1 = Math.hypot(c.x - d.x, c.y - d.y); if (d0 > 0) o.dist = clamp(o.dist * d0 / d1, 4, 60); return; }
      p.x = e.clientX; p.y = e.clientY;
    });
    const up = e => ptrs.delete(e.pointerId); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { if (!freeCam()) return; e.preventDefault(); this.rp.orb.dist = clamp(this.rp.orb.dist * (1 + Math.sign(e.deltaY) * 0.1), 4, 60); }, { passive: false });
    click('btnLaps', () => this.cycleLaps());
    click('tbRespawn', () => this.respawn());
    click('btnGhost', () => { this.ghostOn = !this.ghostOn; Store.set('apex.ghost', this.ghostOn); this._syncButtons(); });
    click('btnMute', () => { this.audio.setMuted(!this.audio.muted); this._syncButtons(); });
    click('btnCam', () => this.toggleCam());
    click('btnShadows', () => this.setShadows(!this.shadowsOn));
    click('btnFx', () => this.setFx(!this.fxOn));
    click('ftShare', () => this.shareGhost());
    click('btnTouch', () => { this.touchMode = !this.touchMode; Store.set('apex.touch', this.touchMode); this._syncButtons(); });
    click('tbAuto', () => { I.autoAccel = !I.autoAccel; Store.set('apex.auto', I.autoAccel); this._syncButtons(); });
    click('btnTune', () => this.pause());
    click('tuneClose', () => $('drawer').classList.remove('open'));
    click('tuneReset', () => { Object.assign(this.tuning, DEFAULT_TUNING); Store.set('apex.tuning', this.tuning); for (const k in this.tuneInputs) { this.tuneInputs[k].inp.value = this.tuning[k]; this.tuneInputs[k].show(); } });
    click('btnCode', () => { $('drawer').classList.remove('open'); $('codeText').value = this.exportCode(); $('codeErr').textContent = ''; $('codeModal').classList.remove('hidden'); });
    click('codeClose', () => $('codeModal').classList.add('hidden'));
    click('codeCopy', () => { const c = this.exportCode(); $('codeText').value = c; $('codeText').select(); (navigator.clipboard ? navigator.clipboard.writeText(c) : Promise.reject()).then(() => { $('codeErr').textContent = ''; this._msg('Track code copied', 1.4); }).catch(() => { document.execCommand && document.execCommand('copy'); }); });
    click('codeImport', async () => {
      const txt = $('codeText').value;
      try {
        if (txt.includes('APXG1.')) { $('codeErr').textContent = 'Loading ghost…'; await this.importGhost(txt); }
        else if (txt.includes('APXT1.')) await this.importTrackLink(txt);
        else this.importCode(txt);
        $('codeModal').classList.add('hidden'); $('codeErr').textContent = '';
      } catch (e) { $('codeErr').textContent = e.message; }
    });
    click('btnGen', () => { $('drawer').classList.remove('open'); this.openGenerator(); });
    // while racing the toolbar is tucked against the left edge: the first tap only slides it out
    const tl = $('tl');
    tl.addEventListener('click', e => {
      if (!document.body.classList.contains('racing') || tl.classList.contains('peek')) return;
      e.stopPropagation(); e.preventDefault(); this.pause(); // tucked toolbar while racing: one tap opens the pause menu
    }, true);
    $('trackSel').addEventListener('change', e => {
      this.audio.init(); const v = e.target.value; e.target.blur(); $('drawer').classList.remove('open');
      if (v === '__gen') { e.target.value = this.trackId; this.openGenerator(); return; }
      this.loadTrack(v, true);
    });
    this._bindGenerator();
    const ed = () => this.state === 'editor';
    I.on('any', () => { this.audio.init(); if (this.state === 'intro') this.startFromSplash(); });
    I.on('restart', () => { if (!ed()) this.quickRestart(); });
    I.on('camera', () => { if (ed()) return; if (this.state === 'replay') this.rpCycleCam(); else this.toggleCam(); });
    I.on('space', () => { if (this.state === 'replay') this.rpToggle(); });
    I.on('seek', s => { if (this.state === 'replay') this.rpSeekBy(s); });
    I.on('respawn', () => { if (!ed()) this.respawn(); });
    $('splash').addEventListener('click', e => { if (e.target.closest('#spShare')) return; this.audio.init(); this.startFromSplash(); });
    click('spShare', () => this.shareGame());
    click('btnShareGame', () => this.shareGame());
    click('btnShareTrack', () => this.shareTrack(this.track.def));
    click('btnNewTrack', () => this.editor.open(null, null));
    click('btnEditTrack', () => this.editCurrent());
    I.bindTouch({ left: $('tzLeft'), right: $('tzRight'), gas: $('tzGas'), brake: $('tzBrake') });
  }
  _populateTracks() {
    const sel = this.$('trackSel'); sel.innerHTML = '';
    const group = (label, items) => { if (!items.length) return; const g = document.createElement('optgroup'); g.label = label; items.forEach(([txt, id]) => g.appendChild(new Option(txt, id))); sel.appendChild(g); };
    group('Built-in', BUILTIN_TRACKS.map(t => [t.label, t.id]));
    group('Generated', this.customTracks.filter(t => t.id.startsWith('gen-')).map(t => [t.def.name, t.id]).reverse());
    group('My tracks', this.customTracks.filter(t => t.id.startsWith('edit-')).map(t => [t.def.name, t.id]).reverse());
    group('Imported', this.customTracks.filter(t => !t.id.startsWith('gen-') && !t.id.startsWith('edit-')).map(t => [t.def.name, t.id]).reverse());
    sel.appendChild(new Option('＋ Generate new track…', '__gen'));
    sel.value = this.trackId || 'stadium-loop';
  }
  findTrack(id) { if (id === 'tutorial') return { id: 'tutorial', def: TUTORIAL_DEF }; return BUILTIN_TRACKS.find(t => t.id === id) || CAMPAIGN.find(t => t.id === id) || this.customTracks.find(t => t.id === id); }
  exportCode() { return b64enc(JSON.stringify(this.track.def)); }
  importCode(str) {
    const s = (str || '').trim(); if (!s) throw new Error('Paste a track code first.');
    let json;
    if (s[0] === '{' || s[0] === '[') json = s;
    else { try { json = b64dec(s.replace(/\s+/g, '')); } catch (e) { throw new Error('That is not a valid Base64 track code.'); } }
    let obj; try { obj = JSON.parse(json); } catch (e) { throw new Error('Decoded text is not valid JSON.'); }
    if (Array.isArray(obj)) obj = { name: 'Custom Track', blocks: obj };
    TrackBuilder.validate(obj);
    const def = { name: String(obj.name || 'Custom Track').slice(0, 40), blocks: obj.blocks };
    const id = 'custom-' + hashStr(JSON.stringify(def.blocks));
    const builtin = BUILTIN_TRACKS.find(t => JSON.stringify(t.def.blocks) === JSON.stringify(def.blocks.map(b => ({ ...b }))));
    if (builtin) { this.loadTrack(builtin.id, true); return; }
    this.customTracks = this.customTracks.filter(t => t.id !== id); this.customTracks.push({ id, def });
    this._capCustom();
    Store.set('apex.custom', this.customTracks); this.trackId = id; this._populateTracks(); this.loadTrack(id, true);
  }
  loadTrack(id, countdown) {
    let entry = this.findTrack(id) || BUILTIN_TRACKS[0];
    try { this.track.load(entry.def); }
    catch (e) { this._msg("Track failed to load: " + e.message, 3); entry = BUILTIN_TRACKS[0]; this.track.load(entry.def); }
    this.trackId = entry.id; Store.set('apex.lastTrack', this.trackId);
    this._populateTracks(); this._buildEnvironment(this.track.bounds);
    this.entry = entry; this._cams = null;
    this._resolveWeather();
    // campaign circuits race over their set distance so medals mean the same for everyone
    this.laps = !this.track.closed ? 1 : entry.campaign ? (this.track.def.laps || 3) : Store.get('apex.laps.' + this.trackId, this.track.def.laps || 3);
    this._syncButtons(); this._loadRecords();
    this.restart(countdown);
  }
  // Weather: clear, rain, or random (about one load in three is wet)
  _resolveWeather() {
    const rain = this.weather === 'rain' || (this.weather === 'random' && Math.random() < 0.33);
    if (rain !== this.rain) { this.rain = rain; applyTod(this, this.todKey); this._applyFloods(); }
    this.physics.wet = rain; this.audio.setRain(rain && this.state !== 'intro');
  }
  _buildPlayerCar() {
    const c = this.carCfg, old = this.car;
    if (!CAR_CLASSES[c.cls] || !this.carUnlocked(c.cls)) c.cls = 'stadium';
    this.car = buildCar(this.A, false, 0, c); this.scene.add(this.car.root);
    this.car.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    for (const l of this.headlights) this.car.root.add(l, l.target);
    if (old) { this.car.root.position.copy(old.root.position); this.car.root.quaternion.copy(old.root.quaternion); this.scene.remove(old.root); this.car.lampMat.emissiveIntensity = old.lampMat.emissiveIntensity; }
    if (this.state !== 'running' && this.state !== 'paused') this.physics.setClass(c.cls);
  }
  // Cars unlock with campaign medals (Rally 5, Snow 10)
  carUnlocked(k) { const need = (CAR_CLASSES[k] || {}).unlock || 0; return need === 0 || !this.menus || this.menus.allMedals() >= need; }
  setCar(patch) {
    Object.assign(this.carCfg, patch); Store.set('apex.car', this.carCfg); this._buildPlayerCar();
    if (patch.cls && (this.state === 'running' || this.state === 'paused')) this._msg('New car from the next run', 1.6);
    this._carUI();
  }
  // the PB ghost is drawn in the class it was set with
  _ghostClass(cls) {
    cls = CAR_CLASSES[cls] ? cls : 'stadium'; if (this.ghostCar.cls === cls) return;
    const v = this.ghostCar.root.visible; this.scene.remove(this.ghostCar.root);
    this.ghostCar = buildCar(this.A, true, 0x40e8ff, { cls }); this.ghostCar.cls = cls; this.ghostCar.root.visible = v; this.scene.add(this.ghostCar.root);
  }
  _pbKey() { return 'apex.pb.' + this.trackId + (this.track.closed ? '.L' + this.laps : ''); }
  _loadRecords() {
    this.pb = Store.get(this._pbKey(), null);
    if (this.pb && !(this.pb.time > 0)) this.pb = null;
    this.ghost.setPlayback(this.pb && this.pb.ghost); this._ghostClass(this.pb && this.pb.car);
    this.rival = Store.get(`apex.rival.${this.trackId}.L${this.track.closed ? this.laps : 1}`, null);
    this.rivalRec.setPlayback(this.rival && this.rival.frames);
    this.medals = this._medalsFor(this.entry);
    this._showPbLine();
  }
  cycleLaps() {
    if (!this.track.closed || (this.entry && this.entry.campaign)) return;
    const opts = [1, 3, 5]; this.laps = opts[(opts.indexOf(this.laps) + 1) % opts.length] || 3;
    Store.set('apex.laps.' + this.trackId, this.laps); this._syncButtons(); this._loadRecords();
    this._msg(`${this.laps} lap${this.laps > 1 ? 's' : ''}`, 1.4); this.restart(true);
  }

  _capCustom() {
    const by = p => this.customTracks.filter(t => t.id.startsWith(p));
    const gen = by('gen-'), mine = by('edit-'), daily = by('daily-'), imp = this.customTracks.filter(t => !/^(gen|edit|daily)-/.test(t.id));
    while (gen.length > 12) gen.shift(); while (imp.length > 8) imp.shift(); while (mine.length > 30) mine.shift(); while (daily.length > 7) daily.shift();
    this.customTracks = [...imp, ...gen, ...mine, ...daily];
  }
  // Edit the loaded track: own tracks in place, anything else as a copy.
  editCurrent() {
    const e = this.entry, own = e && e.id.startsWith('edit-'), def = JSON.parse(JSON.stringify(this.track.def));
    if (!own) def.name = ('Copy of ' + def.name).slice(0, 40);
    this.editor.open(def, own ? e.id : null);
  }
  /* ---------- sharing ---------- */
  _baseUrl() { return location.origin + location.pathname; }
  async _share(title, text, url, okMsg) {
    try {
      if (navigator.share) await navigator.share({ title, text, url });
      else { await navigator.clipboard.writeText(url); this._msg(okMsg, 1.6); }
    } catch (e) { if (e && e.name !== 'AbortError') this._msg('Could not share: ' + e.message, 2.5); }
  }
  shareGame() { return this._share('Apex Stadium', 'Trackmania-style time trials in your browser: ghosts, loops, wall-rides, a track generator and an editor.', this._baseUrl(), 'Game link copied'); }
  async shareTrack(def) {
    try { const code = await encodeTrack(def); await this._share('Apex Stadium track', `Race my track "${def.name}" in Apex Stadium`, this._baseUrl() + '#t=' + code, 'Track link copied'); }
    catch (e) { this._msg('Could not share: ' + e.message, 2.5); }
  }
  async importTrackLink(text) {
    const def = await decodeTrack(text); TrackBuilder.validate(def);
    const id = 'custom-' + hashStr(JSON.stringify(def.blocks));
    if (!this.customTracks.some(t => t.id === id)) { this.customTracks.push({ id, def }); this._capCustom(); Store.set('apex.custom', this.customTracks); }
    this.trackId = id; this.loadTrack(id, this.state !== 'intro');
    this._msg('Track loaded: ' + def.name, 2);
  }
  startFromSplash() {
    if (this.state !== 'intro') return;
    this.$('splash').classList.add('out'); document.body.classList.remove('onsplash'); this.menus.showHome();
  }
  ensureDaily() {
    const d = dailyInfo(), id = 'daily-' + d.key;
    if (!this.customTracks.some(t => t.id === id)) {
      const g = generateTrack(d.seed, d.diff, d.len, d.type, d.theme);
      g.def.name = `Daily · ${d.label}`;
      this.customTracks.push({ id, def: g.def, author: g.author, daily: d.key }); this._capCustom(); Store.set('apex.custom', this.customTracks);
    }
    return id;
  }
  haptic(p) { if (this.hapticsOn && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* not supported */ } }
  /* ---------- pause / settings / back ---------- */
  pause() {
    if (!['running', 'countdown', 'ready', 'finished'].includes(this.state)) { this.openSettings(); return; }
    this.prevState = this.state; this.state = 'paused'; this.audio.duckMusic(0.35); this.menus.openPause();
  }
  resume() {
    if (this.state !== 'paused') return;
    this.menus.closePause(); this.state = this.prevState; this.audio.duckMusic(1); this.$('drawer').classList.remove('open');
    if (this.state === 'running') this._wake(true);
  }
  openSettings() { this.$('drawer').classList.add('open'); }
  // Android back gesture / browser back: close the top layer instead of leaving the app.
  _initBack() {
    history.replaceState({ apex: 0 }, ''); history.pushState({ apex: 1 }, '');
    addEventListener('popstate', () => { if (this._onBack()) history.pushState({ apex: 1 }, ''); });
  }
  _onBack() {
    const $ = this.$;
    for (const id of ['codeModal', 'genModal', 'edSaveModal']) if (!$(id).classList.contains('hidden')) { $(id).classList.add('hidden'); return true; }
    if ($('drawer').classList.contains('open')) { $('drawer').classList.remove('open'); return true; }
    if (this.state === 'editor') { this.editor.close(false); this.menus.showHome(); return true; }
    if (this.state === 'paused') { this.resume(); return true; }
    if (this.state === 'replay') { this.endReplay(); return true; }
    if (['running', 'countdown', 'ready', 'finished'].includes(this.state)) { this.pause(); return true; }
    if (this.state === 'menu' && this.menus.pane !== 'home') { this.menus.show('home'); return true; }
    if (this.state === 'menu') { this.menus.exitToTitle(); return true; }
    return false; // on the title screen: let the gesture leave the app
  }
  _medalsFor(entry) {
    if (entry.author && !this.track.closed) return medalTimes(entry.author);
    const key = `apex.author.${entry.id}.${AUTOPILOT_VERSION}.L${this.laps}.${hashStr(JSON.stringify(this.track.def.blocks))}`;
    let a = Store.get(key, null);
    if (a == null) { const r = runAutopilot(this.track, { laps: this.laps }); a = r.ok ? r.time : 0; Store.set(key, a); }
    return a > 0 ? medalTimes(a) : null;
  }
  _showPbLine() {
    const pbT = this.pb && this.pb.time, md = medalFor(pbT, this.medals);
    const order = ['bronze', 'silver', 'gold', 'author'], nx = this.medals ? order[order.indexOf(md) + 1] : null;
    this.el.pb.innerHTML = 'PB ' + fmtTime(pbT) + (md ? ` <i class="dot m-${md}" title="${md}"></i>` : '') +
      (nx ? ` · <span class="m-${nx}">${nx} ${fmtTime(this.medals[nx])}</span>` : '') +
      (this.rival ? ` · <span class="rival">rival ${fmtTime(this.rival.time)}</span>` : '');
  }
  openGenerator() {
    const $ = this.$;
    if (!$('genSeed').value) $('genSeed').value = randomSeed();
    $('genErr').textContent = ''; $('genModal').classList.remove('hidden');
  }
  _bindGenerator() {
    const $ = this.$, seg = (id, key, def) => {
      const box = $(id); box.dataset.value = Store.get(key, def);
      const sync = () => box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === box.dataset.value));
      box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; box.dataset.value = b.dataset.v; Store.set(key, b.dataset.v); sync(); });
      sync();
    };
    $('genDiff').innerHTML = Object.entries(GEN_DIFFICULTIES).map(([k, v]) => `<button type="button" data-v="${k}">${v.label}</button>`).join('');
    $('genLen').innerHTML = Object.entries(GEN_LENGTHS).map(([k, v]) => `<button type="button" data-v="${k}">${v.label}</button>`).join('');
    $('genType').innerHTML = Object.entries(GEN_TYPES).map(([k, v]) => `<button type="button" data-v="${k}">${v.label}</button>`).join('');
    $('genTheme').innerHTML = Object.entries(THEMES).map(([k, v]) => `<button type="button" data-v="${k}">${v.label}</button>`).join('');
    seg('genTheme', 'apex.genTheme', 'stadium'); seg('genType', 'apex.genType', 'sprint'); seg('genDiff', 'apex.genDiff', 'medium'); seg('genLen', 'apex.genLen', 'medium');
    $('genDice').addEventListener('click', () => { $('genSeed').value = randomSeed(); });
    $('genClose').addEventListener('click', () => $('genModal').classList.add('hidden'));
    $('genGo').addEventListener('click', () => {
      const seed = ($('genSeed').value || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16) || randomSeed();
      $('genSeed').value = seed;
      const diff = $('genDiff').dataset.value, len = $('genLen').dataset.value, type = $('genType').dataset.value, theme = $('genTheme').dataset.value;
      $('genErr').textContent = 'Building and test-driving…';
      setTimeout(() => {
        try {
          const id = this._ensureGenerated({ seed, diff, len, type, theme });
          $('genModal').classList.add('hidden'); $('genSeed').value = '';
          this.trackId = id; this.loadTrack(id, true);
        } catch (err) { $('genErr').textContent = err.message; }
      }, 30);
    });
  }
  // Generate (or reuse) a seeded track and register it in the track list. Returns its id.
  _ensureGenerated({ seed, diff, len, type, theme = 'stadium' }) {
    const id = `gen-${seed}-${diff}-${len}` + (type === 'circuit' ? '-c' : '') + (theme !== 'stadium' ? '-' + theme : '');
    if (this.customTracks.some(t => t.id === id)) return id;
    const g = generateTrack(seed, diff, len, type, theme);
    g.def.name = `${seed} · ${GEN_DIFFICULTIES[diff].label} · ${GEN_LENGTHS[len].label}` + (type === 'circuit' ? ' · Circuit' : '') + (theme !== 'stadium' ? ' · ' + THEMES[theme].label : '');
    this.customTracks.push({ id, def: g.def, author: g.author, gen: { seed, diff, len, type, theme } });
    this._capCustom(); Store.set('apex.custom', this.customTracks);
    return id;
  }
  /* ---------- ghost sharing ---------- */
  _trackRef() {
    const e = this.entry;
    if (BUILTIN_TRACKS.some(t => t.id === e.id) || CAMPAIGN.some(t => t.id === e.id)) return { k: 'b', id: e.id };
    if (e.gen) return { k: 'g', ...e.gen };
    return { k: 'c', def: this.track.def };
  }
  async shareGhost() {
    if (!this.pb || !this.pb.ghost) { this._msg('Set a personal best first', 1.6); return; }
    try {
      const code = await encodeGhost({ trackRef: this._trackRef(), laps: this.track.closed ? this.laps : 1, time: this.pb.time, frames: this.pb.ghost });
      const url = location.origin + location.pathname + '#g=' + code;
      const text = `Beat my ${fmtTime(this.pb.time)} on ${this.track.def.name}${this.track.closed ? ` (${this.laps} laps)` : ''} in Apex Stadium`;
      if (navigator.share) { await navigator.share({ title: 'Apex Stadium ghost', text, url }); }
      else { await navigator.clipboard.writeText(url); this._msg('Ghost link copied', 1.6); }
    } catch (e) { if (e && e.name !== 'AbortError') this._msg('Could not share: ' + e.message, 2.5); }
  }
  async importGhost(text) {
    const g = await decodeGhost(text), r = g.trackRef;
    let id;
    if (r.k === 'b') { if (!this.findTrack(r.id)) throw new Error('Unknown built-in track in this ghost.'); id = r.id; }
    else if (r.k === 'g') id = this._ensureGenerated(r);
    else {
      TrackBuilder.validate(r.def);
      id = 'custom-' + hashStr(JSON.stringify(r.def.blocks));
      if (!this.customTracks.some(t => t.id === id)) { this.customTracks.push({ id, def: r.def }); this._capCustom(); Store.set('apex.custom', this.customTracks); }
    }
    if (g.laps > 1) Store.set('apex.laps.' + id, g.laps);
    Store.set(`apex.rival.${id}.L${g.laps}`, { time: g.time, frames: g.frames });
    this.trackId = id; this.loadTrack(id, true);
    this._msg(`Rival ghost loaded: ${fmtTime(g.time)}`, 2.5);
  }
  _peek() {
    const tl = this.$('tl'); tl.classList.add('peek'); clearTimeout(this._peekT);
    this._peekT = setTimeout(() => tl.classList.remove('peek'), 4000);
  }
  async _wake(on) {
    try {
      if (on && !this.wakeLock && navigator.wakeLock && document.visibilityState === 'visible') { this.wakeLock = await navigator.wakeLock.request('screen'); this.wakeLock.addEventListener('release', () => { this.wakeLock = null; }); }
      else if (!on && this.wakeLock) { await this.wakeLock.release(); this.wakeLock = null; }
    } catch (e) { this.wakeLock = null; }
  }

  /* ---------- race flow ---------- */
  restart(countdown) {
    this.physics.setClass(this.carCfg.cls); this.physics.wet = !!this.rain; this.physics.assist = this.assistOn !== false;
    if (this.menus) { this.menus.closePause(); this.menus.hide(); } this.audio.duckMusic && this.audio.duckMusic(1);
    if (this._booted) { this.$('splash').classList.add('out'); document.body.classList.remove('onsplash'); } // any real (re)start leaves the splash
    if (this.state === 'replay') { this.$('replayBar').classList.add('hidden'); document.body.classList.remove('replaying', 'freecam'); }
    const sp = this.track.spawn(); this.physics.reset(sp.pos, sp.yaw);
    this.practice = null;
    this.state = countdown ? 'countdown' : 'ready'; this.cd = 3; this.cdShown = 0;
    this.raceTicks = 0; this.finalTime = null; this.nextCp = 0; this.splits = []; this.lastCp = null;
    this.lap = 1; this.lapStart = 0; this.lapTimes = [];
    if (this.state !== 'replay') this.$('replayBar').classList.add('hidden');
    this.ghost.start(); this.track.resetGates(); this.el.finish.classList.add('hidden');
    if (!(this.pb && this.pb.splits) && !this._warmAS) { this._warmAS = setTimeout(() => { this._warmAS = 0; try { this._authorSplits(); } catch (e) { } }, 60); }
    this._delta('', null, 0); this._count(''); this.liveGap.setRef(this.pb && this.pb.ghost); this._gapShown = null; this.snapCam = true; this.cpSpeed = 0; this.fx.clear(); this.trapT = 0;
    this._msg(countdown ? this.track.def.name : (this.touchMode ? 'Press GAS to start' : 'Press W / ↑ to start'));
  }
  quickRestart() { if (this.state === 'intro') { this.audio.init(); this.restart(true); return; } this.restart(false); }
  /* Editor "test from here": a practice run that starts on block idx. Checkpoints behind it count as passed;
     the run is timed but never saved as a PB or medal. */
  practiceFrom(idx) {
    const b = this.track.blocks[idx]; if (!b || b.isPath) return false;
    this.restart(false);
    const [x, z] = b.toWorld(0, -6); this.physics.reset(new THREE.Vector3(x, b.by, z), b.ang);
    this.practice = { idx };
    this.nextCp = this.track.blocks.filter(o => o.type === 'checkpoint' && o.idx < idx).length;
    for (const o of this.track.blocks) if (o.type === 'checkpoint' && o.idx < idx) this.track.setGatePassed(o, true);
    this.ghost.setPlayback(null); this.liveGap.setRef(null); this.snapCam = true;
    this._msg('Practice from here · not saved', 2.2);
    return true;
  }
  respawn() {
    this.liveGap.resync();
    if (this.state !== 'running') { if (this.state === 'finished' || this.state === 'replay') this.restart(false); return; }
    if (!this.lastCp) { this.restart(false); return; }
    this.trapT = 0;
    const b = this.lastCp, [x, z] = b.toWorld(0, 1), P = this.physics;
    P.reset(new THREE.Vector3(x, b.by, z), b.ang); this.snapCam = true;
    // Trackmania-style: come back moving at the speed you crossed the checkpoint with
    const v = this.cpSpeed || 0; P.vel.set(Math.sin(b.ang) * v, 0, Math.cos(b.ang) * v); P.vf = v;
    this.fx.sk.last = [null, null];
  }
  toggleCam() {
    this.camMode = (this.camMode + 1) % 3; Store.set('apex.cam', this.camMode); this._syncButtons(); this.snapCam = true;
    this._msg(['Chase camera', 'Far chase camera', 'Cockpit camera'][this.camMode], 1.2);
  }
  step() {
    const inp = this.lastInp = this.input.sample(this.touchMode), P = this.physics;
    switch (this.state) {
      case 'intro': case 'replay': case 'editor': case 'menu': case 'paused': return;
      case 'countdown': {
        this.cd -= DT; const n = Math.ceil(this.cd);
        if (n > 0 && n !== this.cdShown) { this.cdShown = n; this._count(String(n), false, 1); this.audio.count(); this.haptic(10); }
        if (this.cd <= 0) { this.state = 'ready'; this._count('GO!', true, 0.9); this.audio.go(); this.haptic(40); }
        return;
      }
      case 'ready':
        if (!inp.throttle) return;
        this.state = 'running'; this._wake(true); this.raceTicks = 0; this.ghost.start(); this.ghost.record(0, P.pos, P.quat); this._msg('');
      // falls through: physics runs on the same tick the throttle is pressed
      case 'running': {
        P.step(inp, DT); this._physEvents(); this._checkTrap();
        detectGateCrossings(this.track, P.prevPos, P.pos, (b, f) => this._onGate(b, (this.raceTicks + f) * DT));
        this.raceTicks++;
        if (this.state === 'running' && this.raceTicks % GHOST_EVERY === 0) this.ghost.record(this.raceTicks * DT, P.pos, P.quat);
        return;
      }
      case 'finished':
        P.step({ throttle: false, brake: false, steer: 0 }, DT); this._physEvents(); this.raceTicks++; return;
    }
  }
  // Water or a fall off the roofs: splash / drop, then respawn at the last checkpoint after a short beat.
  _checkTrap() {
    const P = this.physics, th = this.track.theme;
    if (this.trapT > 0) { this.trapT -= DT; if (this.trapT <= 0) this.respawn(); return; }
    if (!th || th.trapBelow == null || P.path) return;
    if (P.pos.y < th.trapBelow && !P.groundBlock) {
      const water = th.ground === 'water';
      this.trapT = water ? 0.7 : 0.9;
      if (water) { this.fxQ.push(['splash', P.pos.x, this.track.groundY + 0.2, P.pos.z, 60]); this.audio.splash(); }
      this.haptic([30, 40, 30]);
      this._msg(water ? 'SPLASH!' : 'FELL!', 1.2);
    }
  }
  _cpFx() {
    const P = this.physics; this.cpSpeed = Math.max(0, P.vf); this.haptic(25);
    this.fxQ.push(['burst', P.pos.x, P.pos.y + 1, P.pos.z]);
    const f = this.$('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  }
  _physEvents() {
    const e = this.physics.events, P = this.physics;
    if (e.wall > 4) this.fxQ.push(['spark', P.pos.x, P.pos.y + 0.4, P.pos.z, Math.min(28, 6 + e.wall), e.wall]);
    if (e.land > 5) this.fxQ.push(['land', P.pos.x, P.pos.y + 0.1, P.pos.z, 18, e.land]);
    if (e.boost) this.fxQ.push(['boost', e.boost === 'turbo' ? 0.7 : 0.35]);
    if (e.boost) { this.audio.whoosh(e.boost === 'turbo'); this.haptic(e.boost === 'turbo' ? 22 : 12); }
    const now = performance.now();
    if (e.wall > 6 && now - (this._hapT || 0) > 140) { this.haptic(Math.min(45, 8 + e.wall * 1.2)); this._hapT = now; }
    if (e.land > 6) { this.haptic(Math.min(35, 8 + e.land)); this._tutLanded = true; }
    if (e.fall) this._msg('Too slow for the loop!', 1.6);
    if (e.effect) {
      const k = e.effect; this.haptic(k === 'reset' ? 15 : [20, 30, 20]);
      this.audio.tone(k === 'engine_off' ? 140 : k === 'slowmo' ? 330 : 620, 0.25, { vol: 0.12 });
      if (k === 'reset') this._msg('RESET', 0.8);
    }
    if (e.wall > 7) this.audio.thump(Math.min(1, e.wall / 30));
    if (e.land > 4) this.audio.land(Math.min(1, e.land / 25));
  }
  _onGate(b, t) {
    if (this.state !== 'running') return;
    if (b.type === 'checkpoint') {
      if (b.cpIndex !== this.nextCp) return;
      this.nextCp++; this.lastCp = b; this.track.setGatePassed(b, true); this._cpFx(); this.physics.clearEffects(false);
      this._split(t);
    } else if (b.type === 'start') { // lap line on closed circuits
      if (this.nextCp < this.track.cpCount || t < 3) return;
      this.lapTimes.push(t - this.lapStart);
      if (this.lap >= this.laps) { this._finish(t); return; }
      this._split(t);
      this.physics.clearEffects(false); this.lap++; this.lapStart = t; this.nextCp = 0; this.lastCp = b; this.track.resetGates(); this._cpFx();
      this._msg(this.lap === this.laps ? 'FINAL LAP' : `LAP ${this.lap}/${this.laps}`, 1.6);
    } else if (b.type === 'finish') {
      if (this.nextCp < this.track.cpCount) { this._msg(`Checkpoint missed! (${this.nextCp}/${this.track.cpCount})`, 1.8); this.audio.tone(200, 0.3, { vol: 0.1 }); return; }
      this._finish(t);
    }
  }
  // Split deltas compare the n-th split of this run with the n-th split of the PB (checkpoints and lap lines in order).
  _split(t) {
    const i = this.splits.length; this.splits.push(t);
    const ref = this.pb && this.pb.splits ? this.pb.splits[i] : null;
    if (ref != null) { const d = t - ref; this._delta(fmtDelta(d), d <= 0 ? 'good' : 'bad', 2.8); this.audio.cp(d <= 0 ? 1 : -1); return; }
    // no PB yet: compare with gold-medal pace (the author's splits x 1.08)
    const as = this._authorSplits();
    if (as && as[i] != null) { const d = t - as[i] * 1.08; this._delta(`${fmtDelta(d)} gold`, d <= 0 ? 'good' : 'bad', 2.8); this.audio.cp(d <= 0 ? 1 : -1); }
    else { this._delta(fmtTime(t), 'neutral', 2.8); this.audio.cp(0); }
  }
  // Author splits are cached per track layout and lap count (one autopilot run, done the first time they are needed)
  _authorSplits() {
    const key = `apex.asplits.${AUTOPILOT_VERSION}.L${this.laps}.${hashStr(JSON.stringify(this.track.def.blocks))}`;
    if (this._asKey === key) return this._as;
    let s = Store.get(key, null);
    if (!s) { const r = runAutopilot(this.track, { laps: this.laps }); s = r.ok ? r.splits.map(x => Math.round(x * 1000) / 1000) : []; Store.set(key, s); }
    this._asKey = key; this._as = s; return s;
  }
  _finish(t) {
    const P = this.physics; this.state = 'finished'; this.finalTime = t; this.ghost.record(t, P.pos, P.quat);
    this.splits.push(t);
    if (this.practice) { // editor practice run: show the time, store nothing
      const $ = this.$; this.lastRun = { frames: this.ghost.frames.slice(), time: t, isPB: false };
      $('ftTime').textContent = fmtTime(t); $('ftDelta').textContent = ''; $('ftTitle').textContent = 'PRACTICE RUN · NOT SAVED';
      $('ftPb').textContent = 'From block ' + (this.practice.idx + 1); $('ftMedal').textContent = ''; $('ftLaps').innerHTML = ''; $('ftNext').classList.add('hidden');
      this._delta(fmtTime(t), 'neutral', 4); this.el.finish.classList.remove('hidden'); this.audio.fanfare(false); return;
    }
    const old = this.pb, isPB = !old || t < old.time;
    this.lastRun = { frames: this.ghost.frames.slice(), time: t, isPB };
    const $ = this.$;
    $('ftTime').textContent = fmtTime(t);
    if (old) { const d = t - old.time; $('ftDelta').textContent = fmtDelta(d); $('ftDelta').style.color = d <= 0 ? 'var(--good)' : 'var(--bad)'; }
    else { $('ftDelta').textContent = ''; }
    $('ftTitle').textContent = isPB ? (old ? 'NEW PERSONAL BEST' : 'FIRST FINISH · PB SET') : 'FINISH';
    if (isPB) {
      this.pb = { time: t, splits: this.splits.slice(), ghost: this.ghost.frames.slice(), date: Date.now(), car: this.physics.clsKey };
      if (!Store.set(this._pbKey(), this.pb)) this._msg('Could not save PB (storage full)', 2.5);
      this.ghost.setPlayback(this.pb.ghost); this._ghostClass(this.pb.car);
    }
    $('ftPb').textContent = 'Personal best ' + fmtTime(this.pb.time) + (this.touchMode ? '' : ' · press R to retry');
    const md = medalFor(t, this.medals), fm = $('ftMedal');
    if (this.medals) {
      const order = ['bronze', 'silver', 'gold', 'author'], nextM = order[order.indexOf(md) + 1];
      fm.innerHTML = (md ? `<b class="m-${md}">${md.toUpperCase()} MEDAL</b>` : '<b>NO MEDAL</b>') + (nextM ? ` · ${nextM} ${fmtTime(this.medals[nextM])}` : '');
    } else fm.textContent = '';
    this._showPbLine();
    if (this.lapTimes.length > 1) {
      const best = Math.min(...this.lapTimes);
      $('ftLaps').innerHTML = this.lapTimes.map((lt, i) => `<span class="${lt === best ? 'best' : ''}">L${i + 1} ${fmtTime(lt)}</span>`).join('');
    } else $('ftLaps').innerHTML = '';
    this._delta(old ? fmtDelta(t - old.time) : fmtTime(t), old ? (t <= old.time ? 'good' : 'bad') : 'neutral', 4);
    this.menus.finishCampaign(this.entry, md);
    this.el.finish.classList.remove('hidden'); this.audio.fanfare(isPB); this.haptic(isPB ? [40, 60, 40, 60, 90] : [40, 60, 90]);
    if (this.entry && this.entry.daily) { // daily challenge history
      const hist = Store.get('apex.daily', {}), cur = hist[this.entry.daily];
      if (!cur || t < cur.time) { hist[this.entry.daily] = { time: t, medal: medalFor(t, this.medals) }; Store.set('apex.daily', hist); }
    }
  }

  /* ---------- replay ---------- */
  startReplay() {
    if (!this.lastRun || this.lastRun.frames.length < 16) return;
    this.state = 'replay';
    this.rp = { t: 0, rec: new GhostRecorder(), spin: 0, prev: new THREE.Vector3(), cam: null, camT: 0, chaseT: 0, look: new THREE.Vector3(), first: true,
      paused: false, rate: 1, camMode: Store.get('apex.rpCam', 'tv'), orb: { yaw: 2.4, pitch: 0.35, dist: 11 } };
    this.rp.rec.setPlayback(this.lastRun.frames);
    if (!this._cams) this._cams = this._buildCams();
    this.el.finish.classList.add('hidden'); this.$('replayBar').classList.remove('hidden'); document.body.classList.add('replaying');
    this._delta('', null, 0); this._msg(''); this._rpUI();
  }
  rpToggle() { const rp = this.rp; if (!rp || this.state !== 'replay') return; if (!rp.paused && rp.t >= this.lastRun.time) rp.t = 0; rp.paused = !rp.paused; this._rpUI(); }
  rpCycleCam() { const rp = this.rp; if (!rp) return; const M = ['tv', 'chase', 'free']; rp.camMode = M[(M.indexOf(rp.camMode) + 1) % M.length]; Store.set('apex.rpCam', rp.camMode); rp.cam = null; this.snapCam = true; this._rpUI(); }
  rpSeekBy(s) { const rp = this.rp; if (!rp || this.state !== 'replay') return; rp.t = clamp(rp.t + s, 0, this.lastRun.time); rp.first = true; this.snapCam = true; this._rpUI(true); }
  _rpUI(timeOnly) {
    const rp = this.rp, $ = this.$; if (!rp) return;
    $('rpTime').textContent = fmtTime(Math.min(rp.t, this.lastRun.time)).replace(/^00:/, '');
    if (!rp.scrub) $('rpSeek').value = Math.round(Math.min(1, rp.t / this.lastRun.time) * 1000);
    if (timeOnly) return;
    $('rpPlay').textContent = rp.paused ? '▶' : '❚❚'; $('rpRate').textContent = rp.rate + '×';
    $('rpCam').textContent = { tv: 'TV', chase: 'Chase', free: 'Free' }[rp.camMode];
    document.body.classList.toggle('freecam', rp.camMode === 'free');
  }
  endReplay() {
    if (this.state !== 'replay') return;
    document.body.classList.remove('replaying', 'freecam');
    this.state = 'finished'; this.$('replayBar').classList.add('hidden'); this.el.finish.classList.remove('hidden'); this.snapCam = true;
    const P = this.physics; _pos.copy(P.pos); _quat.copy(P.quat);
  }
  // Trackside TV camera positions: beside the road every couple of blocks, alternating sides, a few metres up.
  _buildCams() {
    const cams = [], rnd = mulberry32(7);
    this.track.blocks.forEach((b, i) => {
      if (i % 2) return;
      const sg = (i / 2) % 2 ? 1 : -1, t = b.isPath ? 0.5 : 0.5;
      let x, y, z;
      if (b.isPath) { const f = b.pathFrame(b.len * 0.5, 0, {}); [x, y, z] = [f.p[0], b.by + (b.isLoop ? 4 : 2), f.p[2]]; const [ox, oz] = b.vecToWorld(sg * (b.isLoop ? 26 : 22), -8); x += ox; z += oz; }
      else { const [lx, lz] = b.pointAt(t, sg * (HALF_W + 7 + rnd() * 6)); [x, z] = b.toWorld(lx, lz); y = b.by + b.heightL(lx, lz) + 2.5 + rnd() * 6; }
      cams.push(new THREE.Vector3(x, Math.max(y, this.track.groundY + 1.5), z));
    });
    return cams;
  }
  _replayPose(dt) {
    const rp = this.rp; dt = rp.paused ? 0 : dt * rp.rate; rp.t += dt;
    if (rp.t >= this.lastRun.time + 0.8) { rp.t = this.lastRun.time + 0.8; rp.paused = true; this._rpUI(); } // hold on the last frame
    rp.rec.sample(rp.t, _pos, _quat);
    this._rpAcc = (this._rpAcc || 0) + 1; if (this._rpAcc % 6 === 0) this._rpUI(true);
    const d = rp.first ? 0 : _pos.distanceTo(rp.prev); rp.first = false; rp.prev.copy(_pos);
    const sp = dt > 0 ? d / dt : 0; rp.spin = (rp.spin + d / 0.37) % (Math.PI * 2);
    rp.speed = lerp(rp.speed || 0, sp, 0.2);
    return rp.speed;
  }
  _replayCamera(dt) {
    const rp = this.rp, cam = this.camera;
    if (rp.camMode === 'chase') { this._camera(dt); return; }
    if (rp.camMode === 'free') {
      const o = rp.orb; if (this.snapCam) rp.look.copy(_pos); else rp.look.lerp(_pos, 1 - Math.exp(-12 * dt));
      cam.position.set(rp.look.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, rp.look.y + 0.8 + Math.sin(o.pitch) * o.dist, rp.look.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
      cam.position.y = Math.max(cam.position.y, this.track.groundY + 0.6);
      cam.up.set(0, 1, 0); cam.lookAt(rp.look.x, rp.look.y + 0.8, rp.look.z);
      if (cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix(); }
      this.sky.position.copy(cam.position); this.snapCam = false; return;
    }
    rp.camT += dt; rp.chaseT -= dt;
    let best = null, bd = Infinity;
    for (const c of this._cams) { const dd = c.distanceTo(_pos); if (dd < bd) { bd = dd; best = c; } }
    const curD = rp.cam ? rp.cam.distanceTo(_pos) : Infinity;
    if (rp.chaseT <= 0 && (curD > 75 || (rp.camT > 3.5 && best !== rp.cam && bd < curD * 0.8))) {
      if (bd > 75 || Math.random() < 0.18) { rp.cam = null; rp.chaseT = 2.5; } else rp.cam = best;
      rp.camT = 0; this.snapCam = true;
    }
    if (!rp.cam) { this._camera(dt); return; }
    cam.position.copy(rp.cam);
    if (this.snapCam) rp.look.copy(_pos); else rp.look.lerp(_pos, 1 - Math.exp(-10 * dt));
    cam.up.set(0, 1, 0); cam.lookAt(rp.look.x, rp.look.y + 0.8, rp.look.z);
    const dist = Math.max(4, rp.cam.distanceTo(_pos)), fov = clamp(2 * Math.atan(6 / dist) * 180 / Math.PI * 1.25, 12, 62);
    cam.fov = this.snapCam ? fov : lerp(cam.fov, fov, 1 - Math.exp(-6 * dt)); cam.updateProjectionMatrix();
    this.sky.position.copy(cam.position); this.snapCam = false;
  }

  /* ---------- effects ---------- */
  _rate(key, perSec, dt) { const a = (this.emitAcc[key] || 0) + perSec * dt, n = Math.floor(a); this.emitAcc[key] = a - n; return n; }
  _emitFx(dt, speed) {
    const P = this.physics, fx = this.fx;
    for (const q of this.fxQ) {
      if (q[0] === 'boost') { fx.addShake(q[1]); continue; }
      fx.emit(q[0], q[1], q[2], q[3], q[4] || 30);
      if (q[0] === 'spark') fx.addShake(Math.min(0.8, q[5] / 30));
      if (q[0] === 'land') fx.addShake(Math.min(0.9, q[5] / 22));
    }
    this.fxQ.length = 0;
    if (!this.fxOn) return;
    const active = this.state === 'running' || this.state === 'finished';
    const onRoad = active && P.grounded && !P.path, up = _upv.set(0, 1, 0).applyQuaternion(_quat), side = _cf.set(1, 0, 0).applyQuaternion(_quat);
    const skidding = onRoad && P.groundBlock && !P.onDirt && P.slip > 4.5 && speed > 8;
    for (let w = 0; w < 2; w++) {
      const wp = _cp.set(w ? -0.92 : 0.92, 0.05, -1.35).applyQuaternion(_quat).add(_pos);
      fx.skid(w, wp, up, side, skidding || (P.path && P.slip > 6));
      if (!onRoad) continue;
      if (P.onWater && speed > 3) { const n = this._rate('w' + w, 18 + speed * 1.5, dt); if (n) fx.emit('spray', wp.x, wp.y, wp.z, n, -P.vel.x * 0.1 + side.x * (w ? -3 : 3), 0, -P.vel.z * 0.1 + side.z * (w ? -3 : 3)); }
      else if (this.rain && P.groundBlock && !P.onIce && speed > 12) { const n = this._rate('r' + w, speed * 0.6, dt); if (n) fx.emit('spray', wp.x, wp.y, wp.z, n, -P.vel.x * 0.25, 1, -P.vel.z * 0.25); }
      else if (P.onDirt && speed > 4) { const n = this._rate('d' + w, 10 + speed * 1.2, dt); if (n) fx.emit('dust', wp.x, wp.y, wp.z, n, -P.vel.x * 0.15, 0, -P.vel.z * 0.15); }
      else if (!P.groundBlock && speed > 5 && this.track.theme.ground === 'grass') { const n = this._rate('g' + w, 6 + speed * 0.8, dt); if (n) fx.emit('grass', wp.x, wp.y, wp.z, n); }
      if (skidding) { const n = this._rate('s' + w, 14 + P.slip * 3, dt); if (n) fx.emit('smoke', wp.x, wp.y + 0.1, wp.z, n); }
    }
    if (active && P.boostT > 0) {
      const ex = _cp.set(0, 0.45, -2.3).applyQuaternion(_quat).add(_pos), n = this._rate('b', 70, dt);
      if (n) fx.emit(P.boostMul > 1.2 ? 'tflame' : 'flame', ex.x, ex.y, ex.z, n, -P.vel.x * 0.3, 0, -P.vel.z * 0.3);
    }
  }

  _fps(dt) {
    if (!this.fpsOn) return;
    this._fpsAcc = (this._fpsAcc || 0) + dt; this._fpsN = (this._fpsN || 0) + 1;
    if (this._fpsAcc >= 0.5) { this.el.fps.textContent = Math.round(this._fpsN / this._fpsAcc) + ' fps'; this._fpsAcc = 0; this._fpsN = 0; }
  }
  _musicState() {
    if (!this.audio.ctx) return;
    const want = ['intro', 'menu', 'editor'].includes(this.state) ? 'menu' : 'race-' + ((this.track && this.track.def.theme) || 'stadium');
    if (this.music.mode !== want) this.music.play(want);
  }
  _tutBlock() { const b = this.physics.groundBlock; if (b) this._tutMax = Math.max(this._tutMax || 0, b.idx); return this._tutMax || 0; }
  /* ---------- settings panel ---------- */
  _settingsUI() {
    const $ = this.$, I = this.input, A = this.audio;
    this.el.fps = $('fps');
    $('setTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; this._setTab(b.dataset.t); });
    this._setTab('controls');
    const tog = (id, f) => $(id).addEventListener('click', e => { e.stopPropagation(); f(); this._syncSettings(); });
    tog('btnAutoAcc', () => { I.autoAccel = !I.autoAccel; Store.set('apex.auto', I.autoAccel); this._syncButtons(); });
    tog('btnTilt', async () => { const ok = await I.setTilt(!I.tilt.on); if (!ok && !I.tilt.on) this._msg('Tilt steering is off (no motion sensor access)', 2); this._syncSettings(); });
    tog('btnTiltInv', () => { I.tilt.inv = !I.tilt.inv; Store.set('apex.tiltInv', I.tilt.inv); });
    tog('btnHaptics', () => { this.hapticsOn = !this.hapticsOn; Store.set('apex.haptics', this.hapticsOn); this.haptic(30); });
    tog('btnAssist', () => { this.assistOn = !this.assistOn; Store.set('apex.assist', this.assistOn); this.physics.assist = this.assistOn !== false; });
    tog('btnBloom', () => this.setBloom(!this.bloomOn));
    tog('btnGap', () => { this.gapOn = !this.gapOn; Store.set('apex.gap', this.gapOn); });
    tog('btnFps', () => { this.fpsOn = !this.fpsOn; Store.set('apex.fps', this.fpsOn); $('fps').classList.toggle('hidden', !this.fpsOn); });
    $('carCls').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); if (b.classList.contains('locked')) { this._msg(`Unlock with ${CAR_CLASSES[b.dataset.k].unlock} campaign medals`, 1.8); return; } this.setCar({ cls: b.dataset.k }); });
    $('livSw').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); this.setCar({ livery: b.dataset.id }); });
    $('numDn').addEventListener('click', e => { e.stopPropagation(); this.setCar({ num: ((this.carCfg.num + 97) % 99) + 1 }); });
    $('numUp').addEventListener('click', e => { e.stopPropagation(); this.setCar({ num: (this.carCfg.num % 99) + 1 }); });
    $('tiltSens').value = I.tilt.sens;
    $('tiltSens').addEventListener('input', e => { I.tilt.sens = +e.target.value; Store.set('apex.tiltSens', I.tilt.sens); this._syncSettings(); });
    for (const [id, k] of [['volMaster', 'master'], ['volMusic', 'music'], ['volSfx', 'sfx']]) {
      $(id).value = Math.round(A.vol[k] * 100);
      $(id).addEventListener('input', e => { A.setVolume(k, e.target.value / 100); this._syncSettings(); });
    }
    $('gfxPreset').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.setPreset(b.dataset.v); });
    $('wxSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; this.weather = b.dataset.v; Store.set('apex.weather', this.weather); this._resolveWeather(); if (this.state === 'running' || this.state === 'paused') this._msg('Grip changes from the next run', 1.6); this._syncSettings(); });
    $('todSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; this.todKey = b.dataset.v; Store.set('apex.tod', this.todKey); applyTod(this, this.todKey); this._applyFloods(); this._syncSettings(); });
    this.gapOn = Store.get('apex.gap', true) !== false; this.assistOn = Store.get('apex.assist', true) !== false; this.hapticsOn = Store.get('apex.haptics', true) !== false; this.fpsOn = !!Store.get('apex.fps', false); $('fps').classList.toggle('hidden', !this.fpsOn);
    this.gfx = Store.get('apex.gfx', 'balanced'); this._applyPresetRes();
    this._syncSettings();
  }
  _carUI() {
    const $ = this.$, c = this.carCfg, hex = n => '#' + n.toString(16).padStart(6, '0');
    $('carCls').innerHTML = CAR_KEYS.map(k => { const C = CAR_CLASSES[k], ok = this.carUnlocked(k);
      return `<button type="button" class="${k === c.cls ? 'on' : ''}${ok ? '' : ' locked'}" data-k="${k}"><b>${C.label}${ok ? '' : ' 🔒'}</b><small>${ok ? C.blurb : `Unlocks with ${C.unlock} campaign medals`}</small></button>`; }).join('');
    $('livSw').innerHTML = LIVERIES.map(l => `<button type="button" title="${l.label}" data-id="${l.id}" class="${l.id === c.livery ? 'on' : ''}" style="--p:${hex(l.p)};--s:${hex(l.s)};--a:${hex(l.a)}"><i></i></button>`).join('');
    $('numV').textContent = c.num;
  }
  _setTab(t) {
    this.$('setTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    document.querySelectorAll('#drawer .sset').forEach(s => s.classList.toggle('hidden', s.dataset.s !== t));
  }
  _syncSettings() {
    const $ = this.$, I = this.input, A = this.audio;
    $('btnAutoAcc').classList.toggle('active', I.autoAccel); $('btnTilt').classList.toggle('active', I.tilt.on);
    $('btnTiltInv').classList.toggle('active', I.tilt.inv); $('btnHaptics').classList.toggle('active', this.hapticsOn); $('btnFps').classList.toggle('active', this.fpsOn); $('btnGap').classList.toggle('active', this.gapOn); $('btnBloom').classList.toggle('active', this.bloomOn); $('btnAssist').classList.toggle('active', this.assistOn);
    $('tiltVal').textContent = I.tilt.sens + '°';
    $('volMasterV').textContent = Math.round(A.vol.master * 100) + '%'; $('volMusicV').textContent = Math.round(A.vol.music * 100) + '%'; $('volSfxV').textContent = Math.round(A.vol.sfx * 100) + '%';
    $('gfxPreset').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === this.gfx));
    $('todSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === this.todKey));
    $('wxSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === this.weather));
    document.body.classList.toggle('tilting', I.tilt.on);
    this._carUI();
  }
  // Presets: resolution budget, shadow map size, shadows and effects in one tap (individual toggles still work after).
  setPreset(p) {
    this.gfx = p; Store.set('apex.gfx', p);
    const cfg = { performance: [false, false, 1024], balanced: [true, true, 1024], quality: [true, true, 2048] }[p];
    this.setBloom(p === 'quality');
    const sh = this.sun.shadow; sh.mapSize.set(cfg[2], cfg[2]); if (sh.map) { sh.map.dispose(); sh.map = null; }
    this.setShadows(cfg[0]); this.setFx(cfg[1]); this._applyPresetRes(); this._syncSettings();
  }
  // with bloom on, pads render above white so they glow; without it they keep their plain texture colours
  _padGlow(on) { const M = this.A.M; for (const k of ['boost', 'turbo', 'engineOff', 'slowmo', 'resetPad']) if (M[k]) M[k].color.setScalar(on ? 1.9 : 1); }
  setBloom(on) { this._padGlow(on); this.bloomOn = on; Store.set('apex.bloom', on); this.bloom.set(on); this.bloom.strength(this.todName !== 'day'); this._syncSettings && this.$('btnBloom') && this.$('btnBloom').classList.toggle('active', on); }
  _applyPresetRes() {
    GameController.budget = { performance: [1.4e6, 1.25], balanced: [2.6e6, 1.75], quality: [3.8e6, 2] }[this.gfx] || [2.6e6, 1.75];
    this._resize();
  }
  /* ---------- HUD helpers ---------- */
  // Analogue dial (0-400 km/h, 270° sweep) with needle, speed arc, boost ring and the digital readout inside.
  _gauge(kmh, boost, turbo) {
    const v = Math.round(kmh), b = Math.round(boost * 40);
    if (v === this._gv && b === this._gb) return; this._gv = v; this._gb = b;
    const c = this.el.gauge, g = c.getContext('2d'), W = c.width, R = W / 2, max = 400, a0 = Math.PI * 0.75, sweep = Math.PI * 1.5;
    const ang = k => a0 + sweep * Math.min(1, k / max);
    g.clearRect(0, 0, W, W); g.save(); g.translate(R, R);
    g.beginPath(); g.arc(0, 0, R - 6, 0, Math.PI * 2); g.fillStyle = 'rgba(8,13,24,.42)'; g.fill();
    g.lineCap = 'round';
    g.beginPath(); g.arc(0, 0, R - 22, a0, a0 + sweep); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 10; g.stroke();
    const grd = g.createLinearGradient(-R, 0, R, 0); grd.addColorStop(0, '#29d3ff'); grd.addColorStop(0.7, '#7cf0ff'); grd.addColorStop(1, '#ff4d6d');
    if (kmh > 1) { g.beginPath(); g.arc(0, 0, R - 22, a0, ang(kmh)); g.strokeStyle = grd; g.lineWidth = 10; g.stroke(); }
    if (boost > 0) { g.beginPath(); g.arc(0, 0, R - 9, a0, a0 + sweep * boost); g.strokeStyle = turbo ? '#ff4fd8' : '#ffb21a'; g.lineWidth = 5; g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '700 22px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let k = 0; k <= max; k += 20) {
      const a = ang(k), big = k % 100 === 0, r1 = R - 34, r0 = r1 - (big ? 14 : 7);
      g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      g.strokeStyle = big ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.45)'; g.lineWidth = big ? 4 : 2; g.stroke();
      if (big) g.fillText(String(k / 100), Math.cos(a) * (r0 - 18), Math.sin(a) * (r0 - 18));
    }
    const na = ang(kmh);
    g.beginPath(); g.moveTo(-Math.cos(na) * 14, -Math.sin(na) * 14); g.lineTo(Math.cos(na) * (R - 40), Math.sin(na) * (R - 40));
    g.strokeStyle = '#ff3b3b'; g.lineWidth = 6; g.shadowColor = 'rgba(255,40,40,.7)'; g.shadowBlur = 10; g.stroke(); g.shadowBlur = 0;
    g.beginPath(); g.arc(0, 0, 10, 0, Math.PI * 2); g.fillStyle = '#e8ecf2'; g.fill();
    g.fillStyle = '#fff'; g.font = 'italic 900 52px ui-monospace,Menlo,monospace'; g.fillText(String(v), 0, R * 0.48);
    g.font = '700 16px system-ui'; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText('km/h', 0, R * 0.72);
    g.restore();
  }
  _set(el, txt, html) { if (el._t !== txt) { el._t = txt; if (html) el.innerHTML = txt; else el.textContent = txt; } }
  _msg(text, dur = 0) { this.el.msg.textContent = text; this.msgT = dur; }
  _count(text, go = false, dur = 0) { this.el.count.textContent = text; this.el.count.classList.toggle('go', go); this.countT = dur; }
  _delta(text, cls, dur) { const d = this.el.delta; d.textContent = text; d.className = cls ? 'show ' + cls : ''; this.deltaT = dur; }
  // Cap the drawing buffer at ~2.6 megapixels so big tablet screens keep their frame rate.
  static pixelRatio() { const [px, cap] = GameController.budget || [2.6e6, 1.75]; return Math.max(1, Math.min(window.devicePixelRatio || 1, cap, Math.sqrt(px / (innerWidth * innerHeight)))); }
  _resize() { this.renderer.setPixelRatio(GameController.pixelRatio()); this.renderer.setSize(innerWidth, innerHeight, false); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.fx && this.fx.resize(); this.bloom && this.bloom.resize(); }
  setShadows(on) {
    this.shadowsOn = on; Store.set('apex.shadows', on); this.renderer.shadowMap.enabled = on;
    this.scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
    this._syncButtons();
  }
  setFx(on) { this.fxOn = on; Store.set('apex.fx', on); this.fx.setEnabled(on); this._syncButtons(); }

  /* ---------- loop ---------- */
  frame(now) {
    requestAnimationFrame(this.frame);
    let dt = (now - this.last) / 1000; this.last = now; if (dt > 0.25) dt = 0.25; if (dt < 0) dt = 0;
    this.acc += dt; let n = 0;
    while (this.acc >= DT && n < 10) { this.step(); this.acc -= DT; n++; }
    if (n >= 10) this.acc = 0;
    this.render(dt, this.acc / DT);
  }
  render(dt, alpha) {
    if (this.state === 'editor') {
      this.editor.frame(dt); this.sky.material.uniforms.time.value += dt;
      this.ghostCar.root.visible = false; this.rivalCar.root.visible = false; this.shadow.visible = false;
      if (this.shadowsOn) { this.sun.target.position.set(this.editor.cam.tx, 0, this.editor.cam.tz); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 200); }
      this.bloom.render(); return;
    }
    this._fps(dt); this._musicState();
    if (this.state === 'paused') dt = 0; // freeze effects, sky and camera; the clock is frozen because step() idles
    this.tutorial.update(dt);
    const P = this.physics, T = this.tuning, active = this.state === 'running' || this.state === 'finished', replay = this.state === 'replay';
    if (!active) alpha = 0;
    let speed = P.vel.length();
    if (replay) speed = this._replayPose(dt);
    else { _pos.lerpVectors(P.prevPos, P.pos, alpha); _quat.slerpQuaternions(P.prevQuat, P.quat, alpha); }
    const car = this.car; car.root.position.copy(_pos); car.root.quaternion.copy(_quat);
    for (const w of car.wheels) { w.mesh.rotation.x = replay ? this.rp.spin : P.wheelSpin; if (w.front) w.pivot.rotation.y = replay ? 0 : -P.steerS * 0.42; }
    car.brakeMat.emissiveIntensity = !replay && P.braking ? 2.6 : 0.22;
    this._suspension(dt, replay);
    const g = this.track.query(_pos.x, _pos.z, _pos.y + 0.3, 0.3);
    if (g) {
      const hgt = Math.max(0, _pos.y - g.h);
      _fwd.set(0, 0, 1).applyQuaternion(_quat); _fwd.addScaledVector(g.n, -_fwd.dot(g.n)).normalize(); _l.crossVectors(g.n, _fwd).normalize();
      _m.makeBasis(_l, g.n, _fwd); this.shadow.quaternion.setFromRotationMatrix(_m);
      this.shadow.position.set(_pos.x, g.h + 0.04, _pos.z); const sc = 1 + hgt * 0.05; this.shadow.scale.set(sc, 1, sc);
      this.shadow.material.opacity = (this.shadowsOn ? 0.32 : 0.6) * clamp(1 - hgt / 12, 0.12, 1); this.shadow.visible = true;
    } else this.shadow.visible = false;
    // ghost
    const gc = this.ghostCar.root;
    if (this.ghostOn && this.ghost.playback && this.state !== 'intro' && !(replay && this.lastRun.isPB)) {
      const gt = replay ? this.rp.t : active ? (this.raceTicks + alpha) * DT : 0;
      if (this.ghost.sample(gt, _gp, _gq)) { gc.visible = true; gc.position.copy(_gp); gc.quaternion.copy(_gq); } else gc.visible = false;
    } else gc.visible = false;
    // rival ghost (from a shared code)
    const rc = this.rivalCar.root;
    if (this.ghostOn && this.rival && this.state !== 'intro') {
      const rt = replay ? this.rp.t : active ? (this.raceTicks + alpha) * DT : 0;
      if (this.rivalRec.sample(rt, _gp, _gq)) { rc.visible = true; rc.position.copy(_gp); rc.quaternion.copy(_gq); } else rc.visible = false;
    } else rc.visible = false;
    if (!replay) this._emitFx(dt, speed);
    this.fx.update(dt, speed * 3.6);
    // keep the shadow camera centred on the car
    if (this.shadowsOn) { this.sun.target.position.copy(_pos); this.sun.position.copy(_pos).addScaledVector(this.sunDir, 200); }
    if (replay) this._replayCamera(dt); else this._camera(dt);
    this.fx.applyShake(this.camera, dt); this.rainFx.update(dt, this.camera); this._animEnv(dt);
    this.A.T.turbo.offset.y = (this.A.T.turbo.offset.y - dt * 2.6) % 1;
    this.sky.material.uniforms.time.value += dt;
    this.A.T.seaN.offset.x = (this.A.T.seaN.offset.x + dt * 0.004) % 1; this.A.T.seaN.offset.y = (this.A.T.seaN.offset.y + dt * 0.0025) % 1;
    this.A.T.waterN.offset.x = (this.A.T.waterN.offset.x + dt * 0.05) % 1;
    this.A.T.boost.offset.y = (this.A.T.boost.offset.y - dt * 1.6) % 1;
    // HUD
    const raceT = replay ? Math.min(this.rp.t, this.lastRun.time) : this.state === 'running' ? (this.raceTicks + alpha) * DT : this.state === 'finished' ? this.finalTime : 0;
    this._set(this.el.timer, fmtTime(raceT));
    this._set(this.el.cp, (this.track.closed ? `LAP ${Math.min(this.lap, this.laps)}/${this.laps} · ` : '') + `CP ${this.nextCp}/${this.track.cpCount}`);
    this._gauge(speed * 3.6, replay ? 0 : Math.min(1, P.boostT / 1.6), P.boostMul > 1.2);
    const racing = this.state === 'running';
    if (racing !== this._racing) { this._racing = racing; document.body.classList.toggle('racing', racing); if (racing) this.$('tl').classList.remove('peek'); }
    // live gap to the PB ghost, refreshed ~10 times a second
    let gap = null;
    if (this.gapOn && this.state === 'running' && !this.trapT) { this._gapAcc = (this._gapAcc || 0) + dt; if (this._gapAcc > 0.1) { this._gapAcc = 0; this._gapV = this.liveGap.update(P.pos, raceT); } gap = this._gapV; }
    if ((gap != null) !== (this._gapShown != null)) this.el.gap.classList.toggle('hidden', gap == null);
    if (gap != null && gap !== this._gapShown) {
      const k = Math.max(-1, Math.min(1, gap / 2)), el = this.el.gapBar;
      el.style.width = Math.abs(k) * 50 + '%'; el.style.left = k < 0 ? (50 + k * 50) + '%' : '50%';
      el.className = gap <= 0 ? 'good' : 'bad'; this.el.gapTxt.textContent = fmtDelta(gap); this.el.gapTxt.className = gap <= 0 ? 'good' : 'bad';
    }
    this._gapShown = gap;
    // effect chips: engine off, slow-motion
    const effs = (P.engineOff ? '<span class="eo">ENGINE OFF</span>' : '') + (P.slowT > 0 ? `<span class="sm">SLOW-MO ${P.slowT.toFixed(1)}</span>` : '');
    this._set(this.el.effects, effs, true);
    if (this.deltaT > 0) { this.deltaT -= dt; if (this.deltaT <= 0) this.el.delta.classList.remove('show'); }
    if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) this.el.msg.textContent = ''; }
    if (this.countT > 0 && this.state !== 'countdown') { this.countT -= dt; if (this.countT <= 0) this._count(''); }
    if (replay) this.audio.update(speed / T.maxSpeed, speed > 5 ? 1 : 0, 0, true, true);
    else {
      const gb = P.groundBlock, surface = !gb ? 'grass' : P.onWater ? 'water' : gb.surface || 'road';
      const use = P.latA != null && P.latLimit ? P.latA / P.latLimit : 0;
      this.audio.update(Math.abs(P.vf) / T.maxSpeed, this.lastInp.throttle && !P.engineOff && this.state === 'running' ? 1 : 0, P.slip, P.grounded, this.state !== 'intro',
        { use, boost: P.boostT > 0 ? P.boostMul : 0, surface, speed: speed });
    }
    this.bloom.render();
  }
  /* Visual suspension: the body pitches under acceleration and braking, rolls in corners and bounces on
     landings (spring-damper per axis). The wheels stay planted; physics is unaffected. */
  _suspension(dt, replay) {
    const car = this.car, s = this._susp || (this._susp = { p: 0, pv: 0, r: 0, rv: 0, h: 0, hv: 0, vf: 0, yaw: 0, al: 0, lat: 0 });
    if (dt <= 0) return; dt = Math.min(dt, 0.1);
    const P = this.physics;
    let along = 0, lat = 0;
    if (!replay && P.grounded && !P.path) {
      along = (P.vf - s.vf) / dt; let dy = P.yaw - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); lat = P.vf * dy / dt;
      if (P.events.land > 1) s.hv -= Math.min(P.events.land, 25) * 0.05;
    }
    s.vf = P.vf; s.yaw = P.yaw;
    const k = 1 - Math.exp(-12 * dt); s.al += (clamp(along, -60, 40) - s.al) * k; s.lat += (clamp(lat, -90, 90) - s.lat) * k;
    // semi-implicit Euler in small substeps: stable at any frame rate
    const spring = (x, v, target, w, z) => { for (let n = Math.min(12, Math.ceil(dt / 0.008)), h = dt / n; n > 0; n--) { v += (w * w * (target - x) - 2 * z * w * v) * h; x += v * h; } return [x, v]; };
    [s.p, s.pv] = spring(s.p, s.pv, clamp(-s.al * 0.0011, -0.045, 0.06), 14, 0.55); // nose dips under braking, lifts under power
    [s.r, s.rv] = spring(s.r, s.rv, clamp(s.lat * 0.0007, -0.05, 0.05), 13, 0.5);   // lean out of the corner
    [s.h, s.hv] = spring(s.h, s.hv, 0, 16, 0.42);                                    // landing bounce
    if (!Number.isFinite(s.p + s.r + s.h)) { s.p = s.pv = s.r = s.rv = s.h = s.hv = 0; }
    s.p = clamp(s.p, -0.08, 0.1); s.r = clamp(s.r, -0.09, 0.09);
    s.h = clamp(s.h, -0.12, 0.08);
    car.body.rotation.x = s.p; car.body.rotation.z = s.r; car.body.position.y = car.lift + s.h;
  }
  // Onboard view from the driver's helmet: locked to the car's full orientation (pitch, roll, loops).
  _cockpit(dt) {
    const P = this.physics, T = this.tuning, cam = this.camera, spN = clamp(P.vel.length() / T.maxSpeed, 0, 1.4);
    _cp.set(0, 1.2, -0.15).applyQuaternion(_quat).add(_pos); cam.position.copy(_cp); // T-cam above the driver's head
    _q2.copy(_quat).multiply(_qflip);
    if (this.snapCam) cam.quaternion.copy(_q2); else cam.quaternion.slerp(_q2, 1 - Math.exp(-22 * dt));
    cam.rotateX(-0.075);
    const fovT = 78 + 18 * clamp(spN, 0, 1) + 6 * Math.min(1, P.boostT) * P.boostMul;
    this.fov = this.snapCam ? fovT : lerp(this.fov, fovT, 1 - Math.exp(-4 * dt));
    if (Math.abs(cam.fov - this.fov) > 0.01 || cam.near !== 0.05) { cam.fov = this.fov; cam.near = 0.05; cam.updateProjectionMatrix(); }
    this.sky.position.copy(cam.position); this.snapCam = false;
  }
  _camera(dt) {
    if (this.state === 'paused') return;
    if (this.state === 'intro' || this.state === 'menu') { // slow orbit around the car behind the splash screen
      const cam = this.camera; this.attractA += dt * 0.22;
      cam.position.set(_pos.x + Math.sin(this.attractA) * 9.5, _pos.y + 3.2, _pos.z + Math.cos(this.attractA) * 9.5);
      cam.up.set(0, 1, 0); cam.lookAt(_pos.x, _pos.y + 0.9, _pos.z);
      if (cam.fov !== 55 || cam.near !== 0.1) { cam.fov = 55; cam.near = 0.1; cam.updateProjectionMatrix(); }
      this.sky.position.copy(cam.position); this.car.helmet.visible = true; return;
    }
    const cockpit = this.camMode === 2 && this.state !== 'replay';
    this.car.helmet.visible = !cockpit;
    if (cockpit) { this._cockpit(dt); return; }
    if (this.camera.near !== 0.1) { this.camera.near = 0.1; this.camera.updateProjectionMatrix(); }
    const P = this.physics, T = this.tuning, cam = this.camera, close = this.camMode === 0;
    const spN = clamp(P.vel.length() / T.maxSpeed, 0, 1.4);
    const dist = (close ? 6.4 : 10.5) + spN * 1.2, height = close ? 2.3 : 4.1;
    _fwd.set(0, 0, 1).applyQuaternion(_quat); _fwd.y = 0;
    if (P.path && P.path.b.isLoop) _fwd.set(P.path.b.s, 0, P.path.b.c); // keep the camera steady through loops
    if (_fwd.lengthSq() < 1e-4) _fwd.set(Math.sin(P.yaw), 0, Math.cos(P.yaw)); _fwd.normalize();
    const hs = Math.hypot(P.vel.x, P.vel.z);
    if (hs > 8 && P.vf > 0 && !(P.path && P.path.b.isLoop)) { _vd.set(P.vel.x, 0, P.vel.z).normalize(); _fwd.lerp(_vd, 0.35).normalize(); }
    if (this.snapCam) this.camFwd.copy(_fwd); else this.camFwd.lerp(_fwd, 1 - Math.exp(-5 * dt)).normalize();
    _off.copy(this.camFwd).multiplyScalar(-dist);
    if (this.snapCam) { this.camOffset.copy(_off); this.camY = _pos.y + height; }
    else { this.camOffset.lerp(_off, 1 - Math.exp(-12 * dt)); this.camY = lerp(this.camY, _pos.y + height, 1 - Math.exp(-8 * dt)); }
    this.camY = Math.max(this.camY, _pos.y + 0.9);
    cam.position.set(_pos.x + this.camOffset.x, this.camY, _pos.z + this.camOffset.z);
    _tgt.set(_pos.x + this.camFwd.x * 3, _pos.y + 1.0, _pos.z + this.camFwd.z * 3);
    // When the car tilts far from upright (loops, wall-rides) blend into a chase camera locked to the car's own frame.
    _cu.set(0, 1, 0).applyQuaternion(_quat);
    const k = clamp((0.8 - _cu.y) / 0.5, 0, 1);
    this.camK = this.snapCam ? k : lerp(this.camK || 0, k, 1 - Math.exp(-6 * dt));
    _upv.set(0, 1, 0);
    if (this.camK > 0.001) {
      _cf.set(0, 0, 1).applyQuaternion(_quat);
      _cp.copy(_pos).addScaledVector(_cf, -dist).addScaledVector(_cu, height);
      cam.position.lerp(_cp, this.camK);
      _cp.copy(_pos).addScaledVector(_cf, 3).addScaledVector(_cu, 1.0); _tgt.lerp(_cp, this.camK);
      _upv.lerp(_cu, this.camK).normalize();
    }
    cam.up.copy(_upv); cam.lookAt(_tgt);
    const rollT = clamp(P.vl * 0.007, -0.1, 0.1);
    this.camRoll = this.snapCam ? rollT : lerp(this.camRoll, rollT, 1 - Math.exp(-4 * dt));
    cam.rotateZ(this.camRoll);
    const fovT = 65 + 23 * clamp(spN, 0, 1) + 7 * Math.min(1, P.boostT) * P.boostMul;
    this.fov = this.snapCam ? fovT : lerp(this.fov, fovT, 1 - Math.exp(-4 * dt));
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    this.sky.position.copy(cam.position);
    this.snapCam = false;
  }
}

