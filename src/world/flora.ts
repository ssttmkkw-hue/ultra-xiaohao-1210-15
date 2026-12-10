// Vegetation generators: trees built from sculpted bark limbs + hundreds of painted leaf-clump cards
// (spherical normals, baked light gradient, wind weights), plus bushes, ferns, flowers, mushrooms, reeds.
import * as THREE from 'three';
import { Batch, tube, blob, wobble, paint, shade, setAux, lathe, xform, prep, merge } from '../core/geo';
import { Rng, clamp, lerp, fbm3, smoothstep } from '../core/noise';
import { mats, leafMat, surfMat } from '../art/materials';
import { textures, leafUV, plantUV } from '../art/textures';
import { PAL, SUN_DIR } from '../art/style';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (h: number) => new THREE.Color(h);

export interface Palette {
  dark: THREE.Color;
  mid: THREE.Color;
  light: THREE.Color;
}
export const FOLIAGE: Record<string, Palette> = {
  oak: { dark: C(0x345c2c), mid: C(0x4f7e34), light: C(0x8faa4c) },
  oakDeep: { dark: C(0x2b4f30), mid: C(0x41703a), light: C(0x76974a) },
  birch: { dark: C(0x6a8a3c), mid: C(0x9db252), light: C(0xd3cf6c) },
  pine: { dark: C(0x274a3c), mid: C(0x3a6a50), light: C(0x74a27a) },
  blossom: { dark: C(0xe59db2), mid: C(0xf4bccb), light: C(0xfde6ea) },
  willow: { dark: C(0x5c8040), mid: C(0x8dab55), light: C(0xc6cf78) },
  bush: { dark: C(0x3a6332), mid: C(0x5b8a3c), light: C(0x9cb756) },
  bushBlue: { dark: C(0x315646), mid: C(0x4f8264), light: C(0x93bb8c) },
  ancient: { dark: C(0x2e5230), mid: C(0x4a7c3c), light: C(0x9dba5a) },
  gold: { dark: C(0x9a7a2a), mid: C(0xd4a83a), light: C(0xf4e08a) },
};

/** Growable buffer of leaf cards → one geometry. */
class Cards {
  P: number[] = []; N: number[] = []; U: number[] = []; Cc: number[] = []; A: number[] = []; I: number[] = [];
  private tmp = V(); private t = V(); private b = V();
  /**
   * Add a quad. `c` centre, `n` facing, `size`, uv rect, shading normal `sn`, colour, wind weight/phase.
   * `up` hints the card's local up axis (for strands that must hang).
   */
  quad(c: THREE.Vector3, n: THREE.Vector3, w: number, h: number, uv: [number, number, number, number], sn: THREE.Vector3, col: THREE.Color, wind: number, phase: number, roll: number, upHint?: THREE.Vector3, windTop?: number, segs = 1) {
    const t = this.t, b = this.b;
    if (upHint) {
      t.crossVectors(upHint, n).normalize();
      if (t.lengthSq() < 0.01) t.set(1, 0, 0);
      b.crossVectors(n, t).normalize();
    } else {
      this.tmp.set(Math.cos(roll), Math.sin(roll * 1.7), Math.sin(roll));
      t.crossVectors(n, this.tmp).normalize();
      b.crossVectors(n, t).normalize();
    }
    const base = this.P.length / 3;
    const [u0, v0, u1, v1] = uv;
    for (let j = 0; j <= segs; j++) {
      const f = j / segs;
      const y = (f - 0.5) * h;
      for (const s of [-1, 1]) {
        this.P.push(c.x + t.x * s * w * 0.5 + b.x * y, c.y + t.y * s * w * 0.5 + b.y * y, c.z + t.z * s * w * 0.5 + b.z * y);
        this.N.push(sn.x, sn.y, sn.z);
        this.U.push(s < 0 ? u0 : u1, lerp(v0, v1, f));
        const k = windTop === undefined ? 1 : lerp(1, 0.82, f);
        this.Cc.push(col.r * k, col.g * k, col.b * k);
        this.A.push(windTop === undefined ? wind : lerp(wind, windTop, f), phase);
      }
    }
    for (let j = 0; j < segs; j++) {
      const a = base + j * 2;
      this.I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  get count() { return this.I.length / 6; }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.Cc, 3));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(this.A, 2));
    g.setIndex(this.I);
    return g;
  }
}

const _dir = V(), _c = V(), _n = V(), _sn = V(), _col = new THREE.Color();
const UP = V(0, 1, 0);

