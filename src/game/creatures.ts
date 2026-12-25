// Creatures: ambient animals and the blight-touched enemies of the valley.
// Every creature is ONE rigid-skinned mesh per material (bones animated in code), so a hen costs a single
// draw call. Forms are sculpted from blobs / lathes / tubes, painted with vertex colours and wrapped in a
// felt-like detail texture so they read as hand-made miniatures rather than plastic toys.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blob, tube, lathe as rawLathe, softBox, card, paint, shade, wobble, xform, merge, prep, setAux } from '../core/geo';
import { Rng, clamp, lerp, smoothstep, hash3, fbm3 } from '../core/noise';
import { textures, leafUV } from '../art/textures';
import { surfMat, mats } from '../art/materials';
import { PAL } from '../art/style';

export interface CreatureInput {
  dt: number;
  time: number;
  /** horizontal speed in m/s (drives gait cycles) */
  speed: number;
  state: string;
  /** seconds in state for looping states, 0..1 progress for one-shot states (see per-creature docs) */
  stateT: number;
}

export class Creature {
  /** Guardian only: fired when a foot lands during 'walk'. */
  onStomp?: () => void;
  constructor(
    public group: THREE.Group,
    public radius: number,
    public height: number,
    private fn: (i: CreatureInput) => void,
    private flashMats: THREE.MeshStandardMaterial[] = [],
  ) {}
  update(i: CreatureInput): void {
    this.fn(i);
  }
  /** Hit flash 0..1 (enemies). */
  setFlash(a: number): void {
    for (const m of this.flashMats) m.emissive.setRGB(a * 0.9, a * 0.85, a * 0.7);
  }
}

// ---------------------------------------------------------------- helpers

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
export const ease = (t: number) => t * t * (3 - 2 * t);
export const sat = (t: number) => clamp(t, 0, 1);
/** frame-rate independent damping factor */
export const kd = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** 0→1→0 bump over [a,b] */
export const bump = (t: number, a: number, b: number) => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));
/** remap t from [a,b] to 0..1 clamped */
export const seg = (t: number, a: number, b: number) => sat((t - a) / (b - a));

export function rotTo(o: THREE.Object3D, x: number, y: number, z: number, a: number) {
  o.rotation.x += (x - o.rotation.x) * a;
  o.rotation.y += (y - o.rotation.y) * a;
  o.rotation.z += (z - o.rotation.z) * a;
}
export function posTo(o: THREE.Object3D, dx: number, dy: number, dz: number, a: number) {
  const r = o.userData.rest as THREE.Vector3;
  o.position.x += (r.x + dx - o.position.x) * a;
  o.position.y += (r.y + dy - o.position.y) * a;
  o.position.z += (r.z + dz - o.position.z) * a;
}
export function sclTo(o: THREE.Object3D, x: number, y: number, z: number, a: number) {
  o.scale.x += (x - o.scale.x) * a;
  o.scale.y += (y - o.scale.y) * a;
  o.scale.z += (z - o.scale.z) * a;
}

/** Colour scaled up a little: the felt detail texture multiplies albedo by ≈0.7. */
export const C = (hex: number, k = 1.2) => new THREE.Color(hex).multiplyScalar(k);
const _c = new THREE.Color();

export function sculpt(g: THREE.BufferGeometry, fn: (p: THREE.Vector3) => void): THREE.BufferGeometry {
  const pos = g.attributes.position;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    fn(p);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}
/** lathe with the seam welded (the shared helper keeps UV-split seam vertices, which shows as a crease once sculpted) */
export function lathe(profile: Array<[number, number]>, segs = 16, wob = 0, seed = 0): THREE.BufferGeometry {
  const g = rawLathe(profile, segs);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const out = mergeVertices(g, 1e-4);
  out.computeVertexNormals();
  if (wob > 0) wobble(out, wob, 1.5, seed);
  return out;
}
export const ball = (r: number, detail = 2, sx = 1, sy = 1, sz = 1) => blob(r, detail, sx, sy, sz);
export const at = xform;
/** limb through points with radii, capped */
export const limb = (pts: Array<[number, number, number]>, radii: number[], radial = 6) =>
  tube(pts.map((p) => V(p[0], p[1], p[2])), radii, { radial, capStart: true, capEnd: true });
/** cone pointing +Y with base at origin */
function cone(r: number, h: number, segs = 6): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, segs, 1, false);
  g.translate(0, h / 2, 0);
  g.deleteAttribute('uv');
  return g;
}
/** Flat pointed feather / ear / leaf shape lying in the XY plane, growing along +Y, curling toward +Z. */
function feather(len: number, wid: number, curve = 0.2, segs = 4, baseW = 0.45): THREE.BufferGeometry {
  const P: number[] = [], I: number[] = [];
  for (let j = 0; j <= segs; j++) {
    const t = j / segs;
    const w = wid * 0.5 * Math.sin(Math.PI * Math.min(1, t * (1 - baseW * 0.33) + baseW * 0.33)) * (j === segs ? 0.12 : 1);
    const y = t * len, z = curve * t * t * len;
    P.push(-w, y, z, 0, y, z + wid * 0.12 * (1 - t), w, y, z);
  }
  for (let j = 0; j < segs; j++) {
    const a = j * 3, b = a + 3;
    I.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** vertical gradient paint with optional extra per-vertex tweak */
export function grad(g: THREE.BufferGeometry, lo: THREE.Color, hi: THREE.Color, y0: number, y1: number, extra?: (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => void) {
  g.computeVertexNormals();
  return paint(g, (p, n, c) => {
    c.copy(lo).lerp(hi, smoothstep(y0, y1, p.y));
    c.multiplyScalar(0.82 + 0.18 * sat(n.y * 0.6 + 0.6)); // soft baked sky occlusion
    extra?.(p, n, c);
  });
}
export const solid = (g: THREE.BufferGeometry, col: THREE.Color) => paint(g, col);

type SkinFn = (p: THREE.Vector3) => [number, number, number];

/** Tiny rigid-skinning rig builder. Bones are declared in model space (bind pose, facing +Z). */
export class Rig {
  root = new THREE.Group();
  bones: THREE.Bone[] = [];
  b: Record<string, THREE.Bone> = {};
  abs: Record<string, THREE.Vector3> = {};
  meshes: THREE.SkinnedMesh[] = [];
  private parts = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; skins: Array<number | SkinFn> }>();

  bone(name: string, parent: string | null, x: number, y: number, z: number): THREE.Bone {
    const bone = new THREE.Bone();
    bone.name = name;
    const a = V(x, y, z);
    this.abs[name] = a;
    if (parent) {
      bone.position.copy(a).sub(this.abs[parent]);
      this.b[parent].add(bone);
    } else {
      bone.position.copy(a);
      this.root.add(bone);
    }
    bone.userData.rest = bone.position.clone();
    bone.userData.index = this.bones.length;
    this.bones.push(bone);
    this.b[name] = bone;
    return bone;
  }
  idx(name: string): number {
    return this.b[name].userData.index as number;
  }
  /** skin function blending bone a→b along an axis between two coordinates */
  blend(a: string, b: string, axis: 'x' | 'y' | 'z', from: number, to: number): SkinFn {
    const ia = this.idx(a), ib = this.idx(b);
    return (p) => [ia, ib, smoothstep(from, to, p[axis])];
  }
  add(mat: THREE.Material, geo: THREE.BufferGeometry, skin: string | SkinFn): this {
    prep(geo);
    let part = this.parts.get(mat);
    if (!part) this.parts.set(mat, (part = { geos: [], skins: [] }));
    part.geos.push(geo);
    part.skins.push(typeof skin === 'string' ? this.idx(skin) : skin);
    return this;
  }
  /** attach a plain (non-skinned) object to a bone at a model-space position */
  attach<T extends THREE.Object3D>(boneName: string, obj: T, x: number, y: number, z: number): T {
    obj.position.set(x, y, z).sub(this.abs[boneName]);
    this.b[boneName].add(obj);
    return obj;
  }
  build(height: number): THREE.Group {
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);
    const p = new THREE.Vector3();
    for (const [mat, part] of this.parts) {
      const geo = merge(part.geos);
      const n = geo.attributes.position.count;
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      let o = 0;
      part.geos.forEach((g, gi) => {
        const cnt = g.attributes.position.count;
        const s = part.skins[gi];
        for (let i = 0; i < cnt; i++, o++) {
          if (typeof s === 'number') {
            si[o * 4] = s;
            sw[o * 4] = 1;
          } else {
            const r = s(p.fromBufferAttribute(g.attributes.position, i));
            si[o * 4] = r[0];
            si[o * 4 + 1] = r[1];
            sw[o * 4] = 1 - r[2];
            sw[o * 4 + 1] = r[2];
          }
        }
      });
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      geo.boundingSphere = new THREE.Sphere(V(0, height * 0.5, 0), height * 1.6 + 0.6);
      const mesh = new THREE.SkinnedMesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.bind(skeleton, new THREE.Matrix4());
      this.root.add(mesh);
      this.meshes.push(mesh);
    }
    return this.root;
  }
}

let _felt: THREE.MeshStandardMaterial | null = null;
/** Shared matte felt/feather material for all ambient animals (one program, one material). */
function felt(): THREE.MeshStandardMaterial {
  if (_felt) return _felt;
  _felt = surfMat({ tex: textures().cloth, scale: 5.5, rough: 0.97, roughVar: 0.08, bump: 0.4, side: THREE.DoubleSide, envIntensity: 0.3 });
  return _felt;
}
const INK = C(0x1a1614, 1);

/** discrete "look around" helper: snaps to a new random target every so often (birds / hens move like this) */
function looker(rng: Rng, range = 0.9, tMin = 0.5, tMax = 2.2) {
  let target = 0, timer = 0, tilt = 0;
  return (dt: number) => {
    timer -= dt;
    if (timer <= 0) {
      timer = rng.range(tMin, tMax);
      target = rng.range(-range, range);
      tilt = rng.range(-0.25, 0.25);
    }
    return [target, tilt] as [number, number];
  };
}

// ---------------------------------------------------------------- chicken

const HEN_VARIANTS = [
  { body: 0xf3ecdd, belly: 0xfff8ea, neck: 0xf6efe2, tail: 0xe2d6c0, tip: 0xcfc2aa, speck: 0 },
  { body: 0x9a5a3a, belly: 0xb98a5e, neck: 0xc79a62, tail: 0x3d322e, tip: 0x2b3530, speck: 0 },
  { body: 0xb9b3a8, belly: 0xe2dccf, neck: 0xd9d2c4, tail: 0x5a534c, tip: 0x38332f, speck: 1 },
];

/**
 * Plump village hen (≈0.46 m tall). variant 0 white, 1 russet, 2 speckled grey.
 * States: 'idle' (looks about, occasional ruffle), 'walk' (head-bob gait, uses speed), 'peck' (stateT seconds, pecks
 * at the ground repeatedly), 'flee' (flapping run, uses speed).
 */
export function createChicken(variant = 0): Creature {
  const v = HEN_VARIANTS[((variant % 3) + 3) % 3];
  const rng = new Rng(101 + variant * 17);
  const rig = new Rig();
  const m = felt();
  rig.bone('body', null, 0, 0.21, 0);
  rig.bone('head', 'body', 0, 0.3, 0.085);
  rig.bone('tail', 'body', 0, 0.3, -0.13);
  rig.bone('wingL', 'body', 0.1, 0.31, 0.04);
  rig.bone('wingR', 'body', -0.1, 0.31, 0.04);
  rig.bone('legL', 'body', 0.055, 0.135, 0);
  rig.bone('legR', 'body', -0.055, 0.135, 0);

  const cBody = C(v.body), cBelly = C(v.belly), cNeck = C(v.neck), cTail = C(v.tail), cTip = C(v.tip);
  const speck = (p: THREE.Vector3, c: THREE.Color) => {
    if (v.speck) c.multiplyScalar(1 - 0.5 * smoothstep(0.5, 0.62, fbm3(p.x * 34, p.y * 34, p.z * 34, 2, 3)));
  };
  // body: teardrop, deep chest, back sweeping up into the tail
  const body = sculpt(ball(0.16, 2, 0.9, 0.86, 1.12), (p) => {
    p.y += 0.075 * smoothstep(0.02, -0.19, p.z) + 0.02 * smoothstep(0.05, 0.18, p.z);
    p.x *= 1 - 0.3 * smoothstep(-0.05, -0.19, p.z);
    if (p.y < 0) p.y *= 0.9;
  });
  at(body, 0, 0.235, 0);
  grad(body, cBelly, cBody, 0.1, 0.27, (p, n, c) => {
    c.lerp(cNeck, smoothstep(0.02, 0.16, p.z) * smoothstep(0.2, 0.34, p.y) * 0.8);
    c.lerp(cTail, smoothstep(-0.08, -0.2, p.z) * 0.7);
    speck(p, c);
  });
  rig.add(m, body, 'body');
  // neck + head
  const neck = limb([[0, 0.27, 0.07], [0, 0.34, 0.105], [0, 0.39, 0.13]], [0.085, 0.066, 0.058], 8);
  grad(neck, cNeck, cNeck, 0, 1, (p, n, c) => speck(p, c));
  rig.add(m, neck, rig.blend('body', 'head', 'y', 0.27, 0.34));
  const head = sculpt(ball(0.066, 2, 0.92, 1, 1.05), (p) => { p.z += 0.012 * smoothstep(0, 0.06, p.z); });
  at(head, 0, 0.415, 0.145);
  grad(head, cNeck, cNeck.clone().lerp(cBody, 0.3), 0.36, 0.46);
  rig.add(m, head, 'head');
  rig.add(m, solid(at(cone(0.024, 0.055, 6), 0, 0.408, 0.2, Math.PI / 2 + 0.12, 0, 0, 1, 1, 0.8), C(0xe8a23a)), 'head');
  const comb = C(0xc93f30);
  for (const [z, y, r] of [[0.185, 0.468, 0.02], [0.155, 0.487, 0.026], [0.122, 0.482, 0.023], [0.095, 0.466, 0.017]] as const)
    rig.add(m, solid(at(ball(r, 0, 0.42, 1.15, 1), 0, y, z), comb), 'head');
  rig.add(m, solid(at(ball(0.017, 0, 0.6, 1.5, 0.8), 0.012, 0.365, 0.192), comb), 'head');
  rig.add(m, solid(at(ball(0.017, 0, 0.6, 1.5, 0.8), -0.012, 0.365, 0.192), comb), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.011, 1), s * 0.05, 0.425, 0.172), INK), 'head');
    rig.add(m, solid(at(ball(0.02, 0, 0.3, 1, 1), s * 0.048, 0.4, 0.165), comb.clone().multiplyScalar(0.9)), 'head');
  }
  // tail fan
  for (let i = 0; i < 6; i++) {
    const t = i / 5 - 0.5;
    const f = feather(0.17 + (0.5 - Math.abs(t)) * 0.08, 0.075, -0.25, 4);
    grad(f, cTail, cTip, 0.02, 0.16);
    at(f, t * 0.06, 0.3, -0.15, -0.55 - Math.abs(t) * 0.5, 0, -t * 0.9);
    rig.add(m, f, 'tail');
  }
  // wings
  for (const s of [-1, 1]) {
    const name = s > 0 ? 'wingL' : 'wingR';
    const w = sculpt(ball(0.1, 1, 0.28, 0.72, 1.15), (p) => { p.y -= 0.03 * smoothstep(0, -0.11, p.z); });
    at(w, s * 0.128, 0.245, -0.015, 0, 0, s * -0.12);
    grad(w, cBody.clone().multiplyScalar(0.92), cBody.clone().lerp(cTail, 0.25), 0.16, 0.32, (p, n, c) => { c.lerp(cTail, smoothstep(-0.02, -0.13, p.z) * 0.8); speck(p, c); });
    rig.add(m, w, name);
    for (let i = 0; i < 3; i++) {
      const f = feather(0.11, 0.05, 0.1, 3);
      grad(f, cTail, cTip, 0, 0.1);
      at(f, s * 0.138, 0.235 - i * 0.03, -0.07, -Math.PI / 2 - 0.25 + i * 0.22, 0, s * 0.1);
      rig.add(m, f, name);
    }
  }
  // legs
  const cLeg = C(0xd9a441);
  for (const s of [-1, 1]) {
    const name = s > 0 ? 'legL' : 'legR';
    const x = s * 0.055;
    rig.add(m, solid(at(ball(0.045, 0, 0.9, 1.1, 1), x, 0.135, 0), cBelly), 'body');
    rig.add(m, solid(limb([[x, 0.13, 0], [x, 0.07, -0.006], [x, 0.014, 0.004]], [0.014, 0.011, 0.012], 5), cLeg), name);
    for (const [dx, dz] of [[0, 0.062], [0.032, 0.048], [-0.032, 0.048], [0, -0.03]] as const)
      rig.add(m, solid(limb([[x, 0.014, 0.004], [x + dx, 0.006, 0.004 + dz]], [0.011, 0.005], 4), cLeg), name);
  }
  const group = rig.build(0.5);
  const { body: B, head: H, tail: Tl, wingL, wingR, legL, legR } = rig.b;
  const look = looker(rng, 0.8, 0.35, 1.6);
  let phase = rng.range(0, 6), ruffle = 0, ruffleT = rng.range(3, 9);
  return new Creature(group, 0.2, 0.48, ({ dt, time, speed, state, stateT }) => {
    const a = kd(18, dt), fast = kd(34, dt);
    const flee = state === 'flee';
    const moving = speed > 0.05 && (state === 'walk' || flee);
    if (moving) phase += dt * (5 + speed * (flee ? 7 : 10));
    const sw = moving ? (flee ? 0.95 : 0.6) : 0;
    rotTo(legL, Math.sin(phase) * sw, 0, 0, a);
    rotTo(legR, -Math.sin(phase) * sw, 0, 0, a);
    let pitch = flee ? 0.32 : 0, drop = 0, hx = 0, hy = 0, hz = 0, headZ = 0;
    const [ly, lt] = look(dt);
    if (state === 'peck') {
      const c = (stateT * 1.9) % 1.6;
      const d = c < 0.9 ? Math.abs(Math.sin((c / 0.9) * Math.PI * 3)) * smoothstep(0, 0.12, c) * smoothstep(0.9, 0.78, c) : 0;
      pitch = 0.5 * smoothstep(0, 0.15, c) * smoothstep(1.0, 0.85, c) + d * 0.22;
      hx = 0.55 * smoothstep(0, 0.15, c) * smoothstep(1.0, 0.85, c) + d * 0.55;
      drop = -0.012;
      hy = c > 1.0 ? ly * 0.6 : 0;
    } else if (moving) {
      headZ = Math.cos(phase * 2) * 0.014 * (flee ? 0.4 : 1);
      hx = flee ? -0.25 : 0;
    } else {
      hy = ly;
      hz = lt;
    }
    posTo(B, 0, drop + (moving ? Math.abs(Math.sin(phase)) * 0.014 : Math.sin(time * 2.1 + phase) * 0.003), 0, a);
    rotTo(B, pitch, 0, moving ? Math.sin(phase) * 0.07 : 0, a);
    rotTo(H, hx, hy, hz, state === 'peck' ? a : fast);
    posTo(H, 0, 0, headZ, a);
    // wings: flap when fleeing, occasional ruffle when idle
    ruffleT -= dt;
    if (ruffleT < 0 && !moving) { ruffle = 0.7; ruffleT = rng.range(4, 11); }
    ruffle = Math.max(0, ruffle - dt);
    const flap = flee ? 0.55 + Math.sin(time * 40) * 0.75 : ruffle > 0 ? 0.35 + Math.sin(time * 34) * 0.3 : 0;
    rotTo(wingL, 0, 0, -flap, fast);
    rotTo(wingR, 0, 0, flap, fast);
    rotTo(Tl, (moving ? Math.sin(phase * 2) * 0.08 : Math.sin(time * 1.3 + phase) * 0.04) - (state === 'peck' ? 0.25 : 0), 0, Math.sin(time * 0.9 + phase) * 0.05, a);
  });
}

