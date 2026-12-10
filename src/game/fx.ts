// Gameplay effects: pooled CPU particles (leaf bits, dust, shards, sparks, droplets), sword trail ribbon,
// and flame sprites for braziers / lanterns.
import * as THREE from 'three';
import { textures, plantUV } from '../art/textures';
import { G } from '../art/materials';
import { Rng } from '../core/noise';

const MAX = 700;
const rng = new Rng(99);

export type BitKind = 'leaf' | 'dust' | 'shard' | 'spark' | 'drop' | 'glow' | 'petal';

interface Bit {
  alive: boolean; kind: BitKind; life: number; max: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  size: number; rot: number; vr: number; r: number; g: number; b: number; grav: number; drag: number; ground: number;
}

/** Two instanced layers: alpha-tested textured bits (leaves, shards) and soft additive/blended sprites. */
export class Particles {
  group = new THREE.Group();
  private bits: Bit[] = [];
  private solid: THREE.Mesh;
  private soft: THREE.Mesh;
  private sPos = new Float32Array(MAX * 4); private sRot = new Float32Array(MAX * 4); private sCol = new Float32Array(MAX * 4); private sUv = new Float32Array(MAX * 4);
  private fPos = new Float32Array(MAX * 4); private fCol = new Float32Array(MAX * 4);
  private solidGeo: THREE.InstancedBufferGeometry;
  private softGeo: THREE.InstancedBufferGeometry;