/** Fill a squashed sphere with leaf-clump cards: darker inner shell, sun-kissed outer shell. */
function canopy(cards: Cards, centre: THREE.Vector3, R: number, squash: number, count: number, size: number, cell: number, pal: Palette, rng: Rng, wind = 0.7) {
  for (let i = 0; i < count; i++) {
    // random direction, biased away from straight down (never seen from above)
    let y = rng.range(-0.45, 1);
    const a = rng.range(0, Math.PI * 2);
    const rxy = Math.sqrt(Math.max(0, 1 - y * y));
    _dir.set(Math.cos(a) * rxy, y, Math.sin(a) * rxy);
    const inner = rng.next() < 0.28;
    const rr = inner ? rng.range(0.45, 0.72) : rng.range(0.8, 1.04);
    // lumpy silhouette
    const lump = 1 + (fbm3(_dir.x * 1.7 + centre.x, _dir.y * 1.7 + centre.y, _dir.z * 1.7 + centre.z, 2, 5) - 0.5) * 0.5;
    _c.set(centre.x + _dir.x * R * rr * lump, centre.y + _dir.y * R * rr * lump * squash, centre.z + _dir.z * R * rr * lump);
    _n.set(_dir.x + rng.range(-0.5, 0.5), _dir.y * 0.8 + 0.35 + rng.range(-0.3, 0.3), _dir.z + rng.range(-0.5, 0.5)).normalize();
    _sn.set(_dir.x, _dir.y + 0.4, _dir.z).normalize();
    // painted light: top + sun side lighter, inside + underside darker
    let t = 0.42 + _dir.y * 0.34 + _dir.dot(SUN_DIR) * 0.3 + rng.range(-0.16, 0.16);
    t *= inner ? 0.5 : 1;
    t = clamp(t);
    if (t < 0.5) _col.copy(pal.dark).lerp(pal.mid, t * 2);
    else _col.copy(pal.mid).lerp(pal.light, (t - 0.5) * 2);
    const s = size * rng.range(0.75, 1.3) * (inner ? 1.15 : 1);
    cards.quad(_c, _n, s, s, leafUV(cell), _sn, _col, wind * (0.6 + rr * 0.5), rng.next(), rng.range(0, 6.28));
  }
}

interface LimbOpts {
  flare?: number;
  lobes?: number;
  radial?: number;
  tint?: THREE.Color;
  baseDark?: number;
}

/** Bark-skinned limb along a path with tapering radius. */
function limb(pts: THREE.Vector3[], r0: number, r1: number, rng: Rng, o: LimbOpts = {}): THREE.BufferGeometry {
  const flare = o.flare ?? 0, lobes = o.lobes ?? 5, ph = rng.range(0, 6.28);
  const g = tube(pts, (t) => lerp(r0, r1, Math.pow(t, 0.8)), {
    radial: o.radial ?? 8,
    profile: (t, a) => 1 + flare * Math.exp(-t * 7) * (0.55 + 0.45 * Math.cos(lobes * a + ph)) + 0.05 * Math.cos(3 * a + ph * 2) + 0.03 * Math.cos(7 * a),
    capEnd: true,
    uvScaleU: Math.max(1, Math.round(r0 * 6.283 * 0.55)),
    uvScaleV: 0.3,
  });
  const tint = o.tint ?? C(0xffffff);
  const y0 = pts[0].y;
  const bd = o.baseDark ?? 0.35;
  paint(g, (p, _nn, out) => {
    const k = 1 - bd * smoothstep(1.0, 0.0, p.y - y0);
    const n = 0.88 + fbm3(p.x * 1.3, p.y * 0.7, p.z * 1.3, 2, 3) * 0.24;
    out.copy(tint).multiplyScalar(k * n);
  });
  return g;
}

function curvePath(from: THREE.Vector3, to: THREE.Vector3, rng: Rng, segs: number, wiggle: number, sag = 0): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = from.clone().lerp(to, t);
    const w = Math.sin(t * Math.PI) * wiggle;
    p.x += rng.range(-1, 1) * w;
    p.z += rng.range(-1, 1) * w;
    p.y += Math.sin(t * Math.PI) * sag + rng.range(-1, 1) * w * 0.3;
    pts.push(p);
  }
  return new THREE.CatmullRomCurve3(pts).getPoints(segs * 2);
}

export interface Tree {
  batch: Batch;
  /** trunk collision radius */
  radius: number;
  canopyR: number;
  height: number;
}

let birchBark: THREE.MeshStandardMaterial | null = null;
function birchMat() {
  return (birchBark ??= surfMat({ tex: textures().plaster, uv: true, scale: 1, rough: 0.85, roughVar: 0.2, bump: 1.2 }));
}

export function makeOak(seed: number, s = 1, pal: Palette = FOLIAGE.oak, cell = 0, density = 1): Tree {
  const rng = new Rng(seed);
  const M = mats();
  const b = new Batch();
  const H = rng.range(2.5, 3.5) * s;
  const lean = V(rng.range(-0.5, 0.5) * s, H, rng.range(-0.4, 0.4) * s);
  const r0 = rng.range(0.3, 0.4) * s;
  const trunkPts = curvePath(V(0, -0.4, 0), lean, rng, 4, 0.16 * s);
  b.add(M.bark, limb(trunkPts, r0, r0 * 0.62, rng, { flare: 0.9, lobes: rng.int(4, 6), radial: 10 }));
  const cards = new Cards();
  const nB = rng.int(4, 5);
  const a0 = rng.range(0, 6.28);
  let maxR = 0, top = 0;
  for (let i = 0; i < nB; i++) {
    const a = a0 + (i / nB) * Math.PI * 2 + rng.range(-0.35, 0.35);
    const len = rng.range(1.5, 2.5) * s;
    const start = trunkPts[Math.floor(trunkPts.length * rng.range(0.72, 0.95))].clone();
    const end = V(lean.x + Math.cos(a) * len, H + rng.range(0.7, 1.7) * s, lean.z + Math.sin(a) * len);
    const pts = curvePath(start, end, rng, 3, 0.2 * s, 0.25 * s);
    b.add(M.bark, limb(pts, r0 * 0.5, 0.05 * s, rng, { radial: 6, baseDark: 0 }));
    const R = rng.range(1.25, 1.75) * s;
    canopy(cards, end.clone().add(V(0, R * 0.25, 0)), R, 0.78, Math.round(64 * density), 1.15 * s, cell, pal, rng);
    maxR = Math.max(maxR, Math.hypot(end.x, end.z) + R);
    top = Math.max(top, end.y + R);
  }
  const R = rng.range(1.7, 2.1) * s;
  const crown = V(lean.x, H + 1.5 * s, lean.z);
  b.add(M.bark, limb(curvePath(lean, crown, rng, 2, 0.1 * s), r0 * 0.55, 0.06 * s, rng, { radial: 6, baseDark: 0 }));
  canopy(cards, crown.clone().add(V(0, R * 0.3, 0)), R, 0.8, Math.round(90 * density), 1.25 * s, cell, pal, rng);
  top = Math.max(top, crown.y + R);
  b.add(M.leafSee, cards.build());
  return { batch: b, radius: r0 * 1.25, canopyR: Math.max(maxR, R), height: top };
}