/** Fluffy yellow chick (≈0.16 m). States: 'idle', 'walk', 'peck', 'flee'. */
export function createChick(): Creature {
  const rig = new Rig();
  const m = felt();
  const rng = new Rng(77);
  rig.bone('body', null, 0, 0.075, 0);
  rig.bone('head', 'body', 0, 0.11, 0.03);
  rig.bone('legL', 'body', 0.025, 0.045, 0);
  rig.bone('legR', 'body', -0.025, 0.045, 0);
  const y0 = C(0xe9c24a), y1 = C(0xfbe58a);
  const body = sculpt(ball(0.062, 2, 0.95, 0.9, 1.1), (p) => { p.y += 0.02 * smoothstep(0, -0.07, p.z); });
  rig.add(m, grad(at(body, 0, 0.08, 0), y0, y1, 0.03, 0.12), 'body');
  rig.add(m, grad(at(ball(0.046, 2), 0, 0.14, 0.04), y1, y1, 0, 1), 'head');
  rig.add(m, solid(at(cone(0.012, 0.026, 5), 0, 0.136, 0.08, Math.PI / 2, 0, 0), C(0xe58f2e)), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.007, 1), s * 0.032, 0.148, 0.066), INK), 'head');
    rig.add(m, grad(at(ball(0.03, 1, 0.3, 0.7, 1), s * 0.058, 0.085, -0.005), y0, y0, 0, 1), 'body');
    const x = s * 0.025;
    rig.add(m, solid(limb([[x, 0.045, 0], [x, 0.006, 0.004]], [0.007, 0.006], 4), C(0xe0963a)), s > 0 ? 'legL' : 'legR');
    rig.add(m, solid(limb([[x, 0.006, 0], [x, 0.003, 0.03]], [0.008, 0.004], 4), C(0xe0963a)), s > 0 ? 'legL' : 'legR');
  }
  const group = rig.build(0.2);
  const { body: B, head: H, legL, legR } = rig.b;
  const look = looker(rng, 0.9, 0.3, 1.2);
  let phase = rng.range(0, 6);
  return new Creature(group, 0.08, 0.19, ({ dt, time, speed, state, stateT }) => {
    const a = kd(20, dt);
    const moving = speed > 0.03 && (state === 'walk' || state === 'flee');
    if (moving) phase += dt * (9 + speed * 16);
    rotTo(legL, moving ? Math.sin(phase) * 0.8 : 0, 0, 0, a);
    rotTo(legR, moving ? -Math.sin(phase) * 0.8 : 0, 0, 0, a);
    const [ly, lt] = look(dt);
    const pk = state === 'peck' ? Math.max(0, Math.sin(stateT * 9)) * smoothstep(0, 0.2, (stateT * 0.7) % 1) : 0;
    posTo(B, 0, moving ? Math.abs(Math.sin(phase)) * 0.008 : Math.sin(time * 3 + phase) * 0.002, 0, a);
    rotTo(B, pk * 0.5, 0, moving ? Math.sin(phase) * 0.12 : 0, a);
    rotTo(H, pk * 0.9, moving ? 0 : ly, moving ? 0 : lt, kd(30, dt));
  });
}

// ---------------------------------------------------------------- rabbit

const RABBIT_VARIANTS = [
  { fur: 0x9a8468, belly: 0xe6dcc8, dark: 0x6f5c48, ear: 0xd9a49a },
  { fur: 0xf1ebe0, belly: 0xffffff, dark: 0xd6ccba, ear: 0xeab4b0 },
  { fur: 0x5d5148, belly: 0xb9ad9c, dark: 0x3b332e, ear: 0xb98880 },
];

/**
 * Meadow rabbit (≈0.34 m to the ear tips when crouched). variant 0 wild brown, 1 cream white, 2 charcoal.
 * States: 'idle' (crouched, nose twitch, ear flicks), 'sit' (sits upright and looks around), 'eat' (nibbles, head low),
 * 'hop' / 'walk' (hop cycle driven by speed, with its own vertical arc), 'flee' (long fast bounds, ears flat).
 */
export function createRabbit(variant = 0): Creature {
  const v = RABBIT_VARIANTS[((variant % 3) + 3) % 3];
  const rng = new Rng(211 + variant * 31);
  const rig = new Rig();
  const m = felt();
  rig.bone('hips', null, 0, 0.12, -0.07);
  rig.bone('chest', 'hips', 0, 0.13, 0.05);
  rig.bone('head', 'chest', 0, 0.19, 0.12);
  rig.bone('earL', 'head', 0.032, 0.265, 0.12);
  rig.bone('earL2', 'earL', 0.04, 0.34, 0.1);
  rig.bone('earR', 'head', -0.032, 0.265, 0.12);
  rig.bone('earR2', 'earR', -0.04, 0.34, 0.1);
  rig.bone('front', 'chest', 0, 0.09, 0.11);
  rig.bone('footL', 'hips', 0.07, 0.07, -0.07);
  rig.bone('footR', 'hips', -0.07, 0.07, -0.07);
  rig.bone('tail', 'hips', 0, 0.14, -0.2);
  const fur = C(v.fur), belly = C(v.belly), dark = C(v.dark), pink = C(v.ear);
  // haunch + chest as one long sculpted body, skinned across hips/chest
  const body = sculpt(ball(0.13, 2, 0.86, 0.92, 1.45), (p) => {
    const rear = smoothstep(0.05, -0.15, p.z);
    p.y += 0.035 * rear; // round haunch
    p.x *= 1 + 0.16 * rear - 0.2 * smoothstep(0.02, 0.19, p.z);
    p.y *= 1 - 0.22 * smoothstep(0.02, 0.19, p.z);
    if (p.y < -0.05) p.y = -0.05 + (p.y + 0.05) * 0.5;
  });
  at(body, 0, 0.14, -0.02);
  grad(body, belly, fur, 0.06, 0.17, (p, n, c) => { c.lerp(dark, smoothstep(0.2, 0.27, p.y) * 0.5); });
  rig.add(m, body, rig.blend('hips', 'chest', 'z', -0.04, 0.08));
  // head: wedge with cheeks and a short muzzle
  const head = sculpt(ball(0.078, 2, 0.95, 0.95, 1.12), (p) => {
    p.x *= 1 - 0.32 * smoothstep(0.0, 0.09, p.z);
    p.y -= 0.018 * smoothstep(0.0, 0.09, p.z);
    p.x *= 1 + 0.12 * bump(p.y, -0.07, 0.02);
  });
  at(head, 0, 0.215, 0.145);
  grad(head, belly, fur, 0.15, 0.24, (p, n, c) => { c.lerp(belly, smoothstep(0.19, 0.235, p.z) * smoothstep(0.24, 0.17, p.y) * 0.8); });
  rig.add(m, head, 'head');
  rig.add(m, solid(at(ball(0.011, 1, 1.2, 0.8, 0.8), 0, 0.208, 0.232), pink.clone().multiplyScalar(0.85)), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.014, 1, 0.6, 1, 1), s * 0.056, 0.232, 0.168), INK), 'head');
    // ears: two bones each for follow-through
    const ear = feather(0.15, 0.05, 0.06, 5, 0.55);
    const inner = feather(0.125, 0.028, 0.06, 4, 0.55);
    at(ear, 0, 0, 0);
    at(inner, 0, 0.012, 0.012);
    const name = s > 0 ? 'earL' : 'earR';
    const e = merge([grad(ear, fur, fur.clone().lerp(dark, 0.5), 0, 0.15), solid(inner, pink)]);
    at(e, s * 0.032, 0.262, 0.118, -0.2, s * 0.5, s * -0.16);
    rig.add(m, e, rig.blend(name, name + '2', 'y', 0.3, 0.37));
    // hind feet + thigh
    const thigh = at(ball(0.07, 1, 0.55, 0.95, 1.1), s * 0.085, 0.105, -0.06);
    rig.add(m, grad(thigh, belly, fur, 0.04, 0.15), 'hips');
    const foot = at(ball(0.035, 1, 0.75, 0.55, 2.3), s * 0.075, 0.022, -0.01);
    rig.add(m, grad(foot, belly, fur, 0, 0.05), s > 0 ? 'footL' : 'footR');
    // front paws
    rig.add(m, grad(limb([[s * 0.04, 0.11, 0.11], [s * 0.042, 0.04, 0.125], [s * 0.042, 0.012, 0.15]], [0.026, 0.02, 0.018], 6), belly, fur, 0, 0.12), 'front');
  }
  rig.add(m, solid(at(ball(0.042, 2, 1, 1, 0.9), 0, 0.15, -0.2), belly.clone().multiplyScalar(1.05)), 'tail');
  const group = rig.build(0.4);
  const { hips, chest, head: H, earL, earL2, earR, earR2, front, footL, footR, tail } = rig.b;
  const look = looker(rng, 0.7, 0.8, 2.6);
  let phase = rng.range(0, 1), earV = 0, earA = 0, flick = 0, flickT = rng.range(1, 4), lastY = 0;
  return new Creature(group, 0.2, 0.36, ({ dt, time, speed, state, stateT }) => {
    const a = kd(16, dt), fast = kd(30, dt);
    const flee = state === 'flee';
    const hopping = (state === 'hop' || state === 'walk' || flee) && speed > 0.05;
    let y = 0, bodyPitch = 0, stretch = 0, sit = 0, headX = 0, headY = 0, headZ = 0, frontX = 0, footX = 0;
    const [ly, lt] = look(dt);
    if (hopping) {
      phase = (phase + dt * (flee ? 2.6 + speed * 0.25 : 1.6 + speed * 0.5)) % 1;
      const p = phase;
      const air = bump(p, 0.18, 0.78);
      y = air * (flee ? 0.2 : 0.11);
      const squash = bump(p, 0.0, 0.2) + bump(p, 0.8, 1.0);
      stretch = air * 0.9 - squash * 0.6;
      bodyPitch = -Math.cos(seg(p, 0.15, 0.8) * Math.PI) * (flee ? 0.38 : 0.26) * (p > 0.15 && p < 0.8 ? 1 : 0) * -1;
      footX = air * 1.1 - squash * 0.3;
      frontX = -air * 0.7 + bump(p, 0.6, 0.9) * 0.8;
      headX = -bodyPitch * 0.6;
    } else if (state === 'sit') {
      sit = 1;
      headY = ly;
      headZ = lt;
    } else if (state === 'eat') {
      headX = 0.55 + Math.sin(stateT * 11) * 0.05;
    } else {
      headY = ly * 0.5;
    }
    const vy = (y - lastY) / Math.max(dt, 1e-3);
    lastY = y;
    // ear follow-through: a little spring driven by vertical velocity
    const earTarget = flee ? 1.15 : clamp(vy * 0.45, -0.5, 0.9) + sit * -0.12;
    earA += (earTarget - earV) * Math.min(1, dt * 60) * 0.25 - earA * Math.min(1, dt * 9);
    earV += earA * Math.min(1, dt * 30);
    flickT -= dt;
    if (flickT < 0) { flick = 0.25; flickT = rng.range(1.5, 5); }
    flick = Math.max(0, flick - dt);
    const fl = Math.sin(flick * 40) * flick * 2;
    group.position.y = 0;
    posTo(hips, 0, y - sit * 0.015, 0, fast);
    rotTo(hips, bodyPitch - sit * 0.95, 0, 0, a);
    sclTo(hips, 1 - stretch * 0.06, 1 - stretch * 0.05, 1 + stretch * 0.14, a);
    rotTo(chest, sit * 0.1, 0, 0, a);
    rotTo(H, headX + sit * 0.8 + Math.sin(time * 13) * 0.012, headY, headZ, a);
    rotTo(front, frontX + sit * 0.5, 0, 0, a);
    rotTo(footL, footX + sit * 0.95, 0, 0, a);
    rotTo(footR, footX + sit * 0.95, 0, 0, a);
    rotTo(earL, -earV * 0.6, 0, fl * 0.5, fast);
    rotTo(earL2, -earV * 0.9, 0, 0, a);
    rotTo(earR, -earV * 0.6 + fl * 0.6, 0, 0, fast);
    rotTo(earR2, -earV * 0.9, 0, 0, a);
    rotTo(tail, 0, 0, Math.sin(time * 9) * (hopping ? 0.25 : 0.05), a);
  });
}

// ---------------------------------------------------------------- duck

/**
 * Pond duck (floats: origin at the water line; ≈0.3 m above water).
 * States: 'idle' (drifting bob, preening glances), 'walk'/'swim' (paddling, uses speed), 'eat' (dabbles: tips forward,
 * head under water, stateT seconds), 'flee' (fast paddle with wing flutter).
 */
export function createDuck(): Creature {
  const rig = new Rig();
  const m = felt();
  const rng = new Rng(404);
  rig.bone('body', null, 0, 0.06, 0);
  rig.bone('neck', 'body', 0, 0.13, 0.1);
  rig.bone('head', 'neck', 0, 0.25, 0.13);
  rig.bone('tail', 'body', 0, 0.12, -0.17);
  rig.bone('wingL', 'body', 0.09, 0.15, 0.04);
  rig.bone('wingR', 'body', -0.09, 0.15, 0.04);
  const white = C(0xf4efe4), cream = C(0xe6dcc6), grey = C(0x9a9288), bill = C(0xe8a033), teal = C(0x3f7f86);
  const body = sculpt(ball(0.15, 2, 0.82, 0.72, 1.3), (p) => {
    p.y += 0.07 * smoothstep(-0.06, -0.2, p.z); // upturned tail
    p.x *= 1 - 0.45 * smoothstep(-0.08, -0.2, p.z);
    if (p.y < -0.03) p.y = -0.03 + (p.y + 0.03) * 0.6;
  });
  at(body, 0, 0.07, 0);
  grad(body, cream, white, 0, 0.14, (p, n, c) => { c.lerp(grey, smoothstep(-0.1, -0.22, p.z) * 0.5); });
  rig.add(m, body, 'body');
  const neck = limb([[0, 0.1, 0.08], [0, 0.17, 0.115], [0, 0.23, 0.125], [0, 0.265, 0.135]], [0.07, 0.045, 0.04, 0.042], 8);
  rig.add(m, grad(neck, white, white, 0, 1), rig.blend('body', 'neck', 'y', 0.09, 0.15));
  const head = sculpt(ball(0.055, 2, 0.92, 0.95, 1.1), (p) => { p.y -= 0.01 * smoothstep(0, 0.06, p.z); });
  rig.add(m, grad(at(head, 0, 0.275, 0.145), white, white, 0, 1), 'head');
  const bl = sculpt(ball(0.03, 1, 0.85, 0.36, 1.5), (p) => { p.y += 0.006 * smoothstep(0, 0.045, p.z); });
  rig.add(m, solid(at(bl, 0, 0.262, 0.2), bill), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.009, 1), s * 0.04, 0.288, 0.165), INK), 'head');
    const w = sculpt(ball(0.11, 2, 0.22, 0.52, 1.25), (p) => { p.y += 0.035 * smoothstep(-0.02, -0.14, p.z); });
    at(w, s * 0.105, 0.105, -0.03, 0, 0, s * -0.2);
    grad(w, cream, white, 0.04, 0.16, (p, n, c) => {
      c.lerp(grey, smoothstep(-0.06, -0.17, p.z) * 0.75);
      c.lerp(teal, bump(p.z, -0.1, -0.03) * smoothstep(0.1, 0.07, p.y) * 0.9);
    });
    rig.add(m, w, s > 0 ? 'wingL' : 'wingR');
  }
  for (let i = 0; i < 3; i++) {
    const f = feather(0.09, 0.06, -0.3, 3);
    grad(f, white, cream, 0, 0.09);
    at(f, (i - 1) * 0.025, 0.135, -0.185, -1.0 - Math.abs(i - 1) * 0.15, 0, -(i - 1) * 0.5);
    rig.add(m, f, 'tail');
  }
  const group = rig.build(0.35);
  const { body: B, neck: N, head: H, tail: Tl, wingL, wingR } = rig.b;
  const look = looker(rng, 1.0, 1.0, 3.5);
  let phase = rng.range(0, 6);
  return new Creature(group, 0.2, 0.32, ({ dt, time, speed, state, stateT }) => {
    const a = kd(8, dt);
    const flee = state === 'flee';
    const [ly] = look(dt);
    phase += dt * (1.2 + speed * 3);
    let pitch = Math.sin(time * 1.1 + phase * 0.2) * 0.03, dip = 0, neckX = 0, headX = 0;
    if (state === 'eat') {
      const c = (stateT % 4) / 4;
      dip = smoothstep(0.05, 0.25, c) * smoothstep(0.85, 0.65, c);
      pitch = dip * 1.15;
      neckX = dip * 0.5;
      headX = dip * 0.4;
    } else if (speed > 0.05) {
      pitch -= 0.04 + (flee ? 0.1 : 0);
      neckX = flee ? 0.35 : 0.08 + Math.sin(phase * 2) * 0.05;
    }
    posTo(B, 0, Math.sin(time * 1.7 + phase * 0.1) * 0.008 - dip * 0.02, dip * 0.04, a);
    rotTo(B, pitch, 0, Math.sin(time * 1.3 + 1.7) * 0.035 + Math.sin(phase * 2) * 0.03 * Math.min(1, speed), a);
    rotTo(N, neckX, state === 'eat' ? 0 : ly * 0.5, 0, a);
    rotTo(H, headX - neckX * 0.6, state === 'eat' ? 0 : ly * 0.5, 0, a);
    rotTo(Tl, 0, Math.sin(time * (speed > 0.05 ? 9 : 2.2)) * (speed > 0.05 || dip > 0.3 ? 0.35 : 0.08), 0, kd(18, dt));
    const flap = flee ? 0.5 + Math.sin(time * 30) * 0.6 : 0;
    rotTo(wingL, 0, 0, -flap, kd(30, dt));
    rotTo(wingR, 0, 0, flap, kd(30, dt));
  });
}

