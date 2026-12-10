// Carpentry & masonry kit used by buildings.ts: a part collector with baked AO, shingled / thatched
// roofs with sagging ridges, windows, doors, chimneys, lanterns, flower boxes and wind-driven cloth.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Batch, timber, softBox, tube, lathe, slab, blob, wobble, paint, shade, boxUV, card, setAux, prep, M4 } from '../core/geo';
import { mats, G, WIND_GLSL, surfMat } from '../art/materials';
import { textures, plantUV, PLANT } from '../art/textures';
import { PAL } from '../art/style';
import { Rng, clamp, lerp, smoothstep, fbm2, hash2 } from '../core/noise';

// ---------------------------------------------------------------- tints
// Vertex colours multiply the detail texture, so convert "target colour" → multiplier.
function tintOf(avg: number, target: number, k = 1): THREE.Color {
  const a = new THREE.Color(avg), t = new THREE.Color(target);
  return new THREE.Color(Math.min(2.6, (t.r / a.r) * k), Math.min(2.6, (t.g / a.g) * k), Math.min(2.6, (t.b / a.b) * k));
}
export const woodT = (hex: number, k = 1) => tintOf(0x956f4c, hex, k);
export const stoneT = (hex: number, k = 1) => tintOf(0x8a8478, hex, k);
export const plasterT = (hex: number, k = 1) => tintOf(0xe0d2b5, hex, k);
export const thatchT = (hex: number, k = 1) => tintOf(0x8f7d48, hex, k);
export const clothT = (hex: number, k = 1) => tintOf(0xdad8d0, hex, k);
export const C = (r: number, g = r, b = r) => new THREE.Color(r, g, b);

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