export function makeBlossom(seed: number, s = 0.8): Tree {
  return makeOak(seed, s, FOLIAGE.blossom, 1, 0.9);
}

export function makeBirch(seed: number, s = 1): Tree {
  const rng = new Rng(seed);
  const M = mats();
  const b = new Batch();
  const H = rng.range(5, 6.8) * s;
  const top = V(rng.range(-0.5, 0.5), H, rng.range(-0.4, 0.4));
  const pts = curvePath(V(0, -0.3, 0), top, rng, 5, 0.12);
  const g = tube(pts, (t) => lerp(0.16 * s, 0.05 * s, t), { radial: 8, capEnd: true, uvScaleU: 1, uvScaleV: 0.4, profile: (t, a) => 1 + 0.5 * Math.exp(-t * 9) * (0.6 + 0.4 * Math.cos(4 * a)) });
  paint(g, (p, _n, out) => {
    // white bark with dark horizontal lenticels and a grubby foot
    const band = fbm3(p.x * 2, p.y * 5.5, p.z * 2, 2, seed);
    const mark = smoothstep(0.62, 0.7, band);
    const foot = smoothstep(1.2, 0, p.y);
    out.setRGB(0.93, 0.9, 0.84).multiplyScalar(1 - mark * 0.72 - foot * 0.45);
  });
  b.add(birchMat(), g);
  const cards = new Cards();
  const nBlob = rng.int(6, 8);
  let maxR = 0;
  for (let i = 0; i < nBlob; i++) {
    const t = rng.range(0.5, 1.0);
    const base = pts[Math.floor((pts.length - 1) * t)];
    const a = rng.range(0, 6.28), d = rng.range(0.3, 1.25) * s * (1.25 - t * 0.5);
    const c = V(base.x + Math.cos(a) * d, base.y + rng.range(-0.1, 0.5), base.z + Math.sin(a) * d);
    b.add(birchMat(), paint(tube(curvePath(base.clone(), c, rng, 2, 0.05), (tt) => lerp(0.05 * s, 0.015, tt), { radial: 5 }), 0x5a4a3c));
    const R = rng.range(0.7, 1.05) * s;
    canopy(cards, c, R, 0.9, 30, 0.72 * s, 1, FOLIAGE.birch, rng, 1.0);
    maxR = Math.max(maxR, d + R);
  }
  b.add(M.leafSee, cards.build());
  return { batch: b, radius: 0.24 * s, canopyR: maxR, height: H + 1 };
}

export function makePine(seed: number, s = 1): Tree {
  const rng = new Rng(seed);
  const M = mats();
  const b = new Batch();
  const H = rng.range(7, 9.5) * s;
  const lean = V(rng.range(-0.3, 0.3), H, rng.range(-0.3, 0.3));
  const pts = curvePath(V(0, -0.4, 0), lean, rng, 4, 0.06);
  b.add(M.bark, limb(pts, 0.3 * s, 0.04 * s, rng, { flare: 0.7, lobes: 5, radial: 8, tint: C(0xd8b8a0) }));
  const cards = new Cards();
  const tiers = rng.int(13, 16);
  const pal = FOLIAGE.pine;
  const uv = leafUV(2);
  let maxR = 0;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const y = H * (0.18 + 0.82 * f);
    const base = pts[Math.min(pts.length - 1, Math.floor((pts.length - 1) * (0.18 + 0.82 * f)))];
    const R = (Math.pow(1 - f, 0.8) * 2.3 + 0.3) * s * rng.range(0.92, 1.08);
    maxR = Math.max(maxR, R);
    const n = Math.max(5, Math.round(13 - f * 8));
    const a0 = rng.range(0, 6.28);
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const droop = rng.range(0.3, 0.55) + (1 - f) * 0.12;
      const len = Math.max(0.8 * s, R * 0.72) * rng.range(0.85, 1.15);
      _dir.set(Math.cos(a) * Math.cos(droop), -Math.sin(droop), Math.sin(a) * Math.cos(droop));
      const cr = Math.max(len * 0.5, R - len * 0.5);
      _c.set(base.x + Math.cos(a) * cr * Math.cos(droop), y - Math.sin(droop) * cr, base.z + Math.sin(a) * cr * Math.cos(droop));
      _n.set(Math.cos(a) * 0.3 + rng.range(-0.25, 0.25), 1, Math.sin(a) * 0.3 + rng.range(-0.25, 0.25)).normalize();
      _sn.set(Math.cos(a) * 0.55, 0.85, Math.sin(a) * 0.55).normalize();
      const t = clamp(0.3 + f * 0.35 + _sn.dot(SUN_DIR) * 0.32 + rng.range(-0.14, 0.14));
      if (t < 0.5) _col.copy(pal.dark).lerp(pal.mid, t * 2);
      else _col.copy(pal.mid).lerp(pal.light, (t - 0.5) * 2);
      cards.quad(_c, _n, len * 0.5, len, uv, _sn, _col, 0.25 + f * 0.3, rng.next(), 0, _dir.clone().negate(), 0.9, 2);
    }
  }
  // tip
  _c.set(lean.x, H + 0.5 * s, lean.z);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    _n.set(Math.cos(a), 0.2, Math.sin(a)).normalize();
    cards.quad(_c, _n, 0.9 * s, 1.5 * s, uv, UP, pal.light, 0.6, rng.next(), 0, V(0, -1, 0), 1.0, 1);
  }
  b.add(M.leafSee, cards.build());
  return { batch: b, radius: 0.36 * s, canopyR: maxR, height: H + 1 };
}