// ---------------------------------------------------------------- frog

/**
 * Pond frog (≈0.1 m). States: 'idle'/'sit' (throat pulse, blink-like head dips), 'hop' (stateT 0..1 one leap; the
 * creature adds its own vertical arc ≈0.22 m, parent moves it horizontally), 'croak' (big throat swell).
 */
export function createFrog(): Creature {
  const rig = new Rig();
  const m = felt();
  rig.bone('body', null, 0, 0.045, 0);
  rig.bone('throat', 'body', 0, 0.035, 0.05);
  rig.bone('legL', 'body', 0.04, 0.03, -0.035);
  rig.bone('shinL', 'legL', 0.085, 0.02, 0.0);
  rig.bone('legR', 'body', -0.04, 0.03, -0.035);
  rig.bone('shinR', 'legR', -0.085, 0.02, 0.0);
  rig.bone('armL', 'body', 0.035, 0.035, 0.04);
  rig.bone('armR', 'body', -0.035, 0.035, 0.04);
  const g0 = C(0x5f9a3a), g1 = C(0x9cc456), bel = C(0xe6e2b0), dk = C(0x3f6b2c);
  const body = sculpt(ball(0.058, 2, 1, 0.72, 1.25), (p) => {
    p.y += 0.02 * smoothstep(-0.02, 0.07, p.z);
    p.x *= 1 - 0.25 * smoothstep(0.0, -0.07, p.z);
    if (p.y < -0.02) p.y = -0.02 + (p.y + 0.02) * 0.5;
  });
  at(body, 0, 0.045, 0);
  grad(body, bel, g0, 0.02, 0.055, (p, n, c) => {
    c.lerp(g1, smoothstep(0.06, 0.085, p.y) * 0.5);
    if (hash3(Math.floor(p.x * 70), Math.floor(p.y * 70), Math.floor(p.z * 70), 5) > 0.72 && p.y > 0.05) c.lerp(dk, 0.6);
  });
  rig.add(m, body, 'body');
  rig.add(m, solid(at(ball(0.03, 1, 1.2, 0.8, 1), 0, 0.03, 0.05), bel), 'throat');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.02, 1), s * 0.03, 0.092, 0.045), g1), 'body');
    rig.add(m, solid(at(ball(0.0105, 1), s * 0.037, 0.098, 0.055), INK), 'body');
    const L = s > 0 ? 'legL' : 'legR', Sh = s > 0 ? 'shinL' : 'shinR';
    rig.add(m, grad(limb([[s * 0.04, 0.035, -0.035], [s * 0.07, 0.04, -0.01], [s * 0.088, 0.022, 0.0]], [0.022, 0.02, 0.014], 5), g0, g0, 0, 1), L);
    rig.add(m, grad(limb([[s * 0.088, 0.022, 0.0], [s * 0.07, 0.012, -0.04], [s * 0.06, 0.006, -0.062]], [0.014, 0.012, 0.009], 5), g0, g0, 0, 1), Sh);
    rig.add(m, solid(at(ball(0.02, 1, 1.5, 0.3, 1), s * 0.066, 0.005, -0.052, 0, s * 0.5, 0), g1), Sh);
    rig.add(m, grad(limb([[s * 0.035, 0.04, 0.04], [s * 0.052, 0.02, 0.06], [s * 0.05, 0.005, 0.075]], [0.013, 0.01, 0.008], 5), g0, g0, 0, 1), s > 0 ? 'armL' : 'armR');
    rig.add(m, solid(at(ball(0.014, 1, 1.4, 0.3, 1), s * 0.05, 0.004, 0.08), g1), s > 0 ? 'armL' : 'armR');
  }
  const group = rig.build(0.15);
  const { body: B, throat, legL, shinL, legR, shinR, armL, armR } = rig.b;
  return new Creature(group, 0.07, 0.11, ({ dt, time, state, stateT }) => {
    const a = kd(22, dt);
    let y = 0, pitch = 0, ext = 0, th = 1 + Math.max(0, Math.sin(time * 5.5)) * 0.25;
    if (state === 'hop') {
      const t = sat(stateT);
      y = bump(t, 0.12, 0.92) * 0.22;
      ext = bump(t, 0.05, 0.75);
      pitch = -0.5 * bump(t, 0.05, 0.5) + 0.35 * bump(t, 0.5, 0.95);
    } else if (state === 'croak') {
      th = 1.5 + Math.sin(stateT * 14) * 0.25;
    }
    posTo(B, 0, y, 0, kd(40, dt));
    rotTo(B, pitch, 0, 0, a);
    sclTo(throat, th, th, th, a);
    rotTo(legL, 0, ext * 1.2, 0, a);
    rotTo(legR, 0, -ext * 1.2, 0, a);
    rotTo(shinL, 0, -ext * 2.0, 0, a);
    rotTo(shinR, 0, ext * 2.0, 0, a);
    rotTo(armL, -ext * 0.9, 0, 0, a);
    rotTo(armR, -ext * 0.9, 0, 0, a);
  });
}

// ---------------------------------------------------------------- squirrel

/**
 * Red squirrel (≈0.22 m sitting, big plume tail). States: 'idle'/'sit' (sits up, tail flicks, looks about),
 * 'eat' (holds something to its mouth, nibbling), 'walk' / 'flee' (bounding gallop driven by speed, own vertical arc).
 */
export function createSquirrel(): Creature {
  const rig = new Rig();
  const m = felt();
  const rng = new Rng(515);
  rig.bone('hips', null, 0, 0.07, -0.04);
  rig.bone('chest', 'hips', 0, 0.09, 0.03);
  rig.bone('head', 'chest', 0, 0.12, 0.085);
  rig.bone('arms', 'chest', 0, 0.075, 0.07);
  rig.bone('feet', 'hips', 0, 0.035, -0.03);
  rig.bone('tail1', 'hips', 0, 0.08, -0.1);
  rig.bone('tail2', 'tail1', 0, 0.17, -0.16);
  rig.bone('tail3', 'tail2', 0, 0.27, -0.13);
  const red = C(0xa5633a), dk = C(0x744328), cream = C(0xeee0c6), tip = C(0xcf9a66);
  const body = sculpt(ball(0.07, 2, 0.8, 0.9, 1.5), (p) => {
    p.y += 0.02 * smoothstep(0.03, -0.09, p.z);
    p.x *= 1 + 0.18 * smoothstep(0.02, -0.08, p.z) - 0.2 * smoothstep(0.03, 0.1, p.z);
    if (p.y < -0.03) p.y = -0.03 + (p.y + 0.03) * 0.5;
  });
  at(body, 0, 0.08, 0);
  rig.add(m, grad(body, cream, red, 0.045, 0.09), rig.blend('hips', 'chest', 'z', -0.03, 0.05));
  const head = sculpt(ball(0.048, 2, 0.95, 0.92, 1.15), (p) => { p.x *= 1 - 0.35 * smoothstep(0.0, 0.055, p.z); p.y -= 0.008 * smoothstep(0, 0.05, p.z); });
  at(head, 0, 0.135, 0.105);
  rig.add(m, grad(head, cream, red, 0.105, 0.145), 'head');
  rig.add(m, solid(at(ball(0.007, 1), 0, 0.13, 0.158), INK), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.009, 1), s * 0.033, 0.146, 0.125), INK), 'head');
    const ear = feather(0.045, 0.026, 0.1, 3, 0.6);
    rig.add(m, grad(at(ear, s * 0.028, 0.165, 0.09, -0.15, s * 0.5, s * -0.25), red, dk, 0.16, 0.21), 'head');
    rig.add(m, grad(limb([[s * 0.03, 0.085, 0.065], [s * 0.034, 0.045, 0.085], [s * 0.03, 0.02, 0.1]], [0.016, 0.012, 0.01], 5), cream, red, 0.02, 0.09), 'arms');
    rig.add(m, grad(at(ball(0.04, 1, 0.55, 0.95, 1.15), s * 0.05, 0.06, -0.04), cream, red, 0.02, 0.08), 'hips');
    rig.add(m, solid(at(ball(0.02, 1, 0.8, 0.5, 2.2), s * 0.045, 0.012, -0.005), dk), 'feet');
  }
  // tail: fat plume following an S-curve, skinned over three bones
  const tailPts: Array<[number, number, number]> = [[0, 0.075, -0.09], [0, 0.1, -0.15], [0, 0.17, -0.185], [0, 0.25, -0.165], [0, 0.31, -0.11], [0, 0.33, -0.05]];
  const tail = tube(tailPts.map((p) => V(...p)), [0.03, 0.058, 0.074, 0.076, 0.062, 0.02], { radial: 8, capStart: true, capEnd: true });
  wobble(tail, 0.01, 22, 4);
  grad(tail, red, tip, 0.08, 0.33, (p, n, c) => { c.lerp(dk, sat(-n.z) * 0.25); });
  const i1 = rig.idx('tail1'), i2 = rig.idx('tail2'), i3 = rig.idx('tail3');
  rig.add(m, tail, (p) => (p.y < 0.17 ? [i1, i2, smoothstep(0.09, 0.17, p.y)] : [i2, i3, smoothstep(0.2, 0.29, p.y)]));
  const group = rig.build(0.36);
  const { hips, chest, head: H, arms, feet, tail1, tail2, tail3 } = rig.b;
  const look = looker(rng, 0.9, 0.4, 1.8);
  let phase = 0, flick = 0, flickT = 1;
  return new Creature(group, 0.12, 0.34, ({ dt, time, speed, state, stateT }) => {
    const a = kd(20, dt);
    const run = (state === 'walk' || state === 'flee') && speed > 0.05;
    const [ly, lt] = look(dt);
    let up = 0.85, y = 0, arch = 0, hx = 0, armX = 0, tailLay = 0;
    if (run) {
      phase = (phase + dt * (3 + speed * 0.9)) % 1;
      up = 0;
      y = bump(phase, 0.15, 0.8) * 0.06;
      arch = Math.sin(phase * TAU) * 0.35;
      armX = -Math.sin(phase * TAU) * 0.8;
      tailLay = 1;
    } else if (state === 'eat') {
      armX = -1.5;
      hx = 0.25 + Math.sin(stateT * 16) * 0.04;
    } else {
      armX = -0.5;
    }
    flickT -= dt;
    if (flickT < 0) { flick = 0.3; flickT = rng.range(0.8, 3.5); }
    flick = Math.max(0, flick - dt);
    const fl = Math.sin(flick * 45) * flick * 2.2;
    posTo(hips, 0, y + up * 0.012, 0, kd(30, dt));
    rotTo(hips, -up * 0.75 + arch * 0.4, 0, 0, a);
    rotTo(chest, -up * 0.25 - arch * 0.5, 0, 0, a);
    rotTo(H, up * 0.95 + hx - arch * 0.2, run ? 0 : ly, run ? 0 : lt, kd(28, dt));
    rotTo(arms, armX + up * 0.4, 0, 0, a);
    rotTo(feet, up * 0.75 - arch * 0.8, 0, 0, a);
    rotTo(tail1, up * 0.6 - tailLay * 1.15 + fl * 0.3 + arch * 0.3, 0, fl * 0.3, a);
    rotTo(tail2, -tailLay * 0.5 + fl * 0.4 + Math.sin(time * 2.3) * 0.05, 0, 0, a);
    rotTo(tail3, -tailLay * 0.3 + fl * 0.6 + Math.sin(time * 2.9 + 1) * 0.08, 0, 0, a);
  });
}

// ---------------------------------------------------------------- cat

/**
 * Village cat (ginger tabby, ≈0.36 m sitting). States: 'sit'/'idle' (upright sit, slow blink of the head, tail flick),
 * 'sleep' (curled loaf, slow breathing), 'walk' (four-beat walk, uses speed), 'flee' (bounding run).
 */
