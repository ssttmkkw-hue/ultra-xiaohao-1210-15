// Village architecture & props of Mossbrook. Every generator returns a `Built` in local space
// (origin on the ground, +Z = front). Geometry is merged per material through the Kit.
import * as THREE from 'three';
import { PAL } from '../art/style';
import type { Built, Collider, PointLightDef } from './types';
import {
  Kit, mul, onWall, gridGeo, stoneWalls, plasterWalls, boardWalls, timberFrame, gableRoof, shedRoof, flowerPatch, ivy, plantCard,
  addWindow, addRoundWindow, addDoor, addChimney, lanternBody, wallLantern, plankGeo,
  woodT, stoneT, plasterT, thatchT, clothT, C, V,
  lerp, clamp, fbm2, hash2, M4, lathe, slab, blob, softBox, wobble, paint, boxUV, tube,
} from './buildingParts';
import type { CoverOpts } from './buildingParts';

const I4 = new THREE.Matrix4();
const box = (x: number, z: number, hw: number, hd: number, rot = 0): Collider => ({ kind: 'box', x, z, hw, hd, rot });
const circ = (x: number, z: number, r: number): Collider => ({ kind: 'circle', x, z, r });
const light = (x: number, y: number, z: number, intensity = 8, distance = 6, color: number = PAL.lantern): PointLightDef => ({ pos: V(x, y, z), color, intensity, distance });

function done(k: Kit, name: string, colliders: Collider[], extra: Partial<Built> = {}): Built {
  return { group: k.build(name), colliders, ...extra };
}
/** Contact-shadow style AO baked into vertex colours for anything near the ground. */
const groundAO = (p: THREE.Vector3) => lerp(0.6, 1, clamp((p.y + 0.05) / 0.55));

// =================================================================== small props (kits)

function barrelKit(seed = 1): Kit {
  const k = new Kit(seed);
  const g = lathe([[0.0, 0.0], [0.24, 0.0], [0.3, 0.14], [0.33, 0.37], [0.3, 0.6], [0.245, 0.74], [0.215, 0.74], [0.2, 0.69], [0.0, 0.69]], 28, 0.006, seed);
  const base = woodT(PAL.plank, 0.95);
  paint(g, (p, _n, c) => {
    const a = (Math.atan2(p.z, p.x) / (Math.PI * 2) + 0.5) * 14;
    const st = Math.floor(a), fr = a - st;
    const edge = fr < 0.12 || fr > 0.88 ? 0.62 : 1;
    c.copy(base).multiplyScalar((0.82 + hash2(st, seed, 3) * 0.3) * edge * (p.y > 0.68 && Math.hypot(p.x, p.z) < 0.21 ? 0.7 : 1));
  });
  k.add(k.M.wood, g);
  for (const [y, r] of [[0.14, 0.305], [0.37, 0.338], [0.6, 0.305]] as Array<[number, number]>) {
    const hoop = new THREE.TorusGeometry(r, 0.016, 5, 22);
    hoop.rotateX(Math.PI / 2);
    hoop.scale(1, 2.0, 1);
    k.add(k.M.iron, hoop, M4(0, y, 0));
  }
  return k;
}

function crateKit(seed = 1, s = 0.62): Kit {
  const k = new Kit(seed);
  const tint = woodT(PAL.plank, 1.0);
  const core = new THREE.BoxGeometry(s - 0.06, s - 0.06, s - 0.06);
  core.translate(0, s / 2, 0);
  k.add(k.L.dark, core);
  const n = 3;
  for (let f = 0; f < 4; f++) {
    const F = M4(0, 0, 0, (f * Math.PI) / 2);
    for (let i = 0; i < n; i++) k.plank(s - 0.02, s / n - 0.015, 0.035, mul(F, M4(0, (s / n) * (i + 0.5), s / 2 - 0.02)), tint);
    k.plank(0.07, s, 0.05, mul(F, M4(s / 2 - 0.035, s / 2, s / 2 - 0.0)), woodT(PAL.beam, 1.3));
    k.plank(0.07, s, 0.05, mul(F, M4(-s / 2 + 0.035, s / 2, s / 2 - 0.0)), woodT(PAL.beam, 1.3));
  }
  for (let i = 0; i < n; i++) k.plank(s / n - 0.015, 0.035, s - 0.02, M4(-s / 2 + (s / n) * (i + 0.5), s - 0.015, 0), tint);
  return k;
}

const POT_PROFILES: Array<Array<[number, number]>> = [
  [[0.0, 0.0], [0.15, 0.0], [0.24, 0.1], [0.285, 0.27], [0.25, 0.44], [0.16, 0.54], [0.15, 0.58], [0.19, 0.63], [0.155, 0.64], [0.12, 0.58], [0.0, 0.56]],
  [[0.0, 0.0], [0.11, 0.0], [0.17, 0.12], [0.2, 0.36], [0.17, 0.6], [0.1, 0.72], [0.1, 0.78], [0.14, 0.83], [0.11, 0.84], [0.075, 0.78], [0.0, 0.76]],
  [[0.0, 0.0], [0.2, 0.0], [0.3, 0.1], [0.34, 0.24], [0.33, 0.36], [0.36, 0.4], [0.33, 0.42], [0.29, 0.36], [0.0, 0.33]],
];
const POT_GLAZE = [0x4f8780, 0xe6d8b8, 0x5c7186];
/** Clay pot as one merged vertex-coloured geometry (material: mats().pottery). Origin at the base centre. */
export function potGeometry(variant = 0): THREE.BufferGeometry {
  const v = ((variant % 3) + 3) % 3;
  const prof = POT_PROFILES[v];
  const top = prof[prof.length - 3][1];
  const g = lathe(prof, 16, 0.008, 40 + variant);
  const clay = plasterT(v === 2 ? 0xb5683f : 0xc27448), glaze = plasterT(POT_GLAZE[v]);
  const last = prof[prof.length - 1][1];
  paint(g, (p, _n, c) => {
    const r = Math.hypot(p.x, p.z);
    const t = p.y / top;
    const band = v === 2 ? t > 0.8 : (t > 0.52 && t < 0.72) || (v === 1 && t > 0.25 && t < 0.32);
    c.copy(band ? glaze : clay).multiplyScalar(0.85 + fbm2(Math.atan2(p.z, p.x) * 2, p.y * 6, 2, variant) * 0.3);
    if (p.y <= last + 0.02 && r < prof[prof.length - 2][0] + 0.01 && p.y > 0.2) c.multiplyScalar(0.18); // dark mouth
    c.multiplyScalar(lerp(0.7, 1, clamp(p.y / 0.2)));
  });
  return g;
}
function potKit(variant = 0, seed = 1): Kit {
  const k = new Kit(seed);
  k.add(k.M.pottery, potGeometry(variant));
  return k;
}

function sackKit(seed = 1): Kit {
  const k = new Kit(seed);
  const g = blob(0.3, 2, 1, 1.12, 0.82);
  wobble(g, 0.05, 2.2, seed);
  g.translate(0, 0.3, 0);
  boxUV(g, 1.2, 'y');
  const t = clothT(0xb8a070);
  paint(g, (p, _n, c) => c.copy(t).multiplyScalar(0.75 + clamp(p.y / 0.6) * 0.35));
  k.add(k.L.cloth, g);
  const tie = blob(0.09, 1, 1, 0.9, 1);
  wobble(tie, 0.02, 5, seed + 1);
  boxUV(tie, 1.2, 'y');
  paint(tie, t.clone().multiplyScalar(0.9));
  k.add(k.L.cloth, tie, M4(0.02, 0.66, 0, 0, 1, 0, 0.3));
  return k;
}

function loaf(k: Kit, m: THREE.Matrix4, round = false) {
  const g = blob(0.1, 1, round ? 1.15 : 1.75, 0.72, 1.0);
  wobble(g, 0.012, 6, k.s());
  const t = plasterT(0xc58a48);
  paint(g, (p, _n, c) => c.copy(t).multiplyScalar(0.7 + clamp(p.y / 0.07) * 0.45));
  k.add(k.M.pottery, g, m);
}

function basketKit(seed = 1, fill: 'bread' | 'apples' | 'none' = 'bread'): Kit {
  const k = new Kit(seed);
  const g = lathe([[0.0, 0.02], [0.19, 0.02], [0.26, 0.2], [0.285, 0.27], [0.255, 0.27], [0.19, 0.09], [0.0, 0.09]], 14, 0.008, seed);
  const t = thatchT(0xb89a5c);
  paint(g, (p, _n, c) => c.copy(t).multiplyScalar(0.75 + ((Math.floor(p.y * 40) % 2) * 0.2) + clamp(p.y / 0.27) * 0.2));
  k.add(k.M.thatch, g);
  if (fill === 'bread') {
    for (let i = 0; i < 5; i++) loaf(k, M4(k.rng.range(-0.09, 0.09), 0.17 + i * 0.022, k.rng.range(-0.09, 0.09), k.rng.next() * 6, 1, k.rng.range(-0.3, 0.3)), i % 2 === 0);
  } else if (fill === 'apples') {
    for (let i = 0; i < 9; i++) {
      const a = blob(0.06, 1);
      paint(a, plasterT(k.rng.chance(0.3) ? 0xb9c24a : 0xc23a2e, k.rng.range(0.85, 1.1)));
      k.add(k.M.pottery, a, M4(k.rng.range(-0.13, 0.13), 0.17 + k.rng.range(0, 0.08), k.rng.range(-0.13, 0.13)));
    }
  }
  return k;
}

function logGeo(r: number, len: number, seed: number, half = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r * 0.92, len, 8, 1, false, 0, half ? Math.PI : Math.PI * 2);
  const end = C(2.0, 1.75, 1.3).multiplyScalar(0.85 + (hash2(seed, 2, 1) - 0.5) * 0.3), bark = C(1, 0.95, 0.9).multiplyScalar(0.8 + hash2(seed, 5, 1) * 0.4);
  paint(g, (_p, n, c) => c.copy(Math.abs(n.y) > 0.9 ? end : bark));
  {
    // bark tile is authored for tree trunks: show only a small patch of it on a 20 cm log
    const uv = g.attributes.uv, o = hash2(seed, 8, 2);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 4.2 + o, uv.getY(i) * len * 0.7 + o * 1.7);
  }
  if (half) {
    // flat split face
    const f = new THREE.PlaneGeometry(len, r * 2);
    f.rotateZ(Math.PI / 2);
    f.rotateY(-Math.PI / 2);
    paint(f, end);
    return mergeTwo(g, f);
  }
  return g;
}
function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const k = new Kit(1);
  k.add(k.M.bark, a);
  k.add(k.M.bark, b);
  const grp = k.build();
  return (grp.children[0] as THREE.Mesh).geometry;
}

function woodpileKit(seed = 1, w = 1.5, rows = 3): Kit {
  const k = new Kit(seed);
  const rng = k.rng;
  let y = 0.11;
  for (let r = 0; r < rows; r++) {
    let x = -w / 2 + (r % 2) * 0.1;
    while (x < w / 2 - 0.05) {
      const rad = rng.range(0.085, 0.13);
      const g = logGeo(rad, rng.range(0.5, 0.62), k.s(), rng.chance(0.4));
      g.rotateX(Math.PI / 2);
      k.add(k.M.bark, g, M4(x + rad, y + rng.range(-0.02, 0.02), rng.range(-0.03, 0.03), rng.range(-0.08, 0.08), 1, 0, rng.next() * 6));
      x += rad * 2 + 0.005;
    }
    y += 0.2;
    w -= 0.2;
  }
  for (const s of [-1, 1]) k.post(0.07, 0.75, 0.07, M4(s * (w / 2 + 0.4), 0.33, 0.0, 0, 1, 0, -s * 0.06), woodT(PAL.woodGrey));
  return k;
}

function broomKit(seed = 1): Kit {
  const k = new Kit(seed);
  k.plank(0.035, 1.25, 0.035, M4(0, 0.85, 0), woodT(PAL.plank, 1.1));
  const g = lathe([[0.11, 0.0], [0.09, 0.14], [0.035, 0.34], [0.0, 0.34]], 8, 0.01, seed);
  paint(g, (p, _n, c) => c.copy(thatchT(0xb9a05a)).multiplyScalar(0.7 + p.y * 1.2));
  k.add(k.M.thatch, g, M4(0, 0, 0));
  return k;
}

function pumpkin(k: Kit, m: THREE.Matrix4, r = 0.2) {
  const g = blob(r, 2, 1, 0.78, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const s = 1 + 0.07 * Math.cos(a * 8);
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i), pos.getZ(i) * s);
  }
  g.computeVertexNormals();
  const t = plasterT(0xd9862e);
  paint(g, (p, _n, c) => c.copy(t).multiplyScalar(0.8 + 0.25 * Math.cos(Math.atan2(p.z, p.x) * 8) * 0.5 + clamp(p.y / r) * 0.15));
  k.add(k.M.pottery, g, mul(m, M4(0, r * 0.75, 0)));
  k.plank(0.03, 0.08, 0.03, mul(m, M4(0, r * 1.55, 0, 0, 1, 0.3)), woodT(PAL.moss, 1.5));
}