export function makeWillow(seed: number, s = 1): Tree {
  const rng = new Rng(seed);
  const M = mats();
  const b = new Batch();
  const H = rng.range(3.0, 3.6) * s;
  const lean = V(rng.range(-0.8, 0.8), H, rng.range(-0.3, 0.6));
  const pts = curvePath(V(0, -0.4, 0), lean, rng, 4, 0.25);
  b.add(M.bark, limb(pts, 0.42 * s, 0.26 * s, rng, { flare: 1.0, lobes: 5, radial: 10 }));
  const cards = new Cards();
  const pal = FOLIAGE.willow;
  const nB = rng.int(7, 9);
  let maxR = 0;
  for (let i = 0; i < nB; i++) {
    const a = (i / nB) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const len = rng.range(2.3, 3.4) * s;
    const end = V(lean.x + Math.cos(a) * len, H + rng.range(0.2, 0.9) * s, lean.z + Math.sin(a) * len);
    const bp = curvePath(lean.clone(), end, rng, 3, 0.15, 1.1 * s);
    b.add(M.bark, limb(bp, 0.14 * s, 0.03 * s, rng, { radial: 5, baseDark: 0 }));
    maxR = Math.max(maxR, len + 0.5);
    for (let k = 2; k < bp.length; k++) {
      const p = bp[k];
      // umbrella of small leaves on top
      _sn.set(Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4).normalize();
      const t = clamp(0.6 + rng.range(-0.2, 0.3));
      _col.copy(pal.mid).lerp(pal.light, t);
      _n.set(rng.range(-0.4, 0.4), 1, rng.range(-0.4, 0.4)).normalize();
      cards.quad(_c.set(p.x, p.y + 0.15, p.z), _n, 1.1 * s, 1.1 * s, leafUV(1), _sn, _col, 0.6, rng.next(), rng.range(0, 6.28));
      // hanging curtains
      for (let j = 0; j < 2; j++) {
        const L = rng.range(1.8, 3.0) * s * (0.6 + (k / bp.length) * 0.5);
        const ang = a + rng.range(-1.3, 1.3);
        _n.set(Math.cos(ang), 0.15, Math.sin(ang)).normalize();
        const tt = clamp(0.35 + rng.range(-0.2, 0.35) + _n.dot(SUN_DIR) * 0.2);
        if (tt < 0.5) _col.copy(pal.dark).lerp(pal.mid, tt * 2);
        else _col.copy(pal.mid).lerp(pal.light, (tt - 0.5) * 2);
        _c.set(p.x + rng.range(-0.3, 0.3), p.y - L * 0.5 + 0.1, p.z + rng.range(-0.3, 0.3));
        cards.quad(_c, _n, 1.0 * s, L, leafUV(3), _sn.set(_n.x * 0.6, 0.8, _n.z * 0.6).normalize(), _col, 1.5, rng.next(), 0, V(0, 1, 0), 0.15, 3);
      }
    }
  }
  b.add(M.leafSee, cards.build());
  return { batch: b, radius: 0.5 * s, canopyR: maxR, height: H + 1.5 };
}