export function createCat(): Creature {
  const rig = new Rig();
  const m = felt();
  const rng = new Rng(616);
  rig.bone('hips', null, 0, 0.17, -0.12);
  rig.bone('chest', 'hips', 0, 0.19, 0.1);
  rig.bone('head', 'chest', 0, 0.25, 0.19);
  rig.bone('fl', 'chest', 0.05, 0.16, 0.13);
  rig.bone('fr', 'chest', -0.05, 0.16, 0.13);
  rig.bone('hl', 'hips', 0.06, 0.15, -0.13);
  rig.bone('hr', 'hips', -0.06, 0.15, -0.13);
  rig.bone('tail1', 'hips', 0, 0.2, -0.2);
  rig.bone('tail2', 'tail1', 0, 0.26, -0.32);
  rig.bone('tail3', 'tail2', 0, 0.36, -0.38);
  const gin = C(0xc08a50), dk = C(0x8f5c30), wh = C(0xf4ede0), pink = C(0xdea09a);
  const stripes = (p: THREE.Vector3, c: THREE.Color) => {
    const s = Math.sin(p.z * 62 + Math.sin(p.x * 30) * 0.8);
    if (p.y > 0.16) c.lerp(dk, smoothstep(0.35, 0.8, s) * 0.55);
  };
  const body = sculpt(ball(0.1, 2, 0.78, 0.88, 2.0), (p) => {
    p.x *= 1 + 0.1 * smoothstep(0, -0.2, p.z);
    p.y += 0.012 * smoothstep(0.1, 0.2, p.z);
  });
  at(body, 0, 0.19, -0.01);
  grad(body, wh, gin, 0.11, 0.2, (p, n, c) => { stripes(p, c); c.lerp(wh, smoothstep(0.12, 0.2, p.z) * smoothstep(0.2, 0.12, p.y) * 0.9); });
  rig.add(m, body, rig.blend('hips', 'chest', 'z', -0.08, 0.08));
  const head = sculpt(ball(0.075, 2, 1.05, 0.9, 0.95), (p) => {
    p.z += 0.018 * smoothstep(-0.01, 0.07, p.z) * smoothstep(0.02, -0.05, p.y);
    p.x *= 1 + 0.1 * bump(p.y, -0.07, 0.01);
  });
  at(head, 0, 0.28, 0.215);
  grad(head, wh, gin, 0.22, 0.29, (p, n, c) => {
    c.lerp(dk, smoothstep(0.5, 0.9, Math.sin(p.x * 95)) * smoothstep(0.3, 0.33, p.y) * 0.6);
    c.lerp(wh, smoothstep(0.26, 0.29, p.z) * smoothstep(0.29, 0.24, p.y) * 0.9);
  });
  rig.add(m, head, 'head');
  rig.add(m, solid(at(ball(0.009, 1, 1.3, 0.8, 0.8), 0, 0.268, 0.296), pink), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.0115, 1, 0.8, 1.05, 0.6), s * 0.033, 0.29, 0.277), C(0x2a3a1e, 1)), 'head');
    const ear = merge([grad(feather(0.058, 0.052, 0.08, 3, 0.75), gin, dk, 0, 0.058), solid(at(feather(0.042, 0.03, 0.08, 3, 0.75), 0, 0.006, 0.008), pink)]);
    rig.add(m, at(ear, s * 0.045, 0.325, 0.2, -0.1, s * 0.35, s * -0.3), 'head');
    rig.add(m, grad(limb([[s * 0.05, 0.17, 0.13], [s * 0.052, 0.08, 0.135], [s * 0.052, 0.022, 0.14]], [0.034, 0.026, 0.024], 6), wh, gin, 0.03, 0.14), s > 0 ? 'fl' : 'fr');
    rig.add(m, solid(at(ball(0.028, 1, 1, 0.6, 1.3), s * 0.052, 0.016, 0.15), wh), s > 0 ? 'fl' : 'fr');
    rig.add(m, grad(limb([[s * 0.06, 0.17, -0.13], [s * 0.066, 0.09, -0.15], [s * 0.062, 0.022, -0.13]], [0.05, 0.03, 0.024], 6), wh, gin, 0.03, 0.14, (p, n, c) => stripes(p, c)), s > 0 ? 'hl' : 'hr');
    rig.add(m, solid(at(ball(0.028, 1, 1, 0.6, 1.4), s * 0.062, 0.016, -0.115), wh), s > 0 ? 'hl' : 'hr');
  }
  const tpts: Array<[number, number, number]> = [[0, 0.2, -0.19], [0, 0.22, -0.27], [0, 0.27, -0.33], [0, 0.33, -0.37], [0, 0.39, -0.385], [0, 0.44, -0.37]];
  const tail = tube(tpts.map((p) => V(...p)), [0.03, 0.027, 0.025, 0.024, 0.023, 0.012], { radial: 6, capEnd: true });
  grad(tail, gin, gin, 0, 1, (p, n, c) => { c.lerp(dk, smoothstep(0.3, 0.8, Math.sin(p.y * 70)) * 0.6); if (p.y > 0.41) c.lerp(wh, 0.8); });
  const t1 = rig.idx('tail1'), t2 = rig.idx('tail2'), t3 = rig.idx('tail3');
  rig.add(m, tail, (p) => (p.y < 0.27 ? [t1, t2, smoothstep(0.21, 0.27, p.y)] : [t2, t3, smoothstep(0.3, 0.38, p.y)]));
  const group = rig.build(0.45);
  const { hips, chest, head: H, fl, fr, hl, hr, tail1, tail2, tail3 } = rig.b;
  const look = looker(rng, 0.8, 1.2, 4);
  let phase = 0;
  return new Creature(group, 0.2, 0.4, ({ dt, time, speed, state }) => {
    const a = kd(10, dt);
    const moving = (state === 'walk' || state === 'flee') && speed > 0.05;
    const [ly, lt] = look(dt);
    const sit = !moving && state !== 'sleep' ? 1 : 0, sleep = state === 'sleep' ? 1 : 0;
    const br = Math.sin(time * (sleep ? 1.4 : 2.2)) * 0.012;
    if (moving) phase += dt * (3.5 + speed * 4.5);
    const sw = moving ? (state === 'flee' ? 0.9 : 0.5) : 0;
    posTo(hips, 0, -sit * 0.075 - sleep * 0.1 + (moving ? Math.abs(Math.sin(phase)) * 0.008 : 0), sit * 0.05, a);
    rotTo(hips, -sit * 0.72, 0, 0, a);
    sclTo(hips, 1 + br, 1 + br, 1, a);
    rotTo(chest, -sit * 0.12 + sleep * 0.06, sleep * 0.12, 0, a);
    rotTo(H, sit * 0.8 + sleep * 0.4, sleep ? 0.55 : moving ? 0 : ly, sleep ? 0.25 : moving ? 0 : lt, kd(sleep ? 6 : 16, dt));
    posTo(H, 0, -sleep * 0.07, sleep * 0.01, a);
    rotTo(fl, Math.sin(phase) * sw + sit * 0.84 - sleep * 1.45, 0, 0, a);
    rotTo(fr, -Math.sin(phase) * sw + sit * 0.84 - sleep * 1.45, 0, 0, a);
    rotTo(hl, -Math.sin(phase + 0.6) * sw + sit * 0.72 - sleep * 1.45, 0, 0, a);
    rotTo(hr, Math.sin(phase + 0.6) * sw + sit * 0.72 - sleep * 1.45, 0, 0, a);
    const fk = Math.sin(time * 1.7) * 0.5 + Math.sin(time * 4.3) * 0.2;
    rotTo(tail1, sit * 0.75 - sleep * 0.45 - (moving ? 0.5 : 0), sit * 1.0 + sleep * 1.2 + (moving ? Math.sin(phase) * 0.2 : 0), 0, a);
    rotTo(tail2, -sit * 0.35 - sleep * 0.3, sit * 0.8 + sleep * 0.9 + fk * 0.15, 0, a);
    rotTo(tail3, moving ? -0.4 : 0, sit * 0.6 + sleep * 0.9 + fk * (sleep ? 0.1 : 0.45), 0, a);
  });
}

// ---------------------------------------------------------------- deer

/**
 * Forest fawn-deer (≈0.9 m at the shoulder, 1.3 m to the ear tips). States: 'idle' (alert, ear + tail flicks, slow
 * head turns), 'eat' (grazes, neck lowered, stateT seconds), 'walk' (four-beat walk, uses speed), 'flee' (bounding
 * gallop with its own vertical arc, uses speed).
 */
export function createDeer(): Creature {
  const rig = new Rig();
  const m = felt();
  const rng = new Rng(808);
  rig.bone('hips', null, 0, 0.84, -0.3);
  rig.bone('chest', 'hips', 0, 0.86, 0.2);
  rig.bone('neck', 'chest', 0, 0.94, 0.36);
  rig.bone('head', 'neck', 0, 1.3, 0.54);
  rig.bone('earL', 'head', 0.06, 1.39, 0.5);
  rig.bone('earR', 'head', -0.06, 1.39, 0.5);
  rig.bone('tail', 'hips', 0, 0.93, -0.5);
  for (const [n, par, x, z] of [['fl', 'chest', 0.1, 0.3], ['fr', 'chest', -0.1, 0.3], ['hl', 'hips', 0.11, -0.34], ['hr', 'hips', -0.11, -0.34]] as const) {
    rig.bone(n, par, x, 0.72, z);
    rig.bone(n + '2', n, x, 0.38, z + (par === 'hips' ? -0.06 : 0.0));
  }
  const fawn = C(0xb07c4a), dk = C(0x7a5232), cream = C(0xf0e4cc), hoof = C(0x2e2622, 1), spot = C(0xf4ead6);
  const spots = (p: THREE.Vector3, c: THREE.Color) => {
    // scattered pale fawn spots along the back
    if (p.y > 0.88 && Math.abs(p.z + 0.03) < 0.36 && hash3(Math.round(Math.abs(p.x) * 50), Math.round(p.y * 50), Math.round(p.z * 50), 9) > 0.78) c.lerp(spot, 0.7);
  };
  const body = sculpt(ball(0.2, 3, 0.74, 0.88, 2.05), (p) => {
    p.y += 0.035 * smoothstep(-0.05, -0.36, p.z) + 0.03 * smoothstep(0.15, 0.38, p.z);
    p.x *= 1 - 0.22 * smoothstep(0.1, 0.4, p.z) + 0.06 * smoothstep(-0.1, -0.35, p.z);
    p.y *= 1 - 0.14 * bump(p.z, -0.2, 0.2) * (p.y < 0 ? 1 : 0); // tucked belly
  });
  at(body, 0, 0.84, -0.03);
  grad(body, cream, fawn, 0.68, 0.84, (p, n, c) => { c.lerp(dk, smoothstep(0.96, 1.03, p.y) * 0.45); spots(p, c); c.lerp(cream, smoothstep(-0.36, -0.44, p.z) * smoothstep(0.95, 0.8, p.y) * 0.9); });
  rig.add(m, body, rig.blend('hips', 'chest', 'z', -0.18, 0.12));
  const neck = limb([[0, 0.88, 0.29], [0, 0.99, 0.4], [0, 1.14, 0.475], [0, 1.28, 0.53]], [0.135, 0.09, 0.066, 0.06], 8);
  grad(neck, fawn, fawn, 0, 1, (p, n, c) => { c.lerp(cream, sat(n.z * 1.2) * smoothstep(1.2, 0.95, p.y) * 0.7 + smoothstep(0.3, 0.9, n.z) * 0.25); });
  rig.add(m, neck, rig.blend('chest', 'neck', 'y', 0.87, 1.1));
  const head = sculpt(ball(0.085, 2, 0.88, 0.92, 1.15), (p) => {
    const f = smoothstep(0.0, 0.1, p.z);
    p.x *= 1 - 0.5 * f;
    p.y = p.y * (1 - 0.35 * f) - 0.03 * f;
    p.z += 0.07 * f;
  });
  at(head, 0, 1.32, 0.56, 0.12);
  grad(head, cream, fawn, 1.25, 1.33, (p, n, c) => { c.lerp(cream, smoothstep(0.66, 0.72, p.z) * 0.6); });
  rig.add(m, head, 'head');
  rig.add(m, solid(at(ball(0.02, 1, 1.2, 0.8, 0.8), 0, 1.282, 0.725), INK), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.0165, 1, 0.6, 1, 1.15), s * 0.058, 1.335, 0.605), INK), 'head');
    rig.add(m, solid(at(ball(0.014, 1, 0.8, 1.6, 0.8), s * 0.028, 1.41, 0.54), dk), 'head'); // antler nubs
    const ear = merge([grad(feather(0.15, 0.085, 0.12, 4, 0.6), fawn, dk, 0, 0.15), solid(at(feather(0.12, 0.05, 0.12, 4, 0.6), 0, 0.01, 0.014), cream)]);
    rig.add(m, at(ear, s * 0.06, 1.385, 0.5, -0.25, s * 0.9, s * -0.85), s > 0 ? 'earL' : 'earR');
  }
  const tail = sculpt(ball(0.05, 1, 0.8, 1.5, 0.7), () => {});
  at(tail, 0, 0.9, -0.51, 0.35);
  rig.add(m, grad(tail, cream, fawn, 0.84, 0.95, (p, n, c) => { c.lerp(cream, sat(-n.z) * 0.9); }), 'tail');
  for (const [n, x, z, hind] of [['fl', 0.1, 0.3, 0], ['fr', -0.1, 0.3, 0], ['hl', 0.11, -0.34, 1], ['hr', -0.11, -0.34, 1]] as const) {
    const kz = z + (hind ? -0.06 : 0.0);
    // rounded haunch / shoulder muscle that melts into the body, then a slender cannon
    const muscle = hind
      ? at(sculpt(ball(0.1, 2, 0.62, 1.45, 1.25), (p) => { p.z += 0.03 * smoothstep(0.02, -0.14, p.y); }), x * 0.92, 0.73, z + 0.035, -0.12)
      : at(ball(0.07, 2, 0.7, 1.5, 1.05), x * 0.95, 0.75, z + 0.01, 0.06);
    const up = merge([muscle, limb([[x, 0.66, z + (hind ? 0.035 : 0.005)], [x, 0.52, z + (hind ? 0.0 : 0.008)], [x, 0.38, kz]], hind ? [0.056, 0.042, 0.033] : [0.046, 0.038, 0.031], 8)]);
    rig.add(m, grad(up, fawn.clone().lerp(dk, 0.3), fawn, 0.38, 0.7, (p, nn, c) => { c.lerp(cream, sat(-nn.x * Math.sign(x)) * smoothstep(0.8, 0.6, p.y) * 0.35); spots(p, c); }), n);
    const lo = limb([[x, 0.4, kz], [x, 0.2, kz + (hind ? 0.03 : 0.005)], [x, 0.05, kz + (hind ? 0.04 : 0.01)]], [0.034, 0.026, 0.027], 6);
    rig.add(m, grad(lo, dk, fawn.clone().lerp(dk, 0.3), 0.05, 0.4), n + '2');
    rig.add(m, solid(at(lathe([[0.034, 0], [0.036, 0.03], [0.027, 0.06]], 6), x, 0, kz + (hind ? 0.045 : 0.015)), hoof), n + '2');
  }
  const group = rig.build(1.35);
  const B = rig.b;
  const look = looker(rng, 0.7, 1.5, 4.5);
  let phase = 0, earT = 1, earF = 0, earSide = 1;
  return new Creature(group, 0.42, 1.3, ({ dt, time, speed, state, stateT }) => {
    const a = kd(12, dt);
    const flee = state === 'flee';
    const moving = (state === 'walk' || flee) && speed > 0.05;
    const [ly, lt] = look(dt);
    earT -= dt;
    if (earT < 0) { earF = 0.3; earT = rng.range(1, 4); earSide = rng.sign(); }
    earF = Math.max(0, earF - dt);
    const ef = Math.sin(earF * 42) * earF * 2.5;
    let y = 0, pitch = 0, neckX = 0, headX = 0, headY = ly, spine = 0;
    const legs: Record<string, [number, number]> = { fl: [0, 0], fr: [0, 0], hl: [0, 0], hr: [0, 0] };
    if (moving && flee) {
      phase = (phase + dt * (1.7 + speed * 0.12)) % 1;
      const p = phase;
      y = bump(p, 0.1, 0.75) * 0.22;
      const g = Math.sin(p * TAU);
      pitch = -g * 0.16;
      spine = g * 0.12;
      const f = Math.sin(p * TAU + 0.5), h = Math.sin(p * TAU + 2.2);
      legs.fl = [f * 0.95, Math.max(0, -f) * 1.3]; legs.fr = [Math.sin(p * TAU + 0.9) * 0.95, Math.max(0, -Math.sin(p * TAU + 0.9)) * 1.3];
      legs.hl = [h * 0.9, -Math.max(0, h) * 1.1]; legs.hr = [Math.sin(p * TAU + 2.6) * 0.9, -Math.max(0, Math.sin(p * TAU + 2.6)) * 1.1];
      neckX = 0.25 + g * 0.08;
      headX = -0.25;
      headY = 0;
    } else if (moving) {
      phase += dt * (2.2 + speed * 2.4);
      const leg = (off: number, hind: boolean): [number, number] => {
        const s = Math.sin(phase + off), lift = Math.max(0, Math.cos(phase + off));
        return [s * 0.42, hind ? -lift * 0.6 : lift * 0.75];
      };
      legs.fl = leg(0, false); legs.hr = leg(0.5, true); legs.fr = leg(Math.PI, false); legs.hl = leg(Math.PI + 0.5, true);
      y = Math.abs(Math.sin(phase)) * 0.012;
      neckX = 0.12 + Math.sin(phase * 2) * 0.04;
      headX = -0.1;
      headY = ly * 0.3;
    } else if (state === 'eat') {
      const nib = Math.sin(stateT * 9) * 0.03;
      neckX = 1.82 + nib;
      headX = 0.25 - nib;
      headY = 0;
      pitch = 0.15; // forequarters dip, front legs splay like a browsing fawn
      legs.fl = [-0.47, 0.05]; legs.fr = [0.42, 0.0];
    }
    posTo(B.hips, 0, y + Math.sin(time * 1.6) * 0.004, 0, kd(26, dt));
    rotTo(B.hips, pitch - spine, 0, 0, a);
    rotTo(B.chest, spine * 2, 0, 0, a);
    rotTo(B.neck, neckX, headY * 0.5, 0, kd(state === 'eat' ? 5 : 10, dt));
    rotTo(B.head, headX, headY * 0.5, moving ? 0 : lt * 0.5, a);
    rotTo(B.earL, ef * (earSide > 0 ? 1 : 0.2) - (flee ? 0.5 : 0), 0, flee ? 0.3 : 0, kd(30, dt));
    rotTo(B.earR, ef * (earSide < 0 ? 1 : 0.2) - (flee ? 0.5 : 0), 0, flee ? -0.3 : 0, kd(30, dt));
    rotTo(B.tail, flee ? -1.3 : Math.sin(time * 14) * earF * 2, 0, Math.sin(time * 11) * (earF * 2 + (flee ? 0.2 : 0)), a);
    for (const n of ['fl', 'fr', 'hl', 'hr']) {
      rotTo(B[n], legs[n][0] + (n[0] === 'f' ? -pitch : -pitch), 0, 0, kd(22, dt));
      rotTo(B[n + '2'], legs[n][1], 0, 0, kd(22, dt));
    }
  });
}

// ---------------------------------------------------------------- songbird

const BIRD_VARIANTS = [
  { back: 0x7a6248, breast: 0xd9773a, belly: 0xefe6d2, wing: 0x54463a, cap: 0x7a6248 }, // robin-like
  { back: 0x4f7fb0, breast: 0xe9cf58, belly: 0xf1e9c4, wing: 0x35587e, cap: 0x3d6a9c }, // blue & yellow tit
  { back: 0x8d7052, breast: 0xd8c8ac, belly: 0xeee6d6, wing: 0x5c4634, cap: 0x6b4a34 }, // sparrow
  { back: 0xf0ece2, breast: 0xf7f3ea, belly: 0xffffff, wing: 0xcfc8ba, cap: 0xf0ece2 }, // white dove-finch
];

/**
 * Small songbird (≈0.13 m long). variant 0 robin, 1 blue tit, 2 sparrow, 3 white.
 * States: 'sit'/'idle' (perched; quick head turns, tail bobs, chirp puff), 'hop' (ground hops, uses speed, own arc),
 * 'peck' (pecks the ground), 'fly' (flapping with short glides, body level, legs tucked; parent moves it).
 */