/** Striped cloth awning: high edge at local z=0,y=0, sloping to (z=depth, y=-drop). Sways gently. */
function awning(k: Kit, w: number, depth: number, drop: number, m: THREE.Matrix4, colA: THREE.Color, colB: THREE.Color, stripes = 7) {
  const sw = w / stripes;
  for (let i = 0; i < stripes; i++) {
    const x0 = -w / 2 + i * sw;
    const col = i % 2 ? colB : colA;
    const g = gridGeo(1, 6, (a, j, out) => {
      const t = j / 6;
      const x = x0 + a * sw;
      const sagv = Math.sin(t * Math.PI) * 0.07 + (1 - (2 * x / w) ** 2) * 0.05 * t;
      out.set(x, -drop * t - sagv, depth * t);
    }, true, (a, j) => [(x0 + a * sw) * 3, j * 0.8]);
    const aux = new Float32Array(g.attributes.position.count * 2);
    for (let j = 0; j <= 6; j++) for (let a = 0; a <= 1; a++) { aux[(j * 2 + a) * 2] = 0.05 * (j / 6) ** 2; aux[(j * 2 + a) * 2 + 1] = (x0 + a * sw) * 0.6; }
    g.setAttribute('aux', new THREE.BufferAttribute(aux, 2));
    paint(g, (p, _n, c) => c.copy(col).multiplyScalar(0.85 + fbm2(p.x * 2, p.z * 2, 2, 3) * 0.25));
    k.add(k.L.cloth, g, m);
    // scalloped valance
    const vgeo = gridGeo(2, 1, (a, j, out) => {
      const x = x0 + (a / 2) * sw;
      out.set(x, -drop - 0.05 - (j === 1 ? (a === 1 ? 0.26 : 0.14) : 0), depth + 0.005);
    }, false, (a, j) => [(x0 + (a / 2) * sw) * 3, j * 0.6]);
    const vaux = new Float32Array(6 * 2);
    for (let q = 0; q < 6; q++) { vaux[q * 2] = q >= 3 ? 0.16 : 0.05; vaux[q * 2 + 1] = x0 * 0.6; }
    vgeo.setAttribute('aux', new THREE.BufferAttribute(vaux, 2));
    paint(vgeo, col.clone().multiplyScalar(0.82));
    k.add(k.L.cloth, vgeo, m);
  }
}

/** Rectangular cloth panel hanging down from y=0 (top edge along X, centred). */
function clothPanel(k: Kit, w: number, h: number, m: THREE.Matrix4, col: THREE.Color, wind = 0.3, ragged = 0, phase = 0) {
  const nu = 4, nv = 5;
  const g = gridGeo(nu, nv, (i, j, out) => {
    const t = j / nv;
    out.set((i / nu - 0.5) * w * (1 - t * 0.06), -h * t * (1 - (ragged ? hash2(i, 7, Math.floor(phase * 100)) * ragged * (j === nv ? 1 : 0) : 0)), Math.sin(i * 1.7 + phase * 9) * 0.02 * t);
  }, true, (i, j) => [(i / nu) * w * 3 + phase, (j / nv) * h * 3]);
  const aux = new Float32Array((nu + 1) * (nv + 1) * 2);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { aux[(j * (nu + 1) + i) * 2] = wind * (j / nv) ** 1.5; aux[(j * (nu + 1) + i) * 2 + 1] = phase + i * 0.12 + j * 0.2; }
  g.setAttribute('aux', new THREE.BufferAttribute(aux, 2));
  paint(g, (p, _n, c) => c.copy(col).multiplyScalar(0.82 + fbm2(p.x * 3 + phase * 10, p.y * 3, 2, 5) * 0.3));
  k.add(k.L.cloth, g, m);
}

function wheelParts(k: Kit, R: number, m: THREE.Matrix4, spokes = 8, tint = woodT(PAL.beam, 1.3)) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) pts.push(V(Math.cos((i / 18) * Math.PI * 2) * R, Math.sin((i / 18) * Math.PI * 2) * R, 0));
  const rim = tube(pts, pts.map(() => R * 0.085), { radial: 6, uvScaleV: 1 });
  paint(rim, tint);
  k.add(k.M.wood, rim, m);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    k.between(V(Math.cos(a) * R * 0.12, Math.sin(a) * R * 0.12, 0), V(Math.cos(a) * R * 0.96, Math.sin(a) * R * 0.96, 0), R * 0.07, R * 0.07, tint.clone().multiplyScalar(1.15), m, true);
  }
  const hub = new THREE.CylinderGeometry(R * 0.17, R * 0.17, R * 0.24, 10);
  hub.rotateX(Math.PI / 2);
  paint(hub, tint.clone().multiplyScalar(0.8));
  k.add(k.M.wood, hub, m);
}

// =================================================================== houses

const slateCover = (k: Kit): CoverOpts => ({ mat: k.L.slate, tint: plasterT(0x6f8079, 1.0), tint2: plasterT(0x4f5f60, 1.0), spacing: 0.3, tileW: 0.33, thick: 0.065 });
const woodCover = (k: Kit, a: number, b: number): CoverOpts => ({ mat: k.M.wood, tint: woodT(a, 1.25), tint2: woodT(b, 1.2), spacing: 0.31, tileW: 0.34, thick: 0.065 });

function elderHouse(): Built {
  const k = new Kit(101);
  const rng = k.rng;
  const W = 7, D = 5.5, H1 = 2.5, Wu = 7.3, Du = 6.0, H2 = 1.9, Y2 = H1 + H2;
  const cream = C(1.02, 1.0, 0.96);
  // ground floor (stone) + projecting bay
  stoneWalls(k, W, H1, D, I4);
  stoneWalls(k, 3.1, H1, 1.7, M4(-2.0, 0, 2.75), { footing: true });
  // jettied upper floor (plaster + timber)
  plasterWalls(k, Wu, H2, Du, M4(0, H1, 0), cream);
  timberFrame(k, Wu, H2, Du, M4(0, H1, 0), { studs: 3 });
  plasterWalls(k, 3.4, H2, 2.05, M4(-2.0, H1, 2.925), cream);
  timberFrame(k, 3.4, H2, 2.05, M4(-2.0, H1, 2.925), { faces: ['front', 'left', 'right'], studs: 1 });
  // jetty joist ends
  for (let x = -0.2; x < 3.6; x += 0.56) k.post(0.13, 0.15, 0.55, M4(x + rng.range(-0.03, 0.03), H1 - 0.06, 2.86), woodT(PAL.beam));
  for (let x = -3.5; x < -0.4; x += 0.6) k.post(0.13, 0.15, 0.55, M4(x, H1 - 0.06, 3.78), woodT(PAL.beam));
  // roofs
  const cover = slateCover(k);
  const main = gableRoof(k, { W: Wu, D: Du, y0: Y2, H: 3.4, ovx: 0.55, ovz: 0.65, sag: 0.42, flare: 0.45, cover: 'shingle', coverOpts: cover, gable: 'plaster', gableTint: cream }, I4);
  gableRoof(k, { W: 3.65, D: 3.4, y0: Y2, H: 2.35, ovx: 0.5, ovz: 0.45, sag: 0.16, flare: 0.42, cover: 'shingle', coverOpts: cover, gable: 'plaster', gableTint: cream, noEnd: [false, true] }, M4(-2.0, 0, 2.125, Math.PI / 2));
  addRoundWindow(k, M4(-2.0, Y2 + 0.95, 3.95 + 0.11), 0.36);
  // dormer on the main front slope
  {
    const p = main.surf(1.95, 0.4, 1);
    const yb = p.y - 0.35, zf = p.z + 0.3, zc = zf - 0.8;
    plasterWalls(k, 1.15, 1.05, 1.6, M4(1.95, yb, zc), cream);
    timberFrame(k, 1.15, 1.05, 1.6, M4(1.95, yb, zc), { faces: ['front'], studs: 0, braces: false, t: 0.11 });
    addWindow(k, M4(1.95, yb + 0.26, zf + 0.02), { w: 0.56, h: 0.58, shutters: null });
    gableRoof(k, { W: 1.6, D: 1.15, y0: yb + 1.05, H: 0.62, ovx: 0.24, ovz: 0.22, sag: 0.04, flare: 0.3, cover: 'shingle', coverOpts: { ...cover, spacing: 0.22, tileW: 0.25, thick: 0.035 }, gable: 'plaster', gableTint: cream, noEnd: [false, true] }, M4(1.95, 0, zc, Math.PI / 2));
  }
  // chimney on the right gable
  const smoke = addChimney(k, M4(3.98, 0, -0.75), { w: 1.25, d: 1.4, h: 8.75, taper: 0.6, shoulder: 0.4 });
  // door + porch
  const doorX = 1.3;
  addDoor(k, M4(doorX, 0.1, 2.82), { w: 1.0, h: 1.8 });
  const pz = 4.3;
  for (const px of [doorX - 1.15, doorX + 1.15]) {
    k.timber(0.17, 2.05, 0.17, M4(px, 1.02, pz), woodT(PAL.beam));
    k.between(V(px, 2.05, pz), V(px, 2.5, 2.95), 0.1, 0.12, woodT(PAL.beam));
    k.between(V(px + (px < doorX ? 0.45 : -0.45), 2.0, pz), V(px, 1.5, pz), 0.07, 0.09, woodT(PAL.beam));
    const st = slab(0.24, 0.12, 6, rng, 0.15, 0.4);
    paint(st, C(1.05, 1.03, 1.0));
    k.add(k.M.rock, st, M4(px, -0.02, pz));
  }
  k.timber(2.75, 0.15, 0.15, M4(doorX, 2.06, pz), woodT(PAL.beam));
  shedRoof(k, 2.7, 1.75, 0.52, M4(doorX, 2.66, 2.92), 'shingle', { ...cover, spacing: 0.27 });
  for (const [sx, sz, r] of [[doorX - 0.2, 3.85, 0.8], [doorX + 0.5, 4.75, 0.7], [doorX - 0.6, 4.85, 0.55]] as number[][]) {
    const st = slab(r, 0.1, 7, rng, 0.2, 0.35);
    paint(st, C(1.08, 1.06, 1.0).multiplyScalar(rng.range(0.9, 1.05)));
    k.add(k.M.rock, st, M4(sx, -0.03, sz));
  }
  const l1 = V(doorX - 0.85, 1.72, pz + 0.12), l2 = V(doorX + 0.85, 1.72, pz + 0.12);
  lanternBody(k, M4(l1.x, 2.0, l1.z));
  lanternBody(k, M4(l2.x, 2.0, l2.z));
  // windows
  const teal = woodT(0x4f7a78, 1.3);
  addWindow(k, onWall('front', 2.78, 1.05, W, D, 0.08), { w: 0.8, h: 0.95, shutters: teal, box: true, lintel: 'stone' });
  addWindow(k, M4(-2.0, 1.0, 3.6 + 0.09), { w: 1.25, h: 1.0, box: true, lintel: 'stone', kinds: [1, 3, 0] });
  addWindow(k, onWall('front', 0.75, H1 + 0.55, Wu, Du, 0.04), { w: 0.7, h: 0.85, shutters: teal });
  addWindow(k, onWall('front', 2.95, H1 + 0.55, Wu, Du, 0.04), { w: 0.7, h: 0.85, shutters: teal });
  addWindow(k, M4(-2.0, H1 + 0.5, 3.95 + 0.04), { w: 1.2, h: 0.9, box: true, kinds: [2, 0] });
  addWindow(k, onWall('left', 0.3, 1.1, W, D, 0.08), { w: 0.8, h: 0.95, lintel: 'stone', shutters: teal });
  addWindow(k, onWall('left', -0.6, H1 + 0.55, Wu, Du, 0.04), { w: 0.75, h: 0.85, shutters: teal });
  addWindow(k, onWall('right', 1.4, H1 + 0.55, Wu, Du, 0.04), { w: 0.7, h: 0.85 });
  addWindow(k, onWall('back', -1.5, 1.1, W, D, 0.08), { w: 0.8, h: 0.9, lintel: 'stone' });
  addWindow(k, onWall('back', 1.5, H1 + 0.55, Wu, Du, 0.04), { w: 0.75, h: 0.85 });
  // greenery + props
  ivy(k, 1.5, 3.4, M4(-3.3, 0, 3.66));
  ivy(k, 1.1, 4.4, M4(3.98, 0, -0.02));
  k.addKit(barrelKit(11), M4(3.05, 0, 3.35));
  k.addKit(potKit(0, 3), M4(0.35, 0, 3.45, 1));
  k.addKit(potKit(2, 4), M4(-0.3, 0, 3.3, 2, 0.8));
  flowerPatch(k, 0.4, 0.4, M4(-0.3, 0.32, 3.3), { h: 0.3, density: 20 });
  k.addKit(woodpileKit(21, 1.3, 3), M4(4.25, 0, 0.75, Math.PI / 2));
  k.addKit(benchKit(31), M4(-2.0, 0, 4.1));
  k.ao((p, n) => groundAO(p) * (n.y < 0.3 && p.y < Y2 ? lerp(1, 0.78, clamp((p.y - (Y2 - 0.8)) / 0.8)) : 1) * (n.y < 0.3 && p.y < H1 && p.y > H1 - 0.5 ? 0.85 : 1));
  return done(k, 'elderHouse', [box(0, 0, 3.6, 2.85), box(-2.0, 3.0, 1.65, 0.75), box(3.98, -0.75, 0.68, 0.75), circ(doorX - 1.15, pz, 0.14), circ(doorX + 1.15, pz, 0.14), circ(3.05, 3.35, 0.36), box(4.25, 0.75, 0.3, 0.7), box(-2.0, 4.1, 0.75, 0.25)], {
    smoke: [smoke],
    lights: [light(l1.x, l1.y, l1.z, 7, 6), light(l2.x, l2.y, l2.z, 7, 6), light(-2.0, 1.6, 4.3, 4, 5)],
    anchors: { door: V(doorX, 0, 3.6), sign: V(doorX + 1.9, 0, 4.4) },
    footprint: { hw: 4.6, hd: 3.9 },
  });
}

