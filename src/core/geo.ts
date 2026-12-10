// Geometry helpers for hand-sculpted looking procedural meshes.
// Convention: every world geometry carries position / normal / uv / color (linear RGB tint incl. baked AO).
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3, Rng, clamp, lerp } from './noise';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();

export type ColorFn = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color, i: number) => void;

/** Ensure geometry has uv + color attributes and is non-interleaved. */
export function prep(geo: THREE.BufferGeometry, color?: THREE.ColorRepresentation | ColorFn): THREE.BufferGeometry {
  const count = geo.attributes.position.count;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  if (!geo.attributes.color || color !== undefined) paint(geo, color ?? 0xffffff);
  if (!geo.attributes.aux) geo.setAttribute('aux', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  return geo;
}

/** Set vertex colors from a constant or callback. */
export function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation | ColorFn): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const arr = new Float32Array(pos.count * 3);
  if (typeof color === 'function') {
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i);
      if (nor) _n.fromBufferAttribute(nor, i);
      _c.setRGB(1, 1, 1);
      color(_v, _n, _c, i);
      arr[i * 3] = _c.r;
      arr[i * 3 + 1] = _c.g;
      arr[i * 3 + 2] = _c.b;
    }
  } else {
    _c.set(color);
    for (let i = 0; i < pos.count; i++) {
      arr[i * 3] = _c.r;
      arr[i * 3 + 1] = _c.g;
      arr[i * 3 + 2] = _c.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Multiply existing vertex colors by callback result (for AO / gradients). */
export function shade(geo: THREE.BufferGeometry, fn: (p: THREE.Vector3, n: THREE.Vector3) => number): THREE.BufferGeometry {
  const pos = geo.attributes.position, nor = geo.attributes.normal, col = geo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    const k = fn(_v, _n);
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  return geo;
}

/** Displace vertices along normals with 3D fbm noise – removes the "CG primitive" look. */
export function wobble(geo: THREE.BufferGeometry, amp: number, freq = 1, seed = 0, oct = 2): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    const d = (fbm3(_v.x * freq + 13.1, _v.y * freq + 7.7, _v.z * freq + 3.3, oct, seed) - 0.5) * 2 * amp;
    pos.setXYZ(i, _v.x + _n.x * d, _v.y + _n.y * d, _v.z + _n.z * d);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Offset vertices by a noise vector field (bends straight edges slightly). */
export function warp(geo: THREE.BufferGeometry, amp: number, freq = 0.5, seed = 0): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    const dx = fbm3(_v.x * freq, _v.y * freq, _v.z * freq, 2, seed) - 0.5;
    const dy = fbm3(_v.x * freq + 31, _v.y * freq + 17, _v.z * freq + 5, 2, seed + 1) - 0.5;
    const dz = fbm3(_v.x * freq + 71, _v.y * freq + 43, _v.z * freq + 29, 2, seed + 2) - 0.5;
    pos.setXYZ(i, _v.x + dx * 2 * amp, _v.y + dy * 2 * amp, _v.z + dz * 2 * amp);
  }
  geo.computeVertexNormals();
  return geo;
}

export function xform(
  geo: THREE.BufferGeometry,
  px = 0, py = 0, pz = 0,
  rx = 0, ry = 0, rz = 0,
  sx = 1, sy = sx, sz = sx,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(sx, sy, sz),
  );
  geo.applyMatrix4(m);
  return geo;
}

/** Merge geometries (position/normal/uv/color only). Converts everything to indexed. */
export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vCount = 0, iCount = 0;
  for (const g of geos) {
    prep(g);
    vCount += g.attributes.position.count;
    iCount += g.index ? g.index.count : g.attributes.position.count;
  }
  const P = new Float32Array(vCount * 3), N = new Float32Array(vCount * 3), U = new Float32Array(vCount * 2), C = new Float32Array(vCount * 3), A = new Float32Array(vCount * 2);
  const I = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vo = 0, io = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    P.set((g.attributes.position.array as Float32Array).subarray(0, n * 3), vo * 3);
    N.set((g.attributes.normal.array as Float32Array).subarray(0, n * 3), vo * 3);
    U.set((g.attributes.uv.array as Float32Array).subarray(0, n * 2), vo * 2);
    A.set((g.attributes.aux.array as Float32Array).subarray(0, n * 2), vo * 2);
    const ca = g.attributes.color;
    if (ca.itemSize === 3) C.set((ca.array as Float32Array).subarray(0, n * 3), vo * 3);
    else for (let i = 0; i < n; i++) { C[(vo + i) * 3] = ca.getX(i); C[(vo + i) * 3 + 1] = ca.getY(i); C[(vo + i) * 3 + 2] = ca.getZ(i); }
    if (g.index) {
      const ia = g.index.array;
      for (let i = 0; i < ia.length; i++) I[io + i] = ia[i] + vo;
      io += ia.length;
    } else {
      for (let i = 0; i < n; i++) I[io + i] = vo + i;
      io += n;
    }
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.setAttribute('aux', new THREE.BufferAttribute(A, 2));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  return out;
}

