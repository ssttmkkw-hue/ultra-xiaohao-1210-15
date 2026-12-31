// World design: the hand-authored layout of the Mossbrook valley.
// Everything spatial (heights, paths, water, zones, named spots) is defined here so that terrain,
// decoration, gameplay and camera all agree on one composition.
//
//   north (-z)                       RUINS PLATEAU (h≈4)            upper stream ↓
//   ───────────── cliff line z≈-22 ──────────────────────── waterfall (24,-22)
//   SUNLIT FOREST        statue clearing        pool (24,-16)
//   ancient tree (-27,-5)        ↘ shortcut             stream │   EAST MEADOW (36,6)
//   hidden grove (-39,22)   VILLAGE plaza (0,16) ── bridge (22.5,12.5)
//   (north-east plateau: WINDCHIME BLUFF (38,-34), up a ramp from the meadow at (36,-14))
//                           mill (14,25)                 LAKE (28,34) + island
//   south (+z)              south road (start 0,40)
//
import * as THREE from 'three';
import { ALIGNS, COLLECT, ELITES, GLIDES, SEQUENCES, WAYSTONES } from '../content/places';
import { fbm2, vnoise2, ridged2, clamp, lerp, smoothstep } from '../core/noise';

export const SIZE = 128;
export const HALF = SIZE / 2;
export const HRES = 0.5;
export const HN = SIZE / HRES + 1; // 257
export const CN = 512; // control map resolution
export const CRES = SIZE / CN;

export const WATER = -0.7; // lower water level (pool, stream, lake)
export const WATER_UP = 3.62; // upper stream level on the plateau
export const PLATEAU = 4.0;

export const SPOT = {
  start: new THREE.Vector2(0.3, 40),
  plaza: new THREE.Vector2(0, 16),
  well: new THREE.Vector2(2.6, 18.2),
  heartTree: new THREE.Vector2(-6.5, 11.5),
  elderHouse: new THREE.Vector2(-9.5, 22.5),
  bakery: new THREE.Vector2(9.3, 7.5),
  workshop: new THREE.Vector2(-12.2, 5.4),
  mill: new THREE.Vector2(19.6, 22.5),
  bridge: new THREE.Vector2(22.6, 12.5),
  meadow: new THREE.Vector2(36, 6),
  pool: new THREE.Vector2(24, -16),
  waterfall: new THREE.Vector2(24, -21.6),
  lake: new THREE.Vector2(28.5, 34),
  island: new THREE.Vector2(31, 36.5),
  pier: new THREE.Vector2(17.2, 31.6),
  forestGate: new THREE.Vector2(-15, 12.6),
  ancientTree: new THREE.Vector2(-27.5, -5.5),
  statue: new THREE.Vector2(-12, -15.6),
  grove: new THREE.Vector2(-39, 22),
  ruinGate: new THREE.Vector2(-2.6, -28.5),
  ruinCourt: new THREE.Vector2(0, -36),
  spring: new THREE.Vector2(0, -41.5),
  puzzle: new THREE.Vector2(-13.8, -38.2),
} as const;

export interface PathDef {
  name: string;
  pts: Array<[number, number, number?]>; // x, z, optional explicit height
  width: number;
  paved: number; // 0..1 flagstone amount
  strength: number; // dirt visibility
  flatten: number; // how strongly terrain is levelled to the path
}

export const PATHS: PathDef[] = [
  { name: 'south', pts: [[0, 58], [0.6, 48], [-0.8, 40], [1, 31], [0.2, 23], [0, 16]], width: 1.5, paved: 1, strength: 1, flatten: 1 },
  { name: 'bridge', pts: [[0, 16], [6, 14.6], [12, 13.2], [17, 12.6], [22.6, 12.5], [28, 12.4], [32.5, 10], [36, 6]], width: 1.3, paved: 0.7, strength: 1, flatten: 1 },
  { name: 'falls', pts: [[36, 6], [37.5, -1], [35, -8], [30.5, -12.5]], width: 0.95, paved: 0, strength: 0.8, flatten: 0.8 },
  { name: 'lakeEast', pts: [[36, 6], [40.5, 13], [42, 22], [40, 29.5]], width: 0.8, paved: 0, strength: 0.55, flatten: 0.6 },
  { name: 'forest', pts: [[0, 16], [-7, 15.4], [-15, 12.6], [-20.5, 8.5], [-24.5, 2.5], [-25.5, -2.5]], width: 1.3, paved: 0.45, strength: 1, flatten: 1 },
  { name: 'deep', pts: [[-25.5, -2.5], [-22.5, -10], [-17, -14.5], [-10.5, -18.2], [-6.2, -20.5, 0.9], [-4.2, -24.5, 2.6], [-2.8, -28.5, 4.0], [-1, -31.5, 4.0], [0, -34, 4.0]], width: 1.25, paved: 0.25, strength: 0.9, flatten: 1 },
  { name: 'shortcut', pts: [[0, 16], [1.2, 9.5], [3.4, 3], [0.5, -4], [-4.5, -11], [-10.5, -18.2]], width: 1.0, paved: 0.2, strength: 0.75, flatten: 0.8 },
  { name: 'mill', pts: [[0, 16], [5, 19.6], [10.5, 23.4], [15, 26.6], [17, 29.2], [17.2, 31.6]], width: 1.1, paved: 0.5, strength: 0.9, flatten: 0.9 },
  { name: 'elder', pts: [[0.6, 26], [-3, 28.2], [-7.4, 27.9]], width: 0.75, paved: 0.3, strength: 0.75, flatten: 0.6 },
  { name: 'grove', pts: [[-20.5, 8.5], [-27, 12.5], [-33, 17], [-39, 22]], width: 0.6, paved: 0, strength: 0.3, flatten: 0.5 },
];