function bakeryHouse(): Built {
  const k = new Kit(202);
  const rng = k.rng;
  const W = 6, D = 5, HB = 0.5, HW = 2.4, Y0 = HB + HW;
  const warm = C(1.04, 0.99, 0.9);
  stoneWalls(k, W + 0.16, HB + 0.1, D + 0.16, I4, { quoins: false, batter: 0.03 });
  plasterWalls(k, W, HW, D, M4(0, HB, 0), warm);
  timberFrame(k, W, HW, D, M4(0, HB, 0), { mid: true, tint: woodT(PAL.woodRed, 0.95) });
  const cover = woodCover(k, PAL.roofRust, 0x7d4a36);
  gableRoof(k, { W: D, D: W, y0: Y0, H: 3.2, ovx: 0.62, ovz: 0.7, sag: 0.32, flare: 0.5, cover: 'shingle', coverOpts: cover, gable: 'plaster', gableTint: warm, frameTint: woodT(PAL.woodRed, 0.95) }, M4(0, 0, 0, Math.PI / 2));
  const rust = woodT(0xa5583e, 1.35);
  addWindow(k, M4(0, Y0 + 0.5, D / 2 + 0.13), { w: 0.75, h: 0.8, shutters: rust });
  // door + shop window
  addDoor(k, onWall('front', -1.75, HB - 0.05, W, D, 0.05), { w: 0.95, h: 1.8, tint: woodT(0x6a7a4a, 1.3) });
  const shopX = 1.15;
  addWindow(k, onWall('front', shopX, 1.3, W, D, 0.05), { w: 1.7, h: 1.05 });
  k.timber(2.1, 0.08, 0.5, M4(shopX, 1.24, D / 2 + 0.28), woodT(PAL.plank));
  for (const s of [-1, 1]) k.between(V(shopX + s * 0.85, 0.85, D / 2 + 0.06), V(shopX + s * 0.85, 1.2, D / 2 + 0.45), 0.06, 0.06, woodT(PAL.beam), undefined, true);
  loaf(k, M4(shopX - 0.5, 1.32, D / 2 + 0.3, 0.4));
  loaf(k, M4(shopX - 0.15, 1.32, D / 2 + 0.33, -0.3), true);
  loaf(k, M4(shopX + 0.3, 1.32, D / 2 + 0.3, 1.2));
  k.addKit(basketKit(5, 'bread'), M4(shopX + 0.68, 1.28, D / 2 + 0.3, 0, 0.75));
  // awning + stall
  const aw = 2.9, az = D / 2 + 0.06;
  awning(k, aw, 1.75, 0.6, M4(shopX, 2.78, az), clothT(0xeee2c4), clothT(0xc2523a), 9);
  for (const s of [-1, 1]) {
    k.post(0.08, 2.2, 0.08, M4(shopX + s * (aw / 2 - 0.06), 1.1, az + 1.7), woodT(PAL.plank));
    k.between(V(shopX + s * (aw / 2 - 0.06), 2.74, az + 0.02), V(shopX + s * (aw / 2 - 0.06), 2.16, az + 1.72), 0.045, 0.045, woodT(PAL.plank), undefined, true);
  }
  k.plank(aw, 0.045, 0.045, M4(shopX, 2.16, az + 1.72), woodT(PAL.plank));
  // table with baskets
  const tz = az + 1.15;
  for (let i = 0; i < 3; i++) k.plank(2.1, 0.05, 0.23, M4(shopX, 0.8, tz - 0.24 + i * 0.24), woodT(PAL.plank, rng.range(0.9, 1.1)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.post(0.08, 0.8, 0.08, M4(shopX + sx * 0.92, 0.4, tz + sz * 0.27), woodT(PAL.beam, 1.2));
  k.addKit(basketKit(6, 'bread'), M4(shopX - 0.65, 0.82, tz));
  k.addKit(basketKit(7, 'apples'), M4(shopX + 0.05, 0.82, tz + 0.04, 1));
  loaf(k, M4(shopX + 0.62, 0.9, tz - 0.08, 0.5, 1.2));
  loaf(k, M4(shopX + 0.7, 0.9, tz + 0.14, -0.4, 1.2), true);
  k.addKit(sackKit(8), M4(shopX + 1.65, 0, az + 0.45, 0.4));
  k.addKit(sackKit(9), M4(shopX + 1.95, 0, az + 0.9, 1.4, 0.85));
  // hanging sign
  {
    const sx = -0.55, sy = 2.95, sz = D / 2 + 0.1;
    const arm = [V(sx, sy - 0.35, sz), V(sx, sy, sz + 0.08), V(sx, sy + 0.03, sz + 0.5), V(sx, sy, sz + 0.95)];
    k.add(k.M.iron, tube(arm, arm.map(() => 0.022), { radial: 5 }));
    for (const o of [0.25, 0.85]) k.add(k.M.iron, new THREE.BoxGeometry(0.012, 0.16, 0.012), M4(sx, sy - 0.09, sz + o));
    const board = softBox(0.06, 0.5, 0.78, 0.02, 1);
    boxUV(board, 0.6, 'z');
    paint(board, woodT(PAL.plank, 1.05));
    k.add(k.M.wood, board, M4(sx, sy - 0.42, sz + 0.55));
    // pretzel emblem on both faces
    for (const s of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = (i / 24) * Math.PI * 2;
        pts.push(V(s * 0.045, Math.sin(t * 2) * 0.1 * (0.6 + 0.4 * Math.cos(t)) - 0.02 + Math.cos(t) * 0.07, Math.sin(t) * 0.22));
      }
      const pg = tube(pts, pts.map(() => 0.026), { radial: 5 });
      k.add(k.M.brass, pg, M4(sx, sy - 0.42, sz + 0.55));
    }
  }
  // domed bread oven + fat chimney on the left
  const ox = -3.75, oz = 0.75;
  {
    const dome = blob(1.3, 3, 1, 0.92, 1.05);
    wobble(dome, 0.06, 1.4, 7);
    const br = stoneT(0xa87a62, 1.25);
    paint(dome, (p, _n, c) => c.copy(br).multiplyScalar(0.8 + fbm2(p.x * 1.2 + p.z, p.y * 1.3, 3, 3) * 0.4 - (p.y > 0.9 ? 0.12 : 0)));
    k.add(k.L.brick, dome, M4(ox, 0.1, oz));
    const mouthZ = oz + 1.3;
    const hole = new THREE.CircleGeometry(0.36, 14);
    k.add(k.L.dark, hole, M4(ox, 0.62, mouthZ + 0.045));
    const ember = new THREE.CircleGeometry(0.2, 10);
    ember.scale(1, 0.55, 1);
    k.add(k.M.lanternGlow, ember, M4(ox, 0.5, mouthZ + 0.06));
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (-0.08 + (i / 8) * 1.16);
      const st = softBox(0.22, 0.26, 0.24, 0.05, 1);
      wobble(st, 0.02, 3, k.s());
      paint(st, C(1.1, 1.05, 1.0).multiplyScalar(rng.range(0.85, 1.1)));
      k.add(k.M.rock, st, M4(ox + Math.cos(a) * 0.5, 0.6 + Math.sin(a) * 0.5, mouthZ - 0.02, 0, 1, 0, a - Math.PI / 2));
    }
    const hearth = slab(0.75, 0.16, 8, rng, 0.15, 0.4);
    paint(hearth, C(1.05, 1.02, 0.98));
    k.add(k.M.rock, hearth, M4(ox, 0.0, mouthZ + 0.35, 0, 1, 0, 0, 1, 0.7));
    // baker's peel
    k.plank(0.04, 1.5, 0.04, M4(ox + 0.95, 0.78, mouthZ + 0.25, 0, 1, 0.12, 0.2), woodT(PAL.plank, 1.1));
    k.plank(0.3, 0.36, 0.03, M4(ox + 1.07, 1.62, mouthZ + 0.34, 0, 1, 0.12, 0.2), woodT(PAL.plank, 1.1));
  }
  const smoke = addChimney(k, M4(ox + 0.15, 0.4, oz - 0.75), { w: 1.15, d: 1.15, h: 6.5, taper: 0.66, shoulder: 0.28, lean: -0.22, mat: k.L.brick, tint: stoneT(0xa87a62, 1.2), pots: 1 });
  // side & back windows, lantern, props
  addWindow(k, onWall('right', -0.9, 1.35, W, D, 0.05), { w: 0.85, h: 0.95, box: true, shutters: rust, kinds: [2, 3] });
  addWindow(k, onWall('right', 1.0, 1.35, W, D, 0.05), { w: 0.85, h: 0.95, box: true, shutters: rust, kinds: [0, 1] });
  addWindow(k, onWall('back', 0, 1.35, W, D, 0.05), { w: 0.9, h: 0.9 });
  addWindow(k, M4(0, Y0 + 0.5, -D / 2 - 0.13, Math.PI), { w: 0.7, h: 0.75 });
  const lp = wallLantern(k, onWall('front', -0.95, 2.05, W, D, 0.07));
  k.addKit(barrelKit(12), M4(-2.75, 0, 2.95));
  k.addKit(crateKit(13, 0.55), M4(3.45, 0, 1.6, 0.2));
  k.addKit(crateKit(14, 0.45), M4(3.45, 0.55, 1.55, 0.7));
  k.addKit(broomKit(15), M4(-0.95, 0, 2.72, 0, 1, -0.2, 0.05));
  ivy(k, 1.3, 2.6, onWall('right', 2.1, 0.3, W, D, 0.06), 16);
  k.ao((p, n) => groundAO(p) * (n.y < 0.3 && p.y < Y0 ? lerp(1, 0.8, clamp((p.y - (Y0 - 0.7)) / 0.7)) : 1));
  return done(k, 'bakery', [box(0, 0, 3.1, 2.6), circ(ox, oz, 1.35), box(ox + 0.1, oz - 0.75, 0.6, 0.6), box(shopX, tz, 1.1, 0.4), circ(shopX - aw / 2 + 0.06, az + 1.7, 0.1), circ(shopX + aw / 2 - 0.06, az + 1.7, 0.1), circ(-2.75, 2.95, 0.36), box(3.45, 1.6, 0.3, 0.3), circ(shopX + 1.8, az + 0.65, 0.4)], {
    smoke: [smoke],
    lights: [light(lp.x, lp.y, lp.z, 7, 6), light(shopX, 1.7, az + 0.9, 5, 5), light(ox, 0.7, oz + 1.9, 4, 4, 0xff9a4a)],
    anchors: { door: V(-1.75, 0, 3.3), stall: V(shopX, 0, tz + 0.9) },
    footprint: { hw: 5.0, hd: 3.6 },
  });
}

function benchKit(seed = 1): Kit {
  const k = new Kit(seed);
  const t = woodT(PAL.plank, 0.95);
  for (let i = 0; i < 2; i++) k.post(1.45, 0.055, 0.19, M4(0, 0.46, -0.1 + i * 0.2, k.rng.range(-0.01, 0.01)), t);
  for (const sx of [-1, 1]) {
    k.post(0.08, 0.46, 0.34, M4(sx * 0.58, 0.22, 0), woodT(PAL.beam, 1.2));
    k.post(0.07, 0.6, 0.07, M4(sx * 0.58, 0.72, -0.19, 0, 1, -0.12), woodT(PAL.beam, 1.2));
  }
  k.post(1.4, 0.16, 0.045, M4(0, 0.86, -0.225, 0, 1, -0.12), t);
  return k;
}

function anvil(k: Kit, m: THREE.Matrix4) {
  const stump = new THREE.CylinderGeometry(0.27, 0.31, 0.5, 10);
  paint(stump, (_p, n, c) => c.copy(n.y > 0.9 ? C(1.9, 1.65, 1.25) : C(1, 0.95, 0.9)));
  k.add(k.M.bark, stump, mul(m, M4(0, 0.25, 0)));
  const dark = C(0.75, 0.75, 0.8);
  const top = softBox(0.5, 0.11, 0.17, 0.02, 1);
  paint(top, dark);
  k.add(k.M.iron, top, mul(m, M4(0, 0.76, 0)));
  const waist = softBox(0.2, 0.14, 0.12, 0.02, 1);
  paint(waist, dark);
  k.add(k.M.iron, waist, mul(m, M4(0, 0.64, 0)));
  const foot = softBox(0.34, 0.08, 0.2, 0.02, 1);
  paint(foot, dark);
  k.add(k.M.iron, foot, mul(m, M4(0, 0.54, 0)));
  const horn = new THREE.ConeGeometry(0.06, 0.26, 8);
  horn.rotateZ(Math.PI / 2);
  paint(horn, dark);
  k.add(k.M.iron, horn, mul(m, M4(-0.37, 0.77, 0)));
}
function hammer(k: Kit, m: THREE.Matrix4) {
  k.plank(0.03, 0.34, 0.03, m, woodT(PAL.plank, 1.1));
  const head = new THREE.BoxGeometry(0.13, 0.06, 0.06);
  k.add(k.M.iron, head, mul(m, M4(0, 0.17, 0)));
}