export function createBird(variant = 0): Creature {
  const v = BIRD_VARIANTS[((variant % 4) + 4) % 4];
  const rng = new Rng(909 + variant * 13);
  const rig = new Rig();
  const m = felt();
  rig.bone('body', null, 0, 0.065, 0);
  rig.bone('head', 'body', 0, 0.09, 0.03);
  rig.bone('tail', 'body', 0, 0.07, -0.05);
  rig.bone('wingL', 'body', 0.03, 0.085, 0.01);
  rig.bone('wingR', 'body', -0.03, 0.085, 0.01);
  rig.bone('legs', 'body', 0, 0.04, 0);
  const back = C(v.back), breast = C(v.breast), belly = C(v.belly), wing = C(v.wing), cap = C(v.cap);
  const body = sculpt(ball(0.045, 2, 0.9, 0.92, 1.3), (p) => { p.y += 0.012 * smoothstep(0, -0.06, p.z); p.x *= 1 - 0.3 * smoothstep(-0.01, -0.06, p.z); });
  at(body, 0, 0.068, 0, -0.25);
  grad(body, belly, back, 0.05, 0.085, (p, n, c) => { c.lerp(breast, smoothstep(0.0, 0.04, p.z) * smoothstep(0.1, 0.06, p.y) * 0.95); });
  rig.add(m, body, 'body');
  const head = ball(0.034, 2, 1, 0.95, 1.05);
  at(head, 0, 0.108, 0.035);
  grad(head, breast, cap, 0.095, 0.115, (p, n, c) => { if (v.cap !== v.back) c.lerp(belly, bump(p.y, 0.095, 0.115) * smoothstep(0.02, 0.0, Math.abs(p.z - 0.04)) * 0); });
  rig.add(m, head, 'head');
  rig.add(m, solid(at(cone(0.009, 0.026, 5), 0, 0.106, 0.064, Math.PI / 2 + 0.1, 0, 0), C(0x3a3028, 1)), 'head');
  for (const s of [-1, 1]) {
    rig.add(m, solid(at(ball(0.006, 1), s * 0.026, 0.115, 0.05), INK), 'head');
    // wing: a fan of three feathers authored SPREAD (pointing sideways); folded by rotating about Y
    const name = s > 0 ? 'wingL' : 'wingR';
    for (let i = 0; i < 4; i++) {
      const f = feather(0.1 - i * 0.012, 0.042, 0.04, 3, 0.7);
      grad(f, back, wing, 0, 0.09);
      at(f, 0, 0, 0, -Math.PI / 2, 0, 0); // lay flat, tip toward -Z
      at(f, 0, 0, 0, 0, s * (Math.PI / 2 + 0.15 - i * 0.42), 0); // fan out sideways
      at(f, s * 0.03, 0.086 - i * 0.001, 0.012);
      rig.add(m, f, name);
    }
  }
  for (let i = 0; i < 3; i++) {
    const f = feather(0.075, 0.026, 0.0, 3, 0.7);
    grad(f, back, wing, 0, 0.07);
    at(f, (i - 1) * 0.008, 0.072, -0.045, -Math.PI / 2 + 0.2, (i - 1) * 0.16, 0);
    rig.add(m, f, 'tail');
  }
  const cLeg = C(0x6a5040, 1);
  for (const s of [-1, 1]) {
    rig.add(m, solid(limb([[s * 0.014, 0.045, 0], [s * 0.016, 0.004, 0.006]], [0.0045, 0.004], 4), cLeg), 'legs');
    rig.add(m, solid(limb([[s * 0.016, 0.004, -0.012], [s * 0.016, 0.003, 0.03]], [0.004, 0.003], 4), cLeg), 'legs');
  }
  const group = rig.build(0.2);
  const { body: B, head: H, tail: Tl, wingL, wingR, legs } = rig.b;
  const look = looker(rng, 1.1, 0.25, 1.3);
  let phase = rng.range(0, 6), hop = 0;
  const FOLD = 1.38;
  return new Creature(group, 0.06, 0.14, ({ dt, time, speed, state, stateT }) => {
    const a = kd(22, dt), fast = kd(45, dt);
    const [ly, lt] = look(dt);
    const fly = state === 'fly';
    let y = 0, pitch = 0, flapL = 0, fold = FOLD, hx = 0, hy = ly, tailX = Math.sin(time * 3 + phase) * 0.1;
    if (fly) {
      phase += dt * 30;
      const glide = smoothstep(0.55, 0.75, Math.sin(time * 1.3 + phase * 0.01) * 0.5 + 0.5);
      flapL = Math.sin(phase) * 1.05 * (1 - glide * 0.9) + 0.15;
      fold = 0;
      pitch = -0.2 + 0.25 * glide;
      y = Math.sin(phase) * 0.006;
      hy = 0;
      hx = 0.15;
      tailX = 0.1;
    } else if (state === 'hop' && speed > 0.03) {
      hop = (hop + dt * (3.5 + speed * 2)) % 1;
      y = bump(hop, 0.1, 0.7) * 0.035;
      pitch = -0.1 * bump(hop, 0.1, 0.7);
      hy = 0;
    } else if (state === 'peck') {
      const c = (stateT * 2.4) % 1.5;
      const d = c < 0.8 ? Math.abs(Math.sin((c / 0.8) * Math.PI * 2)) : 0;
      pitch = 0.75 * d;
      hx = 0.4 * d;
      hy = c > 0.9 ? ly : 0;
    }
    posTo(B, 0, y, 0, fast);
    rotTo(B, pitch, 0, 0, a);
    rotTo(H, hx, hy, fly ? 0 : lt, fast);
    rotTo(wingL, 0, -fold, flapL, fast);
    rotTo(wingR, 0, fold, -flapL, fast);
    rotTo(Tl, tailX + (fly ? 0 : Math.max(0, Math.sin(time * 1.1 + phase)) * 0.25), 0, 0, a);
    rotTo(legs, fly ? 1.3 : -pitch, 0, 0, a);
    const puff = fly ? 1 : 1 + Math.sin(time * 2.6 + phase) * 0.015;
    sclTo(B, puff, puff, puff, a);
  });
}

// ================================================================ enemies

export const glowMat = (hex: number, intensity: number) =>
  new THREE.MeshStandardMaterial({ color: 0x120c06, emissive: hex, emissiveIntensity: intensity, roughness: 0.6 });

/** leaf-atlas card as foliage/moss tuft. Call before the final placement transform. */
function leafCard(size: number, cell: number, tint: THREE.Color, wind: number, phase: number, hang = false, h = size): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = leafUV(cell);
  const g = card(size, h, u0, v0, u1, v1, hang ? 3 : 1, 0);
  setAux(g, (p) => [hang ? (0.5 - p.y / h) * wind : wind * (0.4 + (p.y / h + 0.5) * 0.6), phase]);
  paint(g, (p, n, c) => { c.copy(tint).multiplyScalar(hang ? 0.8 + (p.y / h + 0.5) * 0.3 : 0.75 + (p.y / h + 0.5) * 0.4); });
  return g;
}
/** soften card normals toward a direction so foliage shades as a soft mass */
function softNormals(g: THREE.BufferGeometry, dir: THREE.Vector3, k = 0.7): THREE.BufferGeometry {
  const n = g.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i).lerp(dir, k).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

// ---------------------------------------------------------------- thornling

/**
 * Thornling – a restless bramble bulb (≈0.62 m tall with its leaf tuft, radius 0.3). Faces +Z.
 * Looping states (stateT = seconds): 'idle' (breathing, rustling leaves, blinking eyes), 'walk' (shuffles, uses speed).
 * One-shot states (stateT 0..1): 'hop' (0–0.22 squash, 0.22–0.8 airborne ≈0.32 m arc added locally, 0.8–1 landing squash),
 * 'windup' (leans back, vines flare, eyes brighten, trembles – the lunge telegraph), 'lunge' (stretched forward dive, low
 * local arc; parent moves it), 'hurt' (recoil + shake), 'die' (collapses and curls up, eyes fade), 'spawn' (sprouts from soil).
 */
export function createThornling(): Creature {
  const T = textures();
  const rng = new Rng(1313 + Math.floor(Math.random() * 1e6));
  const rig = new Rig();
  const m = surfMat({ tex: T.bark, scale: 2.2, rough: 0.94, roughVar: 0.25, bump: 2.2, side: THREE.DoubleSide, envIntensity: 0.3 });
  rig.bone('base', null, 0, 0, 0);
  rig.bone('body', 'base', 0, 0.2, 0);
  rig.bone('vines', 'body', 0, 0.25, 0);
  rig.bone('tuft', 'body', 0, 0.44, 0);
  rig.bone('footL', 'body', 0.11, 0.1, 0.07);
  rig.bone('footR', 'body', -0.11, 0.1, 0.07);
  rig.bone('footB', 'body', 0, 0.1, -0.12);
  const husk0 = C(0x6e4c42, 2.0), husk1 = C(0xa87c58, 2.0), ridge = C(0xd0a878, 2.0), sick = C(0x7e8a44, 2.0), hollow = C(0x120c0c, 1);
  const vine = C(0x6f8a3c, 3.0), thornC = C(0xf2e6c8, 2.4), thornD = C(0x7a5638, 2.2);
  // bulb radius profile (used for the husk and to wrap the vines around it)
  const bulbR = (y: number) => 0.215 * Math.sqrt(Math.max(0, 1 - ((y - 0.02) / 0.24) ** 2)) * (1 - 0.42 * smoothstep(0.05, 0.22, y)) + 0.035 * smoothstep(0.12, 0.24, y);
  const HX = 0.115, HY = 0.085, HC = 0.085; // face hollow half-extents & centre height (bulb-local)
  const husk = sculpt(ball(1, 3), (p) => {
    const y = p.y * 0.24 + 0.02;
    const ang = Math.atan2(p.x, p.z);
    const r = bulbR(y) * (1 + 0.075 * Math.sin(ang * 5 + y * 9)) / Math.max(0.001, Math.hypot(p.x, p.z));
    p.x *= r; p.z *= r; p.y = y < -0.1 ? -0.1 + (y + 0.1) * 0.5 : y;
    // carve the face hollow
    if (p.z > 0) {
      const d = (p.x / HX) ** 2 + ((p.y - HC) / HY) ** 2;
      if (d < 1.35) p.z -= 0.085 * smoothstep(1.35, 0.3, d);
    }
  });
  paint(husk, (p, n, c) => {
    const ang = Math.atan2(p.x, p.z);
    c.copy(husk0).lerp(husk1, smoothstep(-0.12, 0.22, p.y));
    c.lerp(ridge, smoothstep(0.3, 1, Math.sin(ang * 5 + p.y * 9)) * 0.45);
    c.lerp(sick, smoothstep(0.55, 0.75, fbm3(p.x * 9, p.y * 9, p.z * 9, 2, 4)) * 0.6);
    c.multiplyScalar(0.72 + 0.28 * sat(n.y * 0.7 + 0.55));
    const d = (p.x / HX) ** 2 + ((p.y - HC) / HY) ** 2;
    if (p.z > 0) c.lerp(hollow, smoothstep(1.3, 0.75, d));
  });
  at(husk, 0, 0.25, 0);
  rig.add(m, husk, 'body');
  // hollow rim: a knotted lip so the face reads as a carved opening
  const rimPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * TAU;
    const x = Math.sin(a) * HX * 1.08, y = HC + Math.cos(a) * HY * 1.12;
    rimPts.push(V(x, 0.25 + y, Math.sqrt(Math.max(0.001, bulbR(y) ** 2 - x * x)) + 0.004));
  }
  const rim = tube(rimPts, rimPts.map((_, i) => 0.02 + 0.008 * Math.sin(i * 2.4)), { radial: 5 });
  rig.add(m, grad(rim, husk1, ridge, 0.24, 0.44), 'body');
  // thorny vines spiralling round the bulb
  const thorn = (pos: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, bone: string) => {
    const g = cone(r, len, 5);
    paint(g, (p, n, c) => { c.copy(thornD).lerp(thornC, smoothstep(0, len * 0.7, p.y)); });
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(pos, q, V(1, 1, 1)));
    rig.add(m, g, bone);
  };
  for (let k = 0; k < 2; k++) {
    const pts: THREE.Vector3[] = [], rad: number[] = [];
    const a0 = k * 2.6 + 0.9, turns = 1.35;
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const y = lerp(-0.07, 0.19, t), a = a0 + t * turns * TAU * (k ? -1 : 1);
      const r = bulbR(y) * (1 + 0.075 * Math.sin(a * 5 + y * 9)) + 0.014;
      // steer clear of the face
      const fz = Math.cos(a) > 0.55 && Math.abs(y - HC) < HY * 1.3 ? 0.03 : 0;
      pts.push(V(Math.sin(a) * (r + fz), 0.25 + y + fz * 2.2, Math.cos(a) * (r + fz)));
      rad.push(lerp(0.026, 0.012, t) * (1 + 0.25 * Math.sin(i * 1.7)));
      if (i % 2 === 1 && !fz) thorn(pts[pts.length - 1], V(Math.sin(a), 0.45 + rng.range(-0.3, 0.5), Math.cos(a)), rng.range(0.08, 0.13), 0.024, 'vines');
    }
    const g = tube(pts, rad, { radial: 5, capStart: true, capEnd: true });
    rig.add(m, grad(g, vine.clone().multiplyScalar(0.7), vine, 0.15, 0.45), 'vines');
  }
  // top knot + curled sprout
  const sprout = limb([[0, 0.45, 0], [0.02, 0.53, -0.02], [0.07, 0.6, -0.03], [0.12, 0.6, 0.0], [0.13, 0.565, 0.03]], [0.035, 0.022, 0.016, 0.012, 0.008], 5);
  rig.add(m, grad(sprout, husk1, vine, 0.45, 0.6), 'tuft');
  // root feet
  const foot = (bone: string, pts: Array<[number, number, number]>) => {
    rig.add(m, grad(limb(pts, [0.06, 0.05, 0.036, 0.016], 6), husk0.clone().multiplyScalar(0.8), husk1, 0, 0.16), bone);
    const e = pts[pts.length - 1], d = pts[pts.length - 2];
    for (const s of [-1, 1]) rig.add(m, solid(limb([[d[0], d[1], d[2]], [e[0] + s * 0.045 * (e[2] - d[2]) * 14, 0.008, e[2] - s * 0.045 * (e[0] - d[0]) * 14]], [0.02, 0.008], 4), husk0), bone);
  };
  foot('footL', [[0.09, 0.15, 0.05], [0.15, 0.09, 0.09], [0.185, 0.035, 0.125], [0.215, 0.012, 0.17]]);
  foot('footR', [[-0.09, 0.15, 0.05], [-0.15, 0.09, 0.09], [-0.185, 0.035, 0.125], [-0.215, 0.012, 0.17]]);
  foot('footB', [[0, 0.15, -0.1], [0.01, 0.09, -0.16], [0.0, 0.035, -0.2], [-0.02, 0.012, -0.245]]);
  // withered leaf tuft
  const L = mats().leaf;
  const tints = [C(0xc2502c, 1.7), C(0xd08430, 1.7), C(0x9a3a2a, 1.7), C(0xd8a23c, 1.6), C(0xb4642e, 1.7), C(0x8e8a3c, 1.5)]; // autumn-withered: reads against green grass from above
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + rng.range(-0.3, 0.3);
    const g = leafCard(rng.range(0.25, 0.33), i % 2, tints[i % tints.length], 0.5, rng.next());
    at(g, 0, 0.1, 0, rng.range(0.3, 0.85), 0, 0); // tilt outward – a crest, not an umbrella, so the thorns show from above
    at(g, 0, 0, 0, 0, a, 0);
    softNormals(g, V(Math.sin(a) * 0.4, 1, Math.cos(a) * 0.4).normalize(), 0.6);
    at(g, 0, 0.43, 0);
    rig.add(L, g, 'tuft');
  }
  const group = rig.build(0.7);
  // eyes (unskinned emissive beads deep in the hollow)
  const eyeMat = glowMat(0xffa838, 2.2);
  const eyes: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(s > 0 ? 0.03 : 0.026, 10, 8), eyeMat);
    rig.attach('body', e, s * 0.05, 0.25 + HC + (s > 0 ? 0.008 : -0.004), 0.118);
    eyes.push(e);
  }
  const B = rig.b;
  let blink = 0, blinkT = rng.range(1, 4), shuffle = 0;
  const seed = rng.range(0, 10);
  const c = new Creature(group, 0.3, 0.62, ({ dt, time, speed, state, stateT }) => {
    const a = kd(22, dt);
    const t = sat(stateT);
    let y = 0, sy = 1 + Math.sin(time * 2.4 + seed) * 0.025, sxz = 1 - Math.sin(time * 2.4 + seed) * 0.012;
    let rx = 0, rz = 0, ry = 0, splay = 0, flare = 1, glow = 2.0 + Math.sin(time * 3.1 + seed) * 0.3, tuftX = Math.sin(time * 1.9 + seed) * 0.06, tuftZ = Math.sin(time * 2.7 + seed) * 0.07, baseY = 0, footLift = 0, scaleAll = 1;
    switch (state) {
      case 'walk':
        shuffle += dt * (6 + speed * 6);
        rz = Math.sin(shuffle) * 0.12;
        y = Math.abs(Math.sin(shuffle)) * 0.03;
        footLift = Math.sin(shuffle);
        break;
      case 'hop': {
        const sq = bump(t, 0, 0.24) + bump(t, 0.78, 1) * 0.8;
        const air = bump(t, 0.2, 0.82);
        y = air * 0.32;
        sy = 1 - sq * 0.26 + air * 0.14;
        sxz = 1 + sq * 0.16 - air * 0.07;
        rx = air * 0.12 - sq * 0.05;
        splay = sq * 0.5 - air * 0.5;
        tuftX = -air * 0.35 + sq * 0.3;
        break;
      }
      case 'windup': {
        const e = ease(t);
        rx = -0.42 * e;
        sy = 1 - 0.2 * e;
        sxz = 1 + 0.12 * e;
        flare = 1 + 0.22 * e + Math.sin(time * 50) * 0.02 * e;
        glow = 2.2 + e * 5.5;
        rz = Math.sin(time * 46) * 0.04 * e;
        tuftX = -0.5 * e;
        splay = 0.35 * e;
        break;
      }
      case 'lunge': {
        const fwd = bump(t, 0, 0.9);
        rx = 0.75 * smoothstep(0, 0.2, t) * smoothstep(1.0, 0.75, t);
        y = fwd * 0.14;
        sy = 1 + 0.18 * fwd;
        sxz = 1 - 0.08 * fwd;
        flare = 1.18;
        glow = 6.5;
        tuftX = 0.5 * fwd;
        splay = -0.6 * fwd;
        break;
      }
      case 'hurt': {
        const d = 1 - t;
        rx = -0.5 * d * d;
        rz = Math.sin(t * 38) * 0.28 * d;
        sy = 1 - 0.15 * bump(t, 0, 0.4);
        glow = 0.6 + t * 1.4;
        tuftX = -0.4 * d;
        break;
      }
      case 'die': {
        const e = ease(t);
        rz = 0.95 * e + Math.sin(t * 30) * 0.1 * (1 - t);
        rx = 0.25 * e;
        sy = 1 - 0.5 * e;
        sxz = 1 + 0.12 * e - 0.25 * smoothstep(0.75, 1, t);
        y = -0.07 * e;
        glow = 2 * (1 - smoothstep(0.1, 0.7, t));
        flare = 1 - 0.25 * e;
        tuftX = 0.9 * e;
        splay = 0.7 * e;
        break;
      }
      case 'spawn': {
        const e = ease(t);
        baseY = -0.6 * (1 - e);
        scaleAll = 0.35 + 0.65 * e;
        ry = (1 - e) * 2.5;
        rz = Math.sin(t * 22) * 0.18 * (1 - t);
        sy = 1 + bump(t, 0.6, 1) * 0.18;
        glow = 2 * smoothstep(0.5, 0.9, t);
        break;
      }
    }
    blinkT -= dt;
    if (blinkT < 0) { blink = 0.14; blinkT = rng.range(1.5, 5); }
    blink = Math.max(0, blink - dt);
    posTo(B.base, 0, baseY, 0, kd(40, dt));
    sclTo(B.base, scaleAll, scaleAll, scaleAll, kd(40, dt));
    rotTo(B.base, 0, ry, 0, kd(40, dt));
    posTo(B.body, 0, y, 0, kd(45, dt));
    rotTo(B.body, rx, 0, rz, a);
    sclTo(B.body, sxz, sy, sxz, a);
    sclTo(B.vines, flare, 1 + (flare - 1) * 0.3, flare, a);
    rotTo(B.tuft, tuftX, 0, tuftZ, kd(12, dt));
    rotTo(B.footL, footLift * 0.35 - splay * 0.4, 0, -splay, a);
    rotTo(B.footR, -footLift * 0.35 - splay * 0.4, 0, splay, a);
    rotTo(B.footB, splay * 0.8, 0, 0, a);
    eyeMat.emissiveIntensity += (glow - eyeMat.emissiveIntensity) * kd(20, dt);
    const ey = blink > 0 ? 0.15 : 1;
    for (const e of eyes) e.scale.y += (ey - e.scale.y) * kd(40, dt);
  }, [m]);
  return c;
}