/** Lower stream centreline: [x, z, halfWidth]. Flows pool → lake. */
export const STREAM: Array<[number, number, number]> = [
  [24, -20.5, 3.6], [24, -16, 4.6], [24.6, -10.5, 2.6], [22.6, -4, 1.9], [21.6, 3.5, 1.8], [22.6, 12.5, 1.9], [24.2, 19.5, 2.0], [26, 25.5, 2.6], [28, 30, 5],
];
export const UPPER_STREAM: Array<[number, number, number]> = [
  [27, -66], [25.4, -50, 1.5], [23.6, -38, 1.4], [24.2, -29, 1.4], [24, -23.2, 1.5],
].map((p) => [p[0], p[1], p[2] ?? 1.5]) as Array<[number, number, number]>;

// ---------------------------------------------------------------- fields

const H = new Float32Array(HN * HN);
const fPath = new Float32Array(CN * CN);
const fPaved = new Float32Array(CN * CN);
const fForest = new Float32Array(CN * CN);
const fSoil = new Float32Array(CN * CN);
/** flow direction of lower water (xz, scaled by speed) */
const fFlowX = new Float32Array(CN * CN);
const fFlowZ = new Float32Array(CN * CN);

let built = false;

function catmull(pts: Array<[number, number, number]>, step: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const v = pts.map((p) => new THREE.Vector3(p[0], p[2], p[1]));
  const curve = new THREE.CatmullRomCurve3(v, false, 'centripetal');
  const len = curve.getLength();
  const n = Math.max(2, Math.ceil(len / step));
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n);
    out.push([p.x, p.z, p.y]);
  }
  return out;
}

/** Cliff line: plateau is where z < cliffZ(x). Wobbly, with a bay around the waterfall. */
function cliffZ(x: number): number {
  let z = -22.2 + (fbm2(x * 0.09 + 5, 3.3, 3, 21) - 0.5) * 5.5 + Math.sin(x * 0.21) * 0.8;
  z += 2.4 * Math.exp(-((x - 24) * (x - 24)) / 30) * -1; // recess the falls slightly north
  z -= 3.5 * smoothstep(34, 50, x); // east side retreats
  z += 3.0 * smoothstep(-30, -52, x);
  return z;
}

function baseHeight(x: number, z: number): number {
  // gentle rolling ground
  let h = (fbm2(x * 0.035 + 11, z * 0.035 + 7, 4, 3) - 0.5) * 2.4 + 0.35;
  h += (fbm2(x * 0.13, z * 0.13, 3, 9) - 0.5) * 0.5;
  // village basin: calm and nearly level
  const dv = Math.hypot((x - 1) / 24, (z - 18) / 20);
  h = lerp(h * 0.25 + 0.12, h, smoothstep(0.6, 1.25, dv));
  // forest rises to the west, with mounds
  const west = smoothstep(-12, -50, x);
  h += west * 1.7 + west * (ridged2(x * 0.06, z * 0.06, 3, 31) - 0.4) * 1.5;
  // east meadow shelf
  h += smoothstep(27, 34, x) * smoothstep(26, 16, z) * 0.55;
  // northern plateau behind a cliff
  const cz = cliffZ(x);
  const pw = smoothstep(cz + 1.0, cz - 1.1, z + (vnoise2(x * 0.9, z * 0.9, 77) - 0.5) * 0.7);
  const top = PLATEAU + (fbm2(x * 0.07, z * 0.07, 3, 5) - 0.5) * 0.9 + smoothstep(-40, -60, z) * 2.5;
  h = lerp(h, top, pw);
  // talus at the cliff foot
  h += smoothstep(cz + 4.5, cz + 0.8, z) * (1 - pw) * 0.7;
  // rim hills
  const rim = Math.max(smoothstep(46, 60, x), smoothstep(-48, -62, x), smoothstep(50, 62, z));
  h += rim * (3.2 + fbm2(x * 0.08, z * 0.08, 3, 41) * 2.5);
  return h;
}

/** Lake signed distance (negative inside), organically warped. */
function lakeSdf(x: number, z: number): number {
  const n = (fbm2(x * 0.11 + 3, z * 0.11 + 9, 3, 15) - 0.5) * 5.0;
  const a = Math.hypot((x - 28.5) / 1.15, z - 34.5) - 10.2;
  const b = Math.hypot(x - 21.5, (z - 37.5) / 0.8) - 5.2;
  const c = Math.hypot(x - 35, z - 40.5) - 6.4;
  const k = 3.0;
  const smin = (p: number, q: number) => {
    const hh = clamp(0.5 + (0.5 * (q - p)) / k);
    return lerp(q, p, hh) - k * hh * (1 - hh);
  };
  return smin(smin(a, b), c) + n;
}