function workshopHouse(): Built {
  const k = new Kit(303);
  const rng = k.rng;
  const W = 5, D = 4.5, HB = 0.42, HW = 1.9, Y0 = HB + HW;
  stoneWalls(k, W + 0.14, HB + 0.08, D + 0.14, I4, { quoins: false, batter: 0.04, mat: k.M.rockMossy });
  const grey = woodT(PAL.woodGrey, 1.0);
  boardWalls(k, W, HW, D, M4(0, HB, 0), grey);
  timberFrame(k, W, HW, D, M4(0, HB, 0), { studs: 0, braces: false, tint: woodT(PAL.beam, 1.1) });
  const thatch = thatchT(PAL.roofOchre, 1.02);
  gableRoof(k, { W, D, y0: Y0, H: 2.75, ovx: 0.5, ovz: 0.58, sag: 0.34, flare: 0.25, cover: 'thatch', coverOpts: { mat: k.M.thatch, tint: thatch }, gable: 'planks', gableTint: grey, frameTint: woodT(PAL.beam, 1.1) }, I4);
  // barn doors + window
  const dy = HB - 0.02, dz = D / 2 + 0.06;
  addDoor(k, M4(-1.2, dy, dz), { w: 0.92, h: 1.8, brace: true, step: false, tint: woodT(0x5c7872, 1.25) });
  addDoor(k, M4(-0.22, dy, dz), { w: 0.92, h: 1.8, brace: true, step: false, tint: woodT(0x5c7872, 1.25) });
  for (const [sx, r] of [[-0.7, 0.8], [-1.5, 0.5]] as number[][]) {
    const st = slab(r, 0.12, 7, rng, 0.2, 0.4);
    paint(st, C(1.05, 1.03, 1.0));
    k.add(k.M.rock, st, M4(sx, dy - 0.12, dz + 0.5 + (r < 0.6 ? 0.55 : 0)));
  }
  addWindow(k, M4(1.55, HB + 0.75, dz), { w: 0.7, h: 0.7, box: true, kinds: [0, 2] });
  addWindow(k, onWall('left', 0.9, HB + 0.75, W, D, 0.06), { w: 0.7, h: 0.7 });
  addWindow(k, onWall('back', 0, HB + 0.75, W, D, 0.06), { w: 0.8, h: 0.7 });
  addRoundWindow(k, M4(-W / 2 - 0.1, Y0 + 0.85, 0.4, -Math.PI / 2), 0.26);
  // lean-to on +X
  const lx = W / 2, postX = lx + 2.35;
  shedRoof(k, 4.0, 2.75, 0.62, M4(lx - 0.02, Y0 - 0.02, 0.1, Math.PI / 2), 'shingle', { mat: k.M.wood, tint: woodT(PAL.woodGrey, 0.95), tint2: woodT(0x6d6a58, 1.0), spacing: 0.46, tileW: 0.3, thick: 0.045 });
  for (const pzz of [-1.7, 1.9]) {
    k.timber(0.16, 1.85, 0.16, M4(postX, 0.9, pzz, 0, 1, 0, rng.range(-0.03, 0.03)), woodT(PAL.beam, 1.1));
    k.between(V(postX, 1.72, pzz), V(lx, Y0 - 0.12, pzz), 0.09, 0.12, woodT(PAL.beam, 1.1));
    k.between(V(postX - 0.5, 1.72, pzz), V(postX, 1.25, pzz), 0.07, 0.08, woodT(PAL.beam, 1.1));
  }
  k.timber(0.15, 0.15, 4.0, M4(postX, 1.76, 0.1), woodT(PAL.beam, 1.1));
  k.between(V(postX, 1.72, 0.1), V(lx, Y0 - 0.12, 0.1), 0.08, 0.1, woodT(PAL.beam, 1.1));
  // workbench with vise + tools
  const bx = lx + 0.55, bz = -0.75;
  for (let i = 0; i < 3; i++) k.post(0.24, 0.06, 1.7, M4(bx - 0.24 + i * 0.245, 0.86, bz), woodT(PAL.plank, rng.range(0.85, 1.05)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.post(0.09, 0.84, 0.09, M4(bx + sx * 0.28, 0.42, bz + sz * 0.75), woodT(PAL.beam, 1.2));
  k.plank(0.6, 0.05, 1.5, M4(bx, 0.28, bz), woodT(PAL.plank, 0.8));
  hammer(k, M4(bx + 0.05, 0.92, bz - 0.3, 0.6, 1, Math.PI / 2));
  k.plank(0.5, 0.025, 0.09, M4(bx - 0.05, 0.9, bz + 0.25, 0.3), woodT(PAL.plank, 1.3));
  const vise = softBox(0.14, 0.16, 0.2, 0.02, 1);
  k.add(k.M.iron, vise, M4(bx + 0.26, 0.95, bz + 0.62));
  k.addKit(potKit(1, 6), M4(bx - 0.1, 0.89, bz - 0.62, 0, 0.45));
  // tool rack on the wall
  const rackX = lx + 0.075;
  k.plank(0.04, 0.12, 1.5, M4(rackX, 1.75, 0.95), woodT(PAL.beam, 1.2));
  hammer(k, M4(rackX + 0.04, 1.52, 0.4, Math.PI / 2, 1.2, Math.PI));
  hammer(k, M4(rackX + 0.04, 1.5, 0.7, Math.PI / 2, 1.0, Math.PI));
  {
    const saw = new THREE.BoxGeometry(0.012, 0.16, 0.62);
    k.add(k.M.iron, saw, M4(rackX + 0.03, 1.5, 1.2, 0, 1, 0.9));
    k.plank(0.035, 0.14, 0.12, M4(rackX + 0.03, 1.7, 0.98, 0, 1, 0.9), woodT(PAL.plank, 1.2));
    const pts = [V(rackX + 0.04, 1.7, 1.55), V(rackX + 0.05, 1.3, 1.52), V(rackX + 0.05, 1.05, 1.56)];
    k.add(k.M.iron, tube(pts, pts.map(() => 0.014), { radial: 4 }));
    const pts2 = [V(rackX + 0.04, 1.7, 1.6), V(rackX + 0.05, 1.3, 1.63), V(rackX + 0.05, 1.05, 1.59)];
    k.add(k.M.iron, tube(pts2, pts2.map(() => 0.014), { radial: 4 }));
  }
  anvil(k, M4(lx + 1.35, 0, 0.95, 0.5));
  // grindstone
  {
    const gx = lx + 0.7, gz = 1.75;
    const stone = new THREE.CylinderGeometry(0.34, 0.34, 0.11, 18);
    stone.rotateZ(Math.PI / 2);
    paint(stone, C(1.15, 1.12, 1.05));
    k.add(k.M.rock, stone, M4(gx, 0.62, gz));
    for (const s of [-1, 1]) {
      k.between(V(gx + s * 0.12, 0, gz - 0.3), V(gx + s * 0.12, 0.66, gz), 0.06, 0.07, woodT(PAL.beam, 1.2), undefined, true);
      k.between(V(gx + s * 0.12, 0, gz + 0.3), V(gx + s * 0.12, 0.66, gz), 0.06, 0.07, woodT(PAL.beam, 1.2), undefined, true);
    }
  }
  k.addKit(woodpileKit(41, 1.5, 3), M4(lx + 1.6, 0, -1.85));
  // chopping block with axe, planks leaning on the wall
  {
    const cx = -3.45, cz = 2.6;
    const stump = new THREE.CylinderGeometry(0.33, 0.37, 0.42, 11);
    paint(stump, (_p, n, c) => c.copy(n.y > 0.9 ? C(1.9, 1.65, 1.25) : C(1, 0.95, 0.9)));
    k.add(k.M.bark, stump, M4(cx, 0.21, cz));
    k.plank(0.035, 0.7, 0.035, M4(cx + 0.05, 0.7, cz, 0, 1, 0, -0.75), woodT(PAL.plank, 1.1));
    const head = new THREE.BoxGeometry(0.05, 0.2, 0.14);
    k.add(k.M.iron, head, M4(cx - 0.17, 0.5, cz, 0, 1, 0, -0.75));
    for (let i = 0; i < 4; i++) {
      const g = logGeo(0.1, 0.4, k.s(), true);
      g.rotateX(Math.PI / 2);
      k.add(k.M.bark, g, M4(cx + rng.range(-0.7, 0.7), 0.06, cz + rng.range(0.4, 0.9), rng.next() * 6, 1, 0, rng.next() * 6));
    }
    for (let i = 0; i < 4; i++) k.plank(0.2, 2.3, 0.035, M4(-2.38 + i * 0.16, 1.1, dz + 0.3 - i * 0.02, 0.1, 1, -0.22, rng.range(-0.04, 0.04)), woodT(PAL.plank, rng.range(0.9, 1.15)));
  }
  const smoke = addChimney(k, M4(-W / 2 - 0.42, 0, -1.1), { w: 0.95, d: 1.0, h: 5.5, taper: 0.68, shoulder: 0.42, pots: 1 });
  const lp = wallLantern(k, M4(0.55, 1.75, dz + 0.02));
  k.addKit(barrelKit(16), M4(2.05, 0, dz + 0.42));
  ivy(k, 1.2, 2.3, onWall('left', -1.2, 0.2, W, D, 0.08), 14);
  k.ao((p, n) => groundAO(p) * (n.y < 0.3 && p.y < Y0 ? lerp(1, 0.78, clamp((p.y - (Y0 - 0.8)) / 0.8)) : 1));
  return done(k, 'workshop', [box(0, 0, 2.6, 2.35), circ(postX, -1.7, 0.14), circ(postX, 1.9, 0.14), box(bx, bz, 0.42, 0.9), circ(lx + 1.35, 0.95, 0.36), circ(lx + 0.7, 1.75, 0.38), box(lx + 1.6, -1.85, 0.85, 0.32), circ(-3.45, 2.6, 0.4), box(-W / 2 - 0.42, -1.1, 0.5, 0.55), circ(2.05, dz + 0.42, 0.36)], {
    smoke: [smoke],
    lights: [light(lp.x, lp.y, lp.z, 7, 6), light(lx + 1.0, 1.4, 0.2, 3, 4, 0xff9a4a)],
    anchors: { door: V(-0.7, 0, 3.0), bench: V(lx + 1.4, 0, -0.3) },
    footprint: { hw: 5.3, hd: 3.3 },
  });
}

function millHouse(): Built {
  const k = new Kit(404);
  const rng = k.rng;
  const W = 5, D = 5, H1 = 2.6, Wu = 5.35, H2 = 1.75, Y2 = H1 + H2;
  stoneWalls(k, W, H1, D, I4, { batter: 0.1 });
  const stain = woodT(0x7a5440, 1.2);
  boardWalls(k, Wu, H2, Wu, M4(0, H1, 0), stain);
  timberFrame(k, Wu, H2, Wu, M4(0, H1, 0), { studs: 0, braces: true, tint: woodT(PAL.beam) });
  for (let x = -2.4; x <= 2.41; x += 0.6) k.post(0.13, 0.15, 0.5, M4(x, H1 - 0.06, D / 2 + 0.0), woodT(PAL.beam));
  const cover = woodCover(k, 0x76484a, 0x5a3f4c);
  gableRoof(k, { W: Wu, D: Wu, y0: Y2, H: 3.0, ovx: 0.6, ovz: 0.62, sag: 0.3, flare: 0.5, cover: 'shingle', coverOpts: cover, gable: 'planks', gableTint: stain }, M4(0, 0, 0, Math.PI / 2));
  // loft door + hoist
  const gz = Wu / 2;
  addDoor(k, M4(0, Y2 + 0.12, gz + 0.1), { w: 0.75, h: 1.05, step: false, tint: woodT(PAL.plank, 0.9) });
  k.timber(0.16, 0.17, 1.9, M4(0, Y2 + 2.05, gz + 0.5), woodT(PAL.beam));
  k.between(V(0, Y2 + 1.55, gz + 0.08), V(0, Y2 + 2.0, gz + 0.75), 0.08, 0.09, woodT(PAL.beam));
  {
    const pul = new THREE.TorusGeometry(0.09, 0.03, 5, 12);
    pul.rotateY(Math.PI / 2);
    k.add(k.M.iron, pul, M4(0, Y2 + 1.86, gz + 1.25));
    k.rope([V(0, Y2 + 1.8, gz + 1.25), V(0.01, Y2 + 0.6, gz + 1.26), V(0, 3.05, gz + 1.25)], 0.016, thatchT(0xb9a070));
    k.addKit(sackKit(51), M4(0, 2.45, gz + 1.25, 0.7, 0.8));
  }
  // openings
  addDoor(k, onWall('front', -1.15, 0.08, W, D, 0.13), { w: 0.95, h: 1.8, tint: woodT(PAL.plank, 0.85) });
  const blue = woodT(0x5a6f8a, 1.3);
  addWindow(k, onWall('front', 1.2, 1.15, W, D, 0.1), { w: 0.8, h: 0.9, shutters: blue, lintel: 'stone', box: true, kinds: [1, 0] });
  addWindow(k, onWall('left', 0.2, 1.2, W, D, 0.1), { w: 0.75, h: 0.85, lintel: 'stone', shutters: blue });
  addWindow(k, onWall('left', -0.5, H1 + 0.5, Wu, Wu, 0.06), { w: 0.7, h: 0.75 });
  addWindow(k, onWall('front', -1.5, H1 + 0.5, Wu, Wu, 0.06), { w: 0.6, h: 0.7 });
  addWindow(k, onWall('front', 1.5, H1 + 0.5, Wu, Wu, 0.06), { w: 0.6, h: 0.7 });
  addWindow(k, onWall('back', 0, 1.2, W, D, 0.1), { w: 0.8, h: 0.85, lintel: 'stone' });
  const lp = wallLantern(k, onWall('front', -0.3, 2.0, W, D, 0.1));
  // water wheel (separate rotating group)
  const R = 1.8, wx = W / 2 + 0.5 + R, wy = 1.1, wz = 0.3, wt = 0.42;
  const wk = new Kit(405);
  {
    const tw = woodT(PAL.beam, 1.25), tp = woodT(PAL.woodGrey, 0.85);
    for (const s of [-1, 1]) {
      for (const [rr, th] of [[R - 0.08, 0.13], [R * 0.62, 0.09]] as number[][]) {
        const n = 16;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2 + 0.02;
          wk.between(V(Math.cos(a0) * rr, Math.sin(a0) * rr, s * wt), V(Math.cos(a1) * rr, Math.sin(a1) * rr, s * wt), 0.09, th, tw, undefined, th < 0.1);
        }
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.1;
        wk.between(V(Math.cos(a) * 0.15, Math.sin(a) * 0.15, s * wt), V(Math.cos(a) * (R - 0.1), Math.sin(a) * (R - 0.1), s * wt), 0.07, 0.11, tw);
      }
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      wk.plank(0.46, 0.04, wt * 2 + 0.16, M4(Math.cos(a) * (R - 0.2), Math.sin(a) * (R - 0.2), 0, 0, 1, 0, a + 0.35), tp.clone().multiplyScalar(wk.rng.range(0.8, 1.15)));
      wk.plank(0.04, 0.26, wt * 2 + 0.1, M4(Math.cos(a + 0.1) * (R - 0.36), Math.sin(a + 0.1) * (R - 0.36), 0, 0, 1, 0, a + 0.1), tp.clone().multiplyScalar(0.8));
    }
    const hub = new THREE.CylinderGeometry(0.24, 0.24, wt * 2 + 0.3, 10);
    hub.rotateX(Math.PI / 2);
    paint(hub, tw.clone().multiplyScalar(0.85));
    wk.add(wk.M.wood, hub);
    const axle = new THREE.CylinderGeometry(0.1, 0.1, 2.3, 8);
    axle.rotateX(Math.PI / 2);
    wk.add(wk.M.iron, axle);
  }
  const wheel = wk.build('wheel');
  wheel.position.set(wx, wy, wz);
  // supports + flume
  for (const zz of [wz - 1.0, wz + 1.0]) {
    for (const s of [-1, 1]) k.between(V(wx + s * 1.05, -1.0, zz), V(wx + s * 0.06, wy + 0.12, zz), 0.14, 0.15, woodT(PAL.beam, 1.1));
    k.timber(0.5, 0.22, 0.2, M4(wx, wy - 0.05, zz), woodT(PAL.beam, 1.1));
    k.between(V(wx - 0.62, 0.0, zz), V(wx + 0.62, 0.0, zz), 0.08, 0.1, woodT(PAL.beam, 1.1));
  }
  k.between(V(W / 2 - 0.1, wy + 0.45, wz - 1.0), V(wx, wy + 0.1, wz - 1.0), 0.1, 0.12, woodT(PAL.beam, 1.1));
  {
    const fy0 = wy + R + 0.55, fy1 = wy + R + 0.3, z0 = -4.4, z1 = wz - 0.15;
    const a = V(wx, fy0, z0), b = V(wx, fy1, z1);
    k.between(a.clone().add(V(0, -0.03, 0)), b.clone().add(V(0, -0.03, 0)), 0.5, 0.05, woodT(PAL.woodGrey, 0.85));
    for (const s of [-1, 1]) k.between(a.clone().add(V(s * 0.25, 0.1, 0)), b.clone().add(V(s * 0.25, 0.1, 0)), 0.05, 0.3, woodT(PAL.woodGrey, 0.95));
    const wat = gridGeo(1, 6, (i, j, out) => out.set(wx + (i - 0.5) * 0.4, lerp(fy0, fy1, j / 6) + 0.1, lerp(z0, z1, j / 6)), true);
    paint(wat, C(1.0, 1.45, 1.5));
    k.add(k.L.water, wat);
    for (const zz of [-3.9, -2.0]) {
      const yy = lerp(fy0, fy1, (zz - z0) / (z1 - z0));
      for (const s of [-1, 1]) k.between(V(wx + s * 0.55, -1.0, zz), V(wx + s * 0.3, yy - 0.05, zz), 0.1, 0.1, woodT(PAL.beam, 1.1));
      k.between(V(wx - 0.42, yy - 0.12, zz), V(wx + 0.42, yy - 0.12, zz), 0.08, 0.1, woodT(PAL.beam, 1.1));
      k.between(V(wx - 0.5, 0.8, zz), V(wx + 0.45, 2.0, zz), 0.05, 0.07, woodT(PAL.beam, 1.1), undefined, true);
    }
  }
  // props: millstone, sacks, barrel
  {
    const ms = lathe([[0.12, 0], [0.5, 0], [0.52, 0.03], [0.52, 0.13], [0.5, 0.16], [0.12, 0.16]], 18, 0.006, 3);
    paint(ms, C(1.15, 1.12, 1.05));
    k.add(k.M.rock, ms, M4(-2.25, 0.5, D / 2 + 0.42, 0, 1, Math.PI / 2 - 0.25));
  }
  k.addKit(sackKit(52), M4(2.05, 0, D / 2 + 0.55, 0.3));
  k.addKit(sackKit(53), M4(2.45, 0, D / 2 + 0.95, 1.2, 0.9));
  k.addKit(sackKit(54), M4(2.2, 0.42, D / 2 + 0.7, 2.1, 0.8, 0, 0, 0.7, 0.8));
  k.addKit(barrelKit(17), M4(0.25, 0, D / 2 + 0.5));
  ivy(k, 1.6, 2.8, onWall('left', -1.3, 0, W, D, 0.22), 14);
  ivy(k, 1.2, 2.2, onWall('front', 2.0, 0, W, D, 0.2), 12);
  k.ao((p, n) => groundAO(p.x > W / 2 + 0.3 ? V(0, 1, 0) : p) * (n.y < 0.3 && p.y < Y2 ? lerp(1, 0.78, clamp((p.y - (Y2 - 0.8)) / 0.8)) : 1) * (n.y < 0.3 && p.y < H1 && p.y > H1 - 0.45 ? 0.85 : 1));
  const group = k.build('mill');
  group.add(wheel);
  group.userData.wheel = wheel;
  group.userData.tris += wheel.userData.tris;
  return {
    group,
    colliders: [box(0, 0, 2.75, 2.75), box(wx, wz, R + 0.1, 1.15), circ(wx, -3.9, 0.6), circ(wx, -2.0, 0.6), circ(2.2, D / 2 + 0.75, 0.55), circ(0.25, D / 2 + 0.5, 0.36), circ(-2.25, D / 2 + 0.42, 0.45)],
    smoke: [],
    lights: [light(lp.x, lp.y, lp.z, 7, 6)],
    anchors: { door: V(-1.15, 0, 3.3), wheel: V(wx, wy, wz) },
    footprint: { hw: 3.4, hd: 3.4 },
    update: (_t, dt) => {
      wheel.rotation.z -= dt * 0.55;
    },
  };
}

export function buildHouse(kind: 'elder' | 'bakery' | 'workshop' | 'mill'): Built {
  switch (kind) {
    case 'elder': return elderHouse();
    case 'bakery': return bakeryHouse();
    case 'workshop': return workshopHouse();
    default: return millHouse();
  }
}

// =================================================================== standalone props

export function buildWell(): Built {
  const k = new Kit(501);
  const rng = k.rng;
  const R = 0.85;
  for (let c = 0; c < 3; c++) {
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = ((i + (c % 2) * 0.5) / n) * Math.PI * 2;
      const st = softBox(0.5, 0.27, 0.36, 0.08, 1);
      wobble(st, 0.03, 2.5, k.s());
      const t = rng.next();
      paint(st, C(0.95 + t * 0.25, 0.94 + t * 0.22, 0.9 + t * 0.2));
      k.add(c === 0 ? k.M.rockMossy : k.M.rock, st, M4(Math.cos(a) * R, 0.12 + c * 0.265, Math.sin(a) * R, -a + Math.PI / 2 + rng.range(-0.08, 0.08), rng.range(0.92, 1.05)));
    }
  }
  const inner = new THREE.CylinderGeometry(R - 0.1, R - 0.1, 0.7, 16, 1, true);
  inner.scale(-1, 1, 1);
  k.add(k.L.dark, inner, M4(0, 0.4, 0));
  const water = new THREE.CircleGeometry(R - 0.1, 16);
  water.rotateX(-Math.PI / 2);
  k.add(k.L.water, water, M4(0, 0.38, 0));
  const tw = woodT(PAL.beam, 1.15);
  for (const s of [-1, 1]) {
    k.timber(0.15, 2.25, 0.15, M4(s * 1.02, 1.1, 0, 0, 1, 0, s * 0.02), tw);
    k.between(V(s * 1.02, 1.6, 0), V(s * 0.55, 2.12, 0), 0.07, 0.08, tw, undefined, true);
  }
  k.timber(2.3, 0.13, 0.13, M4(0, 2.18, 0), tw);
  const axle = new THREE.CylinderGeometry(0.075, 0.075, 2.25, 8);
  axle.rotateZ(Math.PI / 2);
  paint(axle, woodT(PAL.plank));
  k.add(k.M.wood, axle, M4(0, 1.55, 0));
  const coil = new THREE.CylinderGeometry(0.105, 0.105, 0.5, 10);
  coil.rotateZ(Math.PI / 2);
  paint(coil, thatchT(0xb9a070));
  k.add(k.M.thatch, coil, M4(0, 1.55, 0));
  const crank = [V(1.12, 1.55, 0), V(1.26, 1.55, 0), V(1.27, 1.3, 0.02), V(1.44, 1.3, 0.02)];
  k.add(k.M.iron, tube(crank, crank.map(() => 0.02), { radial: 5 }));
  k.rope([V(0.1, 1.5, 0), V(0.1, 1.2, 0.01), V(0.1, 0.98, 0)], 0.014, thatchT(0xb9a070));
  const bucket = lathe([[0.0, 0.02], [0.11, 0.02], [0.14, 0.26], [0.125, 0.26], [0.1, 0.05], [0, 0.05]], 10);
  paint(bucket, woodT(PAL.plank, 0.9));
  k.add(k.M.wood, bucket, M4(0.1, 0.72, 0, 0, 1, 0.1));
  const hoop = new THREE.TorusGeometry(0.135, 0.01, 4, 12);
  hoop.rotateX(Math.PI / 2);
  k.add(k.M.iron, hoop, M4(0.1, 0.9, 0));
  gableRoof(k, { W: 2.2, D: 1.5, y0: 2.2, H: 0.75, ovx: 0.22, ovz: 0.28, sag: 0.08, flare: 0.3, cover: 'shingle', coverOpts: { ...woodCover(k, PAL.roofRust, 0x7d4a36), spacing: 0.24, tileW: 0.26, thick: 0.04 }, gable: 'planks', gableTint: woodT(PAL.plank, 0.9) }, I4);
  // a second bucket and moss at the foot
  const b2 = lathe([[0.0, 0.0], [0.12, 0.0], [0.15, 0.27], [0.135, 0.27], [0.11, 0.03], [0, 0.03]], 10);
  paint(b2, woodT(PAL.plank, 0.85));
  k.add(k.M.wood, b2, M4(1.2, 0, 0.75));
  k.ao(groundAO);
  return done(k, 'well', [circ(0, 0, 1.1)], { anchors: { use: V(0, 0, 1.5) }, footprint: { hw: 1.4, hd: 1.3 } });
}