/** Collects geometries per material key and emits merged meshes. */
export class Batch {
  private map = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(mat: THREE.Material, geo: THREE.BufferGeometry, m?: THREE.Matrix4): this {
    prep(geo);
    if (m) geo.applyMatrix4(m);
    let list = this.map.get(mat);
    if (!list) this.map.set(mat, (list = []));
    list.push(geo);
    return this;
  }
  /** Add all parts of another batch transformed by matrix. */
  addBatch(b: Batch, m?: THREE.Matrix4): this {
    for (const [mat, list] of b.map) for (const g of list) this.add(mat, m ? g.clone() : g, m);
    return this;
  }
  get empty() { return this.map.size === 0; }
  build(opts: { castShadow?: boolean; receiveShadow?: boolean; name?: string } = {}): THREE.Group {
    const group = new THREE.Group();
    if (opts.name) group.name = opts.name;
    for (const [mat, list] of this.map) {
      const mesh = new THREE.Mesh(merge(list), mat);
      mesh.castShadow = opts.castShadow ?? true;
      mesh.receiveShadow = opts.receiveShadow ?? true;
      group.add(mesh);
    }
    return group;
  }
}

/**
 * Box with chamfered + softened edges and segments so it can be wobbled.
 * Much closer to hand-cut timber / stone than a raw BoxGeometry.
 */