// ---------------------------------------------------------------- local materials
let localMats: { cloth: THREE.MeshStandardMaterial; slate: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; water: THREE.MeshStandardMaterial; brick: THREE.MeshStandardMaterial } | null = null;
export function bmats() {
  if (localMats) return localMats;
  const T = textures();
  mats();
  const cloth = new THREE.MeshStandardMaterial({ map: T.cloth, vertexColors: true, side: THREE.DoubleSide, roughness: 0.96, metalness: 0, envMapIntensity: 0.3 });
  cloth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, G);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aux;\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float gust = gustAt(wp.xz);
  float wave = sin(uTime * (3.2 + gust * 2.0) - aux.y * 9.0) * 0.6 + sin(uTime * 1.9 - aux.y * 4.3 + 1.3) * 0.4;
  vec3 off = vec3(uWind.x, 0.0, uWind.y) * aux.x * (0.18 + gust * 0.55) * uWind.z;
  off += vec3(-uWind.y, 0.35, uWind.x) * wave * aux.x * (0.16 + gust * 0.22);
  mat3 m3 = mat3(modelMatrix);
  transformed += (off * m3) / dot(m3[0], m3[0]);
}`,
      );
  };
  cloth.customProgramCacheKey = () => 'clothWind';
  localMats = {
    cloth,
    slate: surfMat({ tex: T.plaster, scale: 0.9, rough: 0.86, roughVar: 0.25, bump: 1.6, moss: 0.22, envIntensity: 0.5 }),
    brick: surfMat({ tex: T.cobble, scale: 0.9, rough: 0.92, roughVar: 0.3, bump: 2.2, moss: 0.08 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15110d, roughness: 1, vertexColors: true }),
    water: new THREE.MeshStandardMaterial({ color: 0x1c3a40, roughness: 0.15, metalness: 0.1, vertexColors: true }),
  };
  return localMats;
}

// ---------------------------------------------------------------- basic pieces

/** Cheap 12-triangle board with jittered corners + grain UVs. For small / numerous parts. */
export function plankGeo(w: number, h: number, d: number, seed: number, tint: THREE.Color, jit = 0.1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position;
  const m = Math.min(w, h, d) * jit;
  const si = Math.floor(seed * 131) | 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const c = (x > 0 ? 1 : 0) + (y > 0 ? 2 : 0) + (z > 0 ? 4 : 0);
    pos.setXYZ(i, x + (hash2(c, 1, si) - 0.5) * 2 * m, y + (hash2(c, 2, si) - 0.5) * 2 * m, z + (hash2(c, 3, si) - 0.5) * 2 * m);
  }
  boxUV(g, 0.55, undefined, (seed * 0.137) % 1);
  g.computeVertexNormals();
  paint(g, tint);
  return g;
}

/**
 * Light hand-cut beam (~60 tris): chamfered section, a few rings that wander slightly, inset end grain.
 * The longest dimension is the grain axis.
 */
export function beamGeo(w: number, h: number, d: number, seed: number, tint: THREE.Color, rough = 1): THREE.BufferGeometry {
  const dims = [w, h, d];
  const ax = w >= h && w >= d ? 0 : h >= d ? 1 : 2;
  const L = dims[ax], a = dims[(ax + 1) % 3], b = dims[(ax + 2) % 3];
  const m = Math.min(a, b), c = m * 0.22;
  const sec: Array<[number, number]> = [[a / 2 - c, -b / 2], [a / 2, -b / 2 + c], [a / 2, b / 2 - c], [a / 2 - c, b / 2], [-a / 2 + c, b / 2], [-a / 2, b / 2 - c], [-a / 2, -b / 2 + c], [-a / 2 + c, -b / 2]];
  // thin or short members (mullions, pegs, frame bits) skip the end bevel rings: 32 tris instead of 64+
  const light = m < 0.085 || L < 0.7;
  const n = clamp(Math.round(L / 1.1), 1, 3);
  const e = Math.min(c * 1.1, L * 0.12);
  const ts: number[] = light ? [-L / 2] : [-L / 2, -L / 2 + e];
  for (let i = 1; i < n; i++) ts.push(-L / 2 + (i / n) * L);
  if (light) ts.push(L / 2); else ts.push(L / 2 - e, L / 2);
  const si = Math.floor(seed * 97) | 0;
  const P: number[] = [], U: number[] = [], I: number[] = [], Cc: number[] = [];
  const k0 = 0.9 + hash2(si, 11, 3) * 0.2;
  const put = (t: number, e1: number, e2: number) => {
    const v = [0, 0, 0];
    v[ax] = t; v[(ax + 1) % 3] = e1; v[(ax + 2) % 3] = e2;
    P.push(v[0], v[1], v[2]);
  };
  const off = hash2(si, 5, 1), per = [0];
  for (let j = 0; j < 8; j++) per.push(per[j] + Math.hypot(sec[(j + 1) % 8][0] - sec[j][0], sec[(j + 1) % 8][1] - sec[j][1]));
  ts.forEach((t, r) => {
    const end = r === 0 || r === ts.length - 1;
    const sc = end && !light ? 0.84 : 1;
    const o1 = end || r === 1 || r === ts.length - 2 ? 0 : (hash2(r, si, 1) - 0.5) * m * 0.16 * rough;
    const o2 = end || r === 1 || r === ts.length - 2 ? 0 : (hash2(r, si, 2) - 0.5) * m * 0.16 * rough;
    for (let j = 0; j <= 8; j++) {
      const q = sec[j % 8];
      const jx = (hash2(r * 8 + (j % 8), si, 3) - 0.5) * m * 0.07 * rough, jy = (hash2(r * 8 + (j % 8), si, 4) - 0.5) * m * 0.07 * rough;
      put(t, q[0] * sc + o1 + jx, q[1] * sc + o2 + jy);
      U.push(per[j] * 0.55 + off, t * 0.275 + off * 1.7);
      Cc.push(tint.r * k0, tint.g * k0, tint.b * k0);
    }
  });
  for (let r = 0; r < ts.length - 1; r++)
    for (let j = 0; j < 8; j++) {
      const p0 = r * 9 + j, p1 = p0 + 1, q0 = p0 + 9, q1 = q0 + 1;
      I.push(p0, p1, q0, p1, q1, q0);
    }
  for (const [r, flip] of [[0, true], [ts.length - 1, false]] as Array<[number, boolean]>) {
    const base = P.length / 3;
    const t = ts[r];
    put(t, 0, 0);
    U.push(off, off);
    Cc.push(tint.r * 1.35, tint.g * 1.3, tint.b * 1.2);
    for (let j = 0; j < 8; j++) {
      P.push(P[(r * 9 + j) * 3], P[(r * 9 + j) * 3 + 1], P[(r * 9 + j) * 3 + 2]);
      U.push(sec[j][0] * 0.55 + off, sec[j][1] * 0.55 + off);
      Cc.push(tint.r * 1.25, tint.g * 1.2, tint.b * 1.12);
    }
    for (let j = 0; j < 8; j++) {
      const p0 = base + 1 + j, p1 = base + 1 + ((j + 1) % 8);
      if (flip) I.push(base, p1, p0);
      else I.push(base, p0, p1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  // weld the seam normals
  const nor = g.attributes.normal;
  for (let r = 0; r < ts.length; r++) {
    const i0 = r * 9, i1 = r * 9 + 8;
    const nx = nor.getX(i0) + nor.getX(i1), ny = nor.getY(i0) + nor.getY(i1), nz = nor.getZ(i0) + nor.getZ(i1);
    const l = Math.hypot(nx, ny, nz) || 1;
    nor.setXYZ(i0, nx / l, ny / l, nz / l);
    nor.setXYZ(i1, nx / l, ny / l, nz / l);
  }
  return g;
}

/** Cheap rounded stone (48 tris). */
export function stoneGeo(sx: number, sy: number, sz: number, seed: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(sx, sy, sz, 2, 2, 2);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  const pos = g.attributes.position;
  const b = Math.min(sx, sy, sz) * 0.34;
  const si = Math.floor(seed * 53) | 0;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const cx = clamp(x, -(sx / 2 - b), sx / 2 - b), cy = clamp(y, -(sy / 2 - b), sy / 2 - b), cz = clamp(z, -(sz / 2 - b), sz / 2 - b);
    v.set(x - cx, y - cy, z - cz);
    const l = v.length();
    if (l > 1e-6) v.multiplyScalar(b / l);
    const j = b * 0.45;
    pos.setXYZ(i, cx + v.x + (hash2(i, si, 1) - 0.5) * j, cy + v.y + (hash2(i, si, 2) - 0.5) * j, cz + v.z + (hash2(i, si, 3) - 0.5) * j);
  }
  g.computeVertexNormals();
  return g;
}

/** Collects parts per material, lets you bake AO over everything at the end, then merges. */
export class Kit {
  parts: Array<{ mat: THREE.Material; geo: THREE.BufferGeometry }> = [];
  rng: Rng;
  M = mats();
  L = bmats();
  private n = 1;
  constructor(seed = 1) {
    this.rng = new Rng(seed);
  }
  s(): number {
    return (this.n += 1.618) + this.rng.next() * 40;
  }
  add(mat: THREE.Material, geo: THREE.BufferGeometry, m?: THREE.Matrix4): THREE.BufferGeometry {
    prep(geo);
    if (m) geo.applyMatrix4(m);
    this.parts.push({ mat, geo });
    return geo;
  }
  addKit(o: Kit, m?: THREE.Matrix4): this {
    for (const p of o.parts) {
      if (m) p.geo.applyMatrix4(m);
      this.parts.push(p);
    }
    return this;
  }
  /** prominent hand-cut beam */
  timber(w: number, h: number, d: number, m: THREE.Matrix4, tint: THREE.Color = woodT(PAL.beam), rough = 1) {
    return this.add(this.M.wood, beamGeo(w, h, d, this.s(), tint, rough), m);
  }
  /** lighter beam (≈180 tris) for posts and secondary members */
  post(w: number, h: number, d: number, m: THREE.Matrix4, tint: THREE.Color = woodT(PAL.beam)) {
    return this.add(this.M.wood, beamGeo(w, h, d, this.s(), tint, 0.8), m);
  }
  /** small board */
  plank(w: number, h: number, d: number, m: THREE.Matrix4, tint: THREE.Color = woodT(PAL.plank), mat?: THREE.Material) {
    const k = 0.88 + this.rng.next() * 0.24;
    return this.add(mat ?? this.M.wood, plankGeo(w, h, d, this.s(), tint.clone().multiplyScalar(k)), m);
  }
  /** beam spanning two points (section w × h) */
  between(p0: THREE.Vector3, p1: THREE.Vector3, w: number, h: number, tint: THREE.Color = woodT(PAL.beam), m?: THREE.Matrix4, cheap = false) {
    const dir = _a.subVectors(p1, p0);
    const len = dir.length();
    dir.normalize();
    const hint = Math.abs(dir.y) > 0.92 ? _b.set(1, 0, 0) : _b.set(0, 1, 0);
    const x = _c.crossVectors(hint, dir).normalize().clone();
    const y = new THREE.Vector3().crossVectors(dir, x).normalize();
    const mm = new THREE.Matrix4().makeBasis(x, y, dir.clone()).setPosition(p0.clone().add(p1).multiplyScalar(0.5));
    if (m) mm.premultiply(m);
    return cheap ? this.plank(w, h, len, mm, tint) : this.timber(w, h, len, mm, tint);
  }
  /** rope / thin rod along points */
  rope(pts: THREE.Vector3[], r: number, tint: THREE.Color, m?: THREE.Matrix4, mat?: THREE.Material) {
    const g = tube(pts, pts.map(() => r), { radial: 5, uvScaleV: 2, capStart: true, capEnd: true });
    paint(g, tint);
    return this.add(mat ?? this.M.thatch, g, m);
  }
  ao(fn: (p: THREE.Vector3, n: THREE.Vector3) => number) {
    for (const p of this.parts) shade(p.geo, fn);
  }
  tris(): number {
    let t = 0;
    for (const p of this.parts) t += (p.geo.index ? p.geo.index.count : p.geo.attributes.position.count) / 3;
    return t;
  }
  build(name?: string): THREE.Group {
    const b = new Batch();
    for (const p of this.parts) b.add(p.mat, p.geo);
    const g = b.build({ name });
    g.userData.tris = this.tris();
    return g;
  }
}

export const mul = (a: THREE.Matrix4, b: THREE.Matrix4) => a.clone().multiply(b);

/** Matrix placing a +Z-facing part on one of the four walls of a w×d box. `along` runs left→right as seen from outside. */
export function onWall(face: 'front' | 'back' | 'left' | 'right', along: number, y: number, w: number, d: number, out = 0): THREE.Matrix4 {
  switch (face) {
    case 'front': return M4(along, y, d / 2 + out, 0);
    case 'back': return M4(-along, y, -d / 2 - out, Math.PI);
    case 'right': return M4(w / 2 + out, y, -along, Math.PI / 2);
    default: return M4(-w / 2 - out, y, along, -Math.PI / 2);
  }
}

/** Grid mesh from a point function. */
export function gridGeo(nu: number, nv: number, fn: (i: number, j: number, out: THREE.Vector3) => void, flip = false, uvFn?: (i: number, j: number) => [number, number]): THREE.BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = [];
  const p = new THREE.Vector3();
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      fn(i, j, p);
      P.push(p.x, p.y, p.z);
      const uv = uvFn ? uvFn(i, j) : [i / nu, j / nv];
      U.push(uv[0], uv[1]);
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (flip) I.push(a, c, b, b, c, d);
      else I.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- walls

/** Rubble-stone wall block with a slight batter, protruding quoins and footing stones. Base at y=0. */
export function stoneWalls(k: Kit, w: number, h: number, d: number, m: THREE.Matrix4, o: { tint?: THREE.Color; batter?: number; quoins?: boolean; footing?: boolean; mat?: THREE.Material } = {}) {
  const rng = k.rng;
  const g = softBox(w, h, d, 0.07, 4);
  const batter = o.batter ?? 0.06;
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + h / 2) / h;
    const s = 1 + batter * (1 - t) * (1 - t);
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) + h / 2, pos.getZ(i) * s);
  }
  wobble(g, 0.035, 1.3, k.s());
  const tint = o.tint ?? C(1.02, 1.0, 0.96);
  paint(g, (p, _n, c) => {
    const n = fbm2(p.x * 0.8 + p.z * 0.6, p.y * 0.9, 3, 5);
    c.copy(tint).multiplyScalar(0.86 + n * 0.3);
  });
  k.add(o.mat ?? k.M.cobble, g, m);
  const stone = (sx: number, sy: number, sz: number, x: number, y: number, z: number, ry = 0) => {
    const s = stoneGeo(sx, sy, sz, k.s());
    const t = rng.next();
    paint(s, C(0.9 + t * 0.3, 0.9 + t * 0.26, 0.86 + t * 0.26).multiplyScalar(rng.range(0.85, 1.1)));
    k.add(k.M.rock, s, mul(m, M4(x, y, z, ry + rng.range(-0.06, 0.06), 1, rng.range(-0.04, 0.04), rng.range(-0.04, 0.04))));
  };
  if (o.quoins !== false) {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        let y = 0.16;
        let i = 0;
        while (y < h - 0.12) {
          const hh = rng.range(0.26, 0.36);
          const long = i % 2 === 0;
          const lx = long ? rng.range(0.5, 0.66) : rng.range(0.3, 0.4), lz = long ? rng.range(0.3, 0.4) : rng.range(0.5, 0.66);
          const s = 1 + batter * (1 - y / h) ** 2;
          stone(lx, hh, lz, sx * (w / 2 * s - lx / 2 + 0.05), y + hh / 2 - 0.14, sz * (d / 2 * s - lz / 2 + 0.05));
          y += hh + 0.015;
          i++;
        }
      }
  }
  if (o.footing !== false) {
    const ring = (len: number, fx: (t: number) => [number, number, number]) => {
      let t = 0.45;
      while (t < len - 0.45) {
        const l = rng.range(0.36, 0.7);
        const [x, z, ry] = fx(t + l / 2);
        const hh = rng.range(0.2, 0.34);
        const sx = Math.abs(Math.cos(ry)) > 0.5 ? l : 0.3, sz = Math.abs(Math.cos(ry)) > 0.5 ? 0.3 : l;
        stone(sx, hh, sz, x, hh / 2 - 0.05, z);
        t += l + rng.range(0.0, 0.25);
      }
    };
    const bw = (w / 2) * (1 + batter), bd = (d / 2) * (1 + batter);
    ring(w, (t) => [-w / 2 + t, bd + 0.03, 0]);
    ring(w, (t) => [-w / 2 + t, -bd - 0.03, 0]);
    ring(d, (t) => [bw + 0.03, -d / 2 + t, Math.PI / 2]);
    ring(d, (t) => [-bw - 0.03, -d / 2 + t, Math.PI / 2]);
  }
}

/** Lime-plastered wall block (base at y=0), softly uneven. */
export function plasterWalls(k: Kit, w: number, h: number, d: number, m: THREE.Matrix4, tint: THREE.Color = C(1, 1, 1)) {
  const g = softBox(w, h, d, 0.05, 4);
  g.translate(0, h / 2, 0);
  wobble(g, 0.022, 1.1, k.s());
  paint(g, (p, _n, c) => {
    const n = fbm2(p.x * 0.7 + p.z * 0.9, p.y * 1.1, 3, 9);
    // rising damp near the bottom, soot under the top
    const damp = smoothstep(0.7, 0.0, p.y) * 0.22;
    c.copy(tint).multiplyScalar(0.9 + n * 0.2 - damp);
  });
  k.add(k.M.plaster, g, m);
}

/** Vertical board-and-batten wall block (base at y=0). */
export function boardWalls(k: Kit, w: number, h: number, d: number, m: THREE.Matrix4, tint: THREE.Color = woodT(PAL.plank)) {
  const rng = k.rng;
  const core = softBox(w - 0.08, h, d - 0.08, 0.03, 1);
  core.translate(0, h / 2, 0);
  k.add(k.L.dark, core, m);
  const side = (len: number, place: (t: number) => THREE.Matrix4) => {
    let t = 0;
    while (t < len - 0.02) {
      const bw = Math.min(rng.range(0.22, 0.34), len - t);
      const hh = h + rng.range(-0.02, 0.05);
      const c = tint.clone().multiplyScalar(rng.range(0.78, 1.12));
      if (rng.chance(0.15)) c.multiply(C(0.92, 0.95, 1.05));
      k.plank(bw - 0.012, hh, 0.07, mul(m, mul(place(t + bw / 2), M4(0, hh / 2, 0.0))), c);
      if (rng.chance(0.75)) k.plank(0.05, hh, 0.035, mul(m, mul(place(t + bw), M4(0, hh / 2, 0.05))), tint.clone().multiplyScalar(0.7));
      t += bw;
    }
  };
  side(w, (t) => M4(-w / 2 + t, 0, d / 2, 0));
  side(w, (t) => M4(w / 2 - t, 0, -d / 2, Math.PI));
  side(d, (t) => M4(w / 2, 0, d / 2 - t, Math.PI / 2));
  side(d, (t) => M4(-w / 2, 0, -d / 2 + t, -Math.PI / 2));
}

/** Half-timber frame around a w×h×d block whose base is at y=0. */
export function timberFrame(k: Kit, w: number, h: number, d: number, m: THREE.Matrix4, o: { tint?: THREE.Color; studs?: number; braces?: boolean; t?: number; faces?: Array<'front' | 'back' | 'left' | 'right'>; mid?: boolean } = {}) {
  const rng = k.rng;
  const tint = o.tint ?? woodT(PAL.beam);
  const t = o.t ?? 0.17;
  const out = 0.035;
  // corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.timber(t + 0.03, h + 0.04, t + 0.03, mul(m, M4(sx * (w / 2 - t / 2 + out + 0.02), h / 2, sz * (d / 2 - t / 2 + out + 0.02))), tint);
  for (const face of o.faces ?? ['front', 'back', 'left', 'right']) {
    const len = face === 'front' || face === 'back' ? w : d;
    const F = (along: number, y: number) => mul(m, onWall(face, along, y, w, d, out - 0.03));
    k.timber(len + 0.1, t, 0.1, F(0, h - t / 2), tint);
    k.timber(len + 0.1, t * 0.95, 0.1, F(0, t / 2), tint);
    if (o.mid) k.timber(len, t * 0.7, 0.085, F(0, h * 0.52), tint);
    const n = o.studs ?? Math.max(1, Math.round(len / 1.5) - 1);
    for (let i = 1; i <= n; i++) {
      const x = -len / 2 + (i / (n + 1)) * len + rng.range(-0.08, 0.08);
      k.timber(t * 0.8, h - t * 1.6, 0.085, F(x, h / 2), tint);
    }
    if (o.braces !== false) {
      for (const s of [-1, 1]) {
        const x0 = s * (len / 2 - t), x1 = s * (len / 2 - t - Math.min(0.9, len * 0.22));
        const p0 = V(x0, h - t * 1.1, 0.02), p1 = V(x1, t * 1.1 + (o.mid ? h * 0.5 : 0), 0.02);
        k.between(p0, p1, 0.085, t * 0.72, tint, F(0, 0));
      }
    }
  }
}

// ---------------------------------------------------------------- roofs

type Surf = (u: number, v: number, out: THREE.Vector3) => THREE.Vector3;

export interface CoverOpts {
  mat: THREE.Material;
  tint: THREE.Color;
  tint2?: THREE.Color;
  spacing?: number;
  tileW?: number;
  thick?: number;
}

function surfFrame(surf: Surf, u: number, v: number, flip: boolean, X: THREE.Vector3, T: THREE.Vector3, N: THREE.Vector3) {
  surf(u + 0.04, v, _a);
  surf(u - 0.04, v, _b);
  X.subVectors(_a, _b).normalize();
  surf(u, v + 0.02, _a);
  surf(u, v - 0.02, _b);
  T.subVectors(_a, _b).normalize();
  N.crossVectors(X, T).normalize();
  if (flip) N.negate();
}

function arcTable(surf: Surf, u: number): { L: number; vAt: (s: number) => number } {
  const n = 40;
  const arc = [0];
  const a = V(), b = V();
  for (let i = 1; i <= n; i++) arc.push(arc[i - 1] + surf(u, (i - 1) / n, a).distanceTo(surf(u, i / n, b)));
  const L = arc[n];
  return {
    L,
    vAt: (s: number) => {
      s = clamp(s, 0, L);
      let i = 0;
      while (i < n - 1 && arc[i + 1] < s) i++;
      return (i + (s - arc[i]) / Math.max(1e-6, arc[i + 1] - arc[i])) / n;
    },
  };
}

/** Individual overlapping shingles laid over a parametric surface (v: 0 eave → 1 ridge). */
export function shingleSurface(k: Kit, surf: Surf, u0: number, u1: number, flip: boolean, o: CoverOpts, m: THREE.Matrix4) {
  const rng = k.rng;
  const spacing = o.spacing ?? 0.31, tileW = o.tileW ?? 0.34, thick = o.thick ?? 0.05;
  const { L, vAt } = arcTable(surf, (u0 + u1) / 2);
  const rows = Math.max(1, Math.round(L / spacing));
  const sp = L / rows;
  const X = V(), T = V(), N = V(), p = V();
  const seedOff = rng.range(0, 50);
  const tint2 = o.tint2 ?? o.tint;
  for (let r = 0; r < rows; r++) {
    const v = vAt((r + 0.5) * sp);
    let u = u0 - (r % 2 ? tileW * 0.5 : 0) - rng.range(0, 0.08);
    while (u < u1) {
      const w = tileW * rng.range(0.76, 1.26);
      const ua = Math.max(u, u0), ub = Math.min(u + w, u1);
      u += w;
      if (ub - ua < 0.07) continue;
      const uc = (ua + ub) / 2;
      surf(uc, v, p);
      surfFrame(surf, uc, v, flip, X, T, N);
      if (flip) X.negate();
      const len = sp * rng.range(1.6, 1.95);
      const th = thick * rng.range(0.8, 1.3) * (r === 0 ? 1.5 : 1);
      const patch = smoothstep(0.42, 0.72, fbm2(uc * 0.7 + seedOff, r * 0.38 + seedOff, 3, 3));
      const col = o.tint.clone().lerp(tint2, clamp(patch * 0.85 + rng.range(-0.1, 0.15)));
      col.multiplyScalar(rng.range(0.66, 1.2) * (0.86 + 0.14 * v));
      col.r *= rng.range(0.92, 1.1); col.b *= rng.range(0.92, 1.08);
      const g = plankGeo(ub - ua - 0.012, th, len, k.s(), col, 0.16);
      {
        // the underside and the up-slope end are always buried: drop them (12 → 8 tris per shingle)
        const ia = g.index!.array;
        const keep: number[] = [];
        for (let q = 0; q < ia.length; q++) if (!((q >= 18 && q < 24) || (q >= 30 && q < 36))) keep.push(ia[q]);
        g.setIndex(keep);
      }
      {
        const gp = g.attributes.position, gc = g.attributes.color;
        for (let q = 0; q < gp.count; q++) {
          const f = gp.getZ(q) > 0 ? 1.12 : 0.6;
          gc.setXYZ(q, gc.getX(q) * f, gc.getY(q) * f, gc.getZ(q) * f);
        }
      }
      const slip = rng.chance(0.05) ? rng.range(0.03, 0.09) : 0;
      g.translate(0, th / 2, sp * 0.5 - len / 2 + slip);
      g.rotateY(rng.range(-0.05, 0.05));
      const tilt = (th + 0.014) / sp;
      const Z = T.clone().negate().addScaledVector(N, tilt).normalize();
      const Y = new THREE.Vector3().crossVectors(Z, X).normalize();
      const Xo = new THREE.Vector3().crossVectors(Y, Z).normalize();
      const mm = new THREE.Matrix4().makeBasis(Xo, Y, Z).setPosition(p.x + N.x * 0.012, p.y + N.y * 0.012, p.z + N.z * 0.012);
      k.add(o.mat, g, mul(m, mm));
    }
  }
}

/** Dark board underlay so no daylight shows between shingles; also the visible soffit. */
export function underlay(k: Kit, surf: Surf, u0: number, u1: number, flip: boolean, m: THREE.Matrix4, drop = 0.075) {
  const nu = Math.max(2, Math.round((u1 - u0) / 0.6)), nv = 10;
  const X = V(), T = V(), N = V();
  for (const side of [0, 1]) {
    const g = gridGeo(nu, nv, (i, j, out) => {
      const u = lerp(u0, u1, i / nu), v = j / nv;
      surf(u, v, out);
      surfFrame(surf, u, v, flip, X, T, N);
      out.addScaledVector(N, -drop - side * 0.05);
    }, side === 0 ? flip : !flip, (i, j) => [lerp(u0, u1, i / nu) * 0.6, j * 0.4]);
    paint(g, woodT(PAL.beam, side === 0 ? 0.5 : 0.8));
    k.add(k.M.wood, g, m);
  }
}

/** Layered thatch over a parametric surface. */
export function thatchSurface(k: Kit, surf: Surf, u0: number, u1: number, flip: boolean, tint: THREE.Color, m: THREE.Matrix4, layers = 4) {
  const rng = k.rng;
  const nu = Math.max(4, Math.ceil((u1 - u0) / 0.28)), nv = 4;
  const { L } = arcTable(surf, (u0 + u1) / 2);
  const X = V(), T = V(), N = V();
  const seed = rng.int(0, 999);
  const thickAt = (tv: number) => lerp(0.24, 0.08, tv);
  for (let j = 0; j < layers; j++) {
    const va = j / layers - (j > 0 ? 0.07 : 0.0), vb = (j + 1) / layers;
    const g = gridGeo(nu, nv + 1, (i, r, out) => {
      const u = lerp(u0, u1, i / nu);
      const rag = (hash2(i, j, seed) - 0.5) * 0.05;
      const tv = clamp((r - 1) / nv);
      const v = lerp(va + rag, vb, tv);
      surf(u, v, out);
      surfFrame(surf, u, v, flip, X, T, N);
      if (r === 0) out.addScaledVector(N, -0.03).addScaledVector(T, 0.05);
      else out.addScaledVector(N, thickAt(tv) + (hash2(i * 3, r + j * 7, seed) - 0.5) * 0.05).addScaledVector(T, tv === 0 ? -0.04 : 0);
    }, flip, (i, r) => [lerp(u0, u1, i / nu) * 0.42 + j * 0.37, 1 - (lerp(va, vb, clamp((r - 1) / nv)) * L * 0.42 + (r === 0 ? -0.08 : 0))]);
    paint(g, (p, _n, c, idx) => {
      const r = Math.floor(idx / (nu + 1));
      const n = fbm2(p.x * 1.3 + p.z * 1.1, p.y * 2.0, 3, 7);
      const edge = r === 0 ? 0.45 : r === 1 ? 0.74 : 1;
      // weathering: big grey-brown patches, vertical rain streaks, a breath of moss low on each course
      const patch = smoothstep(0.45, 0.75, fbm2(p.x * 0.45 + seed, p.y * 0.7 + p.z * 0.5, 3, 11));
      const streak = 0.9 + 0.2 * hash2(Math.floor(p.x * 9), j, seed);
      const tv = clamp((r - 1) / nv);
      c.copy(tint).multiplyScalar((0.76 + n * 0.42) * edge * streak * (0.84 + 0.16 * tv) * (0.92 + 0.08 * (j / layers)));
      c.r *= 1 - patch * 0.3; c.g *= 1 - patch * 0.24; c.b *= 1 - patch * 0.1;
      const mossy = smoothstep(0.55, 0.8, fbm2(p.x * 0.9 + 31, p.z * 0.9 + seed, 3, 5)) * (1 - tv) * (j < 2 ? 1 : 0.4);
      c.r *= 1 - mossy * 0.34; c.b *= 1 - mossy * 0.3;
    });
    k.add(k.M.thatch, g, m);
  }
  // hazel liggers pinned across the thatch near ridge and eave, with a zig-zag of cross spars up top
  {
    const top = (v: number) => {
      const j = Math.min(layers - 1, Math.floor(v * layers));
      const va = j / layers - (j > 0 ? 0.07 : 0), vb = (j + 1) / layers;
      return thickAt(clamp((v - va) / (vb - va))) + 0.022;
    };
    const at = (u: number, v: number) => {
      const p = surf(u, v, V());
      surfFrame(surf, u, v, flip, X, T, N);
      return p.addScaledVector(N, top(v));
    };
    const hazel = woodT(0x6b5230, 1.15);
    const line = (v: number) => {
      const pts: THREE.Vector3[] = [];
      const n = Math.max(6, Math.round((u1 - u0) / 0.5));
      for (let i = 0; i <= n; i++) pts.push(at(lerp(u0 + 0.12, u1 - 0.12, i / n), v + (hash2(i, 9, seed) - 0.5) * 0.012));
      k.rope(pts, 0.024, hazel, m, k.M.wood);
    };
    const vA = 0.8, vB = 0.93;
    line(vA); line(vB); line(0.09);
    const nz = Math.max(4, Math.round((u1 - u0) / 0.55));
    for (let i = 0; i < nz; i++) {
      const ua = lerp(u0 + 0.14, u1 - 0.14, i / nz), ub = lerp(u0 + 0.14, u1 - 0.14, (i + 1) / nz);
      const a = at(ua, i % 2 ? vB : vA), b2 = at(ub, i % 2 ? vA : vB), mid = at((ua + ub) / 2, (vA + vB) / 2);
      k.rope([a, mid, b2], 0.02, hazel, m, k.M.wood);
    }
  }
  // thick verge at both ends
  for (const [ue, fl] of [[u0, !flip], [u1, flip]] as Array<[number, boolean]>) {
    const g = gridGeo(1, 24, (i, r, out) => {
      const v = r / 24;
      surf(ue, v, out);
      surfFrame(surf, ue, v, flip, X, T, N);
      const tv = (v * layers) % 1;
      out.addScaledVector(N, i === 0 ? -0.06 : thickAt(tv) + 0.01);
    }, fl, (i, r) => [i * 0.2, r * 0.1]);
    paint(g, tint.clone().multiplyScalar(0.62));
    k.add(k.M.thatch, g, m);
  }
}

export interface RoofOpts {
  /** ridge length (wall to wall) and span */
  W: number;
  D: number;
  /** wall-top height and rise */
  y0: number;
  H: number;
  ovx?: number;
  ovz?: number;
  sag?: number;
  flare?: number;
  cover: 'shingle' | 'thatch';
  coverOpts: CoverOpts;
  gable?: 'plaster' | 'planks' | 'none';
  gableTint?: THREE.Color;
  frameTint?: THREE.Color;
  barge?: boolean;
  /** skip the gable wall + frame at the -u / +u end (when buried in another roof) */
  noEnd?: [boolean, boolean];
}

export interface RoofInfo {
  surf: (u: number, v: number, s: number, out?: THREE.Vector3) => THREE.Vector3;
  ridgeY: (u: number) => number;
  Wt: number;
  Dh: number;
}

/** Gable roof with ridge along local X: sagging ridge, flared eaves, shingles or thatch, gable walls + bargeboards. */
export function gableRoof(k: Kit, o: RoofOpts, m: THREE.Matrix4): RoofInfo {
  const ovx = o.ovx ?? 0.5, ovz = o.ovz ?? 0.6, sag = o.sag ?? 0.25, f = o.flare ?? 0.35;
  const Wt = o.W + ovx * 2, Dh = o.D / 2 + ovz;
  const c = (v: number) => v * (1 - f) + v * v * f;
  const vw = 1 - o.D / 2 / Dh;
  const clear = 0.09 + sag * 0.36;
  const e = Math.max(0, (o.H * c(vw) - clear) / (1 - c(vw)));
  const bow = (u: number) => 1 - ((2 * u) / Wt) ** 2;
  const ridgeY = (u: number) => o.y0 + o.H - sag * bow(u);
  const eaveY = (u: number) => o.y0 - e - sag * 0.22 * bow(u);
  const P = (u: number, v: number, s: number, out = new THREE.Vector3()) => out.set(u, eaveY(u) + (ridgeY(u) - eaveY(u)) * c(v), s * Dh * (1 - v));
  const frameTint = o.frameTint ?? woodT(PAL.beam);

  for (const s of [1, -1]) {
    const surf: Surf = (u, v, out) => P(u, v, s, out);
    const flip = s < 0;
    if (o.cover === 'shingle') {
      shingleSurface(k, surf, -Wt / 2, Wt / 2, flip, o.coverOpts, m);
      underlay(k, surf, -Wt / 2 + 0.03, Wt / 2 - 0.03, flip, m);
    } else {
      thatchSurface(k, surf, -Wt / 2, Wt / 2, flip, o.coverOpts.tint, m);
      underlay(k, surf, -Wt / 2 + 0.06, Wt / 2 - 0.06, flip, m, 0.05);
    }
  }
  // ridge
  if (o.cover === 'shingle') {
    let u = -Wt / 2;
    while (u < Wt / 2 - 0.05) {
      const l = Math.min(k.rng.range(0.34, 0.46), Wt / 2 - u);
      const uc = u + l / 2;
      const y = ridgeY(uc) + 0.03;
      const slope = (ridgeY(uc + 0.1) - ridgeY(uc - 0.1)) / 0.2;
      const col = o.coverOpts.tint.clone().multiplyScalar(k.rng.range(0.6, 0.85));
      for (const s of [1, -1]) {
        const g = plankGeo(l + 0.04, 0.05, 0.27, k.s(), col, 0.14);
        g.translate(0, 0, 0.12);
        k.add(o.coverOpts.mat, g, mul(m, M4(uc, y, 0, s > 0 ? 0 : Math.PI, 1, 0.72, s * Math.atan(slope))));
      }
      u += l - 0.02;
    }
  } else {
    const pts: THREE.Vector3[] = [];
    const n = Math.ceil(Wt / 0.3);
    for (let i = 0; i <= n; i++) {
      const u = lerp(-Wt / 2 - 0.05, Wt / 2 + 0.05, i / n);
      pts.push(V(u, ridgeY(u) + 0.12 + (hash2(i, 3, 5) - 0.5) * 0.04, 0));
    }
    const g = tube(pts, pts.map((_, i) => 0.27 + (hash2(i, 9, 2) - 0.5) * 0.05), { radial: 9, capStart: true, capEnd: true, uvScaleV: 0.45, uvScaleU: 0.8 });
    paint(g, (p, _n, col) => col.copy(o.coverOpts.tint).multiplyScalar(0.75 + fbm2(p.x * 2, p.z * 3 + p.y, 2, 4) * 0.4));
    k.add(k.M.thatch, g, m);
    for (let u = -Wt / 2 + 0.5; u < Wt / 2 - 0.3; u += k.rng.range(0.8, 1.1)) {
      const y = ridgeY(u) + 0.2;
      k.between(V(u, y - 0.35, 0.42), V(u + 0.05, y + 0.42, -0.2), 0.045, 0.045, woodT(PAL.woodGrey, 0.8), m, true);
      k.between(V(u + 0.06, y - 0.35, -0.42), V(u + 0.02, y + 0.42, 0.2), 0.045, 0.045, woodT(PAL.woodGrey, 0.8), m, true);
    }
  }
  // gable ends
  const gable = o.gable ?? 'plaster';
  const roofYAt = (u: number, z: number) => P(u, 1 - Math.abs(z) / Dh, 1, _c).y;
  for (const [sx, idx] of [[-1, 0], [1, 1]] as Array<[number, number]>) {
    if (o.noEnd?.[idx]) continue;
    const xw = sx * (o.W / 2 - 0.02);
    if (gable !== 'none') {
      const n = 14;
      const g = gridGeo(n, 1, (i, j, out) => {
        const z = lerp(-o.D / 2 + 0.03, o.D / 2 - 0.03, i / n);
        out.set(xw, j === 0 ? o.y0 - 0.05 : Math.max(o.y0, roofYAt(xw, z) - 0.07), z);
      }, sx < 0);
      if (gable === 'plaster') {
        const tint = o.gableTint ?? C(1, 1, 1);
        paint(g, (p, _n, col) => col.copy(tint).multiplyScalar(0.88 + fbm2(p.z * 0.9, p.y * 1.1, 3, 4) * 0.2 - smoothstep(o.y0 + o.H * 0.5, o.y0 + o.H, p.y) * 0.12));
        k.add(k.M.plaster, g, m);
      } else {
        k.add(k.L.dark, g, m);
        // vertical boards
        let z = -o.D / 2 + 0.04;
        while (z < o.D / 2 - 0.05) {
          const bw = Math.min(k.rng.range(0.2, 0.3), o.D / 2 - 0.04 - z);
          const top = Math.min(roofYAt(xw, z), roofYAt(xw, z + bw)) - 0.1;
          const hh = top - o.y0;
          if (hh > 0.08) k.plank(0.05, hh, bw - 0.012, mul(m, M4(xw + sx * 0.03, o.y0 + hh / 2, z + bw / 2)), (o.gableTint ?? woodT(PAL.plank)).clone().multiplyScalar(k.rng.range(0.8, 1.1)));
          z += bw;
        }
      }
      // frame on the gable wall
      const xo = xw + sx * 0.05;
      k.timber(0.11, 0.18, o.D + 0.12, mul(m, M4(xo, o.y0 + 0.02, 0)), frameTint);
      const peak = roofYAt(xw, 0) - 0.12;
      k.timber(0.1, peak - o.y0, 0.16, mul(m, M4(xo, (peak + o.y0) / 2, 0)), frameTint);
      if (gable === 'plaster' && o.D > 2.4) {
        for (const s of [-1, 1]) {
          const z1 = s * o.D * 0.27;
          k.between(V(xo, o.y0 + 0.1, s * 0.12), V(xo, roofYAt(xw, z1) - 0.2, z1), 0.09, 0.12, frameTint, m);
        }
        const yc = o.y0 + o.H * 0.52;
        // collar tie
        let zc = 0;
        for (let zz = 0; zz < o.D / 2; zz += 0.05) if (roofYAt(xw, zz) - 0.1 > yc) zc = zz;
        if (zc > 0.3) k.timber(0.09, 0.13, zc * 2, mul(m, M4(xo + sx * 0.005, yc, 0)), frameTint);
      }
      // rake beams following the roof line at the wall
      const segs = 4;
      for (const s of [-1, 1])
        for (let i = 0; i < segs; i++) {
          const z0 = (s * (o.D / 2) * i) / segs, z1 = (s * (o.D / 2) * (i + 1)) / segs;
          k.between(V(xo, roofYAt(xw, z0) - 0.13, z0), V(xo, roofYAt(xw, z1) - 0.13, z1), 0.1, 0.14, frameTint, m);
        }
    }
    // bargeboards on the overhang edge
    if (o.barge !== false) {
      const xe = sx * (Wt / 2 - 0.035);
      const segs = 5;
      for (const s of [-1, 1])
        for (let i = 0; i < segs; i++) {
          const v0 = i / segs, v1 = (i + 1) / segs + 0.01;
          const a = P(xe, v0, s).add(V(0, -0.1, 0)), b = P(xe, v1, s).add(V(0, -0.1, 0));
          k.between(a, b, 0.065, 0.2, frameTint, m);
        }
      k.timber(0.1, 0.5, 0.1, mul(m, M4(xe, ridgeY(xe) + 0.08, 0, 0.3)), frameTint);
    }
  }
  return { surf: P, ridgeY, Wt, Dh };
}

/** Lean-to roof: local frame has the high edge at z=0,y=0 going down to (z=depth, y=-drop); u along X. */
export function shedRoof(k: Kit, w: number, depth: number, drop: number, m: THREE.Matrix4, cover: 'shingle' | 'thatch', co: CoverOpts) {
  const surf: Surf = (u, v, out) => out.set(u, -drop * (1 - v) - 0.04 * Math.sin(v * Math.PI) - 0.05 * (1 - (2 * u / w) ** 2), depth * (1 - v));
  if (cover === 'shingle') {
    shingleSurface(k, surf, -w / 2, w / 2, false, co, m);
    underlay(k, surf, -w / 2 + 0.03, w / 2 - 0.03, false, m, 0.07);
  } else {
    thatchSurface(k, surf, -w / 2, w / 2, false, co.tint, m, 2);
    underlay(k, surf, -w / 2 + 0.05, w / 2 - 0.05, false, m, 0.05);
  }
}

// ---------------------------------------------------------------- plants on buildings

function upNormals(g: THREE.BufferGeometry, nx = 0, ny = 0.85, nz = 0.5) {
  const nor = g.attributes.normal;
  const l = Math.hypot(nx, ny, nz);
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, nx / l, ny / l, nz / l);
  return g;
}

/** Upright plant card (pivot at bottom) from the plant atlas. */
export function plantCard(name: keyof typeof PLANT, w: number, h: number, tint: THREE.Color, wind = 0.08, phase = 0, bend = 0.15): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = plantUV(name);
  const g = card(w, h, u0, v0, u1, v1, 2, bend, true);
  upNormals(g);
  paint(g, (p, _n, c) => c.copy(tint).multiplyScalar(0.7 + 0.4 * clamp(p.y / h)));
  setAux(g, (p) => [wind * clamp(p.y / h), phase]);
  return g;
}
/** Flat-ish flower head card. */
export function flowerCard(name: keyof typeof PLANT, size: number, tint: THREE.Color, wind = 0.08, phase = 0): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = plantUV(name);
  const g = card(size, size, u0, v0, u1, v1, 1, 0, false);
  upNormals(g, 0, 0.6, 0.8);
  paint(g, tint);
  setAux(g, [wind, phase]);
  return g;
}

const FLOWERS: Array<[keyof typeof PLANT, THREE.Color]> = [
  ['daisy', C(1.0, 1.0, 1.0)], ['poppy', C(1.0, 0.9, 0.9)], ['bluebell', C(1.0, 1.0, 1.05)], ['blossom', C(1.05, 0.95, 1.0)], ['lily', C(1.0, 0.95, 0.8)],
];

/** A cluster of greenery + blossoms filling a w×d patch at local origin (y=0 = soil level). */
export function flowerPatch(k: Kit, w: number, d: number, m: THREE.Matrix4, o: { h?: number; density?: number; trailing?: boolean; kinds?: number[] } = {}) {
  const rng = k.rng;
  const h = o.h ?? 0.3;
  const n = Math.round((o.density ?? 14) * w);
  const green = () => new THREE.Color(PAL.grassLush).lerp(new THREE.Color(PAL.oakLight), rng.next()).multiplyScalar(2.0);
  for (let i = 0; i < n; i++) {
    const x = rng.range(-w / 2, w / 2), z = rng.range(-d / 2, d / 2);
    const g = plantCard(rng.chance(0.3) ? 'fern' : 'tuft', rng.range(0.2, 0.32), h * rng.range(0.7, 1.25), green(), 0.07, rng.next(), rng.range(-0.25, 0.25));
    k.add(k.M.plant, g, mul(m, M4(x, 0, z, rng.range(-0.9, 0.9), 1, rng.range(-0.2, 0.2))));
  }
  const kinds = o.kinds ?? [0, 1, 2, 3];
  const nf = Math.round(n * 0.8);
  for (let i = 0; i < nf; i++) {
    const [name, tint] = FLOWERS[kinds[i % kinds.length]];
    const x = rng.range(-w / 2, w / 2), z = rng.range(-d / 2, d / 2), y = h * rng.range(0.55, 1.1);
    const s = rng.range(0.1, 0.17);
    k.add(k.M.plant, flowerCard(name, s, tint.clone().multiplyScalar(rng.range(0.85, 1.1)), 0.07, rng.next()), mul(m, M4(x, y, z + 0.02, rng.range(-0.5, 0.5), 1, rng.range(-1.1, -0.5), rng.range(-0.4, 0.4))));
  }
  if (o.trailing) {
    for (let i = 0; i < Math.round(w * 5); i++) {
      const x = rng.range(-w / 2, w / 2);
      const g = plantCard('ivy', 0.16, 0.16, green().multiplyScalar(0.8), 0.05, rng.next(), 0);
      k.add(k.M.plant, g, mul(m, M4(x, rng.range(-0.3, -0.02), d / 2 + 0.05, rng.range(-0.4, 0.4), rng.range(0.8, 1.3), rng.range(0.1, 0.5), Math.PI + rng.range(-0.6, 0.6))));
    }
  }
}

/** Ivy climbing a vertical strip: local origin at the base, grows up +Y on the plane z=0 (facing +Z). */
export function ivy(k: Kit, w: number, h: number, m: THREE.Matrix4, density = 22) {
  const rng = k.rng;
  // stems
  for (let sI = 0; sI < Math.max(1, Math.round(w / 0.5)); sI++) {
    const pts: THREE.Vector3[] = [];
    let x = rng.range(-w / 3, w / 3);
    for (let y = 0; y <= h; y += 0.3) {
      x = clamp(x + rng.range(-0.18, 0.18), -w / 2, w / 2);
      pts.push(V(x, y * rng.range(0.9, 1), 0.02));
    }
    if (pts.length > 2) k.rope(pts, 0.018, woodT(PAL.beam, 1.2), m, k.M.bark);
  }
  const n = Math.round(density * w * h);
  for (let i = 0; i < n; i++) {
    const t = Math.pow(rng.next(), 1.3);
    const y = t * h;
    const spread = (w / 2) * (0.5 + 0.5 * Math.sin(t * Math.PI * 0.9 + 0.3));
    const x = rng.range(-spread, spread);
    const s = rng.range(0.12, 0.2);
    const col = new THREE.Color(PAL.oakDark).lerp(new THREE.Color(PAL.oakLight), rng.next() * 0.7).multiplyScalar(rng.range(1.1, 1.7));
    const [u0, v0, u1, v1] = plantUV('ivy');
    const g = card(s, s, u0, v0, u1, v1, 1, 0, false);
    upNormals(g, 0, 0.55, 0.85);
    paint(g, col);
    setAux(g, [0.035, rng.next()]);
    k.add(k.M.plant, g, mul(m, M4(x, y, 0.05 + rng.range(0, 0.07), rng.range(-0.5, 0.5), 1, rng.range(-0.5, 0.2), rng.range(0, Math.PI * 2))));
  }
}

// ---------------------------------------------------------------- openings

export interface WinOpts {
  w: number;
  h: number;
  shutters?: THREE.Color | null;
  box?: boolean;
  frameTint?: THREE.Color;
  lintel?: 'wood' | 'stone';
  kinds?: number[];
  dark?: boolean;
}
/** Window authored facing +Z; origin = bottom centre of the opening on the wall plane. */
export function addWindow(k: Kit, m: THREE.Matrix4, o: WinOpts) {
  const { w, h } = o;
  const ft = o.frameTint ?? woodT(PAL.beam, 1.15);
  const pane = new THREE.BoxGeometry(w, h, 0.05);
  pane.translate(0, h / 2, 0.02);
  k.add(o.dark ? k.L.dark : k.M.windowGlow, pane, m);
  k.timber(0.1, h + 0.12, 0.13, mul(m, M4(-w / 2 - 0.035, h / 2, 0.055)), ft);
  k.timber(0.1, h + 0.12, 0.13, mul(m, M4(w / 2 + 0.035, h / 2, 0.055)), ft);
  if (o.lintel === 'stone') {
    const g = softBox(w + 0.5, 0.2, 0.2, 0.04, 1);
    wobble(g, 0.015, 2, k.s());
    paint(g, C(1.12, 1.1, 1.05));
    k.add(k.M.rock, g, mul(m, M4(0, h + 0.1, 0.06)));
    const sgeo = softBox(w + 0.42, 0.11, 0.26, 0.03, 1);
    paint(sgeo, C(1.1, 1.08, 1.04));
    k.add(k.M.rock, sgeo, mul(m, M4(0, -0.05, 0.09)));
  } else {
    k.timber(w + 0.32, 0.12, 0.15, mul(m, M4(0, h + 0.06, 0.06)), ft);
    k.timber(w + 0.4, 0.09, 0.22, mul(m, M4(0, -0.045, 0.09)), ft);
  }
  // mullions
  const mt = ft.clone().multiplyScalar(1.15);
  const nv = w > 0.95 ? 2 : 1;
  for (let i = 1; i <= nv; i++) k.plank(0.04, h, 0.045, mul(m, M4(-w / 2 + (i / (nv + 1)) * w, h / 2, 0.06)), mt);
  k.plank(w, 0.04, 0.045, mul(m, M4(0, h * 0.56, 0.062)), mt);
  if (o.shutters) {
    const sw = w / 2 + 0.03;
    for (const s of [-1, 1]) {
      const hinge = M4(s * (w / 2 + 0.1), 0, 0.09, s * k.rng.range(0.08, 0.4));
      const nb = 3;
      for (let i = 0; i < nb; i++) k.plank(sw / nb - 0.008, h + 0.04, 0.035, mul(m, mul(hinge, M4(s * (sw / nb) * (i + 0.5), h / 2, 0))), o.shutters.clone().multiplyScalar(k.rng.range(0.85, 1.1)));
      for (const yy of [0.2, 0.8]) k.plank(sw - 0.03, 0.06, 0.02, mul(m, mul(hinge, M4(s * sw / 2, h * yy, 0.028))), o.shutters.clone().multiplyScalar(0.62));
    }
  }
  if (o.box) {
    const bw = w + 0.24;
    const bm = mul(m, M4(0, -0.3, 0.2));
    k.timber(bw, 0.2, 0.05, mul(bm, M4(0, 0.1, 0.11)), woodT(PAL.plank, 0.9));
    k.timber(bw, 0.2, 0.05, mul(bm, M4(0, 0.1, -0.11)), woodT(PAL.plank, 0.8));
    k.plank(0.05, 0.2, 0.22, mul(bm, M4(-bw / 2 + 0.03, 0.1, 0)), woodT(PAL.plank, 0.85));
    k.plank(0.05, 0.2, 0.22, mul(bm, M4(bw / 2 - 0.03, 0.1, 0)), woodT(PAL.plank, 0.85));
    const soil = new THREE.BoxGeometry(bw - 0.08, 0.04, 0.18);
    paint(soil, C(0.35, 0.28, 0.22));
    k.add(k.M.dirt, soil, mul(bm, M4(0, 0.17, 0)));
    for (const s of [-1, 1]) k.plank(0.04, 0.05, 0.2, mul(bm, M4(s * bw * 0.32, -0.02, -0.04)), woodT(PAL.beam));
    flowerPatch(k, bw - 0.1, 0.16, mul(bm, M4(0, 0.18, 0.01)), { h: 0.26, density: 16, trailing: true, kinds: o.kinds });
  }
}

/** Round window with radial muntins. Origin = centre on the wall plane. */
export function addRoundWindow(k: Kit, m: THREE.Matrix4, r: number, ft: THREE.Color = woodT(PAL.beam, 1.15)) {
  const pane = new THREE.CircleGeometry(r, 20);
  pane.translate(0, 0, 0.03);
  k.add(k.M.windowGlow, pane, m);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    pts.push(V(Math.cos(a) * (r + 0.03), Math.sin(a) * (r + 0.03), 0.05));
  }
  const ring = tube(pts, pts.map(() => 0.075), { radial: 6, uvScaleV: 1.2 });
  paint(ring, ft);
  k.add(k.M.wood, ring, m);
  k.plank(r * 2, 0.04, 0.04, mul(m, M4(0, 0, 0.06)), ft);
  k.plank(0.04, r * 2, 0.04, mul(m, M4(0, 0, 0.065)), ft);
}

export interface DoorOpts {
  w: number;
  h: number;
  tint?: THREE.Color;
  frameTint?: THREE.Color;
  step?: boolean;
  brace?: boolean;
}
/** Plank door authored facing +Z; origin = bottom centre on the wall plane. */
export function addDoor(k: Kit, m: THREE.Matrix4, o: DoorOpts) {
  const { w, h } = o;
  const rng = k.rng;
  const tint = o.tint ?? woodT(PAL.woodRed, 1.3);
  const ft = o.frameTint ?? woodT(PAL.beam);
  const back = new THREE.BoxGeometry(w, h, 0.04);
  back.translate(0, h / 2, 0.01);
  k.add(k.L.dark, back, m);
  const n = Math.max(3, Math.round(w / 0.24));
  for (let i = 0; i < n; i++) {
    const pw = w / n;
    k.plank(pw - 0.014, h - 0.03, 0.06, mul(m, M4(-w / 2 + pw * (i + 0.5), h / 2, 0.055)), tint.clone().multiplyScalar(rng.range(0.82, 1.12)));
  }
  k.timber(0.15, h + 0.1, 0.17, mul(m, M4(-w / 2 - 0.07, h / 2 + 0.03, 0.07)), ft);
  k.timber(0.15, h + 0.1, 0.17, mul(m, M4(w / 2 + 0.07, h / 2 + 0.03, 0.07)), ft);
  k.timber(w + 0.5, 0.18, 0.2, mul(m, M4(0, h + 0.1, 0.08, 0, 1, 0, rng.range(-0.02, 0.02))), ft);
  for (const yy of [0.22, 0.78]) {
    const strap = new THREE.BoxGeometry(w * 0.82, 0.055, 0.02);
    k.add(k.M.iron, strap, mul(m, M4(-w * 0.07, h * yy, 0.095)));
  }
  if (o.brace) k.between(V(-w / 2 + 0.08, h * 0.24, 0.1), V(w / 2 - 0.08, h * 0.76, 0.1), 0.03, 0.09, tint.clone().multiplyScalar(0.7), m, true);
  const ring = new THREE.TorusGeometry(0.06, 0.014, 5, 12);
  k.add(k.M.brass, ring, mul(m, M4(w * 0.3, h * 0.5, 0.11)));
  if (o.step !== false) {
    const st = slab(0.62, 0.13, 7, rng, 0.18, 0.4);
    st.scale(Math.max(1.1, w * 0.95), 1, 0.8);
    paint(st, C(1.12, 1.1, 1.04));
    k.add(k.M.rock, st, mul(m, M4(0, -0.02, 0.42)));
  }
}

/** Stone chimney, base at local origin; returns top-centre (smoke anchor) in kit space. */
export function addChimney(k: Kit, m: THREE.Matrix4, o: { w: number; d: number; h: number; taper?: number; shoulder?: number; lean?: number; tint?: THREE.Color; pots?: number; mat?: THREE.Material }): THREE.Vector3 {
  const rng = k.rng;
  const { w, d, h } = o;
  const taper = o.taper ?? 0.7, sh = o.shoulder ?? 0.45, lean = o.lean ?? 0;
  const g = softBox(w, h, d, 0.08, 4);
  const scaleAt = (y: number) => lerp(1, taper, smoothstep(h * sh - 0.5, h * sh + 0.5, y));
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + h / 2;
    const s = scaleAt(y);
    pos.setXYZ(i, pos.getX(i) * s + lean * (y / h) ** 2, y, pos.getZ(i) * s);
  }
  wobble(g, 0.04, 1.6, k.s());
  const tint = o.tint ?? C(1.05, 1.0, 0.95);
  paint(g, (p, _n, c) => c.copy(tint).multiplyScalar(0.82 + fbm2(p.x + p.z, p.y * 0.8, 3, 2) * 0.34 - smoothstep(h - 0.9, h, p.y) * 0.3));
  k.add(o.mat ?? k.M.cobble, g, m);
  // corner stones
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      let y = 0.2;
      while (y < h - 0.15) {
        const hh = rng.range(0.22, 0.34);
        const s = scaleAt(y);
        const st = stoneGeo(rng.range(0.28, 0.44), hh, rng.range(0.28, 0.44), k.s());
        const t = rng.next();
        paint(st, C(0.92 + t * 0.26, 0.9 + t * 0.24, 0.86 + t * 0.24));
        k.add(k.M.rock, st, mul(m, M4(sx * (w / 2 * s - 0.1) + lean * (y / h) ** 2, y, sz * (d / 2 * s - 0.1), rng.range(-0.1, 0.1))));
        y += hh + rng.range(0.05, 0.5);
      }
    }
  const tw = w * taper, td = d * taper;
  const cap = softBox(tw + 0.24, 0.16, td + 0.24, 0.05, 1);
  wobble(cap, 0.02, 2, k.s());
  paint(cap, C(1.0, 0.98, 0.94));
  k.add(k.M.rock, cap, mul(m, M4(lean, h + 0.04, 0)));
  const pots = o.pots ?? 2;
  for (let i = 0; i < pots; i++) {
    const px = lean + (pots === 1 ? 0 : (i - (pots - 1) / 2) * tw * 0.5);
    const pot = lathe([[0.13, 0], [0.12, 0.2], [0.1, 0.34], [0.115, 0.37], [0.085, 0.37]], 10, 0.006, k.s());
    paint(pot, (p, _n, c) => c.setRGB(0.75, 0.42, 0.3).multiplyScalar(0.8 + p.y * 0.8 - (p.y > 0.34 ? 0.4 : 0)));
    k.add(k.M.pottery, pot, mul(m, M4(px, h + 0.12, rng.range(-0.05, 0.05), rng.next() * 6, rng.range(0.9, 1.2))));
  }
  return V(lean, h + 0.55, 0).applyMatrix4(m);
}

/** Iron-and-glass lantern body hanging from local origin (top hook). Returns nothing; light sits ~0.22 below. */
export function lanternBody(k: Kit, m: THREE.Matrix4, s = 1) {
  const glass = softBox(0.15 * s, 0.2 * s, 0.15 * s, 0.02 * s, 1);
  k.add(k.M.lanternGlow, glass, mul(m, M4(0, -0.24 * s, 0)));
  const cap = lathe([[0.02, 0.1], [0.06, 0.05], [0.135, 0]], 6);
  k.add(k.M.iron, cap, mul(m, M4(0, -0.135 * s, 0, 0.4, s)));
  const base = new THREE.BoxGeometry(0.19 * s, 0.025 * s, 0.19 * s);
  k.add(k.M.iron, base, mul(m, M4(0, -0.35 * s, 0)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(k.M.iron, new THREE.BoxGeometry(0.018 * s, 0.22 * s, 0.018 * s), mul(m, M4(sx * 0.082 * s, -0.24 * s, sz * 0.082 * s)));
  const ring = new THREE.TorusGeometry(0.03 * s, 0.008 * s, 4, 8);
  k.add(k.M.iron, ring, mul(m, M4(0, -0.03 * s, 0)));
}

/** Wall lantern on an iron bracket; origin on the wall, +Z out. Returns light position in kit space. */
export function wallLantern(k: Kit, m: THREE.Matrix4): THREE.Vector3 {
  const pts = [V(0, -0.25, 0.02), V(0, 0.0, 0.06), V(0, 0.16, 0.2), V(0, 0.17, 0.36)];
  const g = tube(pts, pts.map(() => 0.018), { radial: 5 });
  k.add(k.M.iron, g, m);
  lanternBody(k, mul(m, M4(0, 0.17, 0.34)));
  return V(0, -0.07, 0.42).applyMatrix4(m);
}

export { V, lerp, clamp, smoothstep, fbm2, hash2, Rng, M4, lathe, slab, blob, softBox, wobble, paint, shade, boxUV, tube, card, setAux, timber };