/** Deck-top height of the bridge at local x. */
export function bridgeDeckY(x: number, length: number): number {
  return 0.55 * Math.max(0, 1 - ((2 * x) / length) ** 2);
}
export function buildBridge(length: number): Built {
  const k = new Kit(601);
  const rng = k.rng;
  const L = length, hwz = 1.1;
  const deck = (x: number) => bridgeDeckY(x, L);
  const slope = (x: number) => (deck(x + 0.05) - deck(x - 0.05)) / 0.1;
  const tw = woodT(PAL.beam, 1.15);
  // deck planks
  let x = -L / 2 - 0.1;
  while (x < L / 2 + 0.1) {
    const w = rng.range(0.24, 0.33);
    const xc = x + w / 2;
    k.plank(w - 0.015, 0.07, hwz * 2 + rng.range(-0.06, 0.1), M4(xc, deck(xc) - 0.035 + rng.range(-0.006, 0.006), rng.range(-0.03, 0.03), rng.range(-0.02, 0.02), 1, 0, Math.atan(slope(xc))), woodT(PAL.plank, rng.range(0.8, 1.1)));
    x += w;
  }
  // stringers
  const segs = 8;
  for (const sz of [-0.8, 0, 0.8])
    for (let i = 0; i < segs; i++) {
      const x0 = -L / 2 + (i / segs) * L, x1 = -L / 2 + ((i + 1) / segs) * L + 0.02;
      k.between(V(x0, deck(x0) - 0.17, sz), V(x1, deck(x1) - 0.17, sz), 0.16, 0.18, tw, undefined, sz === 0);
    }
  // piles
  for (const px of [-L * 0.22, L * 0.22])
    for (const sz of [-0.85, 0.85]) {
      k.timber(0.2, 2.6, 0.2, M4(px, deck(px) - 1.5, sz, 0, 1, 0, rng.range(-0.03, 0.03)), tw);
      k.between(V(px, deck(px) - 0.9, sz), V(px + (px < 0 ? 0.7 : -0.7), deck(px) - 0.25, sz), 0.09, 0.1, tw, undefined, true);
    }
  for (const px of [-L * 0.22, L * 0.22]) k.between(V(px, deck(px) - 0.5, -0.95), V(px, deck(px) - 0.5, 0.95), 0.1, 0.12, tw);
  // railings
  const np = Math.max(3, Math.round(L / 1.5) + 1);
  for (const sz of [-1, 1]) {
    const tops: THREE.Vector3[] = [];
    for (let i = 0; i < np; i++) {
      const px = -L / 2 + 0.12 + (i / (np - 1)) * (L - 0.24);
      const end = i === 0 || i === np - 1;
      const h = end ? 1.15 : 0.92;
      k.timber(end ? 0.18 : 0.13, h + 0.3, end ? 0.18 : 0.13, M4(px, deck(px) + h / 2 - 0.15, sz * (hwz - 0.02), rng.range(-0.2, 0.2), 1, rng.range(-0.03, 0.03), rng.range(-0.03, 0.03)), tw);
      tops.push(V(px, deck(px) + 0.84, sz * (hwz - 0.02)));
      if (end) {
        const cap = blob(0.1, 1, 1, 0.8, 1);
        paint(cap, tw);
        boxUV(cap, 1);
        k.add(k.M.wood, cap, M4(px, deck(px) + h + 0.03, sz * (hwz - 0.02)));
      }
    }
    for (let i = 0; i < np - 1; i++) {
      k.between(tops[i], tops[i + 1], 0.07, 0.1, woodT(PAL.plank, 0.85));
      // sagging rope below the rail
      const a = tops[i].clone().add(V(0, -0.38, 0)), b = tops[i + 1].clone().add(V(0, -0.38, 0));
      const pts: THREE.Vector3[] = [];
      for (let j = 0; j <= 6; j++) {
        const t = j / 6;
        pts.push(a.clone().lerp(b, t).add(V(0, -Math.sin(t * Math.PI) * 0.12, 0)));
      }
      k.rope(pts, 0.022, thatchT(0xb9a070));
    }
  }
  // approach stones
  for (const s of [-1, 1]) {
    const st = slab(0.8, 0.12, 7, rng, 0.2, 0.4);
    st.scale(0.8, 1, 1.4);
    paint(st, C(1.05, 1.03, 1.0));
    k.add(k.M.rock, st, M4(s * (L / 2 + 0.45), -0.08, 0));
  }
  k.ao((p) => lerp(0.75, 1, clamp((p.y - deck(p.x) + 0.6) / 0.6)));
  return done(k, 'bridge', [box(0, -hwz, L / 2, 0.14), box(0, hwz, L / 2, 0.14)], { anchors: { west: V(-L / 2, 0, 0), east: V(L / 2, 0, 0) }, footprint: { hw: L / 2, hd: hwz } });
}