export function softBox(w: number, h: number, d: number, bevel = 0.04, seg = 2): THREE.BufferGeometry {
  const sx = Math.max(1, Math.round(seg * Math.min(4, Math.max(1, w / Math.min(w, h, d) / 2))));
  const sy = Math.max(1, Math.round(seg * Math.min(4, Math.max(1, h / Math.min(w, h, d) / 2))));
  const sz = Math.max(1, Math.round(seg * Math.min(4, Math.max(1, d / Math.min(w, h, d) / 2))));
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(w, h, d, sx + 2, sy + 2, sz + 2);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  const pos = g.attributes.position;
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const b = Math.min(bevel, hw * 0.95, hh * 0.95, hd * 0.95);
  // pull the first inner ring of vertices out to the bevel line, then round the corner shell
  const snap = (v: number, half: number, segs: number) => {
    const step = (half * 2) / (segs + 2);
    const a = Math.abs(v);
    if (a > half - step * 0.5) return Math.sign(v) * half; // outer
    if (a > half - step * 1.5) return Math.sign(v) * (half - b); // bevel ring
    // remap inner range
    const inner = half - step * 1.5;
    return inner > 1e-6 ? (v / inner) * (half - b) * (segs > 1 ? (segs - 1) / segs : 0.5) : 0;
  };
  for (let i = 0; i < pos.count; i++) {
    let x = snap(pos.getX(i), hw, sx), y = snap(pos.getY(i), hh, sy), z = snap(pos.getZ(i), hd, sz);
    // round: clamp point to inner box, then push out by bevel radius
    const cx = clamp(x, -(hw - b), hw - b), cy = clamp(y, -(hh - b), hh - b), cz = clamp(z, -(hd - b), hd - b);
    _v.set(x - cx, y - cy, z - cz);
    const l = _v.length();
    if (l > 1e-6) {
      _v.multiplyScalar(b / l);
      x = cx + _v.x; y = cy + _v.y; z = cz + _v.z;
    }
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Irregular hand-cut plank / beam: softBox + wobble + warp. Pivot at center. */
export function beam(w: number, h: number, d: number, seed = 0, rough = 1): THREE.BufferGeometry {
  const g = softBox(w, h, d, Math.min(w, h, d) * 0.14, 2);
  const m = Math.min(w, h, d);
  wobble(g, m * 0.045 * rough, 2.2 / m * 0.35, seed);
  warp(g, m * 0.06 * rough, 0.6, seed + 5);
  return g;
}

export interface TubeOpts {
  radial?: number;
  /** radius multiplier as function of (t along 0..1, angle) → lets trunks have lobes / flares */
  profile?: (t: number, ang: number) => number;
  capStart?: boolean;
  capEnd?: boolean;
  uvScaleU?: number;
  uvScaleV?: number;
}

/** Generalised tube along a polyline with per-point radius (parallel transport frames). */
export function tube(points: THREE.Vector3[], radii: number[] | ((t: number) => number), opts: TubeOpts = {}): THREE.BufferGeometry {
  const radial = opts.radial ?? 8;
  const n = points.length;
  const P: number[] = [], U: number[] = [], I: number[] = [];
  const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), binormal = new THREE.Vector3(), prevT = new THREE.Vector3();
  const q = new THREE.Quaternion(), axis = new THREE.Vector3();
  let len = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (i < n - 1) tangent.subVectors(points[i + 1], p);
    else tangent.subVectors(p, points[i - 1]);
    if (i > 0 && i < n - 1) tangent.add(_v.subVectors(p, points[i - 1]));
    tangent.normalize();
    if (i === 0) {
      normal.set(1, 0, 0);
      if (Math.abs(tangent.x) > 0.9) normal.set(0, 0, 1);
      binormal.crossVectors(tangent, normal).normalize();
      normal.crossVectors(binormal, tangent).normalize();
    } else {
      axis.crossVectors(prevT, tangent);
      const s = axis.length();
      if (s > 1e-6) {
        axis.multiplyScalar(1 / s);
        q.setFromAxisAngle(axis, Math.asin(clamp(s, -1, 1)));
        normal.applyQuaternion(q);
      }
      binormal.crossVectors(tangent, normal).normalize();
      normal.crossVectors(binormal, tangent).normalize();
      len += p.distanceTo(points[i - 1]);
    }
    prevT.copy(tangent);
    const t = i / (n - 1);
    const r = typeof radii === 'function' ? radii(t) : radii[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const rr = r * (opts.profile ? opts.profile(t, a) : 1);
      const cx = Math.cos(a) * rr, cy = Math.sin(a) * rr;
      P.push(p.x + normal.x * cx + binormal.x * cy, p.y + normal.y * cx + binormal.y * cy, p.z + normal.z * cx + binormal.z * cy);
      U.push((j / radial) * (opts.uvScaleU ?? 1), len * (opts.uvScaleV ?? 1));
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      I.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const addCap = (idx: number, flip: boolean) => {
    const c = P.length / 3;
    const p = points[idx];
    P.push(p.x, p.y, p.z);
    U.push(0.5, 0.5);
    const base = idx * (radial + 1);
    for (let j = 0; j < radial; j++) {
      if (flip) I.push(c, base + j + 1, base + j);
      else I.push(c, base + j, base + j + 1);
    }
  };
  if (opts.capStart) addCap(0, true);
  if (opts.capEnd) addCap(n - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  // fix seam normals
  const nor = g.attributes.normal;
  for (let i = 0; i < n; i++) {
    const a = i * (radial + 1), b = a + radial;
    _n.set(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, _n.x, _n.y, _n.z);
    nor.setXYZ(b, _n.x, _n.y, _n.z);
  }
  return g;
}

/** Smooth a polyline with Catmull-Rom and resample. */
export function smoothPath(pts: THREE.Vector3[], samples: number, closed = false, tension = 0.5): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', tension);
  return curve.getPoints(samples);
}

/** Surface of revolution from [radius, y] pairs, with optional angular wobble. */
export function lathe(profile: Array<[number, number]>, seg = 16, wob = 0, seed = 0): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y));
  const g: THREE.BufferGeometry = new THREE.LatheGeometry(pts, seg);
  const out = mergeVertices(g.deleteAttribute('normal') as THREE.BufferGeometry, 1e-4);
  out.computeVertexNormals();
  if (wob > 0) wobble(out, wob, 1.5, seed);
  return out;
}

/** Icosphere-based organic blob, indexed + smooth. */
export function blob(radius: number, detail = 2, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  g.scale(sx, sy, sz);
  g.computeVertexNormals();
  return g;
}