// ---------------------------------------------------------------- sporecap

/**
 * Sporecap – a rooted mushroom turret (≈0.85 m tall, radius 0.36). Faces +Z; parent yaws the group at its target.
 * `group.userData.muzzle` is an Object3D at the spore vent (forward = its +Z).
 * Looping (stateT seconds): 'idle' (slow sway, breathing cap). One-shot (stateT 0..1): 'windup' (cap swells, stalk
 * squashes, leans back – telegraph), 'shoot' (snaps forward; release the spore at ≈0.15), 'hurt', 'die' (deflates and
 * flops), 'hide' (0 = out, 1 = fully sunk into the ground; play backwards to emerge).
 */
export function createSporecap(): Creature {
  const T = textures();
  const rng = new Rng(1717 + Math.floor(Math.random() * 1e6));
  const rig = new Rig();
  const m = surfMat({ tex: T.plaster, scale: 1.6, rough: 0.86, roughVar: 0.3, bump: 1.4, side: THREE.DoubleSide, envIntensity: 0.35 });
  rig.bone('base', null, 0, 0, 0);
  rig.bone('stalk', 'base', 0, 0.06, 0);
  rig.bone('cap', 'stalk', 0, 0.44, 0);
  rig.bone('lip', 'cap', 0, 0.745, 0.25);
  const cream = C(0xe8dcc0, 1.05), grime = C(0x8a7a5c, 1.05), plum = C(0x8a4a44, 1.05), plumD = C(0x5a2c34, 1.05), wart = C(0xf2e8cc, 1.1), gill = C(0xc9a878, 1.05), dark = C(0x160c10, 1);
  const stalk = lathe([[0.2, 0], [0.17, 0.05], [0.125, 0.14], [0.105, 0.28], [0.1, 0.4], [0.125, 0.5]], 10, 0.012, 3);
  grad(stalk, grime, cream, 0.0, 0.3, (p, n, c) => { c.lerp(grime, smoothstep(0.6, 0.8, fbm3(p.x * 14, p.y * 5, p.z * 14, 2, 8)) * 0.4); });
  rig.add(m, stalk, rig.blend('base', 'stalk', 'y', 0.02, 0.12));
  const skirt = lathe([[0.1, 0.36], [0.17, 0.32], [0.2, 0.27], [0.16, 0.3], [0.1, 0.33]], 10, 0.012, 5);
  rig.add(m, grad(skirt, gill, cream, 0.26, 0.36), 'stalk');
  // cap (dome + gilled underside)
  const capProf: Array<[number, number]> = [[0, 0.84], [0.06, 0.835], [0.13, 0.815], [0.2, 0.78], [0.27, 0.73], [0.33, 0.665], [0.375, 0.59], [0.39, 0.52]];
  const capAt = (r: number): [number, number] => {
    for (let i = 1; i < capProf.length; i++) {
      if (r <= capProf[i][0]) {
        const [r0, y0] = capProf[i - 1], [r1, y1] = capProf[i];
        return [lerp(y0, y1, (r - r0) / (r1 - r0)), -(y1 - y0) / (r1 - r0)];
      }
    }
    return [0.52, 4];
  };
  const capG = lathe([[0.1, 0.5], [0.2, 0.47], [0.33, 0.45], [0.385, 0.475], ...capProf.slice().reverse().map((q) => [Math.max(q[0], 0.0001), q[1]] as [number, number])], 22, 0.014, 9);
  sculpt(capG, (p) => { const a = Math.atan2(p.x, p.z); const k = smoothstep(0.75, 0.45, p.y); p.y += Math.sin(a * 5 + 1) * 0.024 * k; });
  const capTop = C(0x9a5446), capMid = C(0x6e3438), capRim = C(0xb07a52);
  paint(capG, (p, n, c) => {
    if (n.y < -0.2) { c.copy(gill).multiplyScalar(0.65 + 0.35 * Math.abs(Math.sin(Math.atan2(p.x, p.z) * 20))); return; }
    c.copy(capRim).lerp(capMid, smoothstep(0.48, 0.6, p.y)).lerp(capTop, smoothstep(0.66, 0.84, p.y));
    c.lerp(capMid, smoothstep(0.5, 0.7, fbm3(p.x * 7, p.y * 7, p.z * 7, 3, 21)) * 0.55);
    c.multiplyScalar(0.78 + 0.22 * sat(n.y + 0.35));
  });
  rig.add(m, capG, 'cap');
  const up = V(0, 1, 0), q = new THREE.Quaternion();
  for (let i = 0; i < 16; i++) {
    const a = i * 2.39996 + 0.4, r = 0.07 + ((i * 0.618) % 1) * 0.29;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.abs(x) < 0.13 && z > 0.1) continue; // keep the vent clear
    const [y, sl] = capAt(r);
    const w = ball(rng.range(0.03, 0.055) * (1 - r * 0.8), 1, 1, 0.42, 1);
    solid(w, wart.clone().multiplyScalar(rng.range(0.85, 1)));
    q.setFromUnitVectors(up, V(Math.sin(a) * sl, 1, Math.cos(a) * sl).normalize());
    w.applyMatrix4(new THREE.Matrix4().compose(V(x, y + 0.004, z), q, V(1, 1, 1)));
    rig.add(m, w, 'cap');
  }
  // spore vent: puckered ring on the front slope of the cap
  const vent = lathe([[0.04, -0.02], [0.085, -0.01], [0.1, 0.025], [0.08, 0.055], [0.052, 0.045], [0.036, 0.012]], 12, 0.006, 2);
  paint(vent, (p, n, c) => { c.copy(capMid).lerp(cream, smoothstep(0.0, 0.05, p.y) * 0.75); });
  const ventDisc = solid(at(ball(0.056, 1, 1, 0.25, 1), 0, 0.014, 0), dark);
  const ventAll = merge([vent, ventDisc]);
  const [vy] = capAt(0.25);
  at(ventAll, 0, vy, 0.25, 0.78, 0, 0);
  rig.add(m, ventAll, 'lip');
  // roots + pups
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.5, r = rng.range(0.3, 0.42);
    rig.add(m, grad(limb([[Math.sin(a) * 0.14, 0.06, Math.cos(a) * 0.14], [Math.sin(a) * 0.24, 0.035, Math.cos(a) * 0.24], [Math.sin(a + 0.3) * r, 0.006, Math.cos(a + 0.3) * r]], [0.04, 0.024, 0.008], 5), grime.clone().multiplyScalar(0.7), grime, 0, 0.08), 'base');
  }
  for (const [x, z, s] of [[-0.3, 0.14, 0.9], [0.27, -0.2, 0.65]] as const) {
    rig.add(m, grad(at(lathe([[0.04, 0], [0.03, 0.08], [0.035, 0.12]], 6), x, 0, z, 0, 0, 0, s), grime, cream, 0, 0.1), 'base');
    const pc = lathe([[0.03, 0.1], [0.09, 0.1], [0.085, 0.14], [0.05, 0.19], [0.0001, 0.2]], 8);
    rig.add(m, grad(at(pc, x, 0, z, 0, 0, 0, s), plumD, plum, 0.08, 0.2), 'base');
  }
  const group = rig.build(0.9);
  const eyeMat = glowMat(0xffa838, 2.0);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), eyeMat);
    e.scale.set(1, 1.35, 0.6);
    rig.attach('stalk', e, s * 0.045, 0.385, 0.098);
  }
  const muzzle = rig.attach('lip', new THREE.Object3D(), 0, 0.79, 0.295);
  muzzle.rotation.x = -0.82; // +Z of the muzzle points forward-up out of the vent
  group.userData.muzzle = muzzle;
  const B = rig.b;
  const seed = rng.range(0, 10);
  return new Creature(group, 0.36, 0.85, ({ dt, time, state, stateT }) => {
    const a = kd(18, dt);
    const t = sat(stateT);
    const br = Math.sin(time * 1.8 + seed);
    let capS = 1 + br * 0.03, capY = 1 - br * 0.03, lean = Math.sin(time * 0.9 + seed) * 0.04, side = Math.sin(time * 0.7 + seed * 2) * 0.05, stalkY = 1, sink = 0, lip = 1, glow = 1.8 + br * 0.3, capZ = 0;
    switch (state) {
      case 'windup': {
        const e = ease(t);
        capS = 1 + 0.22 * e + Math.sin(time * 40) * 0.012 * e;
        capY = 1 + 0.1 * e;
        stalkY = 1 - 0.16 * e;
        lean = -0.3 * e;
        lip = 1 - 0.35 * e;
        glow = 2 + 5 * e;
        break;
      }
      case 'shoot': {
        const snap = bump(t, 0, 0.5), rec = smoothstep(0.3, 1, t);
        capS = 1.22 - 0.4 * smoothstep(0, 0.15, t) + 0.18 * rec;
        capY = 1.1 - 0.35 * snap + 0.0 * rec;
        lean = -0.3 + 0.75 * smoothstep(0, 0.14, t) - 0.45 * rec;
        stalkY = 0.84 + 0.26 * smoothstep(0, 0.15, t) - 0.1 * rec;
        lip = 0.65 + 1.0 * bump(t, 0.05, 0.6);
        glow = 7 * (1 - rec) + 2;
        break;
      }
      case 'hurt': {
        const d = 1 - t;
        lean = -0.35 * d * d;
        side = Math.sin(t * 34) * 0.3 * d;
        capY = 1 - 0.2 * bump(t, 0, 0.5);
        glow = 0.5 + t * 1.5;
        break;
      }
      case 'die': {
        const e = ease(t);
        capS = 1 - 0.22 * e;
        capY = 1 - 0.45 * e;
        capZ = 1.1 * e;
        stalkY = 1 - 0.45 * e;
        lean = 0.3 * e;
        side = Math.sin(t * 26) * 0.12 * (1 - t);
        glow = 2 * (1 - smoothstep(0, 0.6, t));
        break;
      }
      case 'hide': {
        const e = ease(t);
        sink = e;
        capY = 1 - 0.3 * e;
        capS = 1 - 0.12 * e;
        stalkY = 1 - 0.3 * e;
        glow = 2 * (1 - e);
        break;
      }
    }
    posTo(B.base, 0, -sink * 0.74, 0, a);
    sclTo(B.stalk, 1 + (1 - stalkY) * 0.5, stalkY, 1 + (1 - stalkY) * 0.5, a);
    rotTo(B.stalk, lean, 0, side, a);
    sclTo(B.cap, capS, capY, capS, a);
    rotTo(B.cap, lean * 0.5, 0, side * 0.6 + capZ, a);
    sclTo(B.lip, lip, 1, lip, kd(30, dt));
    eyeMat.emissiveIntensity += (glow - eyeMat.emissiveIntensity) * kd(20, dt);
  }, [m]);
}

/** Spore projectile: fuzzy glowing seed (≈0.11 m radius). `userData.update(time)` spins and pulses it. */
export function createSporeBall(): THREE.Object3D {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 1), glowMat(0xd4f06a, 3.2));
  const parts: THREE.BufferGeometry[] = [];
  const rng = new Rng(5);
  for (let i = 0; i < 16; i++) {
    const d = V(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
    const c = cone(0.012, rng.range(0.05, 0.09), 4);
    paint(c, (p, n, col) => { col.setRGB(0.5, 0.42, 0.22).lerp(_c.setRGB(1.3, 1.25, 0.8), smoothstep(0, 0.07, p.y)); });
    c.applyMatrix4(new THREE.Matrix4().compose(d.clone().multiplyScalar(0.055), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d), V(1, 1, 1)));
    parts.push(c);
  }
  const fuzz = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: 0x6a7a20, emissiveIntensity: 0.6 }));
  fuzz.castShadow = true;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures().particle, color: 0xcfe870, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(0.5);
  g.add(core, fuzz, halo);
  g.userData.update = (time: number) => {
    g.rotation.set(time * 3.1, time * 4.3, time * 1.7);
    const s = 1 + Math.sin(time * 14) * 0.1;
    core.scale.setScalar(s);
    halo.scale.setScalar(0.5 + Math.sin(time * 9) * 0.06);
  };
  return g;
}

// ---------------------------------------------------------------- guardian

/**
 * Mossbound Sentinel – ruin mini-boss (≈2.35 m tall, radius 0.9). A walking shrine: masonry blocks around a chest niche
 * that holds a lantern core, bound by roots; huge left arm (+X) with a block fist, slim broken right arm. Faces +Z.
 * userData: `core` (Object3D in the chest niche), `fist` (Object3D at the big fist), `setCoreColor(hex, intensity)`.
 * `creature.onStomp` fires when a foot lands during 'walk'.
 * Looping (stateT seconds): 'dormant' (kneeling statue, glow off), 'idle', 'walk' (stomp cycle, uses speed ≈0.6–1.4).
 * One-shot (stateT 0..1): 'awaken' (rises from the kneel; glow fades in), 'slamWindup' (big arm overhead),
 * 'slam' (arm crashes down in front – IMPACT at 0.35, fist lands ≈1.5 m ahead; recovers after 0.6),
 * 'sweepWindup' (torso coils to its left, arm out), 'sweep' (horizontal arc left→right, damaging 0.15–0.5, reach ≈1.9 m),
 * 'stagger' (reels, arms loose – vulnerable), 'hurt' (short jolt), 'die' (crumbles to a resting pile; glow turns teal).
 */