export const PIER_DECK_Y = 0.22;
/** Plank pier running from the local origin (shore) along +X. Deck top at PIER_DECK_Y, width 1.7. */
export function buildPier(length: number): Built {
  const k = new Kit(701);
  const rng = k.rng;
  const tw = woodT(PAL.woodGrey, 0.9);
  let x = -0.2;
  while (x < length) {
    const w = rng.range(0.22, 0.32);
    k.plank(w - 0.018, 0.06, 1.7 + rng.range(-0.08, 0.12), M4(x + w / 2, PIER_DECK_Y - 0.03 + rng.range(-0.008, 0.008), rng.range(-0.04, 0.04), rng.range(-0.03, 0.03)), woodT(PAL.woodGrey, rng.range(0.8, 1.1)));
    x += w;
  }
  for (const sz of [-0.7, 0.7]) k.timber(length + 0.2, 0.15, 0.13, M4(length / 2 - 0.1, PIER_DECK_Y - 0.13, sz), tw);
  const colliders: Collider[] = [];
  const n = Math.max(2, Math.round(length / 1.8) + 1);
  for (let i = 0; i < n; i++) {
    const px = 0.3 + (i / (n - 1)) * (length - 0.5);
    for (const sz of [-0.82, 0.82]) {
      const tall = i === n - 1 || (i % 2 === 0 && sz > 0);
      const h = tall ? 3.6 : 2.9;
      k.timber(0.19, h, 0.19, M4(px, PIER_DECK_Y - 2.6 + h / 2 - 0.3 + (tall ? 0.35 : 0), sz, rng.next(), 1, rng.range(-0.04, 0.04), rng.range(-0.04, 0.04)), tw);
      if (tall) colliders.push(circ(px, sz, 0.15));
    }
    k.between(V(px, PIER_DECK_Y - 0.3, -0.82), V(px, PIER_DECK_Y - 0.3, 0.82), 0.09, 0.11, tw, undefined, true);
  }
  // rope coil + mooring rope + lantern on the end post
  const coil = new THREE.TorusGeometry(0.17, 0.045, 5, 14);
  coil.rotateX(Math.PI / 2);
  paint(coil, thatchT(0xb9a070));
  boxUV(coil, 2);
  k.add(k.M.thatch, coil, M4(length - 0.7, PIER_DECK_Y + 0.045, -0.45));
  k.addKit(crateKit(71, 0.45), M4(1.2, PIER_DECK_Y, 0.5, 0.3));
  lanternBody(k, M4(length - 0.2, PIER_DECK_Y + 1.5, 0.82 + 0.16));
  const arm = [V(length - 0.2, PIER_DECK_Y + 1.25, 0.82), V(length - 0.2, PIER_DECK_Y + 1.5, 0.9), V(length - 0.2, PIER_DECK_Y + 1.5, 0.98)];
  k.add(k.M.iron, tube(arm, arm.map(() => 0.016), { radial: 4 }));
  return done(k, 'pier', colliders, { lights: [{ ...light(length - 0.2, PIER_DECK_Y + 1.25, 1.0, 6, 5), restoreOnly: false }], anchors: { end: V(length - 0.4, PIER_DECK_Y, 0) }, footprint: { hw: length / 2, hd: 0.9 } });
}

/** Rustic post-and-rail fence through world-space ground points [x, y, z]. Group stays at the world origin. */
export function buildFence(pts: Array<[number, number, number]>): Built {
  let seed = 7;
  for (const p of pts) seed = (seed * 31 + Math.floor(p[0] * 10) * 7 + Math.floor(p[2] * 10)) | 0;
  const k = new Kit(Math.abs(seed) + 1);
  const rng = k.rng;
  const posts: THREE.Vector3[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = V(...pts[i]), b = V(...pts[i + 1]);
    const n = Math.max(1, Math.round(a.distanceTo(b) / 1.45));
    for (let j = 0; j < n; j++) posts.push(a.clone().lerp(b, j / n));
    if (i === pts.length - 2) posts.push(b);
  }
  const colliders: Collider[] = [];
  const tw = woodT(PAL.woodGrey, 0.9);
  const heads: Array<[number, number]> = [];
  posts.forEach((p) => {
    const h = rng.range(0.95, 1.18);
    const lean = rng.chance(0.2) ? 0.14 : 0.04;
    k.post(rng.range(0.11, 0.15), h + 0.35, rng.range(0.11, 0.15), M4(p.x, p.y + h / 2 - 0.17, p.z, rng.next() * 3, 1, rng.range(-lean, lean), rng.range(-lean, lean)), tw.clone().multiplyScalar(rng.range(0.85, 1.1)));
    heads.push([rng.range(0.34, 0.42), rng.range(0.7, 0.8)]);
  });
  for (let i = 0; i < posts.length - 1; i++) {
    const a = posts[i], b = posts[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    const ext = 0.12 / Math.max(len, 0.01);
    for (let r = 0; r < 2; r++) {
      if (r === 1 && rng.chance(0.08)) continue; // a missing top rail now and then
      const ya = heads[i][r] + rng.range(-0.03, 0.03), yb = heads[i + 1][r] + rng.range(-0.03, 0.03);
      const off = (r === 0 ? 0.07 : -0.07) * (i % 2 ? 1 : -1);
      const nx = (-dz / len) * off, nz = (dx / len) * off;
      const pa = V(a.x - dx * ext + nx, a.y + ya, a.z - dz * ext + nz), pb = V(b.x + dx * ext + nx, b.y + yb, b.z + dz * ext + nz);
      k.between(pa, pb, 0.055, 0.105, woodT(PAL.woodGrey, rng.range(0.85, 1.15)), undefined, true);
    }
    colliders.push(box((a.x + b.x) / 2, (a.z + b.z) / 2, len / 2 + 0.05, 0.12, Math.atan2(-dz, dx)));
  }
  return done(k, 'fence', colliders);
}

export function buildLantern(): Built {
  const k = new Kit(801);
  const tw = woodT(PAL.beam, 1.15);
  k.timber(0.15, 2.5, 0.15, M4(0, 1.15, 0, 0.3, 1, 0, 0.02), tw);
  k.between(V(0, 2.2, 0), V(0.62, 2.32, 0), 0.08, 0.09, tw);
  k.between(V(0, 1.75, 0), V(0.4, 2.22, 0), 0.06, 0.07, tw, undefined, true);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const st = softBox(0.24, 0.16, 0.2, 0.05, 1);
    wobble(st, 0.02, 3, k.s());
    paint(st, C(1.05, 1.03, 0.98).multiplyScalar(k.rng.range(0.85, 1.1)));
    k.add(k.M.rockMossy, st, M4(Math.cos(a) * 0.16, 0.05, Math.sin(a) * 0.16, -a));
  }
  k.add(k.M.iron, new THREE.BoxGeometry(0.012, 0.12, 0.012), M4(0.52, 2.2, 0));
  lanternBody(k, M4(0.52, 2.17, 0), 1.25);
  k.ao(groundAO);
  return done(k, 'lantern', [circ(0, 0, 0.16)], { lights: [light(0.52, 1.82, 0, 9, 7)], anchors: { flame: V(0.52, 1.87, 0) } });
}

function arrowBoard(k: Kit, m: THREE.Matrix4, len: number, tint: THREE.Color) {
  const s = new THREE.Shape();
  s.moveTo(0, -0.11); s.lineTo(len - 0.17, -0.12); s.lineTo(len, 0); s.lineTo(len - 0.17, 0.12); s.lineTo(0, 0.1); s.lineTo(0.05, 0); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false });
  g.translate(-len * 0.3, 0, -0.02);
  boxUV(g, 0.8, 'x', k.rng.next());
  paint(g, tint);
  k.add(k.M.wood, g, m);
}
export function buildSignpost(): Built {
  const k = new Kit(811);
  k.timber(0.13, 2.1, 0.13, M4(0, 0.95, 0, 0.2, 1, 0, -0.03), woodT(PAL.beam, 1.15));
  arrowBoard(k, M4(0, 1.72, 0.085, 0.08, 1, 0, 0.04), 0.95, woodT(PAL.plank, 1.05));
  arrowBoard(k, M4(0, 1.4, 0.085, Math.PI - 0.12, 1, 0, -0.05), 0.85, woodT(PAL.plank, 0.9));
  arrowBoard(k, M4(0.0, 1.1, 0.085, 0.3, 1, 0, -0.03), 0.7, woodT(PAL.woodGrey, 0.95));
  const st = slab(0.3, 0.14, 6, k.rng, 0.2, 0.4);
  paint(st, C(1.05, 1.03, 1.0));
  k.add(k.M.rockMossy, st, M4(0, -0.03, 0));
  k.ao(groundAO);
  return done(k, 'signpost', [circ(0, 0, 0.16)], { anchors: { read: V(0, 0, 0.9) } });
}