function build() {
  if (built) return;
  built = true;
  const t0 = performance.now();

  // 1. base heights
  for (let j = 0; j < HN; j++) {
    for (let i = 0; i < HN; i++) {
      H[j * HN + i] = baseHeight(-HALF + i * HRES, -HALF + j * HRES);
    }
  }
  const hRaw = (x: number, z: number) => sampleGrid(H, HN, HRES, x, z);

  // helper: stamp a polyline into the height grid / control grids
  const stampH = (samples: Array<[number, number, number]>, radius: number, fn: (idx: number, d: number, s: [number, number, number], si: number) => void) => {
    const best = new Map<number, [number, number]>();
    const r = Math.ceil(radius / HRES);
    samples.forEach((s, si) => {
      const ci = Math.round((s[0] + HALF) / HRES), cj = Math.round((s[1] + HALF) / HRES);
      for (let j = cj - r; j <= cj + r; j++) {
        if (j < 0 || j >= HN) continue;
        for (let i = ci - r; i <= ci + r; i++) {
          if (i < 0 || i >= HN) continue;
          const d = Math.hypot(-HALF + i * HRES - s[0], -HALF + j * HRES - s[1]);
          if (d > radius) continue;
          const idx = j * HN + i;
          const b = best.get(idx);
          if (!b || d < b[0]) best.set(idx, [d, si]);
        }
      }
    });
    for (const [idx, [d, si]] of best) fn(idx, d, samples[si], si);
  };

  // 2. lake basin + island + sand bar ford
  for (let j = 0; j < HN; j++) {
    for (let i = 0; i < HN; i++) {
      const x = -HALF + i * HRES, z = -HALF + j * HRES;
      const sd = lakeSdf(x, z);
      if (sd < 3.5) {
        const idx = j * HN + i;
        const shore = smoothstep(3.5, 0.0, sd);
        let bed = WATER + 0.28 - smoothstep(0.4, -6.5, sd) * 2.6 - smoothstep(0.6, -1.2, sd) * 0.4;
        bed += (fbm2(x * 0.3, z * 0.3, 3, 61) - 0.5) * 0.35;
        // island
        const di = Math.hypot(x - SPOT.island.x, z - SPOT.island.y);
        bed = Math.max(bed, lerp(WATER + 0.75 + (vnoise2(x * 0.5, z * 0.5, 9) - 0.5) * 0.2, WATER - 2.5, smoothstep(1.6, 4.6, di)));
        // sand bar from the east shore to the island (wadeable)
        const ax = SPOT.island.x, az = SPOT.island.y, bx = 39.6, bz = 30.6;
        const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2));
        const wob = Math.sin(t * 7) * 0.9;
        const db = Math.hypot(x - lerp(ax, bx, t) - wob * 0.6, z - lerp(az, bz, t) - wob);
        bed = Math.max(bed, lerp(WATER - 0.2, WATER - 2.5, smoothstep(0.7, 2.6, db)));
        H[idx] = lerp(H[idx], bed, shore);
      }
    }
  }

  // 3. lower stream channel
  const stream = catmull(STREAM.map((p) => [p[0], p[1], p[2]]), 0.4); // third comp = half width
  stampH(stream, 9, (idx, d, s) => {
    const w = s[2];
    const bank = smoothstep(w + 2.6, w * 0.55, d);
    const x = -HALF + (idx % HN) * HRES, z = -HALF + Math.floor(idx / HN) * HRES;
    const depth = 0.35 + smoothstep(w, 0, d) * 0.75 + (fbm2(x * 0.5, z * 0.5, 2, 71) - 0.5) * 0.35;
    const bed = WATER - depth * smoothstep(w + 0.5, w - 0.6, d) + smoothstep(w - 0.4, w + 2.2, d) * 0.6;
    H[idx] = lerp(H[idx], Math.min(H[idx], bed + 0.35), bank);
    if (d < w + 0.5) H[idx] = Math.min(H[idx], bed);
  });

  // 4. upper stream channel on the plateau
  const upper = catmull(UPPER_STREAM.map((p) => [p[0], p[1], p[2]]), 0.4);
  stampH(upper, 5, (idx, d, s) => {
    const w = s[2];
    const bank = smoothstep(w + 2.0, w * 0.6, d);
    const bed = WATER_UP - 0.25 - smoothstep(w, 0, d) * 0.45;
    H[idx] = lerp(H[idx], Math.min(H[idx], bed + 0.5), bank);
    if (d < w + 0.3) H[idx] = Math.min(H[idx], bed + smoothstep(w - 0.5, w + 0.3, d) * 0.5);
  });

  // 5. paths: flatten terrain along each, heights smoothed along the route (creates ramps)
  const H0 = H.slice();
  const h0 = (x: number, z: number) => sampleGrid(H0, HN, HRES, x, z);
  for (const p of PATHS) {
    const explicit = p.pts.map((q) => q[2]);
    const raw = catmull(p.pts.map((q, i) => [q[0], q[1], i]), 0.45);
    // heights: explicit where given (interpolated by param), otherwise sampled, then smoothed
    const hs = raw.map((s) => {
      const k = s[2];
      const i0 = Math.floor(clamp(k, 0, p.pts.length - 1)), i1 = Math.min(p.pts.length - 1, i0 + 1);
      const e0 = explicit[i0], e1 = explicit[i1];
      const base = h0(s[0], s[1]);
      if (e0 !== undefined && e1 !== undefined) return lerp(e0, e1, k - i0);
      if (e0 !== undefined) return lerp(e0, base, smoothstep(0, 1, k - i0));
      if (e1 !== undefined) return lerp(base, e1, smoothstep(0, 1, k - i0));
      return base;
    });
    for (let pass = 0; pass < 10; pass++) {
      for (let i = 1; i < hs.length - 1; i++) hs[i] = (hs[i - 1] + hs[i] * 2 + hs[i + 1]) / 4;
    }
    const samples: Array<[number, number, number]> = raw.map((s, i) => [s[0], s[1], hs[i]]);
    p_samples.set(p.name, samples);
    stampH(samples, p.width + 3.2, (idx, d, s) => {
      // never fill in water channels (bridges span them)
      if (H0[idx] < WATER + 0.25 && H0[idx] < s[2] - 0.5 && s[2] < 2) return;
      const w = smoothstep(p.width + 3.0, p.width * 0.6, d) * p.flatten;
      H[idx] = lerp(H[idx], s[2], w);
    });
  }

  // 6. level pads for buildings & clearings
  const pads: Array<[number, number, number, number?]> = [
    [SPOT.plaza.x, SPOT.plaza.y, 6.5], [SPOT.elderHouse.x, SPOT.elderHouse.y, 5.5], [SPOT.bakery.x, SPOT.bakery.y, 5],
    [SPOT.workshop.x, SPOT.workshop.y, 5.2], [SPOT.mill.x, SPOT.mill.y, 4.2, -0.1], [SPOT.heartTree.x, SPOT.heartTree.y, 3.5],
    [SPOT.ancientTree.x, SPOT.ancientTree.y, 6.5], [SPOT.statue.x, SPOT.statue.y, 4.5], [SPOT.grove.x, SPOT.grove.y, 4.5],
    [SPOT.ruinCourt.x, SPOT.ruinCourt.y - 1, 12.5, PLATEAU], [SPOT.puzzle.x, SPOT.puzzle.y, 6, PLATEAU], [SPOT.meadow.x, SPOT.meadow.y, 6],
  ];
  for (const [px, pz, pr, ph] of pads) {
    const target = ph ?? h0(px, pz);
    const r = Math.ceil((pr + 3) / HRES);
    const ci = Math.round((px + HALF) / HRES), cj = Math.round((pz + HALF) / HRES);
    for (let j = cj - r; j <= cj + r; j++)
      for (let i = ci - r; i <= ci + r; i++) {
        if (i < 0 || j < 0 || i >= HN || j >= HN) continue;
        const d = Math.hypot(-HALF + i * HRES - px, -HALF + j * HRES - pz);
        const idx = j * HN + i;
        if (H0[idx] < WATER + 0.3) continue;
        const w = smoothstep(pr + 3, pr * 0.7, d) * 0.92;
        H[idx] = lerp(H[idx], target + (H[idx] - target) * 0.15, w);
      }
  }

  // 7. keep dry land clearly above the water line (no accidental puddles)
  for (let idx = 0; idx < HN * HN; idx++) {
    const x = -HALF + (idx % HN) * HRES, z = -HALF + Math.floor(idx / HN) * HRES;
    const wet = isWaterBody(x, z, stream);
    if (!wet && H[idx] < WATER + 0.3) H[idx] = WATER + 0.3 + (WATER + 0.3 - H[idx]) * 0.2;
  }

  // 8. control maps
  const stampC = (samples: Array<[number, number, number]>, radius: number, fn: (idx: number, d: number, s: [number, number, number], x: number, z: number) => void) => {
    const best = new Float32Array(CN * CN).fill(1e9);
    const bi = new Int32Array(CN * CN).fill(-1);
    const r = Math.ceil(radius / CRES);
    samples.forEach((s, si) => {
      const ci = Math.round((s[0] + HALF) / CRES), cj = Math.round((s[1] + HALF) / CRES);
      for (let j = Math.max(0, cj - r); j <= Math.min(CN - 1, cj + r); j++)
        for (let i = Math.max(0, ci - r); i <= Math.min(CN - 1, ci + r); i++) {
          const d = Math.hypot(-HALF + (i + 0.5) * CRES - s[0], -HALF + (j + 0.5) * CRES - s[1]);
          const idx = j * CN + i;
          if (d < best[idx]) { best[idx] = d; bi[idx] = si; }
        }
    });
    for (let idx = 0; idx < CN * CN; idx++) {
      if (bi[idx] < 0 || best[idx] > radius) continue;
      fn(idx, best[idx], samples[bi[idx]], -HALF + ((idx % CN) + 0.5) * CRES, -HALF + (Math.floor(idx / CN) + 0.5) * CRES);
    }
  };
  for (const p of PATHS) {
    const samples = p_samples.get(p.name)!;
    stampC(samples, p.width + 2, (idx, d, _s, x, z) => {
      const n = (fbm2(x * 0.45, z * 0.45, 3, 91) - 0.5) * 1.1;
      const w = smoothstep(p.width + 0.55, p.width - 0.35, d + n) * p.strength;
      fPath[idx] = Math.max(fPath[idx], w);
      fPaved[idx] = Math.max(fPaved[idx], smoothstep(p.width + 0.2, p.width - 0.5, d + n * 0.5) * p.paved);
    });
  }
  // plaza disc, clearings (worn earth), garden soil
  const disc = (arr: Float32Array, cx: number, cz: number, r: number, v: number, soft = 1.2, nz = 1.2) => {
    const rr = Math.ceil((r + soft + 1) / CRES);
    const ci = Math.round((cx + HALF) / CRES), cj = Math.round((cz + HALF) / CRES);
    for (let j = Math.max(0, cj - rr); j <= Math.min(CN - 1, cj + rr); j++)
      for (let i = Math.max(0, ci - rr); i <= Math.min(CN - 1, ci + rr); i++) {
        const x = -HALF + (i + 0.5) * CRES, z = -HALF + (j + 0.5) * CRES;
        const d = Math.hypot(x - cx, z - cz) + (fbm2(x * 0.4, z * 0.4, 3, 55) - 0.5) * nz;
        const idx = j * CN + i;
        arr[idx] = Math.max(arr[idx], smoothstep(r + soft, r - soft * 0.3, d) * v);
      }
  };
  disc(fPath, SPOT.plaza.x, SPOT.plaza.y, 4.6, 1);
  disc(fPaved, SPOT.plaza.x, SPOT.plaza.y, 4.4, 1);
  disc(fPath, SPOT.ancientTree.x, SPOT.ancientTree.y, 4.5, 0.55, 2.5, 2.5);
  disc(fPath, SPOT.statue.x, SPOT.statue.y, 3.2, 0.7, 1.6, 2);
  disc(fPath, SPOT.well.x, SPOT.well.y, 1.5, 0.9);
  disc(fPath, SPOT.ruinCourt.x, SPOT.ruinCourt.y - 1, 10.5, 0.75, 2.0, 3.0);
  disc(fPaved, SPOT.ruinCourt.x, SPOT.ruinCourt.y - 1, 10, 0.6, 2.0, 3.0);
  disc(fPath, SPOT.puzzle.x, SPOT.puzzle.y, 4.5, 0.7, 1.5, 2.0);
  disc(fPath, SPOT.pier.x - 1, SPOT.pier.y, 1.6, 0.8);
  for (const g of GARDENS) disc(fSoil, g[0], g[1], g[2], 1, 0.35, 0.3);
  for (const [x, z, r] of DOORSTEPS) disc(fPath, x, z, r, 0.85, 0.8, 0.9);

  // forest floor: shaded litter under tree cover
  for (let j = 0; j < CN; j++)
    for (let i = 0; i < CN; i++) {
      const x = -HALF + (i + 0.5) * CRES, z = -HALF + (j + 0.5) * CRES;
      fForest[j * CN + i] = forestAmount(x, z);
    }
  // flow map for the lower stream
  stampC(stream, 7, (idx, d, s) => {
    const si = stream.indexOf(s);
    const a = stream[Math.max(0, si - 1)], b = stream[Math.min(stream.length - 1, si + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const sp = smoothstep(s[2] + 1.5, 0, d) * (2.4 / Math.max(1.6, s[2]));
    fFlowX[idx] = dx * sp;
    fFlowZ[idx] = dz * sp;
  });
  streamSamples = stream;
  upperSamples = upper;
  // eslint-disable-next-line no-console
  console.log(`[layout] built in ${(performance.now() - t0).toFixed(0)}ms`);
}

const p_samples = new Map<string, Array<[number, number, number]>>();
let streamSamples: Array<[number, number, number]> = [];
let upperSamples: Array<[number, number, number]> = [];

/** Garden beds (soil rectangles approximated as discs): x, z, r */
export const GARDENS: Array<[number, number, number]> = [
  [-16.0, 21.2, 1.5], [-16.2, 24.4, 1.5], [-12.8, 28.6, 1.3], [16.0, 4.8, 1.2], [16.3, 7.9, 1.1],
];
/** Worn earth in front of doors: x, z, r */
export const DOORSTEPS: Array<[number, number, number]> = [
  [-8.2, 26.9, 1.3], [7.5, 11.4, 1.3], [-12.9, 9.0, 1.2], [17.9, 26.8, 1.5],
];

function isWaterBody(x: number, z: number, stream: Array<[number, number, number]>): boolean {
  if (lakeSdf(x, z) < 1.2) return true;
  for (const s of stream) if (Math.hypot(x - s[0], z - s[1]) < s[2] + 1.2) return true;
  return false;
}

/** 0..1 how "deep forest" a spot is (drives litter, tree density, shade). Designed, not random. */
export function forestAmount(x: number, z: number): number {
  const n = fbm2(x * 0.06 + 40, z * 0.06 + 20, 3, 33);
  let f = smoothstep(-11, -20, x + (n - 0.5) * 8); // west of the village
  f = Math.max(f, smoothstep(-2, -9, z + (n - 0.5) * 6) * smoothstep(18, 10, x)); // north of the village
  f = Math.max(f, smoothstep(44, 50, Math.abs(x)) , smoothstep(48, 54, z)); // rim
  // plateau: sparse except the edges
  if (z < cliffZ(x)) f = Math.max(smoothstep(16, 20, Math.abs(x + 1)) * 0.8, smoothstep(-50, -56, z));
  // clearings
  const clear = (cx: number, cz: number, r: number) => smoothstep(r * 0.6, r * 1.25, Math.hypot(x - cx, z - cz));
  f *= clear(SPOT.ancientTree.x, SPOT.ancientTree.y, 7);
  f *= clear(SPOT.statue.x, SPOT.statue.y, 5.5);
  f *= clear(SPOT.grove.x, SPOT.grove.y, 5);
  f *= clear(SPOT.workshop.x, SPOT.workshop.y, 6);
  return clamp(f);
}

function sampleGrid(arr: Float32Array, n: number, res: number, x: number, z: number): number {
  const fx = clamp((x + HALF) / res, 0, n - 1.001), fz = clamp((z + HALF) / res, 0, n - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const a = arr[j * n + i], b = arr[j * n + i + 1], c = arr[(j + 1) * n + i], d = arr[(j + 1) * n + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function sampleC(arr: Float32Array, x: number, z: number): number {
  const fx = clamp((x + HALF) / CRES - 0.5, 0, CN - 1.001), fz = clamp((z + HALF) / CRES - 0.5, 0, CN - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const a = arr[j * CN + i], b = arr[j * CN + i + 1], c = arr[(j + 1) * CN + i], d = arr[(j + 1) * CN + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// ---------------------------------------------------------------- public queries

export function heightAt(x: number, z: number): number {
  build();
  return sampleGrid(H, HN, HRES, x, z);
}
export function heightGrid(): Float32Array {
  build();
  return H;
}
const _n = new THREE.Vector3();
export function normalAt(x: number, z: number, out = _n): THREE.Vector3 {
  const e = 0.35;
  const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}
/** rise/run steepness */
export function slopeAt(x: number, z: number): number {
  const e = 0.3;
  const hx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), hz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
  return Math.hypot(hx, hz);
}
export function isPlateau(x: number, z: number): boolean {
  return z < cliffZ(x);
}
export { cliffZ };
/** Water surface height above this point, or null on dry land. */
export function waterSurfaceAt(x: number, z: number): number | null {
  const h = heightAt(x, z);
  if (isPlateau(x, z) || h > 2.4) {
    if (h < WATER_UP && Math.abs(x - 24) < 6) return WATER_UP;
    return null;
  }
  return h < WATER ? WATER : null;
}
export function waterDepthAt(x: number, z: number): number {
  const s = waterSurfaceAt(x, z);
  return s === null ? 0 : s - heightAt(x, z);
}
export const pathAt = (x: number, z: number) => (build(), sampleC(fPath, x, z));
export const pavedAt = (x: number, z: number) => (build(), sampleC(fPaved, x, z));
export const forestAt = (x: number, z: number) => (build(), sampleC(fForest, x, z));
export const soilAt = (x: number, z: number) => (build(), sampleC(fSoil, x, z));
export const flowAt = (x: number, z: number): [number, number] => (build(), [sampleC(fFlowX, x, z), sampleC(fFlowZ, x, z)]);
export function controlFields() {
  build();
  return { fPath, fPaved, fForest, fSoil, fFlowX, fFlowZ };
}
export function pathSamples(name: string): Array<[number, number, number]> {
  build();
  return p_samples.get(name)!;
}
export function streamPath(): Array<[number, number, number]> {
  build();
  return streamSamples;
}
export function upperStreamPath(): Array<[number, number, number]> {
  build();
  return upperSamples;
}
export function lakeDistance(x: number, z: number): number {
  return lakeSdf(x, z);
}

export type Zone = 'village' | 'forest' | 'lake' | 'ruins' | 'meadow' | 'stream' | 'marsh' | 'bluff';
export function zoneAt(x: number, z: number): Zone {
  if (x > BLUFF_WEST && (isPlateau(x, z) || (z < -18 && rampDistance(x, z).d < 3.4))) return 'bluff';
  if (isPlateau(x, z)) return 'ruins';
  if (marshAt(x, z) < 1.4) return 'marsh';
  if (lakeSdf(x, z) < 6) return 'lake';
  if (x > 27 && z < 22) return 'meadow';
  if (Math.abs(x - 23) < 5 && z < 26) return 'stream';
  if (forestAmount(x, z) > 0.35 || x < -18) return 'forest';
  return 'village';
}

/**
 * Later-added sites. The scatter keeps drawing the same random numbers, it just skips whatever would land here,
 * so the rest of the valley stays exactly where it was. x, z, radius for plants / rocks, radius for trees,
 * and how far the tree clearing shifts south (toward the camera, where crowns would hide the site).
 */
export const SITES = {
  camp: new THREE.Vector2(20.5, 47.2),
  circle: new THREE.Vector2(42.5, -13.5),
  ring: new THREE.Vector2(-41, 40.5),
};
/** chime stones scattered over the valley: x, z, facing */
export const ECHO_SPOTS: Array<[number, number, number]> = [
  [-9.6, 42.2, 0.35], [SITES.circle.x, SITES.circle.y - 0.2, 0.1], [13.6, -13.4, 0.25], [44.6, 41.0, -0.4],
  [-36.4, -14.4, 0.3], [SITES.ring.x - 5.2, SITES.ring.y - 1.2, 0.5], [27.6, 47.2, -0.25], [11.8, -43.0, -0.35],
];
/** where the three runaway chicks hide */
export const CHICK_SPOTS: Array<[number, number]> = [[16.2, 31.6], [-20.5, 15.8], [30.5, 15.5]];
const CLEARED: Array<[number, number, number, number, number]> = [
  [SITES.camp.x, SITES.camp.y, 3.6, 9.5, 5], [SITES.circle.x, SITES.circle.y, 4.4, 6.4, 1.2], [SITES.ring.x, SITES.ring.y, 3.6, 8, 3],
  // the marsh: one large clearing, so the water is never hidden by crowns
  [-26, 38, 8.6, 12.5, 2.6], [-32.5, 38.5, 4.6, 9, 2.6], [-19.5, 38, 6, 10, 2.6], [-13.8, 38.2, 3.6, 6.5, 2.6], [-17.5, 44.5, 1, 7.5, 3],
  // the bluff and the ramp that leads up to it
  [38, -34.5, 9.2, 11.5, 2.6], [31.5, -34, 5, 8, 2.6], [45, -35, 5, 7.5, 2.6], [36.8, -26, 5, 8, 2.6], [36.2, -20.6, 4.4, 6.5, 2.6], [36, -15.6, 2.4, 5, 2.4],
  ...ECHO_SPOTS.map(([x, z]): [number, number, number, number, number] => [x, z, 1.5, 6.0, 4.2]),
  ...CHICK_SPOTS.map(([x, z]): [number, number, number, number, number] => [x, z, 0.8, 5.2, 3.8]),
  // content sites keep themselves readable: an arena without crowns for named foes, a gap around waystones and quest objects
  ...Object.values(ELITES).map((e): [number, number, number, number, number] => [e.at[0], e.at[1], 3.2, 8.5, 3.5]),
  ...WAYSTONES.map((w): [number, number, number, number, number] => [w.at[0], w.at[1], 1.4, 4.5, 3.0]),
  ...Object.values(COLLECT).flatMap((c) => c.at).map(([x, z]): [number, number, number, number, number] => [x, z, 1.0, 4.5, 3.0]),
];
export const cleared = (x: number, z: number, tree = false) => CLEARED.some(([cx, cz, r, rt, south]) => Math.hypot(x - cx, z - cz - (tree ? south : 0)) < (tree ? rt : r));

// ---------------------------------------------------------------- the firefly marsh
/** Shallow, fully wadeable basin in the south-west woods. x, z = centre, rx / rz = half axes. */
export const MARSH = { x: -26, z: 38.2, rx: 9.6, rz: 8 };
/** dry humps standing out of the water: x, z, radius */
export const HUMMOCKS: Array<[number, number, number]> = [
  [-26, 38.8, 2.5], [-24.4, 34.8, 1.2], [-15, 37.4, 3.4], [-21.6, 38.7, 0.9], [-29.6, 38.7, 0.8], [-20.2, 43.2, 1.1], [-30.4, 43.2, 1.0],
  ...Object.values(SEQUENCES).flatMap((s) => s.nodes).map((n): [number, number, number] => [n.at[0], n.at[1], 1.35]),
];
/** 0 in the middle, 1 at the waterline, > 1 outside */
export function marshAt(x: number, z: number): number {
  return Math.hypot((x - MARSH.x) / MARSH.rx, (z - MARSH.z) / MARSH.rz) + (fbm2(x * 0.16 + 2, z * 0.16 + 6, 3, 63) - 0.5) * 0.34;
}
/**
 * Digs the marsh. Runs after the nature scatter (whose random sequence reads the height field, so carving earlier would
 * move every tree in the valley) and before the terrain, the water and the grass are built.
 */
export function carveMarsh() {
  build();
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
    const x = -HALF + i * HRES, z = -HALF + j * HRES;
    if (Math.abs(x - MARSH.x) > MARSH.rx * 1.7 || Math.abs(z - MARSH.z) > MARSH.rz * 1.7) continue;
    const m = marshAt(x, z), idx = j * HN + i;
    if (m > 1.36) continue;
    let bed = WATER - 0.3 + (fbm2(x * 0.32, z * 0.32, 3, 65) - 0.5) * 0.34 + smoothstep(0.72, 1.06, m) * 0.85;
    for (const [hx, hz, r] of HUMMOCKS) bed = Math.max(bed, lerp(WATER + 0.42, WATER - 0.6, smoothstep(r * 0.62, r * 1.35, Math.hypot(x - hx, z - hz) + (fbm2(x * 0.55, z * 0.55, 2, 67) - 0.5) * r * 0.7)));
    H[idx] = lerp(bed, H[idx], smoothstep(1.04, 1.36, m));
  }
  for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
    const x = -HALF + (i + 0.5) * CRES, z = -HALF + (j + 0.5) * CRES;
    if (Math.abs(x - MARSH.x) > MARSH.rx * 1.5 || Math.abs(z - MARSH.z) > MARSH.rz * 1.5) continue;
    fForest[j * CN + i] *= smoothstep(0.95, 1.3, marshAt(x, z)) * 0.85 + 0.15;
  }
}

// ---------------------------------------------------------------- windchime bluff
/** Open top of the north-eastern plateau. x, z = centre, rx / rz = half axes. */
export const BLUFF = { x: 38, z: -34.8, rx: 10.5, rz: 8.4, y: 4.5 };
/** the plateau east of this line belongs to the bluff; the upper stream keeps it apart from the ruins */
export const BLUFF_WEST = 26.5;
/** the way up from the meadow: x, z, share of the climb */
export const BLUFF_RAMP: Array<[number, number, number]> = [[36.0, -13.4, 0], [35.7, -16.4, 0.14], [36.0, -19.6, 0.42], [36.7, -22.8, 0.74], [37.3, -26, 1], [37.8, -29, 1]];
export function bluffAt(x: number, z: number): number {
  return Math.hypot((x - BLUFF.x) / BLUFF.rx, (z - BLUFF.z) / BLUFF.rz) + (fbm2(x * 0.18 + 5, z * 0.18, 3, 83) - 0.5) * 0.3;
}
function rampDistance(x: number, z: number): { d: number; k: number } {
  let d = 1e9, k = 0;
  for (let i = 1; i < BLUFF_RAMP.length; i++) {
    const [ax, az, ak] = BLUFF_RAMP[i - 1], [bx, bz, bk] = BLUFF_RAMP[i];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)), e = Math.hypot(x - lerp(ax, bx, t), z - lerp(az, bz, t));
    if (e < d) { d = e; k = lerp(ak, bk, t); }
  }
  return { d, k };
}
/** Levels the top and cuts the ramp. Same order rule as carveMarsh: after the scatter, before terrain and grass. */
export function carveBluff() {
  build();
  const foot = heightAt(BLUFF_RAMP[0][0], BLUFF_RAMP[0][1]);
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
    const x = -HALF + i * HRES, z = -HALF + j * HRES, idx = j * HN + i;
    if (x < BLUFF_WEST + 1 || x > 54 || z > -9 || z < -52) continue;
    const top = smoothstep(1.35, 0.85, bluffAt(x, z)) * smoothstep(0.6, 2.8, cliffZ(x) - z);
    H[idx] = lerp(H[idx], BLUFF.y + (H[idx] - PLATEAU) * 0.3 + (fbm2(x * 0.2, z * 0.2, 2, 85) - 0.5) * 0.35, top);
    for (const g of GLIDES) H[idx] = lerp(H[idx], BLUFF.y + 0.12, smoothstep(3.1, 2.0, Math.hypot(x - g.at[0], z - g.at[1])));
    const { d, k } = rampDistance(x, z);
    if (d < 4.4) H[idx] = lerp(H[idx], lerp(foot, BLUFF.y, k), smoothstep(4.2, 1.7, d) * (z > -13.4 ? smoothstep(-10.4, -13.4, z) : 1));
  }
  for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
    const x = -HALF + (i + 0.5) * CRES, z = -HALF + (j + 0.5) * CRES;
    if (x < BLUFF_WEST || z > -12 || z < -52) continue;
    fForest[j * CN + i] *= Math.min(smoothstep(0.9, 1.4, bluffAt(x, z)), smoothstep(2.4, 5, rampDistance(x, z).d)) * 0.9 + 0.1;
  }
}