export function createGuardian(): Creature {
  const T = textures();
  const rng = new Rng(4242);
  const rig = new Rig();
  const stone = surfMat({ tex: T.ruin, scale: 0.62, rough: 0.94, roughVar: 0.3, bump: 2.6, envIntensity: 0.4 });
  const bark = surfMat({ tex: T.bark, scale: 1.6, rough: 0.95, roughVar: 0.2, bump: 2.4, envIntensity: 0.3 });
  const L = mats().leaf;
  rig.bone('base', null, 0, 0, 0);
  rig.bone('hips', 'base', 0, 0.86, 0);
  rig.bone('torso', 'hips', 0, 1.1, 0);
  rig.bone('head', 'torso', 0, 2.02, 0.06);
  rig.bone('armL', 'torso', 0.74, 1.74, 0);
  rig.bone('foreL', 'armL', 0.98, 1.16, 0.04);
  rig.bone('armR', 'torso', -0.68, 1.7, 0);
  rig.bone('foreR', 'armR', -0.8, 1.2, 0.04);
  rig.bone('legL', 'hips', 0.3, 0.82, 0);
  rig.bone('shinL', 'legL', 0.32, 0.44, 0.02);
  rig.bone('legR', 'hips', -0.3, 0.82, 0);
  rig.bone('shinR', 'legR', -0.32, 0.44, 0.02);

  const mossC = new THREE.Color(0.5, 0.66, 0.26), mossD = new THREE.Color(0.3, 0.44, 0.2);
  const tones = [new THREE.Color(1.0, 0.98, 0.93), new THREE.Color(0.9, 0.93, 0.95), new THREE.Color(1.06, 1.0, 0.9), new THREE.Color(0.84, 0.86, 0.84)];
  let bi = 0;
  /** weathered masonry block, painted in local space (moss on top, grime below) then placed */
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, bone: string | SkinFn, rx = 0, ry = 0, rz = 0, moss = 0.6) => {
    const s = ++bi;
    const g = softBox(w, h, d, Math.min(w, h, d) * 0.11, 2);
    wobble(g, 0.016, 2.6, s * 7);
    // knock a corner off some blocks
    if (s % 3 === 0) {
      const cx = rng.sign() * w * 0.5, cy = h * 0.5, cz = rng.sign() * d * 0.5, r = Math.min(w, h, d) * 0.55;
      sculpt(g, (p) => { const dd = Math.hypot(p.x - cx, p.y - cy, p.z - cz); if (dd < r) { const k = (1 - dd / r) * 0.5; p.x -= (cx - p.x) * -k * 0 + Math.sign(cx) * r * k * 0.5; p.y -= r * k * 0.6; p.z -= Math.sign(cz) * r * k * 0.5; } });
    }
    const tone = tones[s % tones.length];
    paint(g, (p, n, c) => {
      c.copy(tone).multiplyScalar(0.72 + 0.28 * smoothstep(-h * 0.5, h * 0.3, p.y));
      const nz = fbm3(p.x * 3 + s, p.y * 3, p.z * 3 + s * 2, 2, 11);
      c.lerp(nz > 0.5 ? mossC : mossD, smoothstep(0.35, 0.85, n.y) * smoothstep(0.3, 0.6, nz + moss * 0.4) * moss);
      c.lerp(mossD, smoothstep(0.62, 0.8, nz) * 0.35 * moss);
    });
    at(g, x, y, z, rx, ry, rz);
    rig.add(stone, g, bone);
    return g;
  };
  /** fluted column drum (lathe) between two heights */
  const drum = (r: number, y0: number, y1: number, x: number, z: number, bone: string, rz = 0) => {
    const h = y1 - y0;
    const g = lathe([[0.0001, 0], [r * 0.92, 0], [r * 1.08, 0.03], [r * 1.08, 0.08], [r * 0.94, 0.11], [r * 0.94, h - 0.11], [r * 1.08, h - 0.08], [r * 1.08, h - 0.03], [r * 0.92, h], [0.0001, h]], 12, 0.012, ++bi);
    sculpt(g, (p) => { const a = Math.atan2(p.x, p.z); const k = 1 - 0.05 * Math.pow(Math.abs(Math.sin(a * 6)), 0.5) * smoothstep(0.1, 0.13, p.y) * smoothstep(h - 0.1, h - 0.13, p.y); p.x *= k; p.z *= k; });
    const tone = tones[bi % tones.length];
    paint(g, (p, n, c) => { c.copy(tone).multiplyScalar(0.75 + 0.25 * smoothstep(0, h, p.y)); c.lerp(mossD, smoothstep(0.55, 0.75, fbm3(p.x * 4, p.y * 4, p.z * 4, 2, bi)) * 0.5); });
    at(g, x, y0, z, 0, 0, rz);
    rig.add(stone, g, bone);
  };
  // pelvis + tabard slab
  block(0.8, 0.34, 0.52, 0, 0.88, 0, 'hips');
  block(0.3, 0.44, 0.09, 0, 0.72, 0.27, 'hips', -0.12, 0, 0, 0.2);
  // torso = shrine niche: back slab, two piers, sill, lintel (a real cavity in the middle)
  block(1.02, 0.84, 0.3, 0, 1.56, -0.2, 'torso');
  block(0.38, 0.62, 0.46, 0.35, 1.5, 0.13, 'torso', 0, -0.06, 0.03);
  block(0.36, 0.6, 0.44, -0.35, 1.49, 0.13, 'torso', 0, 0.05, -0.02);
  block(0.56, 0.18, 0.44, 0, 1.2, 0.12, 'torso', 0, 0, 0, 0.3);
  block(1.2, 0.26, 0.66, 0, 1.93, 0.05, 'torso', 0, 0, 0.02, 0.9);
  block(0.28, 0.3, 0.12, 0, 1.9, 0.4, 'torso', -0.22, 0, 0, 0.1); // keystone (carries the sigil)
  // head: worn block with a slanted broken capital
  block(0.4, 0.32, 0.38, 0, 2.2, 0.08, 'head', 0, 0.06, 0, 0.3);
  block(0.54, 0.1, 0.5, 0.01, 2.39, 0.07, 'head', 0.05, 0.12, -0.07, 1);
  block(0.2, 0.12, 0.2, -0.1, 2.47, 0.02, 'head', 0, 0.5, 0.1, 1);
  // big left arm: boulder shoulder, upper block, column forearm, block fist with knuckles
  const sh = sculpt(ball(0.36, 2, 1.05, 0.9, 1.0), (p) => { if (p.y < -0.12) p.y = -0.12 + (p.y + 0.12) * 0.4; });
  wobble(sh, 0.035, 2.2, 5);
  paint(sh, (p, n, c) => { c.copy(tones[2]).multiplyScalar(0.8 + 0.2 * sat(n.y + 0.5)); c.lerp(mossC, smoothstep(0.2, 0.8, n.y) * smoothstep(0.35, 0.6, fbm3(p.x * 3, p.y * 3, p.z * 3, 2, 3)) * 0.9); });
  rig.add(stone, at(sh, 0.8, 1.8, 0), 'armL');
  block(0.32, 0.5, 0.32, 0.9, 1.42, 0.02, 'armL', 0, 0.2, -0.12, 0.3);
  drum(0.23, 0.62, 1.14, 0.99, 0.05, 'foreL');
  block(0.52, 0.42, 0.52, 1.0, 0.45, 0.08, 'foreL', 0, 0.1, 0, 0.4);
  for (let i = 0; i < 3; i++) block(0.15, 0.12, 0.16, 0.84 + i * 0.16, 0.3, 0.33, 'foreL', 0.2, 0, 0, 0.1);
  // slim right arm
  block(0.38, 0.3, 0.38, -0.72, 1.78, 0, 'armR', 0, -0.15, 0.08, 0.8);
  block(0.22, 0.44, 0.22, -0.78, 1.44, 0.02, 'armR', 0, 0, 0.1, 0.2);
  drum(0.115, 0.72, 1.18, -0.8, 0.04, 'foreR');
  block(0.26, 0.22, 0.26, -0.8, 0.62, 0.06, 'foreR', 0, 0.3, 0, 0.3);
  // legs
  for (const s of [-1, 1]) {
    const Lg = s > 0 ? 'legL' : 'legR', Sh = s > 0 ? 'shinL' : 'shinR';
    block(0.34, 0.4, 0.36, s * 0.3, 0.63, 0, Lg, 0, s * 0.1, 0, 0.3);
    drum(0.185, 0.12, 0.45, s * 0.32, 0.02, Sh);
    block(0.42, 0.14, 0.58, s * 0.32, 0.07, 0.09, Sh, 0, s * -0.12, 0, 0.5);
  }
  // binding roots
  const brown = C(0xa88a62, 3.3), brownD = C(0x7a6248, 3.0);
  const root = (pts: Array<[number, number, number]>, r0: number, r1: number, bone: string | SkinFn) => {
    const sm = new THREE.CatmullRomCurve3(pts.map((p) => V(...p))).getPoints(pts.length * 4);
    const g = tube(sm, (t) => lerp(r0, r1, t) * (1 + 0.2 * Math.sin(t * 19)), { radial: 6, capStart: true, capEnd: true });
    grad(g, brownD, brown, 0.3, 2.2, (p, n, c) => { c.lerp(mossD, sat(n.y) * 0.3); });
    rig.add(bark, g, bone);
  };
  const iT = rig.idx('torso'), iH = rig.idx('hips');
  // spine roots between pelvis and torso
  for (const s of [-1, 1]) root([[s * 0.22, 0.95, -0.12], [s * 0.3, 1.05, -0.05], [s * 0.2, 1.16, 0.0], [s * 0.28, 1.3, -0.3]], 0.075, 0.05, (p) => [iH, iT, smoothstep(0.98, 1.14, p.y)]);
  root([[0, 0.95, 0.1], [0.05, 1.04, 0.16], [-0.03, 1.13, 0.12]], 0.07, 0.06, (p) => [iH, iT, smoothstep(0.98, 1.12, p.y)]);
  // roots caging the core
  root([[-0.2, 1.28, 0.34], [-0.06, 1.42, 0.4], [0.08, 1.62, 0.39], [0.22, 1.8, 0.33]], 0.03, 0.018, 'torso');
  root([[0.2, 1.3, 0.34], [0.1, 1.46, 0.39], [-0.12, 1.66, 0.38], [-0.2, 1.82, 0.32]], 0.026, 0.016, 'torso');
  // shoulder / arm bindings
  const iAL = rig.idx('armL'), iFL = rig.idx('foreL'), iAR = rig.idx('armR'), iFR = rig.idx('foreR');
  root([[0.45, 2.0, -0.2], [0.75, 2.12, -0.1], [1.08, 1.9, 0.12], [1.02, 1.6, 0.26], [0.8, 1.4, 0.16], [0.82, 1.2, -0.14], [1.1, 1.05, -0.2], [1.22, 0.9, 0.05], [1.05, 0.72, 0.3]], 0.06, 0.03, (p) => (p.y > 1.75 && p.x < 0.7 ? [iT, iAL, smoothstep(0.5, 0.75, p.x)] : [iAL, iFL, smoothstep(1.25, 1.1, p.y)]));
  root([[0.6, 1.5, 0.3], [0.86, 1.62, 0.3], [1.14, 1.5, 0.1], [1.1, 1.3, -0.16]], 0.04, 0.02, (p) => [iT, iAL, smoothstep(0.6, 0.8, p.x)]);
  root([[-0.4, 2.0, -0.15], [-0.7, 1.98, 0.1], [-0.95, 1.7, 0.16], [-0.9, 1.4, -0.1], [-0.68, 1.25, 0.0], [-0.72, 1.05, 0.16], [-0.94, 0.9, 0.08]], 0.045, 0.02, (p) => (p.y > 1.8 && p.x > -0.66 ? [iT, iAR, smoothstep(-0.5, -0.7, p.x)] : [iAR, iFR, smoothstep(1.28, 1.12, p.y)]));
  // knee bindings
  for (const s of [-1, 1]) {
    const iL = rig.idx(s > 0 ? 'legL' : 'legR'), iS = rig.idx(s > 0 ? 'shinL' : 'shinR');
    root([[s * 0.12, 0.6, 0.16], [s * 0.34, 0.5, 0.24], [s * 0.54, 0.44, 0.06], [s * 0.42, 0.4, -0.2], [s * 0.16, 0.34, -0.14]], 0.045, 0.03, (p) => [iL, iS, smoothstep(0.5, 0.4, p.y)]);
  }
  // moss tufts + hanging vines (wind-animated leaf cards)
  const mossTint = [C(0x7f9a3a, 1.5), C(0x5f8436, 1.5), C(0x9ab04a, 1.5), C(0x4f7030, 1.5)];
  const tuft = (x: number, y: number, z: number, size: number, bone: string) => {
    for (let i = 0; i < 3; i++) {
      const g = leafCard(size * rng.range(0.8, 1.2), 1, mossTint[rng.int(0, 3)], 0.25, rng.next());
      at(g, 0, 0, 0, -Math.PI / 2 + rng.range(-0.5, 0.5), rng.range(0, TAU), rng.range(-0.4, 0.4));
      softNormals(g, V(0, 1, 0), 0.75);
      at(g, x + rng.range(-0.08, 0.08), y + i * 0.03, z + rng.range(-0.08, 0.08));
      rig.add(L, g, bone);
    }
  };
  tuft(0.82, 2.1, 0.02, 0.62, 'armL');
  tuft(0.66, 2.08, -0.16, 0.45, 'armL');
  tuft(-0.72, 1.96, 0.0, 0.46, 'armR');
  tuft(0.02, 2.47, 0.1, 0.5, 'head');
  tuft(-0.3, 2.09, -0.1, 0.5, 'torso');
  tuft(0.3, 2.08, 0.2, 0.36, 'torso');
  tuft(1.0, 0.68, 0.12, 0.4, 'foreL');
  const vineAt = (x: number, y: number, z: number, h: number, ry: number, bone: string) => {
    const g = leafCard(h * 0.7, 3, mossTint[rng.int(0, 3)], 0.5, rng.next(), true, h);
    softNormals(g, V(0, 0.6, 0.8).normalize(), 0.5);
    at(g, 0, -h / 2, 0, 0, ry, 0);
    at(g, x, y, z);
    rig.add(L, g, bone);
  };
  vineAt(0.5, 1.82, 0.4, 0.62, 0.1, 'torso');
  vineAt(-0.5, 1.82, 0.39, 0.5, -0.15, 'torso');
  vineAt(1.12, 1.66, 0.2, 0.7, 0.9, 'armL');
  vineAt(0.86, 1.62, -0.34, 0.6, 2.8, 'armL');
  vineAt(-0.9, 1.66, 0.14, 0.5, -0.8, 'armR');
  vineAt(0.0, 2.36, -0.2, 0.5, 3.14, 'head');

  const group = rig.build(2.4);
  // glowing parts
  const coreMat = glowMat(0xffa030, 0);
  const eyeMat = glowMat(0xffa030, 0);
  const core = new THREE.Group();
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.115, 2), coreMat);
  const cageMat = surfMat({ tex: T.metal, scale: 2, rough: 0.6, metal: 0.7, color: 0x4a4038, bump: 1 });
  const cage = new THREE.Mesh(merge([0, 1, 2].map((i) => prep(at(new THREE.TorusGeometry(0.135, 0.012, 5, 16), 0, 0, 0, i === 0 ? Math.PI / 2 : 0, (i * Math.PI) / 2, 0)))), cageMat);
  cage.castShadow = true;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.particle, color: 0xffa030, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(1.1);
  core.add(orb, cage, halo);
  rig.attach('torso', core, 0, 1.52, 0.16);
  const eyes: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.034, 0.03), eyeMat);
    rig.attach('head', e, s * 0.095, 2.2, 0.275);
    e.rotation.z = s * -0.16;
    eyes.push(e);
  }
  const sg = new THREE.PlaneGeometry(0.22, 0.22);
  const uv = sg.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + uv.getX(i) * 0.25, uv.getY(i) * 0.25);
  const sigilMat = new THREE.MeshBasicMaterial({ map: T.runes, color: 0x000000, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const sigil = new THREE.Mesh(sg, sigilMat);
  rig.attach('torso', sigil, 0, 1.915, 0.468);
  sigil.rotation.x = -0.22;
  const fist = rig.attach('foreL', new THREE.Object3D(), 1.0, 0.4, 0.1);
  group.userData.core = core;
  group.userData.fist = fist;
  const glowCol = new THREE.Color(0xffa030), targetCol = new THREE.Color(0xffa030);
  let targetI = 3.0, userI = 3.0;
  group.userData.setCoreColor = (hex: number, intensity: number) => { targetCol.set(hex); userI = intensity; };

  const B = rig.b;
  let phase = 0, lastStep = 0;
  const bend = (drop: number) => Math.acos(clamp(1 - drop / 0.8, -1, 1));
  const cr: Creature = new Creature(group, 0.9, 2.35, ({ dt, time, speed, state, stateT }) => {
    const t = sat(stateT);
    let rate = 9;
    // pose channels
    let baseY = 0, drop = 0, hipRX = 0, hipRZ = 0, hipRY = 0, toRX = 0, toRY = 0, toRZ = 0, hdRX = 0, hdRY = 0, hdRZ = 0;
    let aLX = 0.05, aLZ = 0.06, fLX = -0.12, aRX = 0.05, aRZ = -0.08, fRX = -0.2;
    let lLX = 0, lRX = 0, sLX = 0, sRX = 0, kneel = 0;
    let glow = 1, flicker = 0, shake = 0;
    const breath = Math.sin(time * 1.3);
    const idlePose = () => {
      toRX = 0.05 + breath * 0.015;
      toRZ = Math.sin(time * 0.7) * 0.015;
      hdRY = Math.sin(time * 0.5) * 0.25;
      hdRX = 0.08;
      aLZ = 0.07 + breath * 0.01;
      aLX = 0.06 + Math.sin(time * 0.9) * 0.03;
      fLX = -0.15;
      drop = 0.03 + breath * 0.008;
    };
    const dormantPose = (k: number) => {
      drop = lerp(drop, 0.36, k); kneel = k;
      toRX = lerp(toRX, 0.5, k); hdRX = lerp(hdRX, 0.55, k); hdRY *= 1 - k; toRZ *= 1 - k;
      aLX = lerp(aLX, -0.52, k); fLX = lerp(fLX, -0.5, k); aLZ = lerp(aLZ, 0.1, k);
      aRX = lerp(aRX, -0.6, k); fRX = lerp(fRX, -0.9, k);
    };
    switch (state) {
      case 'dormant':
        dormantPose(1);
        glow = 0;
        rate = 6;
        break;
      case 'awaken': {
        idlePose();
        const k = 1 - ease(seg(t, 0.25, 0.95));
        dormantPose(k);
        shake = bump(t, 0.0, 0.6) * 0.035;
        hdRX += bump(t, 0.05, 0.4) * -0.35; // head lifts first
        glow = smoothstep(0.05, 0.5, t);
        flicker = 1 - smoothstep(0.3, 0.8, t);
        rate = 10;
        break;
      }
      case 'walk': {
        phase += dt * (1.6 + speed * 2.2);
        const s = Math.sin(phase), c = Math.cos(phase);
        lLX = s * 0.5; lRX = -s * 0.5;
        sLX = Math.max(0, c) * 0.9 + 0.1; sRX = Math.max(0, -c) * 0.9 + 0.1;
        drop = 0.05 + Math.abs(s) * 0.07;
        hipRZ = c * 0.07; toRZ = -c * 0.05;
        hipRY = s * 0.1; toRY = -s * 0.18;
        toRX = 0.12;
        aLX = -s * 0.3 + 0.05; aRX = s * 0.4;
        fLX = -0.25; hdRX = 0.05;
        const step = Math.floor(phase / Math.PI + 0.5);
        if (step !== lastStep) { lastStep = step; cr.onStomp?.(); }
        rate = 12;
        break;
      }
      case 'slamWindup': {
        const e = ease(t);
        idlePose();
        aLX = lerp(aLX, -2.75, e); fLX = lerp(fLX, -0.5, e); aLZ = lerp(aLZ, 0.25, e);
        toRX = lerp(toRX, -0.28, e); toRY = lerp(0, -0.25, e);
        hdRX = lerp(hdRX, -0.2, e);
        drop = lerp(drop, 0.1, e);
        aRX = lerp(aRX, 0.5, e);
        shake = e * 0.012;
        glow = 1 + e * 1.2;
        rate = 14;
        break;
      }
      case 'slam': {
        const hit = Math.pow(seg(t, 0, 0.35), 2.2); // accelerating strike, lands at 0.35
        const rec = ease(seg(t, 0.62, 1));
        const k = hit * (1 - rec);
        idlePose();
        aLX = lerp(-2.75, -1.18, hit); aLX = lerp(aLX, 0.05, rec);
        fLX = lerp(-0.5, -0.05, hit); fLX = lerp(fLX, -0.15, rec);
        aLZ = lerp(0.25, 0.05, hit);
        toRX = lerp(-0.28, 0.62, hit) * (1 - rec) + 0.05 * rec;
        toRY = lerp(-0.25, 0.12, hit) * (1 - rec);
        drop = lerp(0.1, 0.3, k);
        hdRX = 0.2 * k;
        aRX = lerp(0.5, -0.4, hit) * (1 - rec);
        shake = bump(t, 0.35, 0.55) * 0.03;
        glow = 2.2 - rec * 1.2;
        rate = 30;
        break;
      }
      case 'sweepWindup': {
        const e = ease(t);
        idlePose();
        toRY = lerp(0, 1.0, e); hipRY = lerp(0, 0.2, e);
        aLZ = lerp(aLZ, 1.15, e); aLX = lerp(aLX, 0.35, e); fLX = lerp(fLX, -0.3, e);
        toRX = lerp(toRX, 0.22, e); drop = lerp(drop, 0.16, e);
        hdRY = -0.6 * e; // keeps looking at the target
        aRX = -0.3 * e;
        glow = 1 + e * 1.2;
        rate = 14;
        break;
      }
      case 'sweep': {
        const sw = ease(seg(t, 0, 0.5)), rec = ease(seg(t, 0.62, 1));
        idlePose();
        toRY = lerp(1.0, -1.15, sw) * (1 - rec);
        hipRY = lerp(0.2, -0.25, sw) * (1 - rec);
        aLZ = lerp(1.15, 1.0, sw) * (1 - rec) + 0.07 * rec;
        aLX = lerp(0.35, -1.25, sw) * (1 - rec) + 0.05 * rec;
        fLX = lerp(-0.3, -0.1, sw) * (1 - rec) - 0.15 * rec;
        toRX = 0.3 * (1 - rec) + 0.05 * rec;
        drop = 0.18 * (1 - rec) + 0.03;
        hdRY = lerp(-0.6, 0.5, sw) * (1 - rec);
        aRX = 0.5 * sw * (1 - rec);
        glow = 2.2 - rec * 1.2;
        rate = 26;
        break;
      }
      case 'stagger': {
        const d = bump(t, 0, 1) * 0.6 + (1 - t) * 0.4;
        idlePose();
        toRX = -0.3 * d + Math.sin(t * 9) * 0.06; toRZ = Math.sin(t * 7) * 0.14 * d;
        hdRX = -0.35 * d; hdRZ = Math.sin(t * 11) * 0.25 * d;
        aLX = 0.5 * d; aLZ = 0.35 * d + 0.07; fLX = -0.5 * d;
        aRX = 0.6 * d; aRZ = -0.4 * d;
        drop = 0.12 * d; lLX = -0.25 * d; lRX = 0.2 * d;
        flicker = 0.8; glow = 0.7;
        rate = 12;
        break;
      }
      case 'hurt': {
        const d = (1 - t) * (1 - t);
        idlePose();
        toRX -= 0.25 * d; hdRX -= 0.3 * d; aLZ += 0.2 * d; aRZ -= 0.25 * d;
        shake = d * 0.03;
        flicker = d;
        rate = 26;
        break;
      }
      case 'die': {
        // reels, then sinks back into a kneeling, bowed heap – the chest niche stays visible so the teal glow reads
        const a1 = ease(seg(t, 0.0, 0.3)), a2 = Math.pow(seg(t, 0.28, 0.72), 2), a3 = ease(seg(t, 0.72, 1));
        toRX = -0.25 * a1 * (1 - a2) + 0.3 * a2 + 0.05 * a3;
        toRZ = Math.sin(t * 20) * 0.08 * (1 - a2) - 0.1 * a2;
        toRY = -0.18 * a2;
        drop = 0.1 * a1 + 0.36 * a2 + 0.05 * a3;
        kneel = a2;
        hdRX = -0.3 * a1 * (1 - a2) + 0.62 * a2; hdRZ = 0.26 * a2 + 0.1 * a3; hdRY = 0.3 * a2;
        aLX = 0.4 * a1 * (1 - a2) - 0.3 * a2; aLZ = 0.07 + 0.3 * a2; fLX = -0.25 * a2 - 0.1 * a3;
        aRX = 0.5 * a1 * (1 - a2) - 0.3 * a2; aRZ = -0.08 - 0.34 * a2; fRX = -0.4 * a2;
        baseY = -0.05 * a3;
        shake = bump(t, 0.25, 0.75) * 0.03;
        glow = lerp(1, 0.6, a2);
        flicker = (1 - a2) * 0.9;
        rate = 16;
        break;
      }
      default:
        idlePose();
    }
    // knees: both legs fold to absorb the drop; kneeling puts the right knee forward on the ground
    const b = bend(Math.max(0, drop));
    lLX += -b; sLX += 2 * b;
    lRX += -b * (1 + kneel * 0.45); sRX += 2 * b * (1 + kneel * 0.12);
    const a = kd(rate, dt);
    const sx = shake ? (hash3(Math.floor(time * 60), 1, 0, 7) - 0.5) * shake : 0, sz = shake ? (hash3(Math.floor(time * 60), 2, 0, 7) - 0.5) * shake : 0;
    posTo(B.base, sx, baseY, sz, kd(40, dt));
    posTo(B.hips, 0, -drop, kneel * 0.06, a);
    rotTo(B.hips, hipRX, hipRY, hipRZ, a);
    rotTo(B.torso, toRX, toRY, toRZ, a);
    rotTo(B.head, hdRX, hdRY, hdRZ, kd(rate * 0.8, dt));
    rotTo(B.armL, aLX, 0, aLZ, a);
    rotTo(B.foreL, fLX, 0, 0, a);
    rotTo(B.armR, aRX, 0, aRZ, a);
    rotTo(B.foreR, fRX, 0, 0, a);
    rotTo(B.legL, lLX, 0, 0, a);
    rotTo(B.shinL, sLX, 0, 0, a);
    rotTo(B.legR, lRX, 0, 0, a);
    rotTo(B.shinR, sRX, 0, 0, a);
    // glow: amber while hostile, teal once pacified ('die' ends teal)
    if (state === 'die') targetCol.set(PAL.rune).lerp(_c.set(0xffa030), 1 - smoothstep(0.35, 0.8, t));
    glowCol.lerp(targetCol, kd(6, dt));
    const fl = flicker > 0 ? 1 - flicker * (0.5 + 0.5 * Math.sin(time * 47) * Math.sin(time * 31)) : 1;
    targetI = userI * glow * fl * (1 + Math.sin(time * 2.6) * 0.08);
    coreMat.emissive.copy(glowCol);
    coreMat.emissiveIntensity += (targetI - coreMat.emissiveIntensity) * kd(14, dt);
    eyeMat.emissive.copy(glowCol);
    eyeMat.emissiveIntensity = coreMat.emissiveIntensity * 0.9;
    const gi = coreMat.emissiveIntensity;
    sigilMat.color.copy(glowCol).multiplyScalar(gi * 0.8);
    (halo.material as THREE.SpriteMaterial).color.copy(glowCol);
    (halo.material as THREE.SpriteMaterial).opacity = Math.min(0.5, gi * 0.1);
    orb.scale.setScalar(1 + Math.sin(time * 2.6) * 0.04);
    cage.rotation.y = time * 0.4;
  }, [stone, bark]);
  return cr;
}

// ---------------------------------------------------------------- dev previews
export type Seq = Array<[state: string, dur: number, speed?: number, oneShot?: boolean]>;
/** drives a creature through a looping sequence of states from the viewer clock */
function demo(c: Creature, seq: Seq, offset = 0): THREE.Group {
  const total = seq.reduce((s, e) => s + e[1], 0);
  c.group.userData.update = (time: number, dt: number) => {
    let t = (((time + offset) % total) + total) % total;
    for (const [state, dur, speed, one] of seq) {
      if (t < dur) {
        c.update({ dt, time, speed: speed ?? 0, state, stateT: one ? t / dur : t });
        return;
      }
      t -= dur;
    }
  };
  return c.group;
}
function lineup(items: Array<() => THREE.Object3D>, spacing: number, cols = 99): THREE.Group {
  const g = new THREE.Group();
  const objs = items.map((f) => f());
  objs.forEach((o, i) => {
    const row = Math.floor(i / cols), col = i % cols, n = Math.min(cols, objs.length);
    o.position.x += (col - (n - 1) / 2) * spacing;
    o.position.z += row * spacing;
    g.add(o);
  });
  g.userData.update = (time: number, dt: number) => objs.forEach((o) => o.userData.update?.(time, dt));
  return g;
}
/** n copies of one creature, each at a different point of the sequence (one screenshot shows every pose) */
export const poses = (mk: () => Creature, seq: Seq, spacing: number, cols = 99) => () => {
  let acc = 0;
  return lineup(seq.map((e) => { const off = acc + e[1] * 0.5; acc += e[1]; return () => demo(mk(), seq, off); }), spacing, cols);
};
const one = true;
const HEN_SEQ: Seq = [['idle', 1], ['walk', 1, 0.6], ['peck', 1.2], ['flee', 1, 2.5]];
const RAB_SEQ: Seq = [['idle', 1], ['hop', 1, 1.2], ['sit', 1], ['flee', 1, 4], ['eat', 1]];
const DUCK_SEQ: Seq = [['idle', 1], ['swim', 1, 0.6], ['eat', 4], ['flee', 1, 2]];
const FROG_SEQ: Seq = [['idle', 1], ['hop', 1, 0, one], ['croak', 1]];
const SQ_SEQ: Seq = [['idle', 1], ['eat', 1], ['walk', 1, 2], ['flee', 1, 4]];
const CAT_SEQ: Seq = [['sit', 1], ['sleep', 1], ['walk', 1, 0.8], ['flee', 1, 3]];
const DEER_SEQ: Seq = [['idle', 1], ['eat', 1], ['walk', 1, 1], ['flee', 1, 6]];
const BIRD_SEQ: Seq = [['sit', 1], ['fly', 1, 3], ['hop', 1, 0.5], ['peck', 1]];
const THORN_SEQ: Seq = [['idle', 1], ['hop', 1, 0, one], ['windup', 1, 0, one], ['lunge', 1, 0, one], ['hurt', 1, 0, one], ['die', 1, 0, one], ['spawn', 1, 0, one]];
const SPORE_SEQ: Seq = [['idle', 1], ['windup', 1, 0, one], ['shoot', 1, 0, one], ['hurt', 1, 0, one], ['die', 1, 0, one], ['hide', 1, 0, one]];
const GUARD_SEQ: Seq = [['dormant', 1], ['awaken', 1, 0, one], ['idle', 1], ['walk', 1, 1], ['slamWindup', 1, 0, one], ['slam', 1, 0, one], ['sweepWindup', 1, 0, one], ['sweep', 1, 0, one], ['stagger', 1, 0, one], ['hurt', 1, 0, one], ['die', 1, 0, one]];
const ball3 = () => { const o = createSporeBall(); o.position.y = 0.5; const u = o.userData.update; o.userData.update = (t: number) => u(t); return o; };
const shift = (o: THREE.Object3D, x: number, z: number, ry = 0) => { o.position.set(x, 0, z); o.rotation.y = ry; return o; };

/**
 * Viewer entries (dev.html?asset=creatures:<name>&t=<sec>): single creatures cycle through their states with time;
 * `<name>Poses` shows every state at once; `animals` / `enemies` are family line-ups.
 */
export const DEV: Record<string, () => THREE.Object3D> = {
  chicken: () => lineup([0, 1, 2].map((v) => () => demo(createChicken(v), HEN_SEQ, v * 1.1)), 0.7),
  chick: () => lineup([0, 1, 2].map((v) => () => demo(createChick(), HEN_SEQ, v * 1.1)), 0.3),
  rabbit: () => lineup([0, 1, 2].map((v) => () => demo(createRabbit(v), RAB_SEQ, v)), 0.7),
  rabbitPoses: poses(() => createRabbit(0), RAB_SEQ, 0.7),
  duck: poses(createDuck, DUCK_SEQ, 0.7),
  frog: poses(createFrog, FROG_SEQ, 0.35),
  squirrel: poses(createSquirrel, SQ_SEQ, 0.55),
  cat: poses(createCat, CAT_SEQ, 0.8),
  deer: poses(createDeer, DEER_SEQ, 1.5),
  bird: () => lineup([0, 1, 2, 3].map((v) => () => demo(createBird(v), BIRD_SEQ, v)), 0.3),
  thornling: () => demo(createThornling(), THORN_SEQ),
  thornlingPoses: poses(createThornling, THORN_SEQ, 0.9),
  sporecap: () => demo(createSporecap(), SPORE_SEQ),
  sporecapPoses: poses(createSporecap, SPORE_SEQ, 1.0),
  sporeball: ball3,
  guardian: () => demo(createGuardian(), GUARD_SEQ),
  guardianPoses: poses(createGuardian, GUARD_SEQ, 3.0, 4),
  animals: () => {
    const g = new THREE.Group();
    const add = (o: THREE.Object3D, x: number, z: number, ry = 0) => g.add(shift(o, x, z, ry));
    add(demo(createDeer(), DEER_SEQ, 0.5), -2.2, -0.6, 0.6);
    add(demo(createDeer(), DEER_SEQ, 1.5), -1.0, -1.2, -0.4);
    add(demo(createCat(), CAT_SEQ, 0.5), -0.9, 0.5, 0.5);
    [0, 1, 2].forEach((v) => add(demo(createChicken(v), HEN_SEQ, v * 1.2), -0.1 + v * 0.55, 0.1 + (v % 2) * 0.4, v * 0.9 - 0.6));
    [0, 1, 2].forEach((v) => add(demo(createChick(), HEN_SEQ, v), 0.1 + v * 0.25, 0.85 + (v % 2) * 0.15, v * 2));
    [0, 1, 2].forEach((v) => add(demo(createRabbit(v), RAB_SEQ, v * 1.0), 1.5 + v * 0.5, -0.5 + (v % 2) * 0.5, -0.6 + v * 0.5));
    add(demo(createSquirrel(), SQ_SEQ, 0.5), 2.0, 0.8, -0.8);
    add(demo(createSquirrel(), SQ_SEQ, 1.5), 2.5, 0.6, 0.4);
    add(demo(createDuck(), DUCK_SEQ, 0.5), -2.0, 1.0, 0.8);
    add(demo(createDuck(), DUCK_SEQ, 3.4), -1.5, 1.3, 0.2);
    add(demo(createFrog(), FROG_SEQ, 0.5), -2.6, 0.6, 1.2);
    [0, 1, 2, 3].forEach((v) => add(demo(createBird(v), BIRD_SEQ, v), 0.9 + v * 0.22, 1.2, v - 1.5));
    g.userData.update = (time: number, dt: number) => g.children.forEach((o) => o.userData.update?.(time, dt));
    return g;
  },
  enemies: () => {
    const g = new THREE.Group();
    g.add(shift(demo(createGuardian(), GUARD_SEQ, 2.5), 0, -0.8));
    g.add(shift(demo(createThornling(), THORN_SEQ, 0.5), -2.0, 0.6, 0.4));
    g.add(shift(demo(createThornling(), THORN_SEQ, 2.6), -1.3, 1.2, 0.2));
    g.add(shift(demo(createSporecap(), SPORE_SEQ, 0.5), 1.7, 0.6, -0.3));
    g.add(shift(demo(createSporecap(), SPORE_SEQ, 1.9), 2.6, 1.0, -0.5));
    const b = ball3();
    b.position.set(2.2, 1.1, 1.6);
    g.add(b);
    g.userData.update = (time: number, dt: number) => g.children.forEach((o) => o.userData.update?.(time, dt));
    return g;
  },
};