export function buildBench(): Built {
  const k = benchKit(821);
  k.ao(groundAO);
  return done(k, 'bench', [box(0, -0.05, 0.75, 0.25)]);
}
export function buildBarrel(seed = 1): Built {
  const k = barrelKit(seed);
  k.ao(groundAO);
  return done(k, 'barrel', [circ(0, 0, 0.36)]);
}
export function buildCrate(seed = 1): Built {
  const k = crateKit(seed);
  k.ao(groundAO);
  return done(k, 'crate', [box(0, 0, 0.33, 0.33)]);
}
export function buildPot(variant = 0): Built {
  const k = potKit(variant, 3 + variant);
  return done(k, 'pot', [circ(0, 0, 0.3)]);
}
export function buildWoodpile(): Built {
  const k = woodpileKit(831, 1.6, 4);
  k.ao(groundAO);
  return done(k, 'woodpile', [box(0, 0, 0.95, 0.35)]);
}

export function buildHaystack(): Built {
  const k = new Kit(841);
  const g = blob(1.05, 3, 1, 1.15, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const r = y < 0 ? 1 + y * 0.35 : 1;
    pos.setXYZ(i, pos.getX(i) * r, Math.max(y, -0.45), pos.getZ(i) * r);
  }
  g.translate(0, 0.45, 0);
  wobble(g, 0.09, 1.6, 5);
  boxUV(g, 0.5, 'y');
  const t = thatchT(0xc2a858, 1.1);
  paint(g, (p, _n, c) => c.copy(t).multiplyScalar(0.6 + clamp(p.y / 1.4) * 0.45 + fbm2(p.x * 2, p.z * 2 + p.y, 2, 3) * 0.25));
  k.add(k.M.thatch, g);
  // pitchfork
  k.plank(0.035, 1.6, 0.035, M4(0.95, 0.85, 0.5, 0, 1, 0.1, 0.42), woodT(PAL.plank, 1.1));
  for (const s of [-1, 0, 1]) k.add(k.M.iron, new THREE.BoxGeometry(0.014, 0.3, 0.014), M4(0.58 + s * 0.02, 1.72, 0.58 + s * 0.06, 0, 1, 0.1, 0.42));
  // loose straw tufts
  for (let i = 0; i < 10; i++) {
    const a = k.rng.next() * 6.28;
    k.add(k.M.plant, plantCard('tuft', 0.3, 0.26, C(2.3, 1.9, 0.9), 0.05, k.rng.next()), M4(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05, k.rng.next() * 3));
  }
  return done(k, 'haystack', [circ(0, 0, 1.0)]);
}

export function buildMarketStall(): Built {
  const k = new Kit(851);
  const rng = k.rng;
  const w = 2.4, d = 1.2;
  const tw = woodT(PAL.plank, 0.95);
  for (const sx of [-1, 1]) {
    k.post(0.1, 2.35, 0.1, M4(sx * w / 2, 1.17, -d / 2), woodT(PAL.beam, 1.2));
    k.post(0.1, 1.95, 0.1, M4(sx * w / 2, 0.97, d / 2), woodT(PAL.beam, 1.2));
    k.between(V(sx * w / 2, 2.32, -d / 2), V(sx * w / 2, 1.92, d / 2 + 0.35), 0.05, 0.06, woodT(PAL.beam, 1.2), undefined, true);
  }
  k.plank(w + 0.2, 0.05, 0.05, M4(0, 2.33, -d / 2), woodT(PAL.beam, 1.2));
  k.plank(w + 0.2, 0.05, 0.05, M4(0, 1.92, d / 2 + 0.35), woodT(PAL.beam, 1.2));
  awning(k, w + 0.5, d + 0.55, 0.42, M4(0, 2.38, -d / 2 - 0.1), clothT(0xeee2c4), clothT(0x4c7d74), 8);
  for (let i = 0; i < 4; i++) k.plank(w, 0.05, d / 4 - 0.012, M4(0, 0.86, -d / 2 + (d / 4) * (i + 0.5)), tw);
  for (let i = 0; i < 3; i++) k.plank(w, 0.24, 0.035, M4(0, 0.14 + i * 0.26, d / 2 - 0.02), tw.clone().multiplyScalar(0.85));
  // produce
  const c1 = crateKit(852, 0.5);
  k.addKit(c1, M4(-0.75, 0.89, 0.05, 0.1, 1, 0.25));
  for (let i = 0; i < 8; i++) {
    const a = blob(0.075, 1);
    paint(a, plasterT(rng.chance(0.3) ? 0xc9c04a : 0xc7402e, rng.range(0.85, 1.1)));
    k.add(k.M.pottery, a, M4(-0.75 + rng.range(-0.17, 0.17), 1.4 + rng.range(0, 0.05), 0.12 + rng.range(-0.15, 0.15)));
  }
  pumpkin(k, M4(0.1, 0.885, 0.1), 0.2);
  pumpkin(k, M4(0.5, 0.885, -0.2, 1), 0.15);
  pumpkin(k, M4(-1.5, 0, 0.75, 2), 0.26);
  k.addKit(basketKit(853, 'apples'), M4(0.85, 0.885, 0.15));
  for (let i = 0; i < 4; i++) {
    const cab = blob(0.12, 1, 1, 0.85, 1);
    wobble(cab, 0.02, 6, i);
    paint(cab, plasterT(0x7fae5a, rng.range(0.85, 1.15)));
    k.add(k.M.pottery, cab, M4(0.15 + i * 0.22, 0.97, -0.38));
  }
  k.addKit(sackKit(854), M4(1.55, 0, 0.5, 1));
  k.ao(groundAO);
  return done(k, 'marketStall', [box(0, 0, w / 2 + 0.1, d / 2 + 0.05), circ(1.55, 0.5, 0.35)], { footprint: { hw: 1.5, hd: 1.0 } });
}

export function buildCart(): Built {
  const k = new Kit(861);
  const tw = woodT(PAL.plank, 0.95);
  const by = 0.62;
  for (let i = 0; i < 4; i++) k.post(1.7, 0.05, 0.22, M4(0, by, -0.345 + i * 0.23), tw);
  for (const sz of [-1, 1]) {
    k.post(1.7, 0.22, 0.045, M4(0, by + 0.2, sz * 0.47), tw);
    k.post(1.7, 0.06, 0.045, M4(0, by + 0.42, sz * 0.47), woodT(PAL.beam, 1.2));
    for (const px of [-0.8, -0.27, 0.27, 0.8]) k.plank(0.05, 0.45, 0.05, M4(px, by + 0.22, sz * 0.49), woodT(PAL.beam, 1.2));
    wheelParts(k, 0.46, M4(-0.15, 0.46, sz * 0.6));
    k.between(V(0.8, by - 0.02, sz * 0.4), V(2.0, by + 0.12, sz * 0.36), 0.06, 0.07, woodT(PAL.beam, 1.2), undefined, true);
  }
  k.post(0.045, 0.3, 0.95, M4(-0.85, by + 0.2, 0), tw);
  const axle = new THREE.CylinderGeometry(0.045, 0.045, 1.3, 6);
  axle.rotateX(Math.PI / 2);
  k.add(k.M.iron, axle, M4(-0.15, 0.46, 0));
  k.post(0.07, 0.62, 0.07, M4(1.25, 0.31, 0), woodT(PAL.beam, 1.2));
  // load: hay + sacks + pumpkin
  const hay = blob(0.5, 2, 1.3, 0.7, 0.8);
  wobble(hay, 0.07, 2.5, 4);
  boxUV(hay, 0.6, 'y');
  paint(hay, (p, _n, c) => c.copy(thatchT(0xc2a858, 1.1)).multiplyScalar(0.7 + clamp(p.y / 0.3 + 0.5) * 0.3));
  k.add(k.M.thatch, hay, M4(-0.3, by + 0.3, 0));
  k.addKit(sackKit(862), M4(0.5, by + 0.02, 0.1, 0.5, 0.8));
  pumpkin(k, M4(0.15, by + 0.02, -0.22), 0.17);
  k.ao(groundAO);
  return done(k, 'cart', [box(0.1, 0, 1.05, 0.65)], { footprint: { hw: 1.3, hd: 0.8 } });
}

export function buildClothesline(length: number): Built {
  const k = new Kit(871);
  const rng = k.rng;
  const L = length, top = 1.9;
  for (const s of [-1, 1]) {
    k.timber(0.11, 2.3, 0.11, M4(s * L / 2, 1.05, 0, 0, 1, 0, -s * 0.05), woodT(PAL.woodGrey, 0.9));
    k.between(V(s * L / 2, 1.2, 0), V(s * (L / 2 + 0.6), 0, 0), 0.04, 0.05, woodT(PAL.woodGrey, 0.9), undefined, true);
  }
  const ropeY = (x: number) => top - 0.22 * (1 - ((2 * x) / L) ** 2);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const x = -L / 2 + (i / 14) * L;
    pts.push(V(x, ropeY(x), 0));
  }
  k.rope(pts, 0.014, thatchT(0xb9a070));
  const cols = [0xf0e8d8, 0xc2523a, 0x4f8f8a, 0xe9c66a, 0xf0e8d8, 0x7a8fc0];
  let x = -L / 2 + 0.35;
  let i = 0;
  while (x < L / 2 - 0.5) {
    const w = rng.range(0.38, 0.62), h = rng.range(0.45, 0.85);
    const xc = x + w / 2;
    const slope = (ropeY(xc + 0.1) - ropeY(xc - 0.1)) / 0.2;
    clothPanel(k, w, h, M4(xc, ropeY(xc) + 0.01, 0, 0, 1, 0, Math.atan(slope)), clothT(cols[i % cols.length]), 0.38, 0, rng.next());
    for (const s of [-1, 1]) k.plank(0.02, 0.07, 0.03, M4(xc + s * w * 0.35, ropeY(xc + s * w * 0.35) + 0.0, 0), woodT(PAL.plank, 1.2));
    x += w + rng.range(0.08, 0.3);
    i++;
  }
  k.addKit(basketKit(872, 'none'), M4(-L / 2 + 0.5, 0, 0.45, 0, 1.2));
  k.ao(groundAO);
  return done(k, 'clothesline', [circ(-L / 2, 0, 0.12), circ(L / 2, 0, 0.12)]);
}