/** Flat irregular polygon slab (flagstones, lily pads, planks ends...). Top at y=0..h. */
export function slab(radius: number, h: number, sides: number, rng: Rng, irregular = 0.25, bevel = 0.3): THREE.BufferGeometry {
  const P: number[] = [], I: number[] = [];
  const ring: Array<[number, number]> = [];
  const a0 = rng.range(0, Math.PI * 2);
  for (let i = 0; i < sides; i++) {
    const a = a0 + ((i + rng.range(-0.3, 0.3)) / sides) * Math.PI * 2;
    const r = radius * (1 + rng.range(-irregular, irregular));
    ring.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  // rings: bottom outer, top outer (slightly below top), top inner (bevelled in)
  const bi = 1 - bevel * 0.35;
  for (const [x, z] of ring) P.push(x * 1.02, 0, z * 1.02);
  for (const [x, z] of ring) P.push(x, h * (1 - bevel * 0.6), z);
  for (const [x, z] of ring) P.push(x * bi, h * (1 + rng.range(-0.08, 0.08)), z * bi);
  const c = P.length / 3;
  P.push(0, h * (1 + rng.range(-0.05, 0.1)), 0);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    I.push(i, sides + j, j, i, sides + i, sides + j);
    I.push(sides + i, 2 * sides + j, sides + j, sides + i, 2 * sides + i, 2 * sides + j);
    I.push(2 * sides + i, c, 2 * sides + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/** A single textured quad card (for leaves / fronds), centered at origin in XY, optional bend. */
export function card(w: number, h: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1, segY = 1, bend = 0, pivotBottom = false): THREE.BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = [];
  for (let j = 0; j <= segY; j++) {
    const t = j / segY;
    const y = pivotBottom ? t * h : (t - 0.5) * h;
    const z = bend * t * t * h;
    P.push(-w / 2, y, z, w / 2, y, z);
    U.push(u0, lerp(v0, v1, t), u1, lerp(v0, v1, t));
  }
  for (let j = 0; j < segY; j++) {
    const a = j * 2;
    I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

export const M4 = (px = 0, py = 0, pz = 0, ry = 0, s = 1, rx = 0, rz = 0, sy = s, sz = s) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(s, sy, sz),
  );

export const col = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);

/** Set the aux attribute (x = wind weight, y = phase) from a callback or constants. */
export function setAux(geo: THREE.BufferGeometry, fn: ((p: THREE.Vector3, i: number) => [number, number]) | [number, number]): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const r = typeof fn === 'function' ? fn(_v.fromBufferAttribute(pos, i), i) : fn;
    arr[i * 2] = r[0];
    arr[i * 2 + 1] = r[1];
  }
  geo.setAttribute('aux', new THREE.BufferAttribute(arr, 2));
  return geo;
}

/**
 * Box-projected UVs in local space (call BEFORE transforming into the world) so that wood grain
 * follows the object. Grain (V) runs along `grainAxis` (default: longest bounding-box axis).
 */
export function boxUV(geo: THREE.BufferGeometry, scale = 1, grainAxis?: 'x' | 'y' | 'z', offset = 0): THREE.BufferGeometry {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y, sz = bb.max.z - bb.min.z;
  const ax = grainAxis ?? (sx >= sy && sx >= sz ? 'x' : sy >= sz ? 'y' : 'z');
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (ax === 'x') { v = x; u = ny >= nz ? z : y; }
    else if (ax === 'y') { v = y; u = nx >= nz ? z : x; }
    else { v = z; u = ny >= nx ? x : y; }
    // faces perpendicular to the grain show end-grain: project on the remaining axes
    const along = ax === 'x' ? nx : ax === 'y' ? ny : nz;
    if (along > 0.75) {
      if (ax === 'x') { u = y; v = z; } else if (ax === 'y') { u = x; v = z; } else { u = x; v = y; }
    }
    uv[i * 2] = u * scale + offset;
    uv[i * 2 + 1] = v * scale * 0.5 + offset * 1.7;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Wooden beam/plank with baked grain UVs and tint. The workhorse for all carpentry. */
export function timber(w: number, h: number, d: number, seed = 0, tint: THREE.ColorRepresentation = 0xffffff, rough = 1): THREE.BufferGeometry {
  const g = beam(w, h, d, seed, rough);
  boxUV(g, 0.55, undefined, (seed * 0.137) % 1);
  const c = new THREE.Color(tint);
  const k = 0.9 + ((seed * 0.6180339) % 1) * 0.2;
  paint(g, c.multiplyScalar(k));
  return g;
}