/** The forest's colossal elder tree: buttress roots, broad limbs, hanging vines, mushroom shelves. */
export function makeAncient(seed = 77): Tree {
  const rng = new Rng(seed);
  const M = mats();
  const b = new Batch();
  const H = 9.5;
  const lean = V(0.5, H, -1.2);
  const pts = curvePath(V(0, -0.8, 0), lean, rng, 5, 0.35);
  const r0 = 1.75;
  b.add(M.bark, limb(pts, r0, 1.15, rng, { flare: 0.95, lobes: 6, radial: 18, baseDark: 0.4 }));
  // buttress roots snaking out
  const nRoots = 10;
  for (let i = 0; i < nRoots; i++) {
    const a = (i / nRoots) * Math.PI * 2 + rng.range(-0.22, 0.22);
    const len = rng.range(3.4, 6.0);
    const rp: THREE.Vector3[] = [];
    const bendA = rng.range(-0.7, 0.7), wig = rng.range(0, 6.28);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const aa = a + bendA * t * t + Math.sin(t * 5 + wig) * 0.12;
      const d = 0.9 + t * len;
      const arch = 1.5 * Math.pow(1 - t, 2.0) + Math.max(0, Math.sin(t * 7 + wig)) * 0.16 * (1 - t);
      rp.push(V(Math.cos(aa) * d, arch - 0.3 - t * t * 0.5, Math.sin(aa) * d));
    }
    const rr0 = rng.range(0.55, 0.8);
    const g = tube(new THREE.CatmullRomCurve3(rp).getPoints(18), (t) => lerp(rr0, 0.14, Math.pow(t, 0.6)), { radial: 8, uvScaleU: 2, uvScaleV: 0.3, profile: (_t, an) => 1 + 0.08 * Math.cos(3 * an + i) });
    paint(g, (p, _nn, out) => out.setScalar(0.72 + fbm3(p.x, p.y, p.z, 2, 3) * 0.3));
    b.add(M.bark, g);
  }
  // dark hollow on the camera-facing side
  // (a shallow lens that fades from near-black to bark at its edge, framed by a gnarled bark lip –
  //  reads as a cavity from the high camera instead of a dark lump stuck on the trunk)
  const hollow = blob(0.75, 3, 0.8, 1.5, 0.2);
  paint(hollow, (p, _n, out) => {
    const e = Math.hypot(p.x / 0.6, p.y / 1.125);
    const k = lerp(0.06, 0.6, clamp((e - 0.5) / 0.5));
    out.setRGB(k, k * 0.9, k * 0.8);
  });
  xform(hollow, 0.15, 1.1, 1.58);
  b.add(M.bark, hollow);
  const lip = new THREE.TorusGeometry(0.62, 0.17, 7, 18);
  lip.scale(0.95, 1.6, 0.9);
  wobble(lip, 0.06, 1.4, seed + 5, 2);
  paint(lip, (p, _n, out) => out.setScalar(0.6 + fbm3(p.x * 2, p.y * 2, p.z * 2, 2, 9) * 0.3));
  xform(lip, 0.15, 1.1, 1.55);
  b.add(M.bark, lip);
  // mushroom shelves
  const shroom = shelfMushroomMat();
  for (let i = 0; i < 9; i++) {
    const a = rng.range(-0.2, Math.PI + 0.2), y = rng.range(1.2, 4.2), rr = lerp(r0 * 1.02, 1.3, y / H) + 0.05;
    const g = lathe([[0.02, -0.06], [0.3, -0.05], [0.42, 0.0], [0.3, 0.07], [0.02, 0.1]], 10, 0.03, i);
    g.scale(rng.range(0.7, 1.4), 1, rng.range(0.6, 1.0));
    paint(g, (p, n, out) => out.set(n.y > 0.2 ? 0xe9c98a : 0xf6ecd0).multiplyScalar(0.75 + Math.hypot(p.x, p.z) * 0.7));
    xform(g, Math.cos(a) * rr, y, Math.sin(a) * rr, 0, -a + Math.PI / 2, rng.range(-0.15, 0.15));
    b.add(shroom, g);
  }
  // limbs + canopy
  const cards = new Cards();
  const pal = FOLIAGE.ancient;
  const nL = 6;
  let maxR = 0, top = 0;
  for (let i = 0; i < nL; i++) {
    // limbs fan out to the sides and back so the trunk stays visible from the camera (south)
    const a = Math.PI * (0.92 + (i / (nL - 1)) * 1.16) + rng.range(-0.15, 0.15);
    const len = rng.range(4.5, 6.5);
    const start = pts[Math.floor(pts.length * rng.range(0.7, 0.92))].clone();
    const end = V(lean.x + Math.cos(a) * len, H + rng.range(1.5, 3.6), lean.z + Math.sin(a) * len);
    const lp = curvePath(start, end, rng, 4, 0.4, 0.8);
    b.add(M.bark, limb(lp, 0.62, 0.12, rng, { radial: 8, baseDark: 0 }));
    const R = rng.range(2.8, 3.8);
    canopy(cards, end.clone().add(V(0, R * 0.2, 0)), R, 0.7, 330, 1.35, 0, i % 2 ? pal : FOLIAGE.oakDeep, rng, 0.6);
    // secondary limb
    const mid = lp[Math.floor(lp.length * 0.55)].clone();
    const a2 = a + rng.sign() * rng.range(0.6, 1.0);
    const end2 = V(mid.x + Math.cos(a2) * 2.8, mid.y + rng.range(1.2, 2.2), mid.z + Math.sin(a2) * 2.8);
    b.add(M.bark, limb(curvePath(mid, end2, rng, 3, 0.2, 0.3), 0.3, 0.06, rng, { radial: 6, baseDark: 0 }));
    canopy(cards, end2, rng.range(2.0, 2.6), 0.75, 190, 1.2, 1, pal, rng, 0.6);
    // vines hanging from the limb
    for (let k = 2; k < lp.length - 1; k += 2) {
      if (rng.chance(0.4)) continue;
      const p = lp[k];
      const L = rng.range(2.0, 4.2);
      const ang = rng.range(0, 6.28);
      _n.set(Math.cos(ang), 0.1, Math.sin(ang)).normalize();
      _col.copy(pal.mid).lerp(pal.light, rng.range(0.1, 0.7));
      cards.quad(_c.set(p.x, p.y - L * 0.5, p.z), _n, 0.9, L, leafUV(3), _sn.set(_n.x * 0.5, 0.85, _n.z * 0.5).normalize(), _col, 1.2, rng.next(), 0, V(0, 1, 0), 0.1, 3);
    }
    maxR = Math.max(maxR, len + R);
    top = Math.max(top, end.y + R);
  }
  const crown = V(lean.x, H + 4.2, lean.z);
  b.add(M.bark, limb(curvePath(lean, crown, rng, 3, 0.3), 0.8, 0.12, rng, { radial: 8, baseDark: 0 }));
  canopy(cards, crown.clone().add(V(0, 0, -1.5)), 4.0, 0.7, 420, 1.4, 0, pal, rng, 0.6);
  top = Math.max(top, crown.y + 3.2);
  b.add(M.leafSee, cards.build());
  return { batch: b, radius: 2.1, canopyR: maxR, height: top };
}