/** Trodden earth at the later sites. Call after the nature scatter (which reads the path map) and before the terrain is baked. */
export function wearSites() {
  build();
  const wear: Array<[number, number, number, number]> = [
    [SITES.camp.x, SITES.camp.y, 1.7, 0.95], [SITES.camp.x - 1.6, SITES.camp.y - 0.2, 0.9, 0.7], [SITES.circle.x, SITES.circle.y + 0.4, 2.0, 0.62], [SITES.ring.x, SITES.ring.y, 1.0, 0.45],
    [MARSH.x + 11, MARSH.z - 0.6, 1.8, 0.7],
    // up the ramp to the bluff, and the worn ground around its vanes
    ...Array.from({ length: 16 }, (_, i): [number, number, number, number] => { const k = (i / 15) * (BLUFF_RAMP.length - 1), a = Math.min(BLUFF_RAMP.length - 2, Math.floor(k)); return [lerp(BLUFF_RAMP[a][0], BLUFF_RAMP[a + 1][0], k - a), lerp(BLUFF_RAMP[a][1], BLUFF_RAMP[a + 1][1], k - a), 0.95, 0.75]; }),
    [36.2, -11.6, 0.8, 0.6], [35.8, -9.8, 0.7, 0.5], [33.8, -29.0, 1.5, 0.7], [38.4, -34.8, 2.2, 0.4], ...GLIDES.map((g): [number, number, number, number] => [g.at[0], g.at[1], 1.7, 0.95]),
    ...Object.values(ALIGNS).flatMap((v) => v.nodes).map((n): [number, number, number, number] => [n.at[0], n.at[1], 0.9, 0.6]),
    // the trodden way in from the south road
    ...[[-1.6, 38.6], [-3.2, 39.3], [-4.9, 39.6], [-6.6, 39.5], [-8.3, 39.2], [-10.0, 38.8], [-11.6, 38.4]].map(([x, z]): [number, number, number, number] => [x, z, 0.75, 0.62]),
  ];
  for (const [cx, cz, r, v] of wear) {
    const rr = Math.ceil((r + 2) / CRES), ci = Math.round((cx + HALF) / CRES), cj = Math.round((cz + HALF) / CRES);
    for (let j = Math.max(0, cj - rr); j <= Math.min(CN - 1, cj + rr); j++)
      for (let i = Math.max(0, ci - rr); i <= Math.min(CN - 1, ci + rr); i++) {
        const x = -HALF + (i + 0.5) * CRES, z = -HALF + (j + 0.5) * CRES;
        const d = Math.hypot(x - cx, z - cz) + (fbm2(x * 0.7, z * 0.7, 3, 55) - 0.5) * 1.3;
        const idx = j * CN + i;
        fPath[idx] = Math.max(fPath[idx], smoothstep(r + 0.8, r - 0.4, d) * v);
      }
  }
}
