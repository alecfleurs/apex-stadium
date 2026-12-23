import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/* ===================== Bloom =====================
   Glow around anything brighter than white in the HDR buffer: lamps, headlights, lit windows, boost and
   turbo pads, effect pads. The bloom runs at half resolution; created only when switched on. */
export class Bloom {
  constructor(renderer, scene, camera) {
    this.r = renderer; this.scene = scene; this.camera = camera; this.on = false; this.c = null;
  }
  _make() {
    const r = this.r, s0 = r.getDrawingBufferSize(new THREE.Vector2());
    // multisampled HDR target keeps the edges antialiased (the canvas MSAA is bypassed by the composer)
    const c = this.c = new EffectComposer(r, new THREE.WebGLRenderTarget(s0.x, s0.y, { type: THREE.HalfFloatType, samples: 4 }));
    c.addPass(new RenderPass(this.scene, this.camera));
    const s = r.getSize(new THREE.Vector2());
    this.pass = new UnrealBloomPass(new THREE.Vector2(s.x / 2, s.y / 2), 0.6, 0.45, 0.92);
    c.addPass(this.pass); c.addPass(new OutputPass());
    this.resize();
  }
  set(on) { this.on = on; if (on && !this.c) this._make(); }
  // night needs more glow: lamps are the only bright things in the frame
  strength(night) { if (this.pass) { this.pass.strength = night ? 0.8 : 0.45; this.pass.threshold = night ? 1.0 : 1.15; } /* plain white (1.0) never blooms */ }
  resize() { if (!this.c) return; const s = this.r.getSize(new THREE.Vector2()); this.c.setPixelRatio(this.r.getPixelRatio()); this.c.setSize(s.x, s.y); }
  render() { if (this.on && this.c) this.c.render(); else this.r.render(this.scene, this.camera); }
}