let shelfMat: THREE.MeshStandardMaterial | null = null;
function shelfMushroomMat() {
  return (shelfMat ??= surfMat({ tex: textures().plaster, scale: 2.2, rough: 0.7, roughVar: 0.2, bump: 0.6 }));
}

/** Stump with rings, moss and a couple of mushrooms. */
export function makeStump(seed: number, s = 1): Batch {
  const rng = new Rng(seed);
  const b = new Batch();
  const M = mats();
  const h = rng.range(0.35, 0.6) * s, r = rng.range(0.32, 0.45) * s;
  const pts = [V(0, -0.2, 0), V(0, h * 0.5, 0), V(0, h, 0)];
  const g = tube(pts, [r * 1.25, r, r * 0.94], { radial: 12, capEnd: true, uvScaleU: 2, uvScaleV: 0.4, profile: (t, a) => 1 + 0.5 * Math.exp(-t * 4) * (0.5 + 0.5 * Math.cos(5 * a + seed)) + 0.04 * Math.cos(9 * a) });
  paint(g, (p, n, out) => {
    if (n.y > 0.8) {
      const d = Math.hypot(p.x, p.z) / r;
      out.setRGB(1.5, 1.25, 0.95).multiplyScalar(0.8 + 0.2 * Math.sin(d * 26));
    } else out.setRGB(1, 1, 1).multiplyScalar(0.7 + smoothstep(0, h, p.y) * 0.3);
  });
  b.add(M.bark, g);
  return b;
}

/** Fallen mossy log. */
export function makeLog(seed: number, len = 2.4, r = 0.3): Batch {
  const rng = new Rng(seed);
  const b = new Batch();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) pts.push(V((i / 6 - 0.5) * len, r * 0.8 + Math.sin(i * 1.3 + seed) * 0.03, Math.sin(i * 0.9 + seed) * 0.08));
  const g = tube(pts, (t) => r * (1 + 0.12 * Math.sin(t * 7 + seed)), { radial: 10, capStart: true, capEnd: true, uvScaleU: 2, uvScaleV: 0.35, profile: (_t, a) => 1 + 0.06 * Math.cos(5 * a + seed) });
  paint(g, (p, n, out) => {
    if (Math.abs(n.x) > 0.85) out.setRGB(1.45, 1.2, 0.9).multiplyScalar(0.75 + 0.25 * Math.sin(Math.hypot(p.y - r * 0.8, p.z) / r * 20));
    else out.setRGB(1, 1, 1).multiplyScalar(0.72 + clamp(n.y) * 0.3);
  });
  b.add(mats().bark, g);
  void rng;
  return b;
}

// ---------------------------------------------------------------- small plants

export function makeBush(seed: number, s = 1, pal: Palette = FOLIAGE.bush, flowers = 0): Batch {
  const rng = new Rng(seed);
  const b = new Batch();
  const cards = new Cards();
  const n = rng.int(2, 4);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, 6.28), d = i === 0 ? 0 : rng.range(0.3, 0.6) * s;
    const R = rng.range(0.42, 0.62) * s * (i === 0 ? 1.15 : 1);
    canopy(cards, V(Math.cos(a) * d, R * 0.55, Math.sin(a) * d), R, 0.8, 26, 0.5 * s, 1, pal, rng, 0.35);
  }
  b.add(mats().leaf, cards.build());
  if (flowers > 0) {
    const fc = new Cards();
    const kinds = ['blossom', 'daisy', 'bluebell'] as const;
    const uv = plantUV(kinds[Math.floor(flowers) % kinds.length]);
    for (let i = 0; i < 9; i++) {
      const a = rng.range(0, 6.28), e = rng.range(0.2, 1.1);
      _dir.set(Math.cos(a) * Math.sin(e), Math.cos(e), Math.sin(a) * Math.sin(e));
      _c.copy(_dir).multiplyScalar(0.62 * s).add(V(0, 0.4 * s, 0));
      fc.quad(_c, _n.copy(_dir).add(V(0, 0.6, 0)).normalize(), 0.2 * s, 0.2 * s, uv, UP, _col.setRGB(1.1, 1.1, 1.1), 0.35, rng.next(), rng.range(0, 6.28));
    }
    b.add(mats().plant, fc.build());
  }
  return b;
}