  constructor() {
    for (let i = 0; i < MAX; i++) this.bits.push({ alive: false } as Bit);
    const quad = () => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      return g;
    };
    const sg = (this.solidGeo = quad());
    sg.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.sPos, 4).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('iRot', new THREE.InstancedBufferAttribute(this.sRot, 4).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('iCol', new THREE.InstancedBufferAttribute(this.sCol, 4).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('iUv', new THREE.InstancedBufferAttribute(this.sUv, 4).setUsage(THREE.DynamicDrawUsage));
    const T = textures();
    this.solid = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      uniforms: { tMap: { value: T.plants } },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
attribute vec4 iPos; attribute vec4 iRot; attribute vec4 iCol; attribute vec4 iUv;
varying vec2 vUv; varying vec4 vCol;
void main() {
  float a = iRot.x, b = iRot.y;
  vec3 ax = normalize(vec3(cos(a), 0.5 * sin(b), sin(a)));
  vec3 ay = normalize(cross(ax, vec3(sin(b), cos(b), 0.25)));
  vec3 wp = iPos.xyz + (ax * position.x + ay * position.y) * iPos.w;
  vUv = iUv.xy + uv * iUv.zw; vCol = iCol;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D tMap; varying vec2 vUv; varying vec4 vCol;
void main() {
  vec4 t = vCol.a > 1.5 ? vec4(1.0, 1.0, 1.0, step(abs(vUv.x - 0.5) + abs(vUv.y - 0.5) * 0.8, 0.42)) : texture2D(tMap, vUv);
  if (t.a < 0.4) discard;
  gl_FragColor = vec4(t.rgb * vCol.rgb, 1.0);
}`,
    }));
    const fg = (this.softGeo = quad());
    fg.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.fPos, 4).setUsage(THREE.DynamicDrawUsage));
    fg.setAttribute('iCol', new THREE.InstancedBufferAttribute(this.fCol, 4).setUsage(THREE.DynamicDrawUsage));
    this.soft = new THREE.Mesh(fg, new THREE.ShaderMaterial({
      uniforms: { tMap: { value: T.particle } },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
attribute vec4 iPos; attribute vec4 iCol; varying vec2 vUv; varying vec4 vCol;
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vUv = uv; vCol = iCol;
  gl_Position = projectionMatrix * viewMatrix * vec4(iPos.xyz + (right * position.x + up * position.y) * iPos.w, 1.0);
}`,
      // premultiplied: a = 1 → normal blend (dust), a = 0 → additive (sparks, glows)
      fragmentShader: /* glsl */ `
uniform sampler2D tMap; varying vec2 vUv; varying vec4 vCol;
void main() { float a = texture2D(tMap, vUv).a; gl_FragColor = vec4(vCol.rgb * a, a * vCol.a); }`,
    }));
    for (const m of [this.solid, this.soft]) { m.frustumCulled = false; this.group.add(m); }
    this.solid.renderOrder = 3;
    this.soft.renderOrder = 10;
  }

  private spawn(): Bit | null {
    for (const b of this.bits) if (!b.alive) return b;
    return null;
  }

  /** Emit a burst. dir biases the spray; spread is the cone width (0..1). */
  burst(kind: BitKind, x: number, y: number, z: number, count: number, opts: { speed?: number; up?: number; dirX?: number; dirZ?: number; spread?: number; color?: THREE.Color | number; size?: number; life?: number; ground?: number } = {}) {
    const col = opts.color instanceof THREE.Color ? opts.color : new THREE.Color(opts.color ?? 0xffffff);
    for (let i = 0; i < count; i++) {
      const b = this.spawn();
      if (!b) return;
      const a = rng.range(0, Math.PI * 2);
      const sp = (opts.speed ?? 2) * rng.range(0.4, 1.0);
      const spread = opts.spread ?? 1;
      b.alive = true; b.kind = kind;
      b.x = x + rng.range(-0.1, 0.1); b.y = y + rng.range(-0.05, 0.1); b.z = z + rng.range(-0.1, 0.1);
      b.vx = Math.cos(a) * sp * spread + (opts.dirX ?? 0) * sp;
      b.vz = Math.sin(a) * sp * spread + (opts.dirZ ?? 0) * sp;
      b.vy = (opts.up ?? 2) * rng.range(0.5, 1.1);
      b.rot = rng.range(0, 6.28); b.vr = rng.range(-9, 9);
      const k = rng.range(0.8, 1.15);
      b.r = col.r * k; b.g = col.g * k; b.b = col.b * k;
      b.ground = opts.ground ?? y - 0.4;
      switch (kind) {
        case 'leaf': b.size = (opts.size ?? 0.16) * rng.range(0.7, 1.3); b.max = (opts.life ?? 1.1) * rng.range(0.7, 1.2); b.grav = 3.2; b.drag = 2.4; break;
        case 'petal': b.size = (opts.size ?? 0.1) * rng.range(0.7, 1.3); b.max = (opts.life ?? 1.6) * rng.range(0.7, 1.2); b.grav = 1.4; b.drag = 2.6; break;
        case 'shard': b.size = (opts.size ?? 0.13) * rng.range(0.6, 1.4); b.max = (opts.life ?? 0.9) * rng.range(0.8, 1.2); b.grav = 12; b.drag = 0.6; break;
        case 'dust': b.size = (opts.size ?? 0.3) * rng.range(0.7, 1.3); b.max = (opts.life ?? 0.55) * rng.range(0.7, 1.3); b.grav = -0.3; b.drag = 3.5; break;
        case 'spark': b.size = (opts.size ?? 0.09) * rng.range(0.6, 1.3); b.max = (opts.life ?? 0.35) * rng.range(0.6, 1.3); b.grav = 5; b.drag = 1.5; break;
        case 'drop': b.size = (opts.size ?? 0.07) * rng.range(0.6, 1.3); b.max = (opts.life ?? 0.55) * rng.range(0.7, 1.2); b.grav = 11; b.drag = 0.4; break;
        case 'glow': b.size = (opts.size ?? 0.16) * rng.range(0.6, 1.4); b.max = (opts.life ?? 1.2) * rng.range(0.7, 1.3); b.grav = -1.2; b.drag = 1.8; break;
      }
      b.life = b.max;
    }
  }

  update(dt: number) {
    let ns = 0, nf = 0;
    const leafUV = plantUV('leafGreen'), petalUV = plantUV('petal');
    for (const b of this.bits) {
      if (!b.alive) continue;
      b.life -= dt;
      if (b.life <= 0) { b.alive = false; continue; }
      const d = Math.exp(-b.drag * dt);
      b.vx *= d; b.vz *= d; b.vy = b.vy * (b.kind === 'dust' || b.kind === 'glow' ? d : 1) - b.grav * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.kind === 'leaf' || b.kind === 'petal') { b.x += Math.sin(b.rot + b.life * 6) * dt * 0.6; b.vy = Math.max(b.vy, -1.2); }
      if (b.y < b.ground && (b.kind === 'shard' || b.kind === 'drop')) { b.y = b.ground; b.vy *= -0.35; b.vx *= 0.6; b.vz *= 0.6; b.vr *= 0.5; }
      b.rot += b.vr * dt;
      const t = b.life / b.max;
      if (b.kind === 'leaf' || b.kind === 'shard' || b.kind === 'petal') {
        const o = ns * 4;
        this.sPos[o] = b.x; this.sPos[o + 1] = b.y; this.sPos[o + 2] = b.z; this.sPos[o + 3] = b.size * Math.min(1, t * 4);
        this.sRot[o] = b.rot; this.sRot[o + 1] = b.rot * 0.7;
        this.sCol[o] = b.r; this.sCol[o + 1] = b.g; this.sCol[o + 2] = b.b; this.sCol[o + 3] = b.kind === 'shard' ? 2 : 1;
        const uv = b.kind === 'petal' ? petalUV : leafUV;
        this.sUv[o] = uv[0]; this.sUv[o + 1] = uv[1]; this.sUv[o + 2] = uv[2] - uv[0]; this.sUv[o + 3] = uv[3] - uv[1];
        ns++;
      } else {
        const o = nf * 4;
        const grow = b.kind === 'dust' ? 1 + (1 - t) * 1.6 : 1;
        this.fPos[o] = b.x; this.fPos[o + 1] = b.y; this.fPos[o + 2] = b.z; this.fPos[o + 3] = b.size * grow;
        const fade = b.kind === 'dust' ? t * 0.5 : Math.min(1, t * 2.5);
        const additive = b.kind === 'spark' || b.kind === 'glow';
        const boost = additive ? 2.2 : 1;
        this.fCol[o] = b.r * fade * boost; this.fCol[o + 1] = b.g * fade * boost; this.fCol[o + 2] = b.b * fade * boost; this.fCol[o + 3] = additive ? 0 : fade;
        nf++;
      }
    }
    this.solidGeo.instanceCount = ns;
    this.softGeo.instanceCount = nf;
    for (const n of ['iPos', 'iRot', 'iCol', 'iUv']) (this.solidGeo.attributes[n] as THREE.InstancedBufferAttribute).needsUpdate = true;
    for (const n of ['iPos', 'iCol']) (this.softGeo.attributes[n] as THREE.InstancedBufferAttribute).needsUpdate = true;
  }
}