export function buildFlagPole(color: number): Built {
  const k = new Kit(881 + (color % 97));
  const H = 4.6;
  const pts = [V(0, 0, 0), V(0.01, 1.5, 0), V(-0.01, 3, 0.01), V(0, H, 0)];
  const pole = tube(pts, [0.075, 0.065, 0.055, 0.04], { radial: 8, uvScaleV: 0.5, capEnd: true });
  paint(pole, woodT(PAL.plank, 0.9));
  k.add(k.M.wood, pole);
  const ball = blob(0.075, 1);
  k.add(k.M.brass, ball, M4(0, H + 0.05, 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const st = softBox(0.26, 0.2, 0.22, 0.06, 1);
    wobble(st, 0.02, 3, k.s());
    paint(st, C(1.05, 1.03, 0.98).multiplyScalar(k.rng.range(0.85, 1.1)));
    k.add(k.M.rockMossy, st, M4(Math.cos(a) * 0.2, 0.07, Math.sin(a) * 0.2, -a));
  }
  // swallow-tailed banner streaming along +X
  const len = 1.5, hh = 0.8, nu = 10, nv = 4;
  const main = clothT(color), trim = clothT(0xf0e2b8);
  const g = gridGeo(nu, nv, (i, j, out) => {
    const u = i / nu, v = j / nv;
    const notch = i === nu ? (1 - Math.abs(v - 0.5) * 2) * 0.3 : 0;
    out.set(0.05 + u * len - notch, H - 0.12 - v * hh * (1 - u * 0.12) - u * 0.1, 0);
  }, false, (i, j) => [(i / nu) * len * 3, (j / nv) * hh * 3]);
  const aux = new Float32Array((nu + 1) * (nv + 1) * 2);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { aux[(j * (nu + 1) + i) * 2] = 0.7 * (i / nu) ** 1.2; aux[(j * (nu + 1) + i) * 2 + 1] = (i / nu) * 1.4 + j * 0.05; }
  g.setAttribute('aux', new THREE.BufferAttribute(aux, 2));
  paint(g, (_p, _n, c, idx) => {
    const j = Math.floor(idx / (nu + 1));
    c.copy(j === 0 || j === nv ? trim : main).multiplyScalar(0.9 + hash2(idx, 3, 1) * 0.15);
  });
  k.add(k.L.cloth, g);
  for (const yy of [H - 0.14, H - 0.9]) k.add(k.M.brass, new THREE.TorusGeometry(0.06, 0.012, 4, 10).rotateX(Math.PI / 2) as THREE.BufferGeometry, M4(0, yy, 0));
  k.ao(groundAO);
  return done(k, 'flagpole', [circ(0, 0, 0.3)]);
}

export function buildScarecrow(): Built {
  const k = new Kit(891);
  const rng = k.rng;
  k.timber(0.09, 2.0, 0.09, M4(0, 0.9, 0, 0.4, 1, 0, 0.04), woodT(PAL.woodGrey, 0.9));
  k.post(1.6, 0.07, 0.07, M4(0, 1.4, 0.02, 0, 1, 0, 0.06), woodT(PAL.woodGrey, 0.9));
  // head
  const head = blob(0.2, 2, 1, 1.08, 0.95);
  wobble(head, 0.02, 4, 3);
  boxUV(head, 1.5, 'y');
  paint(head, clothT(0xc9b07a));
  k.add(k.L.cloth, head, M4(0, 1.78, 0.03));
  for (const s of [-1, 1]) k.add(k.L.dark, new THREE.CircleGeometry(0.028, 8), M4(s * 0.075, 1.82, 0.225));
  k.add(k.L.dark, new THREE.BoxGeometry(0.11, 0.012, 0.01), M4(0, 1.72, 0.225, 0, 1, 0, 0.1));
  // hat
  const hat = lathe([[0.4, 0.0], [0.36, 0.03], [0.17, 0.06], [0.13, 0.26], [0.05, 0.36], [0.0, 0.37]], 12, 0.015, 5);
  paint(hat, (p, _n, c) => c.copy(thatchT(0xb39a52)).multiplyScalar(0.75 + p.y));
  k.add(k.M.thatch, hat, M4(0, 1.93, 0.03, 0, 1, -0.12, 0.1));
  // ragged poncho
  clothPanel(k, 0.95, 0.85, M4(0, 1.47, 0.07), clothT(0x8c5a3c), 0.22, 0.3, 0.1);
  clothPanel(k, 0.95, 0.8, M4(0, 1.47, -0.03, Math.PI), clothT(0x7a4c34), 0.22, 0.3, 0.6);
  for (const s of [-1, 1]) {
    clothPanel(k, 0.5, 0.3, M4(s * 0.6, 1.45, 0.06), clothT(0x8c5a3c), 0.2, 0.4, 0.3 + s * 0.1);
    for (let i = 0; i < 4; i++) k.add(k.M.plant, plantCard('tuft', 0.24, 0.3, C(2.4, 2.0, 0.9), 0.1, rng.next()), M4(s * 0.82, 1.43, 0.02, rng.next() * 3, 1, 0, -s * (1.3 + rng.range(-0.4, 0.4))));
  }
  for (let i = 0; i < 5; i++) k.add(k.M.plant, plantCard('tuft', 0.22, 0.24, C(2.4, 2.0, 0.9), 0.08, rng.next()), M4(0, 1.6, 0.03, rng.next() * 6, 1, Math.PI + rng.range(-0.5, 0.5)));
  k.ao(groundAO);
  return done(k, 'scarecrow', [circ(0, 0, 0.14)]);
}

export function buildBeehive(): Built {
  const k = new Kit(901);
  const prof: Array<[number, number]> = [[0.0, 0.0], [0.3, 0.0]];
  const rings = 7;
  for (let i = 0; i < rings; i++) {
    const t = i / rings;
    const r = 0.3 * Math.cos(t * Math.PI * 0.46) + 0.035;
    prof.push([r + 0.025, 0.04 + i * 0.085], [r + 0.03, 0.08 + i * 0.085], [r - 0.005, 0.11 + i * 0.085]);
  }
  prof.push([0.05, 0.04 + rings * 0.085 + 0.02], [0.0, 0.04 + rings * 0.085 + 0.03]);
  const g = lathe(prof, 14, 0.008, 2);
  const t = thatchT(0xc9a858, 1.1);
  paint(g, (p, _n, c) => c.copy(t).multiplyScalar(0.72 + (Math.sin(p.y * 74) * 0.5 + 0.5) * 0.3 + p.y * 0.2));
  k.add(k.M.thatch, g, M4(0, 0.52, 0));
  k.add(k.L.dark, new THREE.CircleGeometry(0.055, 8).scale(1, 0.7, 1) as THREE.BufferGeometry, M4(0, 0.6, 0.345));
  k.post(0.8, 0.05, 0.7, M4(0, 0.5, 0), woodT(PAL.plank, 0.9));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.plank(0.06, 0.5, 0.06, M4(sx * 0.32, 0.25, sz * 0.27, 0, 1, sz * 0.08, -sx * 0.08), woodT(PAL.beam, 1.2));
  k.ao(groundAO);
  return done(k, 'beehive', [circ(0, 0, 0.42)]);
}

// =================================================================== traveller's camp

/** Patched ridge tent on two forked poles, opening toward +Z, bedroll inside. */
export function buildTent(): Built {
  const k = new Kit(931);
  const W = 1.25, L = 2.1, H = 1.62;
  const pole = woodT(PAL.woodGrey, 0.95);
  for (const z of [-L / 2, L / 2]) {
    k.between(V(-0.16, 0, z), V(0.07, H + 0.2, z), 0.055, 0.06, pole, undefined, true);
    k.between(V(0.16, 0, z), V(-0.07, H + 0.2, z), 0.055, 0.06, pole, undefined, true);
  }
  k.between(V(0, H, -L / 2 - 0.22), V(0, H, L / 2 + 0.22), 0.06, 0.06, pole, undefined, true);
  const main = clothT(0xb8915a), trim = clothT(0x9a6a4c), patch = clothT(0x9c7644);
  const nu = 12, nv = 8;
  for (const s of [-1, 1]) {
    const g = gridGeo(nu, nv, (i, j, out) => {
      const u = i / nu, v = j / nv;
      const sag = Math.sin(v * Math.PI) * 0.13 + Math.sin(u * Math.PI) * 0.07 * (1 - v);
      out.set(s * (v * W - sag * 0.8), H + 0.035 - v * (H - 0.06) - sag * 0.55, (u - 0.5) * (L + 0.3) * (1 + v * 0.06));
    }, s < 0, (i, j) => [(i / nu) * L * 2.4, (j / nv) * 5]);
    paint(g, (p, _n, c, idx) => {
      const i = idx % (nu + 1), j = Math.floor(idx / (nu + 1));
      const seam = i === 0 || i === nu || j === nv;
      const isPatch = s > 0 ? i > 6 && i < 10 && j > 2 && j < 6 : i > 2 && i < 5 && j > 3 && j < 7;
      c.copy(seam ? trim : isPatch ? patch : main).multiplyScalar(0.78 + fbm2(p.x * 2.4 + 3, p.z * 2.4, 3, 8) * 0.42);
    });
    k.add(k.L.cloth, g);
    // guy ropes and pegs
    for (const z of [-L / 2 - 0.1, L / 2 + 0.1]) {
      k.rope([V(s * W * 0.97, 0.12, z), V(s * (W + 0.35), 0.03, z * 1.12)], 0.012, thatchT(0xb9a070));
      k.plank(0.04, 0.2, 0.04, M4(s * (W + 0.36), 0.07, z * 1.12, 0, 1, 0, -s * 0.35), pole);
    }
  }
  // bedroll + pillow, blanket spilling out of the opening
  const roll = softBox(0.78, 0.13, 1.75, 0.06, 3);
  wobble(roll, 0.02, 3, 4);
  paint(roll, (p, _n, c) => c.copy(Math.abs(p.z % 0.34) < 0.06 ? clothT(0xe8dcc0) : clothT(0x8a3f38)).multiplyScalar(0.95));
  k.add(k.L.cloth, roll, M4(0.05, 0.09, 0.28, 0.06));
  const pil = blob(0.2, 2, 1.25, 0.5, 0.8);
  paint(pil, clothT(0xe6dcc6));
  k.add(k.L.cloth, pil, M4(0.02, 0.2, -0.45, 0.2));
  k.ao(groundAO);
  return done(k, 'tent', [box(0, -0.1, 1.15, 1.0)], { footprint: { hw: 1.3, hd: 1.1 } });
}

/** Ring of river stones, crossed logs and a kettle on a tripod. anchors.flame, light included. */
export function buildCampfire(): Built {
  const k = new Kit(941);
  const rng = k.rng;
  // ash bed
  const ash = blob(0.5, 2, 1, 0.12, 1);
  wobble(ash, 0.03, 3, 6);
  paint(ash, C(0.42, 0.4, 0.4));
  k.add(k.M.dirt, ash, M4(0, 0.0, 0));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, s = rng.range(0.2, 0.28);
    const st = softBox(s * 1.25, s, s, 0.07, 2);
    wobble(st, 0.03, 3, k.s());
    paint(st, C(1.05, 1.0, 0.94).multiplyScalar(rng.range(0.72, 1.05)));
    k.add(k.M.rock, st, M4(Math.cos(a) * 0.5, s * 0.34, Math.sin(a) * 0.5, -a + Math.PI / 2));
  }
  for (let i = 0; i < 4; i++) {
    const g = logGeo(0.062, 0.72, 950 + i);
    paint(g, C(0.34, 0.27, 0.22));
    k.add(k.M.wood, g, M4(Math.cos(i * 1.57) * 0.09, 0.17, Math.sin(i * 1.57) * 0.09, i * 1.57 + 0.4, 1, 0, 0.42));
  }
  const top = V(0, 1.42, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    k.between(V(Math.cos(a) * 0.74, 0, Math.sin(a) * 0.74), V(-Math.cos(a) * 0.07, 1.52, -Math.sin(a) * 0.07), 0.042, 0.045, woodT(PAL.woodGrey, 0.8), undefined, true);
  }
  k.rope([top, V(0, 1.02, 0)], 0.01, C(0.3, 0.28, 0.26));
  const kettle = lathe([[0.0, 0], [0.13, 0.01], [0.185, 0.08], [0.18, 0.17], [0.12, 0.235], [0.05, 0.25], [0.03, 0.285], [0, 0.29]], 16, 0.004, 3);
  paint(kettle, C(0.62, 0.6, 0.62));
  k.add(k.M.iron, kettle, M4(0, 0.74, 0));
  const spout = tube([V(0.15, 0.08, 0), V(0.24, 0.14, 0), V(0.29, 0.22, 0)], [0.036, 0.026, 0.02], { radial: 7, capEnd: true });
  paint(spout, C(0.62, 0.6, 0.62));
  k.add(k.M.iron, spout, M4(0, 0.74, 0));
  k.ao((p) => (Math.hypot(p.x, p.z) < 0.45 && p.y < 0.3 ? 0.7 : 1));
  return done(k, 'campfire', [circ(0, 0, 0.66)], { lights: [light(0, 0.75, 0, 13, 9, 0xff9a4c)], anchors: { flame: V(0, 0.12, 0) } });
}

// =================================================================== dev viewer registry

function showcase(): THREE.Group {
  const g = new THREE.Group();
  const items: Array<[Built, number, number, number?]> = [
    [buildLantern(), -7, 0], [buildSignpost(), -5.6, 0], [buildBench(), -4, 0], [buildBarrel(), -2.6, 0], [buildCrate(2), -1.7, 0],
    [buildPot(0), -0.8, 0], [buildPot(1), -0.1, 0], [buildPot(2), 0.7, 0], [buildWoodpile(), 2.3, 0], [buildBeehive(), 4, 0], [buildScarecrow(), 5.5, 0],
    [buildHaystack(), -6, -3.5], [buildMarketStall(), -2.5, -3.6], [buildCart(), 1.5, -3.6], [buildClothesline(4), 6, -3.6], [buildFlagPole(PAL.heroScarf), 8.6, -1.5],
    [buildFence([[-8, 0, 2.2], [-3, 0, 2.6], [1, 0, 2.2], [4, 0, 3.2]]), 0, 0],
  ];
  let report = '';
  for (const [b, x, z] of items) {
    b.group.position.set(x, 0, z);
    g.add(b.group);
    report += ` ${b.group.name}:${Math.round(b.group.userData.tris ?? 0)}`;
  }
  // eslint-disable-next-line no-console
  console.warn(`[buildings] props tris |${report}`);
  return g;
}

const logTris = (b: Built): Built => {
  // eslint-disable-next-line no-console
  let detail = '';
  b.group.traverse((o) => {
    const me = o as THREE.Mesh;
    if (me.isMesh) detail += ` ${(me.material as THREE.Material).name || '?'}:${Math.round((me.geometry.index ? me.geometry.index.count : me.geometry.attributes.position.count) / 3)}`;
  });
  console.warn(`[buildings] ${b.group.name}: ${Math.round(b.group.userData.tris)} tris, ${b.group.children.length} meshes |${detail}`);
  return b;
};

export const DEV: Record<string, () => THREE.Object3D | Built> = {
  camp: () => { const g = new THREE.Group(); const t = buildTent().group, f = buildCampfire().group; t.position.set(-1.6, 0, -0.4); t.rotation.y = 0.5; f.position.set(1.3, 0, 0.8); g.add(t, f); return g; },
  elder: () => logTris(buildHouse('elder')),
  bakery: () => logTris(buildHouse('bakery')),
  workshop: () => logTris(buildHouse('workshop')),
  mill: () => logTris(buildHouse('mill')),
  well: () => logTris(buildWell()),
  bridge: () => logTris(buildBridge(7)),
  pier: () => logTris(buildPier(6)),
  lantern: () => buildLantern(),
  stall: () => logTris(buildMarketStall()),
  cart: () => logTris(buildCart()),
  flag: () => buildFlagPole(PAL.heroScarf),
  clothesline: () => buildClothesline(4.5),
  props: () => showcase(),
};