/** Arching fern: radial fronds bending outward. */
export function makeFern(seed: number, s = 1): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const cards = new Cards();
  const n = rng.int(9, 13);
  const uv = plantUV('fern');
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const L = rng.range(0.55, 0.85) * s;
    const tilt = rng.range(0.45, 0.95); // from vertical
    _dir.set(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
    _c.copy(_dir).multiplyScalar(L * 0.5);
    _n.set(-Math.cos(a) * Math.cos(tilt), Math.sin(tilt), -Math.sin(a) * Math.cos(tilt)).normalize();
    const t = rng.range(0.3, 1);
    _col.setRGB(0.3, 0.5, 0.26).lerp(new THREE.Color(0.62, 0.8, 0.36), t);
    cards.quad(_c, _n, L * 0.36, L, uv, _sn.set(_n.x * 0.4, 1, _n.z * 0.4).normalize(), _col, 0.05, rng.next(), 0, _dir.clone().negate(), 0.7, 2);
  }
  return cards.build();
}

export type FlowerKind = 'daisy' | 'bluebell' | 'poppy' | 'blossom' | 'lily';
const FLOWER_TINT: Record<FlowerKind, number> = { daisy: 0xffffff, bluebell: 0xffffff, poppy: 0xffffff, blossom: 0xffffff, lily: 0xffffff };

/** A little clump of flowers on leafy bases. */
export function makeFlowers(seed: number, kind: FlowerKind, count = 5, spread = 0.35): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const cards = new Cards();
  const tuft = plantUV('tuft'), head = plantUV(kind);
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, 6.28), d = Math.sqrt(rng.next()) * spread;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = rng.range(0.22, 0.42);
    // leafy base: two crossed cards
    for (let k = 0; k < 2; k++) {
      const ang = rng.range(0, 3.14) + k * 1.57;
      _n.set(Math.cos(ang), 0.25, Math.sin(ang)).normalize();
      _col.setRGB(0.75, 0.88, 0.62).multiplyScalar(rng.range(0.85, 1.15));
      cards.quad(_c.set(x, h * 0.5, z), _n, h * 0.9, h, tuft, UP, _col, 0.02, rng.next(), 0, V(0, -1, 0), 0.5, 1);
    }
    // head, facing up and a little toward the camera (+z)
    _n.set(rng.range(-0.35, 0.35), 1, rng.range(0.1, 0.6)).normalize();
    const sz = rng.range(0.15, 0.22) * (kind === 'poppy' ? 1.15 : 1);
    _col.set(FLOWER_TINT[kind]).multiplyScalar(rng.range(0.95, 1.15));
    cards.quad(_c.set(x, h + 0.02, z), _n, sz, sz, head, UP, _col, 0.5, rng.next(), rng.range(0, 6.28));
  }
  return cards.build();
}

/** Tall grass tuft made of crossed cards (also the cuttable grass). */
export function makeTallGrass(seed: number, s = 1): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const cards = new Cards();
  const uv = plantUV('tuft');
  // a rosette: outward-leaning blades around two upright ones, so the tuft reads as a full clump from above
  const n = 6;
  for (let k = 0; k < n + 2; k++) {
    const outer = k < n;
    const ang = outer ? (k / n) * Math.PI * 2 + rng.range(-0.25, 0.25) : rng.range(0, Math.PI);
    const lean = outer ? rng.range(0.42, 0.62) : 0.12;
    _n.set(Math.cos(ang), lean, Math.sin(ang)).normalize();
    const h = (outer ? rng.range(0.6, 0.82) : rng.range(0.85, 1.0)) * s;
    const ny = _n.y, nh = Math.sqrt(1 - ny * ny);
    _col.setRGB(0.72, 0.86, 0.5).lerp(new THREE.Color(1.0, 0.98, 0.68), rng.next() * (outer ? 0.7 : 1));
    _c.set(-Math.cos(ang) * ny * h * 0.5 + rng.range(-0.04, 0.04), nh * h * 0.5 - 0.03, -Math.sin(ang) * ny * h * 0.5 + rng.range(-0.04, 0.04));
    cards.quad(_c, _n, h * (outer ? 0.85 : 0.7), h, uv, UP, _col, 0.02, rng.next(), 0, V(0, -1, 0), 0.9, 2);
  }
  return cards.build();
}

export function makeReeds(seed: number, s = 1): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const cards = new Cards();
  const uv = plantUV('reed');
  for (let k = 0; k < 3; k++) {
    const ang = rng.range(0, 3.14);
    _n.set(Math.cos(ang), 0.2, Math.sin(ang)).normalize();
    const h = rng.range(0.9, 1.3) * s;
    _col.setRGB(0.8, 0.9, 0.7).multiplyScalar(rng.range(0.85, 1.15));
    cards.quad(_c.set(rng.range(-0.15, 0.15), h * 0.5 - 0.1, rng.range(-0.15, 0.15)), _n, h * 0.8, h, uv, UP, _col, 0.02, rng.next(), 0, V(0, -1, 0), 0.8, 2);
  }
  return cards.build();
}

/** Flat ground-cover card (clover / fallen leaves / lily pads). Lies horizontally at y=0. */
export function makeGroundCard(kind: 'clover' | 'leafAutumn' | 'leafGreen' | 'lilypad' | 'petal', size: number, rot: number, tint = 0xffffff, wind = 0): THREE.BufferGeometry {
  const cards = new Cards();
  cards.quad(V(0, 0, 0), V(0, 1, 0), size, size, plantUV(kind), UP, new THREE.Color(tint), wind, rot, rot);
  return cards.build();
}