/** Ribbon that follows the sword tip for a few frames → readable slash arcs. */
export class SwordTrail {
  mesh: THREE.Mesh;
  private N = 18;
  private pts: Array<{ a: THREE.Vector3; b: THREE.Vector3; t: number }> = [];
  private pos: Float32Array;
  private alpha: Float32Array;
  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 2 * 3);
    this.alpha = new Float32Array(this.N * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < this.N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(1.0, 0.96, 0.8) } },
      vertexShader: `attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor * vA * vA * 1.4, 1.0); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
  }
  /** Feed blade base/tip each frame while swinging; call with active=false otherwise. */
  update(dt: number, base: THREE.Vector3, tip: THREE.Vector3, active: boolean) {
    for (const p of this.pts) p.t -= dt * 5.5;
    while (this.pts.length && this.pts[0].t <= 0) this.pts.shift();
    if (active) {
      this.pts.push({ a: base.clone(), b: tip.clone(), t: 1 });
      if (this.pts.length > this.N) this.pts.shift();
    }
    const n = this.pts.length;
    for (let i = 0; i < this.N; i++) {
      const p = this.pts[Math.min(i, n - 1)];
      const o = i * 6;
      if (!p) { this.pos.fill(0, o, o + 6); this.alpha[i * 2] = this.alpha[i * 2 + 1] = 0; continue; }
      // inner edge sits part-way along the blade so the arc is a crescent
      this.pos[o] = p.a.x + (p.b.x - p.a.x) * 0.45; this.pos[o + 1] = p.a.y + (p.b.y - p.a.y) * 0.45; this.pos[o + 2] = p.a.z + (p.b.z - p.a.z) * 0.45;
      this.pos[o + 3] = p.b.x; this.pos[o + 4] = p.b.y; this.pos[o + 5] = p.b.z;
      const a = i < n ? Math.max(0, p.t) : 0;
      this.alpha[i * 2] = 0; this.alpha[i * 2 + 1] = a;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.alpha.needsUpdate = true;
    this.mesh.visible = n > 1;
  }
}

/** Little animated flame (two crossed additive cards) for braziers and lanterns. */
export function makeFlame(scale = 1): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  const P: number[] = [], U: number[] = [], I: number[] = [];
  for (let k = 0; k < 2; k++) {
    const c = Math.cos(k * Math.PI / 2), s = Math.sin(k * Math.PI / 2);
    const o = P.length / 3;
    P.push(-0.5 * c, 0, -0.5 * s, 0.5 * c, 0, 0.5 * s, 0.5 * c, 1, 0.5 * s, -0.5 * c, 1, -0.5 * s);
    U.push(0, 0, 1, 0, 1, 1, 0, 1);
    I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { uTime: G.uTime, uNoiseTex: G.uNoiseTex, uLit: { value: 1 }, uSeed: { value: Math.random() * 10 }, uTint: { value: new THREE.Color(1, 0.55, 0.16) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; uniform float uTime; uniform float uSeed; void main(){ vUv = uv; vec3 p = position; p.x += sin(uTime * 9.0 + uSeed + p.y * 4.0) * 0.06 * p.y; p.z += cos(uTime * 7.0 + uSeed) * 0.05 * p.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying vec2 vUv; uniform sampler2D uNoiseTex; uniform float uTime, uLit, uSeed; uniform vec3 uTint;
      void main(){
        float n = texture2D(uNoiseTex, vec2(vUv.x * 0.6 + uSeed, vUv.y * 0.5 - uTime * 0.9)).r;
        float n2 = texture2D(uNoiseTex, vec2(vUv.x * 1.3 - uSeed, vUv.y * 1.1 - uTime * 1.6)).g;
        float w = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float shape = w * (1.0 - vUv.y) * 1.6 + (n * 0.7 + n2 * 0.5 - 0.6) * (0.4 + vUv.y);
        float a = smoothstep(0.25, 0.7, shape) * uLit;
        vec3 c = mix(uTint, vec3(1.0, 0.92, 0.6), smoothstep(0.5, 1.1, shape)) * 2.6;
        gl_FragColor = vec4(c * a, 1.0);
      }`,
  }));
  m.scale.set(0.5 * scale, 0.8 * scale, 0.5 * scale);
  m.renderOrder = 10;
  return m;
}