let shroomMat: THREE.MeshStandardMaterial | null = null;
export function mushroomMat() {
  return (shroomMat ??= surfMat({ tex: textures().plaster, scale: 3, rough: 0.6, roughVar: 0.3, bump: 0.5 }));
}

/** Cluster of toadstools. kind 0 red-capped, 1 brown, 2 pale blue (glows after the restoration). */
export function makeMushrooms(seed: number, kind = 0, s = 1): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const geos: THREE.BufferGeometry[] = [];
  const n = rng.int(2, 5);
  const capCol = [0xc8452e, 0x9a6a42, 0x9fd8e0][kind % 3];
  for (let i = 0; i < n; i++) {
    const h = rng.range(0.12, 0.28) * s * (i === 0 ? 1.3 : 1), r = h * rng.range(0.5, 0.75);
    const stem = lathe([[r * 0.34, 0], [r * 0.26, h * 0.5], [r * 0.2, h]], 7);
    paint(stem, (p, _n, out) => out.setRGB(0.95, 0.9, 0.8).multiplyScalar(0.7 + (p.y / h) * 0.3));
    const cap = lathe([[r * 0.22, h * 0.86], [r * 0.95, h * 0.9], [r * 1.0, h * 1.0], [r * 0.72, h * 1.22], [r * 0.3, h * 1.36], [0.005, h * 1.4]], 10, r * 0.05, seed + i);
    paint(cap, (p, n, out) => {
      if (n.y < -0.2) { out.setRGB(0.95, 0.88, 0.75); return; }
      const sp = fbm3(p.x * 30 / s, p.y * 30 / s, p.z * 30 / s, 1, seed + i);
      out.set(capCol).multiplyScalar(0.85 + n.y * 0.3);
      if (kind === 0 && sp > 0.63) out.setRGB(1.0, 0.95, 0.85);
    });
    const a = rng.range(0, 6.28), d = i === 0 ? 0 : rng.range(0.12, 0.3) * s;
    const g = merge([stem, cap]);
    xform(g, Math.cos(a) * d, -0.01, Math.sin(a) * d, rng.range(-0.2, 0.2), rng.range(0, 6.28), rng.range(-0.2, 0.2));
    geos.push(g);
  }
  return merge(geos);
}

// ---------------------------------------------------------------- viewer

const show = (b: Batch | THREE.BufferGeometry, mat?: THREE.Material) => {
  if (b instanceof Batch) return finishFoliage(b.build());
  const m = new THREE.Mesh(prep(b), mat ?? mats().plant);
  m.castShadow = m.receiveShadow = true;
  const g = new THREE.Group();
  g.add(m);
  return finishFoliage(g);
};

/** Hook wind-animated depth materials onto foliage meshes so their shadows move too. */
export function finishFoliage(group: THREE.Group): THREE.Group {
  const M = mats();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.material === M.leaf || m.material === M.leafSee) m.customDepthMaterial = M.leafDepth;
    else if (m.material === M.plant) m.customDepthMaterial = M.plantDepth;
  });
  return group;
}

export const DEV: Record<string, () => THREE.Object3D> = {
  oak: () => show(makeOak(3).batch),
  oak2: () => show(makeOak(8, 1.2, FOLIAGE.oakDeep, 1).batch),
  birch: () => show(makeBirch(5).batch),
  pine: () => show(makePine(4).batch),
  willow: () => show(makeWillow(6).batch),
  blossom: () => show(makeBlossom(9).batch),
  ancient: () => show(makeAncient().batch),
  small: () => {
    const g = new THREE.Group();
    const put = (o: THREE.Object3D, x: number, z = 0) => { o.position.set(x, 0, z); g.add(o); };
    put(show(makeBush(1, 1)), -4);
    put(show(makeBush(2, 1.2, FOLIAGE.bushBlue, 1)), -2.4);
    put(show(makeFern(3)), -1);
    put(show(makeFern(4, 1.3)), -0.2, 0.8);
    put(show(makeFlowers(5, 'daisy')), 0.4);
    put(show(makeFlowers(6, 'poppy')), 1.2);
    put(show(makeFlowers(7, 'bluebell')), 2.0);
    put(show(makeFlowers(8, 'blossom')), 2.8);
    put(show(makeTallGrass(9)), 0.8, 1);
    put(show(makeTallGrass(10)), 1.3, 1.1);
    put(show(makeReeds(11)), 2.2, 1);
    put(show(makeMushrooms(12, 0), mushroomMat()), 3.4, 0.8);
    put(show(makeMushrooms(13, 1), mushroomMat()), 4.0, 0.2);
    put(show(makeMushrooms(14, 2), mushroomMat()), 4.6, 0.9);
    put(show(makeStump(15)), -3, 1.3);
    put(show(makeLog(16)), -1.5, 2.2);
    return g;
  },
  grove: () => {
    const g = new THREE.Group();
    const put = (t: Tree, x: number, z: number) => { const o = show(t.batch); o.position.set(x, 0, z); g.add(o); };
    put(makeOak(1), -5, -1);
    put(makeBirch(2), -1.5, 1.5);
    put(makePine(3), 2, -2);
    put(makeBlossom(4), 5, 1);
    put(makeWillow(5), 9, -1);
    put(makeOak(6, 1.3, FOLIAGE.oakDeep, 1), -9, -3);
    return g;
  },
};
