// Ancient ruins kit: the forgotten nature shrine on the northern plateau.
// Pale teal-grey carved stone, chipped ashlar blocks, fluted drums, moss cushions, ivy and dormant runes
// that wake up when the Heartspring is restored. Everything is generated in local space
// (origin on the ground, +Z = front, 1 unit = 1 m) and merged per material.
import * as THREE from 'three';
import { Batch, softBox, wobble, warp, blob, tube, lathe, paint, shade, card, setAux, M4 } from '../core/geo';
import { Rng, clamp, lerp, smoothstep, fbm2, vnoise2 } from '../core/noise';
import { mats, surfMat, G } from '../art/materials';
import { textures, plantUV, leafUV } from '../art/textures';
import { PAL } from '../art/style';
import type { Built, Collider, PointLightDef } from './types';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- materials

let _moss: THREE.MeshStandardMaterial | null = null;
/** Fuzzy moss cushions (grass texture, tinted by vertex colour). */
function mossMat(): THREE.MeshStandardMaterial {
  if (!_moss) _moss = surfMat({ tex: textures().rock, scale: 0.9, rough: 1, roughVar: 0.1, bump: 2.4, moss: 1.0, mossColor: 0x56733a });
  return _moss;
}

interface RuinMats { stone: THREE.MeshStandardMaterial; mossy: THREE.MeshStandardMaterial }
let _rs: RuinMats | null = null;
/**
 * The kit's two stone materials (same weathered-masonry texture as mats().ruin, but with moss tuned for
 * architecture: `stone` keeps flat tops mostly bare with a few lichen patches, `mossy` is half overgrown).
 * Exported so the world can retune moss amount / colour globally.
 */
export function ruinMats(): RuinMats {
  if (!_rs) {
    const T = textures();
    _rs = {
      stone: surfMat({ tex: T.ruin, scale: 0.36, rough: 0.93, roughVar: 0.3, bump: 2.4, moss: 0.012, mossColor: 0x4f6d3c }),
      mossy: surfMat({ tex: T.ruin, scale: 0.36, rough: 0.93, roughVar: 0.3, bump: 2.4, moss: 0.16, mossColor: 0x4a6a38 }),
    };
  }
  return _rs;
}
const RS = ruinMats;

function runeBase(intensity: number): THREE.MeshStandardMaterial {
  const T = textures();
  const m = new THREE.MeshStandardMaterial({
    map: T.runes,
    color: 0x1d2826,
    emissive: PAL.rune,
    emissiveMap: T.runes,
    emissiveIntensity: intensity,
    transparent: true,
    depthWrite: false,
    roughness: 0.95,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    envMapIntensity: 0,
  });
  m.userData.isRune = true;
  return m;
}

let _deco: THREE.MeshStandardMaterial | null = null;
/** Decorative carved runes: dark grooves while the world is dormant, softly glowing once G.uRestore → 1. */
function decoRune(): THREE.MeshStandardMaterial {
  if (_deco) return _deco;
  const m = runeBase(2.4);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRestore = G.uRestore;
    sh.uniforms.uTime = G.uTime;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRestore; uniform float uTime;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(0.04, 1.0, uRestore) * (0.86 + 0.14 * sin(uTime * 1.7));');
  };
  m.customProgramCacheKey = () => 'ruinDecoRune';
  _deco = m;
  return m;
}
/** Individually controlled rune (own material instance; drive emissiveIntensity). */
const litRune = (intensity = 0) => runeBase(intensity);

/** Glowing solid (crystal cores, embers). */
function glowMat(color: number, intensity = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x1b2422, emissive: color, emissiveIntensity: intensity, roughness: 0.5, vertexColors: true, envMapIntensity: 0.3 });
}

// ---------------------------------------------------------------- geometry helpers

function stoneTint(rng: Rng, k = 1): THREE.Color {
  const b = rng.range(0.86, 1.1) * k;
  const t = rng.next();
  if (t < 0.55) return new THREE.Color(b * 0.97, b * 1.0, b * 0.99); // teal-grey
  if (t < 0.75) return new THREE.Color(b * 1.03, b * 1.0, b * 0.94); // warm lichen
  if (t < 0.9) return new THREE.Color(b * 0.84, b * 0.88, b * 0.9); // damp
  return new THREE.Color(b * 1.08, b * 1.08, b * 1.04); // bleached
}

/** Knock flat chips off a mesh (projects vertices beyond random planes onto them). */
function chisel(g: THREE.BufferGeometry, rng: Rng, n: number, size: number) {
  const pos = g.attributes.position;
  const dir = V3(), p = V3();
  for (let k = 0; k < n; k++) {
    dir.set(rng.sign() * rng.range(0.5, 1), rng.sign() * rng.range(0.25, 1), rng.sign() * rng.range(0.5, 1)).normalize();
    let M = -1e9;
    for (let i = 0; i < pos.count; i++) M = Math.max(M, p.fromBufferAttribute(pos, i).dot(dir));
    const cut = M - size * rng.range(0.6, 1.3);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const d = p.dot(dir) - cut;
      if (d > 0) {
        p.addScaledVector(dir, -d * 0.96);
        pos.setXYZ(i, p.x, p.y, p.z);
      }
    }
  }
  if (n > 0) g.computeVertexNormals();
}

interface BlockOpts { bevel?: number; seg?: number; chips?: number; rough?: number; tint?: THREE.Color; chipSize?: number }
/** A hand-cut, weathered ashlar block centred on the origin. */
function block(w: number, h: number, d: number, rng: Rng, o: BlockOpts = {}): THREE.BufferGeometry {
  const m = Math.min(w, h, d);
  const g = softBox(w, h, d, o.bevel ?? clamp(m * 0.1, 0.018, 0.07), o.seg ?? 1);
  const s = rng.int(0, 9999);
  const rough = o.rough ?? 1;
  if (rough > 0) {
    wobble(g, (0.008 + m * 0.014) * rough, 1.3, s);
    warp(g, (0.008 + m * 0.012) * rough, 0.6, s + 3);
  }
  chisel(g, rng, o.chips ?? (rng.chance(0.55) ? 1 : 0), o.chipSize ?? m * 0.24);
  paint(g, o.tint ?? stoneTint(rng));
  return g;
}

/** Scale x/z along height (pylons, obelisks). */
function taper(g: THREE.BufferGeometry, y0: number, y1: number, s0: number, s1: number, zToo = true) {
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const s = lerp(s0, s1, clamp((pos.getY(i) - y0) / (y1 - y0)));
    pos.setX(i, pos.getX(i) * s);
    if (zToo) pos.setZ(i, pos.getZ(i) * s);
  }
  g.computeVertexNormals();
  return g;
}

/** Baked ground-contact / stacking occlusion by height. */
function ao(g: THREE.BufferGeometry, y0 = 0, range = 0.5, min = 0.6) {
  return shade(g, (p) => lerp(min, 1, smoothstep(y0, y0 + range, p.y)));
}

interface DrumOpts { flutes?: number; depth?: number; radial?: number; jag?: number; capBottom?: boolean; r1?: number; noCap?: boolean }
/** Cylinder drum (y 0..h) with optional flutes and a jagged fractured top. */
function drum(r: number, h: number, rng: Rng, o: DrumOpts = {}): THREE.BufferGeometry {
  const fl = o.flutes ?? 0, depth = o.depth ?? 0.07;
  const radial = o.radial ?? (fl > 0 ? fl * 4 : 18);
  const jag = o.jag ?? 0;
  const r1 = o.r1 ?? r;
  const ch = Math.min(0.035, h * 0.2);
  const rows: Array<[number, number]> = [[0, 0.955], [ch, 1], [h - ch, 1], [h, 0.955]];
  const P: number[] = [], I: number[] = [], F: number[] = [];
  const ph = rng.range(0, TAU), ph2 = rng.range(0, TAU);
  const jagAt = (a: number) => (jag > 0 ? jag * (0.5 + 0.32 * Math.sin(a + ph) + 0.18 * Math.sin(a * 3 + ph2)) : 0);
  for (let k = 0; k < rows.length; k++) {
    const [y, s] = rows[k];
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU;
      const f = fl > 0 ? Math.pow(0.5 - 0.5 * Math.cos(a * fl), 0.8) : 0;
      const rr = lerp(r, r1, y / h) * s * (1 - depth * f);
      let yy = y;
      if (k >= 2 && jag > 0) yy = y - h * jagAt(a) - (k === 3 ? 0 : 0.0) + (k === 3 ? rng.range(-0.03, 0.03) : 0);
      P.push(Math.sin(a) * rr, yy, Math.cos(a) * rr);
      F.push(1 - 0.34 * f);
    }
  }
  for (let k = 0; k < rows.length - 1; k++)
    for (let j = 0; j < radial; j++) {
      const a = k * radial + j, b = k * radial + ((j + 1) % radial), c = a + radial, d = b + radial;
      I.push(a, b, c, b, d, c);
    }
  if (!o.noCap) {
    // top: one inner ring (rough when fractured) + centre
    const top = (rows.length - 1) * radial;
    const inner = P.length / 3;
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU;
      const yy = h - h * jagAt(a) * rng.range(0.7, 1.25) + (jag > 0 ? rng.range(-0.05, 0.05) : 0);
      P.push(Math.sin(a) * r1 * 0.5, yy, Math.cos(a) * r1 * 0.5);
    }
    const c = P.length / 3;
    P.push(0, h - h * jag * rng.range(0.4, 0.75), 0);
    for (let j = 0; j < radial; j++) {
      const j1 = (j + 1) % radial;
      I.push(top + j, top + j1, inner + j, top + j1, inner + j1, inner + j);
      I.push(inner + j, inner + j1, c);
    }
  }
  if (o.capBottom) {
    const c = P.length / 3;
    P.push(0, 0, 0);
    for (let j = 0; j < radial; j++) I.push(c, (j + 1) % radial, j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  g.userData.flute = F;
  return g;
}
/** Tint a drum, darkening the flute channels (carved read from far away). */
function paintDrum(g: THREE.BufferGeometry, tint: THREE.Color) {
  const F = g.userData.flute as number[];
  return paint(g, (_p, _n, o, i) => o.copy(tint).multiplyScalar(i < F.length ? F[i] : 0.9));
}

/** Curved masonry block following a circle of radius rMid, centred on angle 0 (+Z). y from 0..h. */
function arcBlock(rMid: number, depth: number, arc: number, h: number, rng: Rng, o: BlockOpts = {}): THREE.BufferGeometry {
  const g = block(arc * rMid, h, depth, rng, { seg: 2, ...o });
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i) / rMid, rad = rMid + pos.getZ(i);
    pos.setXYZ(i, Math.sin(a) * rad, pos.getY(i) + h / 2, Math.cos(a) * rad);
  }
  g.computeVertexNormals();
  return g;
}

/** Thin paving slab on an annulus sector, bevelled, top at y = h. */
function tileGeo(r0: number, r1: number, a0: number, a1: number, h: number, n: number, rng: Rng): THREE.BufferGeometry {
  const per: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) per.push([lerp(a0, a1, i / n), r1 + rng.range(-0.02, 0.02)]);
  for (let i = 0; i <= n; i++) per.push([lerp(a1, a0, i / n), r0 + rng.range(-0.02, 0.02)]);
  const m = per.length;
  const cA = (a0 + a1) / 2, cR = (r0 + r1) / 2;
  const bev = 0.05;
  const ka = 1 - bev / Math.max(0.08, (cR * Math.abs(a1 - a0)) / 2), kr = 1 - bev / Math.max(0.08, (r1 - r0) / 2);
  const P: number[] = [], I: number[] = [];
  const tiltA = rng.range(-0.015, 0.015), tiltR = rng.range(-0.015, 0.015);
  const topY = (a: number, r: number) => h + (a - cA) * cR * tiltA + (r - cR) * tiltR;
  for (const [a, r] of per) {
    const ai = cA + (a - cA) * ka, ri = cR + (r - cR) * kr;
    P.push(Math.sin(ai) * ri, topY(ai, ri), Math.cos(ai) * ri);
  }
  for (const [a, r] of per) P.push(Math.sin(a) * r, topY(a, r) - 0.018, Math.cos(a) * r);
  for (const [a, r] of per) {
    const ao2 = cA + (a - cA) * 1.01, ro = cR + (r - cR) * 1.03;
    P.push(Math.sin(ao2) * ro, -0.03, Math.cos(ao2) * ro);
  }
  for (let i = 0; i < n; i++) I.push(i, i + 1, m - 2 - i, i, m - 2 - i, m - 1 - i);
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    I.push(i, m + i, m + j, i, m + j, j);
    I.push(m + i, 2 * m + i, 2 * m + j, m + i, 2 * m + j, m + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  const c = stoneTint(rng, rng.range(0.9, 1.04));
  paint(g, (p, _n, out) => out.copy(c).multiplyScalar(p.y < 0 ? 0.45 : 1));
  return g;
}

/** Quad carrying one rune glyph (faces +Z, upright). Optionally wrapped around a cylinder of radius curveR. */
function runeQuad(glyph: number, size: number, curveR = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(size, size, curveR > 0 ? 6 : 1, 1);
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (glyph + 0.03 + uv.getX(i) * 0.94) / 4, 0.75 + (0.03 + uv.getY(i) * 0.94) * 0.25);
  if (curveR > 0) {
    for (let i = 0; i < pos.count; i++) {
      const a = pos.getX(i) / curveR;
      pos.setXYZ(i, Math.sin(a) * curveR, pos.getY(i), Math.cos(a) * curveR - curveR);
    }
    g.computeVertexNormals();
  }
  return g;
}
/** Rune lying flat on the ground / a top face (glyph top toward -Z). */
const runeFlat = (glyph: number, size: number) => runeQuad(glyph, size).rotateX(-Math.PI / 2);

const _basis = new THREE.Matrix4();
function basisM(o: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, s = 1): THREE.Matrix4 {
  return _basis.clone().makeBasis(x.clone().multiplyScalar(s), y.clone().multiplyScalar(s), z.clone().multiplyScalar(s)).setPosition(o);
}
function setNormals(g: THREE.BufferGeometry, n: THREE.Vector3) {
  const nor = g.attributes.normal;
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, n.x, n.y, n.z);
}

const IVY_TINTS = [PAL.oakMid, PAL.mossDeep, PAL.oakDark, PAL.pineLight, PAL.moss];
/**
 * Ivy creeping over a surface patch. `origin` is the patch centre, `right`/`up` span it, `out` is the
 * surface normal. Leaves get soft up-biased normals so they catch light like the rest of the foliage.
 */
function ivy(b: Batch, rng: Rng, origin: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, out: THREE.Vector3, w: number, h: number, n: number, size = 0.26) {
  size *= 0.72;
  n = Math.round(n * 1.5);
  const [u0, v0, u1, v1] = plantUV('ivy');
  const nrm = out.clone().multiplyScalar(0.55).add(V3(0, 0.8, 0)).normalize();
  const cx = rng.range(-0.3, 0.3) * w, cy = rng.range(-0.2, 0.2) * h;
  for (let i = 0; i < n; i++) {
    // cluster toward a wandering centre so it reads as a vine mass, not confetti
    const px = clamp(cx + rng.gauss() * w * 0.33, -w / 2, w / 2), py = clamp(cy + rng.gauss() * h * 0.33, -h / 2, h / 2);
    const s = size * rng.range(0.7, 1.35);
    const g = card(s, s, u0, v0, u1, v1, 1, 0, true);
    const rot = rng.range(0, TAU);
    const xa = right.clone().multiplyScalar(Math.cos(rot)).addScaledVector(up, Math.sin(rot));
    const ya = up.clone().multiplyScalar(Math.cos(rot)).addScaledVector(right, -Math.sin(rot));
    // tilt leaf slightly off the surface
    const tilt = rng.range(0.15, 0.5);
    const yb = ya.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(out, Math.sin(tilt));
    const zb = new THREE.Vector3().crossVectors(xa, yb).normalize();
    const pos = origin.clone().addScaledVector(right, px).addScaledVector(up, py).addScaledVector(out, rng.range(0.02, 0.07));
    g.applyMatrix4(basisM(pos, xa, yb, zb));
    setNormals(g, nrm);
    const c = new THREE.Color(rng.pick(IVY_TINTS)).multiplyScalar(rng.range(0.55, 0.95));
    paint(g, c);
    setAux(g, [0.1, rng.next()]);
    b.add(mats().plant, g);
  }
}

/** Hanging vine strands (leaf atlas cell 3), attached at `top`, facing `out`. */
function strands(b: Batch, rng: Rng, top: THREE.Vector3, along: THREE.Vector3, out: THREE.Vector3, span: number, n: number, len = 1.1) {
  const [u0, v0, u1, v1] = leafUV(3);
  for (let i = 0; i < n; i++) {
    const L = len * rng.range(0.6, 1.25), W = L * 0.5;
    const g = card(W, L, u0, v0, u1, v1, 3, 0, true);
    g.translate(0, -L, 0);
    setAux(g, (p) => [clamp(-p.y / L) * 0.4, rng.next() * 0.1 + i * 0.37]);
    const ry = rng.range(-0.5, 0.5);
    const xa = along.clone().multiplyScalar(Math.cos(ry)).addScaledVector(out, Math.sin(ry));
    const za = out.clone().multiplyScalar(Math.cos(ry)).addScaledVector(along, -Math.sin(ry));
    const pos = top.clone().addScaledVector(along, rng.range(-0.5, 0.5) * span).addScaledVector(out, rng.range(0.03, 0.1));
    pos.y += rng.range(-0.05, 0.05);
    g.applyMatrix4(basisM(pos, xa, V3(0, 1, 0), za));
    setNormals(g, out.clone().multiplyScalar(0.6).add(V3(0, 0.7, 0)).normalize());
    const c = new THREE.Color(rng.pick([PAL.willow, PAL.oakMid, PAL.moss, PAL.mossDeep])).multiplyScalar(rng.range(0.55, 0.8));
    paint(g, (p, _n, o) => o.copy(c).multiplyScalar(lerp(0.75, 1.05, clamp((top.y - p.y) / L))));
    b.add(mats().leaf, g);
  }
}

/** Soft moss cushion sitting on a top surface. */
function mossPad(b: Batch, rng: Rng, x: number, y: number, z: number, r: number) {
  const n = rng.int(3, 4);
  for (let k = 0; k < n; k++) {
    const rr = r * (k === 0 ? 0.9 : rng.range(0.45, 0.7));
    const g = blob(rr, 2, rng.range(0.85, 1.3), rng.range(0.3, 0.44), rng.range(0.85, 1.3));
    wobble(g, rr * 0.1, 1.6 / rr, rng.int(0, 999), 2);
    const c = new THREE.Color(rng.pick([0xa9b78a, 0x9fb086, 0x98a98a, 0xb0b584])).multiplyScalar(rng.range(0.9, 1.05));
    paint(g, (p, _n, o) => o.copy(c).multiplyScalar(lerp(0.78, 1.05, clamp(p.y / (rr * 0.25) * 0.5 + 0.5))));
    g.rotateY(rng.range(0, TAU));
    const a = rng.range(0, TAU), d = k === 0 ? 0 : r * rng.range(0.6, 1.0);
    g.translate(x + Math.sin(a) * d, y - rr * 0.04, z + Math.cos(a) * d);
    b.add(mossMat(), g);
  }
}

/** Place a geometry (apply matrix, optional height AO) into the batch. */
function put(b: Batch, mat: THREE.Material, g: THREE.BufferGeometry, m?: THREE.Matrix4, aoY?: number, aoRange = 0.5, aoMin = 0.62) {
  if (m) g.applyMatrix4(m);
  if (aoY !== undefined) ao(g, aoY, aoRange, aoMin);
  b.add(mat, g);
}

function finish(b: Batch, name: string): THREE.Group {
  const group = b.build({ name });
  const M = mats();
  for (const ch of group.children) {
    const mesh = ch as THREE.Mesh;
    const mat = mesh.material as THREE.Material;
    if (mat.userData.isRune) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 2;
    } else if (mat === M.plant) mesh.customDepthMaterial = M.plantDepth;
    else if (mat === M.leaf) mesh.customDepthMaterial = M.leafDepth;
  }
  return group;
}

const circle = (x: number, z: number, r: number): Collider => ({ kind: 'circle', x, z, r });
const box = (x: number, z: number, hw: number, hd: number, rot = 0): Collider => ({ kind: 'box', x, z, hw, hd, rot });

// ---------------------------------------------------------------- column

export function buildColumn(height: number, broken: boolean, seed: number): Built {
  const rng = new Rng(seed * 7919 + 13);
  const M = mats();
  const b = new Batch();
  const colliders: Collider[] = [circle(0, 0, 0.7)];
  const r = 0.46;
  // plinth
  put(b, RS().mossy, block(1.4, 0.3, 1.4, rng, { chips: 2 }), M4(0, 0.15, 0, rng.range(-0.05, 0.05)), 0, 0.3, 0.55);
  put(b, RS().stone, block(1.16, 0.2, 1.16, rng, { chips: 1 }), M4(0, 0.4, 0, rng.range(-0.06, 0.06)));
  put(b, RS().stone, paint(drum(r * 1.3, 0.17, rng, { radial: 20 }), stoneTint(rng)), M4(0, 0.5, 0));
  let y = 0.66;
  const total = broken ? clamp(height * rng.range(0.38, 0.62), 1.2, height) : height;
  const capH = broken ? 0 : 0.58;
  const shaftH = Math.max(0.6, total - y - capH);
  const nd = Math.max(2, Math.round(shaftH / 0.72));
  const dh = shaftH / nd;
  let topY = y;
  for (let i = 0; i < nd; i++) {
    const last = i === nd - 1;
    const rr = r * (1 - 0.1 * (y - 0.66) / Math.max(1, height));
    const g = drum(rr, dh - 0.012, rng, { flutes: 12, depth: 0.11, jag: broken && last ? rng.range(0.35, 0.6) : 0, r1: rr * (1 - 0.1 * dh / Math.max(1, height)) });
    wobble(g, 0.008, 1.5, rng.int(0, 999));
    paintDrum(g, stoneTint(rng));
    shade(g, (p) => lerp(0.8, 1, smoothstep(0, 0.1, Math.min(p.y, dh - p.y))));
    put(b, i === 0 || (broken && last) ? RS().mossy : RS().stone, g, M4(rng.range(-0.018, 0.018), y, rng.range(-0.018, 0.018), rng.range(0, TAU), 1, rng.range(-0.008, 0.008)));
    y += dh;
    topY = y;
  }
  if (!broken) {
    // capital: flaring echinus + square abacus
    const ech = lathe([[r * 0.95, 0], [r * 1.02, 0.03], [r * 1.02, 0.07], [r * 0.97, 0.1], [r * 1.1, 0.18], [r * 1.34, 0.3], [r * 1.38, 0.36], [0.001, 0.36]], 24, 0.01, seed);
    paint(ech, stoneTint(rng));
    put(b, RS().stone, ech, M4(0, y, 0));
    put(b, RS().mossy, block(1.1, 0.24, 1.1, rng, { chips: 2, chipSize: 0.2 }), M4(0, y + 0.36 + 0.11, 0, rng.range(-0.08, 0.08)));
    topY = y + 0.58;
    if (rng.chance(0.6)) mossPad(b, rng, rng.range(-0.3, 0.3), topY - 0.02, rng.range(-0.3, 0.3), rng.range(0.22, 0.34));
    if (rng.chance(0.5)) strands(b, rng, V3(0, topY - 0.1, 0.6), V3(1, 0, 0), V3(0, 0, 1), 0.9, 2, 0.9);
  } else {
    // fallen drum + shards
    const a = rng.range(0, TAU), d = rng.range(1.15, 1.6);
    const fx = Math.sin(a) * d, fz = Math.cos(a) * d;
    const fd = drum(r * 0.98, 0.7, rng, { flutes: 12, depth: 0.1, jag: 0.25, capBottom: true });
    paintDrum(fd, stoneTint(rng, 0.95));
    fd.translate(0, -0.35, 0);
    fd.applyMatrix4(M4(fx, r * 0.72, fz, rng.range(0, TAU), 1, 0, Math.PI / 2 + rng.range(-0.12, 0.12)));
    ao(fd, 0, 0.35, 0.55);
    b.add(RS().mossy, fd);
    colliders.push(circle(fx, fz, 0.48));
    for (let i = 0; i < 3; i++) {
      const s = rng.range(0.14, 0.3);
      const sa = a + rng.range(-1.2, 1.2), sd = rng.range(0.75, 1.5);
      put(b, RS().stone, block(s * 1.3, s, s, rng, { chips: 2, chipSize: s * 0.45 }), M4(Math.sin(sa) * sd, s * 0.3, Math.cos(sa) * sd, rng.range(0, TAU), 1, rng.range(-0.4, 0.4), rng.range(-0.4, 0.4)), 0, 0.2, 0.6);
    }
    mossPad(b, rng, 0.05, topY - dh * 0.45, 0, 0.28);
  }
  if (rng.chance(0.65)) {
    const a = rng.range(0, TAU);
    const out = V3(Math.sin(a), 0, Math.cos(a)), right = V3(Math.cos(a), 0, -Math.sin(a));
    ivy(b, rng, out.clone().multiplyScalar(r * 0.96).setY(0.66 + shaftH * rng.range(0.15, 0.4)), right, V3(0, 1, 0), out, 0.5, Math.min(1.4, shaftH * 0.7), 14, 0.22);
  }
  return { group: finish(b, 'ruinColumn'), colliders, footprint: { hw: 0.65, hd: 0.65 } };
}

// ---------------------------------------------------------------- arch

export function buildArch(width: number, height: number, seed: number): Built {
  const rng = new Rng(seed * 104729 + 7);
  const M = mats();
  const b = new Batch();
  const pw = 0.86, pd = 0.95, vh = 0.56; // pier width/depth, voussoir radial depth
  const rIn = width / 2;
  const spring = Math.max(0.9, height - vh - rIn);
  const px = rIn + pw / 2;
  const collapsed = seed % 3 === 0;
  const colliders: Collider[] = [box(-px, 0, pw / 2 + 0.04, pd / 2 + 0.04), box(px, 0, pw / 2 + 0.04, pd / 2 + 0.04)];
  const rune = litRune(0);
  // piers
  for (const s of [-1, 1]) {
    put(b, RS().mossy, block(pw + 0.3, 0.3, pd + 0.3, rng, { chips: 2 }), M4(s * px, 0.15, 0), 0, 0.3, 0.55);
    let y = 0.3;
    const n = Math.max(1, Math.round((spring - 0.3 - 0.22) / 0.55));
    const bh = (spring - 0.3 - 0.22) / n;
    for (let i = 0; i < n; i++) {
      put(b, RS().stone, block(pw - rng.range(0, 0.05), bh - 0.012, pd - rng.range(0, 0.05), rng, { chips: rng.int(0, 2) }), M4(s * px + rng.range(-0.02, 0.02), y + bh / 2, rng.range(-0.02, 0.02), rng.range(-0.03, 0.03)), i === 0 ? 0.3 : undefined, 0.3, 0.75);
      y += bh;
    }
    put(b, RS().stone, block(pw + 0.16, 0.2, pd + 0.14, rng, { chips: 1 }), M4(s * px, spring - 0.11, 0));
    put(b, decoRune(), runeQuad(seed % 3, 0.36), M4(s * px, 0.3 + (spring - 0.5) * 0.55, pd / 2 + 0.03));
  }
  // voussoirs
  const nv = Math.max(7, Math.round((Math.PI * (rIn + vh / 2)) / 0.5) | 1);
  const rMid = rIn + vh / 2;
  const key = (nv - 1) / 2;
  const fallFrom = collapsed ? key : 999; // the crown has fallen, the haunches still stand
  const fallTo = collapsed ? key + (nv >= 9 ? 2 : 1) : -1;
  let fallen = 0;
  for (let i = 0; i < nv; i++) {
    const a = Math.PI - ((i + 0.5) / nv) * Math.PI; // from left (π) to right (0)
    const isKey = i === key;
    const h = isKey ? vh + 0.2 : vh;
    const w = ((Math.PI * rMid) / nv) * 0.965;
    const g = block(w, h, isKey ? pd + 0.14 : pd - rng.range(0, 0.06), rng, { chips: rng.int(0, 1), seg: 1 });
    taper(g, -h / 2, h / 2, (rMid - h / 2) / rMid, (rMid + h / 2) / rMid, false);
    if (i >= fallFrom && i <= fallTo) {
      // lies on the ground under / in front of the arch
      const fx = rng.range(-0.2, rIn + 0.6), fz = rng.range(0.5, 1.9) * (rng.chance(0.75) ? 1 : -1);
      g.applyMatrix4(M4(fx, h * 0.36, fz, rng.range(0, TAU), 1, rng.range(-0.25, 0.25), rng.range(-0.3, 0.3)));
      ao(g, 0, 0.3, 0.55);
      b.add(RS().mossy, g);
      if (isKey) {
        const q = runeFlat(3, 0.42);
        put(b, rune, q, M4(fx, h * 0.36 + (pd + 0.14) / 2 * 0 + h / 2 + 0.02, fz, rng.range(-0.4, 0.4)));
      }
      if (fallen++ % 2 === 0) colliders.push(circle(fx, fz, 0.4));
      continue;
    }
    const cx = Math.cos(a) * (rMid + (isKey ? 0.06 : 0)), cy = spring + Math.sin(a) * (rMid + (isKey ? 0.06 : 0));
    g.applyMatrix4(new THREE.Matrix4().compose(V3(cx, cy, isKey ? 0.04 : rng.range(-0.02, 0.02)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a - Math.PI / 2 + rng.range(-0.015, 0.015))), V3(1, 1, 1)));
    b.add(i % 3 === 1 || isKey ? RS().mossy : RS().stone, g);
    if (isKey) put(b, rune, runeQuad(3, 0.5), M4(0, cy, (pd + 0.14) / 2 + 0.07));
  }
  // weathering
  if (!collapsed || fallFrom > key) mossPad(b, rng, rng.range(-0.3, 0.3), spring + rIn + vh + 0.16, 0, 0.3);
  mossPad(b, rng, -px + rng.range(-0.1, 0.1), spring + 0.0 + 0.02, pd * 0.3, 0.2);
  ivy(b, rng, V3(-px, spring * 0.55, pd / 2), V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1), pw * 0.9, spring * 0.8, 16, 0.24);
  strands(b, rng, V3(-rIn * 0.45, spring + rIn * 0.84, pd / 2 - 0.05), V3(1, 0, 0), V3(0, 0, 1), rIn * 0.6, 3, Math.min(1.3, rIn * 0.8));
  const group = finish(b, 'ruinArch');
  group.userData.setLit = (t: number) => (rune.emissiveIntensity = t * 3.2);
  return { group, colliders, footprint: { hw: px + pw / 2, hd: pd / 2 }, anchors: { key: V3(0, spring + rIn + vh / 2, pd / 2) } };
}

// ---------------------------------------------------------------- wall

export function buildWall(length: number, height: number, seed: number, ruinAmount: number): Built {
  const rng = new Rng(seed * 6151 + 3);
  const M = mats();
  const b = new Batch();
  const thick = 0.72;
  const nc = Math.max(2, Math.round(height / 0.46));
  const ch = height / nc;
  const bandC = nc >= 4 ? Math.round(nc * 0.5) : -1;
  // crumbling skyline
  const ph = rng.range(0, 100);
  const topAt = (x: number) => {
    const n = fbm2(x * 0.55 + ph, seed * 0.37, 3, seed);
    const dip = smoothstep(0.5, 0.2, Math.abs(((x / length + 0.5 + ph * 0.13) % 1) - 0.5)) * 0.0;
    const ends = 1 - smoothstep(length / 2 - 1.2, length / 2, Math.abs(x)) * 0.5 * ruinAmount;
    return Math.max(ch * 2, height * (1 - ruinAmount * (0.12 + 1.15 * smoothstep(0.32, 0.78, n)) - dip) * ends);
  };
  // window slits (light passes through)
  const windows: Array<[number, number, number, number]> = [];
  if (height >= 2.0) {
    const nw = Math.max(1, Math.round(length / 4.5));
    for (let i = 0; i < nw; i++) {
      const wx = (-0.5 + (i + 0.5) / nw) * length + rng.range(-0.5, 0.5);
      const y0 = ch * (bandC >= 0 ? bandC + 1 : 2);
      windows.push([wx - 0.3, wx + 0.3, y0, y0 + ch * 2]);
    }
  }
  let lastTopBlock: Array<[number, number, number]> = [];
  for (let c = 0; c < nc; c++) {
    const y = c * ch;
    const band = c === bandC;
    let x = -length / 2 - (c % 2 ? rng.range(0.25, 0.5) : 0);
    let sinceRune = rng.range(0.4, 1.2);
    while (x < length / 2 - 0.05) {
      let w = band ? rng.range(0.9, 1.5) : rng.range(0.55, 1.2);
      const x0 = Math.max(x, -length / 2), x1 = Math.min(x + w, length / 2);
      x += w;
      w = x1 - x0;
      if (w < 0.22) continue;
      const xc = (x0 + x1) / 2;
      const top = topAt(xc);
      if (y + ch * 0.6 > top) continue;
      if (windows.some((q) => x1 > q[0] + 0.08 && x0 < q[1] - 0.08 && y + ch > q[2] + 0.05 && y < q[3] - 0.05 && !band)) {
        // split around the slit instead of dropping the whole block
        continue;
      }
      const exposed = y + ch * 1.6 > top;
      const d = thick + (band ? 0.1 : rng.range(-0.05, 0.03));
      const g = block(w - 0.014, ch - 0.012, d, rng, { chips: exposed ? rng.int(1, 3) : rng.chance(0.3) ? 1 : 0, chipSize: exposed ? 0.16 : 0.1, tint: band ? stoneTint(rng, 1.08) : undefined });
      const tilt = exposed ? rng.range(-0.03, 0.03) : 0;
      put(b, exposed || c === 0 ? RS().mossy : RS().stone, g, M4(xc, y + ch / 2, rng.range(-0.025, 0.025), rng.range(-0.012, 0.012), 1, 0, tilt), c === 0 ? 0 : undefined, 0.4, 0.6);
      if (exposed) lastTopBlock.push([xc, y + ch, w]);
      if (band) {
        sinceRune += w;
        if (sinceRune > 1.7 && w > 0.7) {
          sinceRune = 0;
          put(b, decoRune(), runeQuad(rng.int(0, 2), Math.min(0.34, ch * 0.78)), M4(xc, y + ch / 2, d / 2 + 0.035));
        }
      }
    }
  }
  // window frames: lintel + sill stones so the slits read as deliberate openings
  for (const q of windows) {
    const xc = (q[0] + q[1]) / 2;
    if (topAt(xc) < q[3] + ch * 0.5) continue;
    put(b, RS().stone, block(1.0, 0.16, thick + 0.12, rng, { chips: 1 }), M4(xc, q[3] + 0.02, 0));
    put(b, RS().stone, block(0.8, 0.12, thick + 0.14, rng, {}), M4(xc, q[2] - 0.03, 0));
  }
  // loose stones + moss + vines on the broken top
  for (const [tx, ty, tw] of lastTopBlock) {
    if (rng.chance(0.3)) {
      const s = rng.range(0.16, 0.3);
      put(b, RS().mossy, block(s * 1.4, s, s * 1.1, rng, { chips: 2, chipSize: s * 0.4 }), M4(tx + rng.range(-0.2, 0.2) * tw, ty + s * 0.42, rng.range(-0.15, 0.15), rng.range(0, TAU), 1, rng.range(-0.2, 0.2)));
    }
    if (rng.chance(0.45)) mossPad(b, rng, tx + rng.range(-0.3, 0.3) * tw, ty - 0.02, rng.range(-0.2, 0.2), rng.range(0.16, 0.3));
    if (rng.chance(0.22)) strands(b, rng, V3(tx, ty - 0.04, thick / 2 - 0.02), V3(1, 0, 0), V3(0, 0, 1), tw * 0.8, 2, Math.min(1.2, ty * 0.5));
  }
  const nIvy = Math.max(1, Math.round(length / 3.5));
  for (let i = 0; i < nIvy; i++) {
    const ix = rng.range(-0.45, 0.45) * length;
    const hh = topAt(ix);
    ivy(b, rng, V3(ix, hh * 0.55, thick / 2 + 0.01), V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1), rng.range(0.9, 1.6), hh * 0.85, 22, 0.24);
  }
  // rubble at the foot
  for (let i = 0; i < Math.round(length * 0.7 * ruinAmount + 1); i++) {
    const s = rng.range(0.16, 0.42);
    put(b, RS().mossy, block(s * rng.range(1.1, 1.7), s, s * rng.range(0.8, 1.2), rng, { chips: 2, chipSize: s * 0.4 }), M4(rng.range(-0.5, 0.5) * length, s * 0.3, rng.sign() * rng.range(0.55, 1.1), rng.range(0, TAU), 1, rng.range(-0.3, 0.3), rng.range(-0.3, 0.3)), 0, 0.25, 0.55);
  }
  return { group: finish(b, 'ruinWall'), colliders: [box(0, 0, length / 2, thick / 2 + 0.06)], footprint: { hw: length / 2, hd: thick / 2 + 0.1 } };
}

// ---------------------------------------------------------------- sanctum gate

export function buildGate(): Built {
  const rng = new Rng(4242);
  const M = mats();
  const b = new Batch();
  const PX = 1.62, PW = 1.32, PD = 1.4, PH = 3.3;
  const runes = [litRune(0), litRune(0), litRune(0)];
  const doorRune = litRune(0.15);
  for (const s of [-1, 1]) {
    // stepped footing
    put(b, RS().mossy, block(PW + 0.42, 0.3, PD + 0.42, rng, { chips: 3, seg: 2 }), M4(s * PX, 0.15, 0), 0, 0.3, 0.5);
    put(b, RS().stone, block(PW + 0.2, 0.22, PD + 0.2, rng, { chips: 1, seg: 2 }), M4(s * PX, 0.41, 0));
    // battered pylon of four great blocks
    let y = 0.52;
    const hs = [0.86, 0.66, 0.72, 0.54];
    hs.forEach((h, i) => {
      const k = 1 - i * 0.035;
      const g = block(PW * k, h - 0.016, PD * k, rng, { seg: 2, chips: i === 3 ? 2 : rng.int(0, 1), chipSize: 0.2 });
      put(b, i === 3 ? RS().mossy : RS().stone, g, M4(s * PX + rng.range(-0.012, 0.012), y + h / 2, rng.range(-0.012, 0.012), rng.range(-0.01, 0.01)), i === 0 ? 0.5 : undefined, 0.4, 0.72);
      y += h;
    });
    // carved front: two pilaster strips, a relief band and a rune panel
    for (const o of [-0.42, 0.42]) put(b, RS().stone, block(0.13, 1.9, 0.09, rng, { rough: 0.5, chips: 0 }), M4(s * PX + o, 1.62, PD / 2 - 0.02));
    put(b, RS().stone, block(PW * 0.96, 0.14, 0.1, rng, { rough: 0.5 }), M4(s * PX, 2.74, PD * 0.47));
    put(b, RS().stone, block(PW * 0.96, 0.12, 0.1, rng, { rough: 0.5 }), M4(s * PX, 0.62, PD * 0.49));
    put(b, RS().stone, block(0.62, 0.74, 0.06, rng, { rough: 0.4, tint: stoneTint(rng, 1.07) }), M4(s * PX, 1.62, PD / 2 - 0.02));
    put(b, decoRune(), runeQuad(s < 0 ? 0 : 1, 0.5), M4(s * PX, 1.62, PD / 2 + 0.035));
    // side buttress stones stepping down (silhouette)
    put(b, RS().mossy, block(0.62, 1.15, PD * 0.8, rng, { chips: 2, seg: 2 }), M4(s * (PX + PW / 2 + 0.26), 0.58, 0), 0, 0.4, 0.55);
    put(b, RS().mossy, block(0.5, 0.5, PD * 0.6, rng, { chips: 2 }), M4(s * (PX + PW / 2 + 0.72), 0.25, 0.05), 0, 0.3, 0.55);
  }
  // lintel: three blocks, the centre one proud
  const LY = PH + 0.36;
  put(b, RS().stone, block(1.62, 0.7, PD - 0.02, rng, { seg: 2, chips: 2, chipSize: 0.2 }), M4(-1.5, LY, 0, 0.01));
  put(b, RS().stone, block(1.62, 0.7, PD - 0.02, rng, { seg: 2, chips: 2, chipSize: 0.2 }), M4(1.5, LY, 0, -0.01));
  put(b, RS().stone, block(1.42, 0.82, PD + 0.12, rng, { seg: 2, chips: 1 }), M4(0, LY + 0.04, 0.02));
  // cornice (crumbling at one end) and a stepped crest so the gate has a silhouette from above
  const cy = LY + 0.35 + 0.1;
  let cx = -2.42;
  while (cx < 2.38) {
    const w = Math.min(rng.range(0.6, 1.0), 2.42 - cx);
    if (w > 0.3 && !(cx > 0.75 && cx + w < 1.85 && rng.chance(0.8))) put(b, RS().mossy, block(w - 0.02, 0.2, PD + 0.18, rng, { chips: rng.int(1, 2), chipSize: 0.12 }), M4(cx + w / 2, cy, 0, rng.range(-0.02, 0.02)));
    cx += w;
  }
  const t1 = cy + 0.1 + 0.17;
  for (const [x, w] of [[-1.15, 1.1], [0, 1.18], [1.12, 1.04]] as Array<[number, number]>) put(b, x === 0 ? RS().stone : RS().mossy, block(w - 0.02, 0.34, PD - 0.3, rng, { chips: rng.int(1, 2), chipSize: 0.14, seg: 2 }), M4(x, t1, -0.02, rng.range(-0.015, 0.015)));
  const t2 = t1 + 0.17 + 0.2;
  put(b, RS().mossy, block(1.5, 0.4, PD - 0.62, rng, { chips: 2, chipSize: 0.15, seg: 2 }), M4(0, t2, -0.04));
  const crest = block(0.74, 0.62, 0.5, rng, { chips: 1, chipSize: 0.1, seg: 2, tint: stoneTint(rng, 1.07) });
  taper(crest, -0.31, 0.31, 1, 0.55);
  put(b, RS().stone, crest, M4(0, t2 + 0.2 + 0.29, -0.04));
  put(b, decoRune(), runeQuad(3, 0.36), M4(0, t2 + 0.2 + 0.24, 0.2, 0, 1, -0.2));
  // finials over the pylons (one snapped off)
  for (const s of [-1, 1]) {
    const fh = s < 0 ? 0.7 : 0.3;
    const fin = block(0.34, fh, 0.34, rng, { chips: s < 0 ? 1 : 3, chipSize: 0.1 });
    taper(fin, -fh / 2, fh / 2, 1, s < 0 ? 0.5 : 0.85);
    put(b, RS().mossy, fin, M4(s * 2.05, cy + 0.1 + fh / 2, 0, 0.2));
  }
  // the three quest runes on the lintel
  [-1.5, 0, 1.5].forEach((x, i) => put(b, runes[i], runeQuad(i, 0.5), M4(x, LY + (i === 1 ? 0.04 : 0), (i === 1 ? PD + 0.12 : PD - 0.02) / 2 + 0.035)));
  // growth
  mossPad(b, rng, -1.75, cy + 0.1, 0.35, 0.26);
  mossPad(b, rng, 0.9, t1 + 0.17, -0.1, 0.24);
  mossPad(b, rng, 2.75, 0.5, 0.2, 0.26);
  ivy(b, rng, V3(-PX - 0.1, 2.2, PD / 2 + 0.01), V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1), 1.2, 2.2, 34, 0.26);
  ivy(b, rng, V3(PX + PW / 2 + 0.02, 1.5, 0), V3(0, 0, -1), V3(0, 1, 0), V3(1, 0, 0), 1.2, 2.4, 26, 0.26);
  strands(b, rng, V3(1.3, PH + 0.04, PD / 2 - 0.05), V3(1, 0, 0), V3(0, 0, 1), 1.4, 4, 1.2);
  strands(b, rng, V3(-2.1, cy + 0.05, PD / 2 + 0.12), V3(1, 0, 0), V3(0, 0, 1), 0.8, 3, 1.5);
  const group = finish(b, 'ruinGate');

  // door leaves (separate so they can sink)
  const leaves: THREE.Object3D[] = [];
  const LW = 0.955, LH = PH - 0.04, LD = 0.3;
  for (const s of [-1, 1]) {
    const lb = new Batch();
    const slab = block(LW, LH, LD, rng, { seg: 3, chips: 1, chipSize: 0.12, tint: new THREE.Color(0.8, 0.86, 0.86) });
    put(lb, RS().stone, slab, M4(0, LH / 2, 0));
    // relief frame
    const fz = LD / 2 - 0.01;
    put(lb, RS().stone, block(LW * 0.9, 0.1, 0.07, rng, { rough: 0.4, chips: 0 }), M4(0, LH - 0.2, fz));
    put(lb, RS().stone, block(LW * 0.9, 0.1, 0.07, rng, { rough: 0.4, chips: 0 }), M4(0, 0.22, fz));
    put(lb, RS().stone, block(0.09, LH - 0.5, 0.07, rng, { rough: 0.4, chips: 0 }), M4(-s * (LW / 2 - 0.09), LH / 2, fz));
    // half of the great ring motif that closes across the seam
    const ringPts: THREE.Vector3[] = [];
    const R = 0.62, cyR = 1.86;
    for (let i = 0; i <= 14; i++) {
      const a = -Math.PI / 2 + (i / 14) * Math.PI; // right half; mirrored for the left leaf
      ringPts.push(V3(s * (-LW / 2 + 0.005 + Math.cos(a) * R), cyR + Math.sin(a) * R, fz + 0.012));
    }
    const ring = tube(ringPts, () => 0.05, { radial: 6 });
    ring.scale(1, 1, 0.6).translate(0, 0, fz * 0.4);
    paint(ring, stoneTint(rng, 1.06));
    lb.add(RS().stone, ring);
    const ring2Pts = ringPts.map((p) => V3(s * (-LW / 2 + 0.005) + (p.x - s * (-LW / 2 + 0.005)) * 0.55, cyR + (p.y - cyR) * 0.55, p.z));
    const ring2 = tube(ring2Pts, () => 0.035, { radial: 6 });
    ring2.scale(1, 1, 0.6).translate(0, 0, fz * 0.4);
    paint(ring2, stoneTint(rng, 1.06));
    lb.add(RS().stone, ring2);
    // radial studs between the rings
    for (let i = 0; i < 4; i++) {
      const a = -Math.PI / 2 + ((i + 0.5) / 4) * Math.PI;
      const g = blob(0.05, 1, 1, 1, 0.6);
      paint(g, stoneTint(rng, 1.05));
      g.translate(s * (-LW / 2 + Math.cos(a) * R * 0.78), cyR + Math.sin(a) * R * 0.78, fz + 0.02);
      lb.add(RS().stone, g);
    }
    put(lb, doorRune, runeQuad(2, 0.34), M4(s * 0.12, 0.72, LD / 2 + 0.03));
    const leaf = finish(lb, s < 0 ? 'gateLeafL' : 'gateLeafR');
    leaf.position.set(s * (LW / 2 + 0.005), 0, 0);
    leaf.userData.baseX = leaf.position.x;
    group.add(leaf);
    leaves.push(leaf);
  }
  const setOpen = (t: number) => {
    t = clamp(t);
    const e = t * t * (3 - 2 * t);
    const moving = t > 0.001 && t < 0.999 ? 1 : 0;
    leaves.forEach((l, i) => {
      l.position.y = -e * (LH + 0.06);
      l.position.x = l.userData.baseX + Math.sin(t * 140 + i * 2.1) * 0.012 * moving;
      l.position.z = Math.sin(t * 97 + i) * 0.008 * moving;
      l.visible = t < 0.999;
    });
    doorRune.emissiveIntensity = 0.15 + Math.sin(clamp(t * 1.4) * Math.PI) * 3.0;
  };
  group.userData.leaves = leaves;
  group.userData.setOpen = setOpen;
  group.userData.setRuneLit = (i: number, t: number) => { if (runes[i]) runes[i].emissiveIntensity = t * 3.2; };
  group.userData.doorCollider = box(0, 0, LW + 0.02, LD / 2 + 0.12);
  setOpen(0);
  return {
    group,
    colliders: [box(-PX - 0.25, 0, PW / 2 + 0.42, PD / 2 + 0.08), box(PX + 0.25, 0, PW / 2 + 0.42, PD / 2 + 0.08)],
    footprint: { hw: 2.9, hd: PD / 2 + 0.2 },
    anchors: { door: V3(0, 0, 0.9), top: V3(0, cy + 0.6, 0) },
  };
}

// ---------------------------------------------------------------- the Heartspring

export function buildSpring(): Built {
  const rng = new Rng(777);
  const M = mats();
  const b = new Batch();
  const sockAng = [-1.08, 0, 1.08]; // radians from +Z (front), toward +X
  const RIM = 2.48, RIM_D = 0.52, RIM_H = 0.5;
  // outer step
  const n0 = 20;
  for (let i = 0; i < n0; i++) {
    const a = (i / n0) * TAU + 0.07;
    if (rng.chance(0.07)) continue; // a missing stone
    const g = arcBlock(2.98, 0.5, (TAU / n0) * 0.975, rng.range(0.17, 0.22), rng, { chips: rng.int(0, 2), chipSize: 0.12 });
    g.rotateY(a);
    ao(g, 0, 0.2, 0.55);
    b.add(i % 4 === 0 ? RS().mossy : RS().stone, g);
  }
  // rim blocks (sockets replace three of them)
  const n1 = 16;
  for (let i = 0; i < n1; i++) {
    const a = (i / n1) * TAU;
    const near = sockAng.some((s) => Math.abs(Math.atan2(Math.sin(a - s), Math.cos(a - s))) < 0.14);
    const h = RIM_H + rng.range(-0.02, 0.02) + (i % 2 ? 0.06 : 0);
    const g = arcBlock(RIM, RIM_D, (TAU / n1) * 0.972, h, rng, { chips: near ? 0 : rng.int(0, 2), chipSize: 0.13 });
    g.rotateY(a);
    shade(g, (p) => lerp(0.62, 1, smoothstep(0.1, 0.4, p.y)));
    b.add(i % 5 === 2 ? RS().mossy : RS().stone, g);
    // carved notch line on the rim top (inner lip stones)
    const lip = arcBlock(RIM - RIM_D / 2 + 0.03, 0.12, (TAU / n1) * 0.9, 0.07, rng, { rough: 0.5, chips: 0, tint: stoneTint(rng, 1.06) });
    lip.translate(0, h - 0.02, 0).rotateY(a);
    b.add(RS().stone, lip);
    if (i % 2 && !near) {
      const boss = blob(0.085, 1, 1, 0.55, 1);
      paint(boss, stoneTint(rng, 1.08));
      boss.translate(0, h + 0.01, RIM + 0.06).rotateY(a);
      b.add(RS().stone, boss);
    }
  }
  // carved band of small runes around the outside of the rim
  for (let i = 0; i < n1; i++) {
    const a = ((i + 0.5) / n1) * TAU;
    if (sockAng.some((s) => Math.abs(Math.atan2(Math.sin(a - s), Math.cos(a - s))) < 0.3)) continue;
    const q = runeQuad(i % 3, 0.26, RIM + RIM_D / 2);
    q.translate(0, 0.31, RIM + RIM_D / 2 + 0.03).rotateY(a);
    b.add(decoRune(), q);
  }
  // basin floor
  const floor = lathe([[0.001, 0.1], [1.2, 0.12], [2.24, 0.2], [2.26, 0.34]], 28, 0.015, 5);
  paint(floor, (p, _n, o) => o.setRGB(0.62, 0.7, 0.7).multiplyScalar(lerp(0.7, 1, vnoise2(p.x * 2, p.z * 2, 3))));
  b.add(RS().stone, floor);
  // sockets
  const sockMats = [litRune(0), litRune(0), litRune(0)];
  const anchors: Record<string, THREE.Vector3> = {};
  sockAng.forEach((a, i) => {
    const sx = Math.sin(a), sz = Math.cos(a);
    const R = RIM + 0.06;
    const base = block(0.82, 0.74, 0.86, rng, { seg: 2, chips: 1, chipSize: 0.1, tint: stoneTint(rng, 1.05) });
    taper(base, -0.37, 0.37, 1.06, 0.9);
    put(b, RS().stone, base, M4(sx * R, 0.37, sz * R, a), 0, 0.3, 0.6);
    const dish = lathe([[0.3, 0], [0.36, 0.05], [0.36, 0.12], [0.27, 0.15], [0.2, 0.09], [0.001, 0.07]], 16, 0.006, i);
    paint(dish, (p, _n, o) => o.setScalar(p.y < 0.1 && Math.hypot(p.x, p.z) < 0.24 ? 0.45 : 1.04));
    put(b, RS().stone, dish, M4(sx * R, 0.74, sz * R, a));
    // glyph on the outward face, and a small one inside the dish
    const q = runeQuad(i, 0.44);
    q.applyMatrix4(M4(sx * (R + 0.415), 0.38, sz * (R + 0.415), a, 1, -0.07));
    b.add(sockMats[i], q);
    const q2 = runeFlat(i, 0.3);
    q2.applyMatrix4(M4(sx * R, 0.74 + 0.1, sz * R, a));
    b.add(sockMats[i], q2);
    anchors[`socket${i}`] = V3(sx * R, 1.22, sz * R);
  });

  // central lotus: pedestal, two petal rings, bud stone
  const core = surfMat({ tex: textures().ruin, scale: 0.36, rough: 0.9, roughVar: 0.3, bump: 2.4, moss: 0.22, emissive: PAL.rune, emissiveIntensity: 0 });
  const ped = lathe([[1.02, 0.1], [1.05, 0.3], [0.9, 0.36], [0.86, 0.5], [0.7, 0.56], [0.001, 0.56]], 20, 0.02, 9);
  paint(ped, stoneTint(rng));
  shade(ped, (p) => lerp(0.6, 1, smoothstep(0.2, 0.45, p.y)));
  b.add(RS().mossy, ped);
  const petal = (len: number, wid: number, thick: number, tilt: number, ang: number, rad: number, y: number, mat: THREE.Material, k: number) => {
    const g = blob(1, 2, wid, len, thick);
    g.translate(0, len, 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = clamp(pos.getY(i) / (2 * len));
      pos.setX(i, pos.getX(i) * lerp(1.1, 0.25, t * t));
      pos.setZ(i, pos.getZ(i) * lerp(1.2, 0.6, t) + Math.sin(t * 2.2) * thick * 1.6 - Math.abs(pos.getX(i)) * 0.35);
    }
    g.computeVertexNormals();
    wobble(g, 0.012, 2.5, rng.int(0, 999));
    const c = stoneTint(rng, k);
    paint(g, (p, _n, o) => o.copy(c).multiplyScalar(lerp(0.68, 1.08, clamp(p.y / (len * 1.6)))));
    if (rng.chance(0.3)) chisel(g, rng, 1, wid * 0.5);
    g.applyMatrix4(M4(Math.sin(ang) * rad, y, Math.cos(ang) * rad, ang, 1, tilt));
    b.add(mat, g);
  };
  for (let i = 0; i < 8; i++) petal(0.42, 0.36, 0.085, 0.95, (i / 8) * TAU + 0.2, 0.5, 0.5, i % 3 === 0 ? RS().mossy : RS().stone, 1.0);
  for (let i = 0; i < 6; i++) petal(0.5, 0.3, 0.08, 0.42, ((i + 0.5) / 6) * TAU, 0.3, 0.54, RS().stone, 1.06);
  for (const a of [-0.95, 0.95, -2.2, 2.2]) petal(0.56, 0.27, 0.065, 0.17, a, 0.2, 0.56, RS().stone, 1.1);
  const bud = lathe([[0.2, 0], [0.34, 0.12], [0.43, 0.42], [0.42, 0.74], [0.33, 1.08], [0.19, 1.36], [0.07, 1.54], [0.001, 1.6]], 18, 0.012, 3);
  // faceted ridges like a closed flower
  {
    const pos = bud.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getX(i), pos.getZ(i));
      const k = 1 + 0.11 * Math.cos(a * 5 + pos.getY(i) * 1.5) * smoothstep(0.0, 0.4, pos.getY(i)) * smoothstep(1.6, 1.2, pos.getY(i));
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
    bud.computeVertexNormals();
  }
  paint(bud, (p, _n, o) => o.setScalar(lerp(0.85, 1.12, clamp(p.y / 1.6))));
  bud.translate(0, 0.56, 0);
  const budRune = litRune(0);
  const group = finish(b, 'heartspring');
  const budMesh = new THREE.Mesh(bud, core);
  budMesh.castShadow = budMesh.receiveShadow = true;
  // prep attrs (aux/uv) for the shared shader
  bud.setAttribute('aux', new THREE.BufferAttribute(new Float32Array(bud.attributes.position.count * 2), 2));
  group.add(budMesh);
  for (const ry of [0, Math.PI]) {
    const q = runeQuad(3, 0.56, 0.46);
    q.applyMatrix4(M4(0, 0.56 + 0.62, 0.475, 0, 1, -0.06));
    q.rotateY(ry);
    const m = new THREE.Mesh(q, budRune);
    m.renderOrder = 2;
    group.add(m);
  }
  // water disc (placeholder material; parent swaps it)
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(2.27, 40).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x2c6a72, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.72, envMapIntensity: 1.2 }),
  );
  water.position.y = 0.35;
  water.receiveShadow = true;
  water.name = 'springWater';
  water.renderOrder = 1;
  group.add(water);
  // growth
  const gb = new Batch();
  for (let i = 0; i < 7; i++) {
    const a = rng.range(0, TAU);
    mossPad(gb, rng, Math.sin(a) * RIM, RIM_H - 0.01, Math.cos(a) * RIM, rng.range(0.16, 0.3));
  }
  for (let i = 0; i < 3; i++) {
    const a = 2.2 + i * 1.1 + rng.range(-0.2, 0.2);
    const out = V3(Math.sin(a), 0, Math.cos(a)), right = V3(Math.cos(a), 0, -Math.sin(a));
    ivy(gb, rng, out.clone().multiplyScalar(RIM + RIM_D / 2 + 0.02).setY(0.3), right, V3(0, 1, 0), out, 1.3, 0.55, 16, 0.22);
    ivy(gb, rng, out.clone().multiplyScalar(RIM).setY(RIM_H + 0.02), right, out.clone().negate(), V3(0, 1, 0), 1.1, 0.5, 9, 0.2);
  }
  const growth = finish(gb, 'springGrowth');
  group.add(...growth.children.slice());

  const light: PointLightDef = { pos: V3(0, 1.7, 0), color: PAL.rune, intensity: 14, distance: 13, restoreOnly: true };
  const setAwake = (t: number) => {
    t = clamp(t);
    core.emissiveIntensity = t * 0.55;
    budRune.emissiveIntensity = 0.05 + t * 4.2;
  };
  setAwake(0);
  group.userData.water = water;
  group.userData.setAwake = setAwake;
  group.userData.setSocketLit = (i: number, t: number) => { if (sockMats[i]) sockMats[i].emissiveIntensity = t * 3.4; };
  group.userData.socketAngles = sockAng;
  return { group, colliders: [circle(0, 0, 3.22)], lights: [light], anchors: { ...anchors, bud: V3(0, 1.4, 0) }, footprint: { hw: 3.3, hd: 3.3 } };
}

// ---------------------------------------------------------------- small interactive pieces

export function buildPedestal(glyph: number): Built {
  const rng = new Rng(900 + glyph * 31);
  const M = mats();
  const b = new Batch();
  const rune = litRune(0);
  put(b, RS().mossy, block(0.92, 0.2, 0.92, rng, { chips: 2 }), M4(0, 0.1, 0), 0, 0.2, 0.55);
  const shaft = block(0.56, 0.52, 0.56, rng, { seg: 2, chips: 1, chipSize: 0.08 });
  taper(shaft, -0.26, 0.26, 1.08, 0.86);
  put(b, RS().stone, shaft, M4(0, 0.46, 0));
  put(b, RS().stone, block(0.78, 0.14, 0.78, rng, { chips: 1, chipSize: 0.1, tint: stoneTint(rng, 1.06) }), M4(0, 0.79, 0));
  const dish = lathe([[0.3, 0], [0.33, 0.04], [0.31, 0.08], [0.24, 0.085], [0.18, 0.04], [0.001, 0.03]], 16, 0.005, glyph);
  paint(dish, (p, _n, o) => o.setScalar(Math.hypot(p.x, p.z) < 0.22 ? 0.5 : 1.05));
  put(b, RS().stone, dish, M4(0, 0.86, 0));
  put(b, rune, runeQuad(glyph, 0.4), M4(0, 0.46, 0.27, 0, 1, -0.075));
  put(b, rune, runeFlat(glyph, 0.26), M4(0, 0.86 + 0.06, 0));
  if (glyph % 2 === 0) mossPad(b, rng, 0.3, 0.2, 0.32, 0.16);
  const group = finish(b, 'ruinPedestal');
  group.userData.setLit = (t: number) => (rune.emissiveIntensity = clamp(t) * 3.4);
  return { group, colliders: [circle(0, 0, 0.52)], anchors: { socket: V3(0, 1.22, 0) }, footprint: { hw: 0.5, hd: 0.5 } };
}

/** The collectible rune: a palm-sized carved tablet of pale stone with an inlaid glowing glyph. Origin at its centre. */
export function buildRuneStone(glyph: number): THREE.Group {
  const rng = new Rng(300 + glyph);
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  const b = new Batch();
  const tints = [0xbfe8b0, 0xa8dcf0, 0xe8dcb8, 0xbff5e2];
  const glow = [0x8cf5a0, 0x7fd8ff, 0xffe2a0, PAL.rune][glyph % 4];
  // lozenge tablet: softBox squeezed to a pointed-oval outline
  const tab = softBox(0.26, 0.36, 0.07, 0.028, 3);
  {
    const pos = tab.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 0.18;
      pos.setX(i, pos.getX(i) * (1 - 0.42 * y * y));
      pos.setZ(i, pos.getZ(i) * (1 - 0.3 * Math.abs(y)) * (1 + 0.5 * (1 - Math.min(1, Math.abs(pos.getX(i)) / 0.1))));
    }
    tab.computeVertexNormals();
  }
  wobble(tab, 0.004, 6, glyph);
  paint(tab, new THREE.Color(tints[glyph % 4]).multiplyScalar(0.95));
  const stone = surfMat({ tex: textures().ruin, scale: 2.2, rough: 0.55, roughVar: 0.4, bump: 1.2, emissive: glow, emissiveIntensity: 0.12, envIntensity: 1.0 });
  b.add(stone, tab);
  // brass-less carved rim: a slim raised border following the outline
  const rimPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * TAU;
    const y = Math.sin(a) * 0.165;
    rimPts.push(V3(Math.cos(a) * 0.118 * (1 - 0.42 * (y / 0.18) ** 2), y, 0));
  }
  for (const z of [0.04, -0.04]) {
    const rim = tube(rimPts.map((p) => p.clone().setZ(z * (1 - 0.3 * Math.abs(p.y / 0.18)))), () => 0.011, { radial: 5 });
    paint(rim, 0xffffff);
    b.add(mats().brass, rim);
  }
  const built = b.build({ name: 'runeStoneBody' });
  inner.add(...built.children.slice());
  const rune = litRune(3.2);
  rune.emissive.set(glow);
  rune.color.set(0x16201e);
  for (const s of [1, -1]) {
    const q = runeQuad(glyph, 0.21);
    const m = new THREE.Mesh(q, rune);
    m.position.z = s * 0.052;
    if (s < 0) m.rotation.y = Math.PI;
    m.renderOrder = 2;
    inner.add(m);
  }
  // soft halo (additive sprite)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures().particle, color: glow, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(0.9);
  halo.renderOrder = 3;
  group.add(halo);
  void rng;
  group.userData.glow = glow;
  group.userData.update = (time: number) => {
    inner.position.y = Math.sin(time * 1.6 + glyph) * 0.045;
    inner.rotation.y = time * 0.9 + glyph;
    inner.rotation.z = Math.sin(time * 0.7) * 0.08;
    const p = 0.5 + 0.5 * Math.sin(time * 2.4 + glyph * 2);
    rune.emissiveIntensity = 2.6 + p * 1.6;
    stone.emissiveIntensity = 0.1 + p * 0.12;
    (halo.material as THREE.SpriteMaterial).opacity = 0.22 + p * 0.16;
    halo.scale.setScalar(0.8 + p * 0.25);
  };
  group.name = 'runeStone';
  return group;
}

export function buildPressurePlate(): Built {
  const rng = new Rng(555);
  const M = mats();
  const b = new Batch();
  const rune = litRune(0.1);
  // frame of four border stones + corner studs
  const S = 0.72;
  for (let i = 0; i < 4; i++) {
    const g = block(S * 2 + 0.24, 0.11, 0.24, rng, { chips: rng.int(0, 1), chipSize: 0.06 });
    put(b, i % 2 ? RS().stone : RS().mossy, g, M4(Math.sin((i * Math.PI) / 2) * S, 0.045, Math.cos((i * Math.PI) / 2) * S, (i * Math.PI) / 2), -0.02, 0.1, 0.6);
  }
  for (const [x, z] of [[-S, -S], [S, -S], [-S, S], [S, S]]) put(b, RS().stone, block(0.3, 0.15, 0.3, rng, { chips: 1, chipSize: 0.06, tint: stoneTint(rng, 1.06) }), M4(x, 0.065, z));
  // rune rim: glyphs on each frame stone
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    put(b, rune, runeFlat(2, 0.2), M4(Math.sin(a) * S, 0.105, Math.cos(a) * S, a));
    for (const o of [-0.38, 0.38]) put(b, rune, runeFlat((i + (o > 0 ? 1 : 0)) % 2, 0.15), M4(Math.sin(a) * S + Math.cos(a) * o, 0.105, Math.cos(a) * S - Math.sin(a) * o, a));
  }
  const group = finish(b, 'pressurePlate');
  // the moving plate
  const pb = new Batch();
  const plate = block(S * 2 - 0.27, 0.12, S * 2 - 0.27, rng, { seg: 2, chips: 1, chipSize: 0.07, tint: stoneTint(rng, 1.04) });
  put(pb, RS().stone, plate, M4(0, 0, 0));
  // concentric carved ring on the plate
  const ringPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) ringPts.push(V3(Math.sin((i / 24) * TAU) * 0.42, 0.06, Math.cos((i / 24) * TAU) * 0.42));
  const ring = tube(ringPts, () => 0.03, { radial: 5 });
  ring.scale(1, 0.5, 1).translate(0, 0.03, 0);
  paint(ring, stoneTint(rng, 1.08));
  pb.add(RS().stone, ring);
  const plateRune = litRune(0.1);
  put(pb, plateRune, runeFlat(2, 0.56), M4(0, 0.075, 0));
  const plateG = finish(pb, 'plate');
  plateG.position.y = 0.075;
  group.add(plateG);
  group.userData.plate = plateG;
  group.userData.setPressed = (t: number) => {
    t = clamp(t);
    plateG.position.y = 0.075 - t * 0.06;
    rune.emissiveIntensity = 0.1 + t * 3.2;
    plateRune.emissiveIntensity = 0.1 + t * 2.2;
  };
  return { group, colliders: [], anchors: { center: V3(0, 0.1, 0) }, footprint: { hw: 0.85, hd: 0.85 } };
}

/** 1.1 m carved cube; origin at bottom centre. */
export function buildPushBlock(): THREE.Group {
  const rng = new Rng(808);
  const M = mats();
  const b = new Batch();
  const S = 1.1;
  const body = block(S, S, S, rng, { seg: 3, bevel: 0.075, chips: 4, chipSize: 0.13, tint: new THREE.Color(1.02, 1.04, 1.02) });
  shade(body, (p) => lerp(0.66, 1, smoothstep(-S / 2, -S / 2 + 0.35, p.y)));
  put(b, RS().stone, body, M4(0, S / 2, 0));
  // raised frames on top and the four sides (the grooves between read as carving)
  const frame = (m: THREE.Matrix4) => {
    for (let i = 0; i < 4; i++) {
      const g = block(0.86, 0.085, 0.05, rng, { rough: 0.5, chips: 0, tint: stoneTint(rng, 1.07) });
      g.applyMatrix4(M4(0, 0, 0, 0, 1, 0, (i * Math.PI) / 2).multiply(M4(0, 0.385, 0)));
      g.applyMatrix4(m);
      b.add(RS().stone, g);
    }
    const boss = lathe([[0.27, 0], [0.27, 0.03], [0.22, 0.045], [0.001, 0.045]], 14, 0.004, 1).rotateX(Math.PI / 2);
    paint(boss, stoneTint(rng, 1.05));
    boss.applyMatrix4(m);
    b.add(RS().stone, boss);
  };
  const faces: THREE.Matrix4[] = [
    M4(0, S / 2, S / 2), // front
    M4(0, S / 2, -S / 2, Math.PI),
    M4(S / 2, S / 2, 0, Math.PI / 2),
    M4(-S / 2, S / 2, 0, -Math.PI / 2),
    M4(0, S, 0, 0, 1, -Math.PI / 2), // top
  ];
  faces.forEach((m, i) => {
    frame(m);
    const q = runeQuad(2, 0.36);
    q.translate(0, 0, 0.062);
    q.applyMatrix4(m);
    b.add(decoRune(), q);
    void i;
  });
  const g = finish(b, 'pushBlock');
  g.userData.size = S;
  return g;
}

export function buildBrazier(): Built {
  const rng = new Rng(661);
  const M = mats();
  const b = new Batch();
  put(b, RS().mossy, block(0.8, 0.18, 0.8, rng, { chips: 2 }), M4(0, 0.09, 0, 0.2), 0, 0.2, 0.55);
  const stem = drum(0.2, 0.55, rng, { flutes: 8, depth: 0.12, r1: 0.15 });
  paintDrum(stem, stoneTint(rng));
  put(b, RS().stone, stem, M4(0, 0.18, 0));
  const bowl = lathe([[0.12, 0], [0.3, 0.05], [0.5, 0.2], [0.56, 0.34], [0.56, 0.4], [0.48, 0.4], [0.42, 0.3], [0.25, 0.2], [0.001, 0.18]], 20, 0.012, 2);
  paint(bowl, (p, _n, o) => o.setScalar(Math.hypot(p.x, p.z) < 0.44 && p.y > 0.15 ? 0.42 : 1.02));
  chisel(bowl, rng, 1, 0.08);
  put(b, RS().stone, bowl, M4(0, 0.72, 0));
  // carved band of glyphs around the bowl
  for (let i = 0; i < 6; i++) {
    const q = runeQuad(i % 3, 0.17, 0.55);
    q.translate(0, 0.72 + 0.31, 0.565).rotateY((i / 6) * TAU);
    b.add(decoRune(), q);
  }
  // coals
  const ember = glowMat(0xff8a3a, 0);
  for (let i = 0; i < 7; i++) {
    const a = rng.range(0, TAU), r = rng.range(0, 0.26);
    const g = blob(rng.range(0.07, 0.12), 1, 1, 0.7, 1);
    wobble(g, 0.02, 6, i);
    paint(g, new THREE.Color(0.5, 0.45, 0.42).multiplyScalar(rng.range(0.5, 1)));
    g.translate(Math.sin(a) * r, 0.72 + 0.24 + rng.range(0, 0.04), Math.cos(a) * r);
    b.add(ember, g);
  }
  const group = finish(b, 'ruinBrazier');
  group.userData.setLit = (t: number) => (ember.emissiveIntensity = clamp(t) * 3.5);
  return {
    group,
    colliders: [circle(0, 0, 0.5)],
    anchors: { flame: V3(0, 1.02, 0) },
    lights: [{ pos: V3(0, 1.4, 0), color: PAL.lantern, intensity: 9, distance: 8 }],
    footprint: { hw: 0.5, hd: 0.5 },
  };
}

// ---------------------------------------------------------------- echo stones & standing stones

/**
 * Echo stone: a small hoop of weathered stone with a jade chime disc hung inside it (≈1.15 m tall).
 * userData.setLit(0..1) wakes the glyph and the disc's rim; userData.swing(angle) tilts the disc on its cord.
 */
export function buildEchoStone(seed: number): Built {
  const rng = new Rng(seed * 137 + 71);
  const M = mats();
  const b = new Batch();
  put(b, RS().mossy, block(1.0, 0.2, 0.56, rng, { chips: 2, chipSize: 0.12 }), M4(0, 0.08, 0), 0, 0.2, 0.55);
  // hoop: seven voussoirs following a slightly tall ellipse
  const N = 7;
  for (let i = 0; i < N; i++) {
    const a = lerp(-1.42, 1.42, i / (N - 1));
    const key = i === 3 ? 1.16 : 1;
    const g = block(0.27 * key, 0.2 * key, (0.22 + (i % 2) * 0.02) * key, rng, { chips: rng.int(0, 1), chipSize: 0.06, tint: stoneTint(rng, 1.03) });
    put(b, i === 3 ? RS().mossy : RS().stone, g, M4(Math.sin(a) * 0.46, 0.66 + Math.cos(a) * 0.72, -0.04, 0, 1, 0, -a), 0.1, 0.4, 0.62);
  }
  for (const s of [-1, 1]) put(b, RS().stone, block(0.24, 0.52, 0.24, rng, { chips: 1, chipSize: 0.08 }), M4(s * 0.46, 0.43, -0.04), 0.1, 0.35, 0.58);
  mossPad(b, rng, 0.36 * rng.sign(), 0.17, 0.2, 0.12);
  if (seed % 2) ivy(b, rng, V3(0.5, 0.55, 0.06), V3(0, 0, 1), V3(0, 1, 0), V3(1, 0, 0), 0.24, 0.6, 7, 0.16);
  const group = finish(b, 'echoStone');

  // the disc hangs from a pivot so it can swing when struck
  const pivot = new THREE.Group();
  pivot.position.set(0, 1.24, 0.03);
  const disc = new THREE.Group();
  const jade = surfMat({ tex: textures().ruin, scale: 1.6, rough: 0.42, roughVar: 0.3, bump: 0.7, envIntensity: 0.9, emissive: PAL.rune, emissiveIntensity: 0 });
  const prof = lathe([[0.05, -0.022], [0.17, -0.034], [0.26, -0.03], [0.285, 0], [0.26, 0.03], [0.17, 0.034], [0.05, 0.022], [0.05, -0.022]], 28, 0.004, seed);
  prof.rotateX(Math.PI / 2);
  paint(prof, (p, _n, o) => {
    const r = Math.hypot(p.x, p.y);
    o.set(0x7fb8a2).lerp(new THREE.Color(0x4a8c80), clamp(fbm2(p.x * 9 + seed, p.y * 9, 2, 5) * 1.6 - 0.4)).multiplyScalar(r > 0.245 ? 1.9 : 1.45);
  });
  const db = new Batch();
  db.add(jade, prof);
  const cord = tube([V3(0, 0.05, 0), V3(0.004, -0.16, 0), V3(0, -0.36, 0)], [0.012, 0.011, 0.012], { radial: 5 });
  paint(cord, 0xb0563e);
  db.add(M.cloth, cord);
  disc.add(...db.build({ name: 'echoDisc' }).children.slice());
  const rune = litRune(0);
  for (const s of [1, -1]) {
    const q = new THREE.Mesh(runeQuad(seed % 4, 0.32), rune);
    q.position.set(0, -0.62, s * 0.036);
    if (s < 0) q.rotation.y = Math.PI;
    q.renderOrder = 2;
    disc.add(q);
  }
  (disc.children[0] as THREE.Mesh).position.y = -0.62;
  pivot.add(disc);
  group.add(pivot);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures().particle, color: PAL.rune, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.set(0, 0.65, 0.1);
  halo.scale.setScalar(1.5);
  halo.renderOrder = 3;
  group.add(halo);
  group.userData.setLit = (t: number) => {
    const k = clamp(t);
    rune.emissiveIntensity = k * 3.6;
    jade.emissiveIntensity = k * 0.2;
    (halo.material as THREE.SpriteMaterial).opacity = k * 0.24;
    halo.visible = k > 0.01;
  };
  group.userData.setLit(0);
  group.userData.swing = (a: number) => { pivot.rotation.x = a; };
  return { group, colliders: [box(0, 0, 0.5, 0.24)], anchors: { disc: V3(0, 0.65, 0) }, footprint: { hw: 0.5, hd: 0.28 } };
}

/** Rough standing stone for the old hill circle: one tall leaning slab with a worn glyph and a mossy crown. */
export function buildMenhir(seed: number, H = 1.9): Built {
  const rng = new Rng(seed * 313 + 9);
  const b = new Batch();
  const w = rng.range(0.62, 0.86), d = rng.range(0.36, 0.48);
  const g = softBox(w, H, d, 0.09, 4);
  taper(g, -H / 2, H / 2, 1.1, rng.range(0.62, 0.78));
  {
    const pos = g.attributes.position, lean = rng.range(-0.16, 0.16);
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > H * 0.32) pos.setY(i, pos.getY(i) + (pos.getX(i) / w) * lean * 1.6);
    g.computeVertexNormals();
  }
  warp(g, 0.09, 0.8, seed);
  wobble(g, 0.03, 2.2, seed + 3);
  chisel(g, rng, 5, 0.16);
  paint(g, stoneTint(rng, 1.0));
  const lx = rng.range(-0.05, 0.05), lz = rng.range(-0.07, 0.04);
  put(b, RS().mossy, g, M4(0, H / 2 - 0.12, 0, 0, 1, lz, lx), 0, 0.5, 0.5);
  put(b, decoRune(), runeQuad(seed % 4, 0.34), M4(0, H * 0.62, d * 0.5 + 0.05, 0, 1, lz - 0.02, lx));
  for (let i = 0; i < 3; i++) {
    const a = rng.range(0, TAU), s = rng.range(0.16, 0.3);
    put(b, RS().mossy, block(s * 1.3, s * 0.8, s, rng, { chips: 1, chipSize: 0.06 }), M4(Math.sin(a) * w * 0.7, s * 0.25, Math.cos(a) * w * 0.6, a, 1, 0.1, 0.1), 0, 0.2, 0.55);
  }
  mossPad(b, rng, w * 0.4, 0.05, d * 0.7, 0.2);
  return { group: finish(b, 'menhir'), colliders: [box(0, 0, w * 0.55, d * 0.6)], footprint: { hw: w * 0.6, hd: d * 0.7 } };
}

// ---------------------------------------------------------------- forest guardian statue

export function buildStatue(seed: number): Built {
  const rng = new Rng(seed * 31 + 99);
  const M = mats();
  const b = new Batch();
  const rune = litRune(0.05);
  const glow = glowMat(PAL.rune, 0);
  // dormant offering bowl reads as dark rain water rather than a black hole
  glow.color.set(0x41605a); glow.roughness = 0.16; glow.envMapIntensity = 0.9;
  const stone = RS().mossy;
  const tintBody = new THREE.Color(0.98, 1.0, 0.99);
  // plinth
  put(b, stone, block(2.7, 0.34, 2.5, rng, { seg: 2, chips: 4, chipSize: 0.2 }), M4(0, 0.17, 0), 0, 0.3, 0.5);
  put(b, RS().stone, block(2.3, 0.3, 2.1, rng, { seg: 2, chips: 3, chipSize: 0.16 }), M4(0, 0.49, 0));
  put(b, decoRune(), runeQuad(0, 0.24), M4(-0.7, 0.49, 1.085));
  put(b, decoRune(), runeQuad(3, 0.24), M4(0, 0.49, 1.085));
  put(b, decoRune(), runeQuad(1, 0.24), M4(0.7, 0.49, 1.085));
  const Y0 = 0.64;
  // body: pear-shaped seated mass
  const BX = 0.98, BY = 1.08, BZ = 0.86, BCY = Y0 + 0.98;
  const body = blob(1, 4, BX, BY, BZ);
  {
    const pos = body.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const k = 1 + 0.2 * smoothstep(0.3, -0.7, y) - 0.12 * smoothstep(0.3, 1.0, y);
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
      if (y < -0.86) pos.setY(i, -0.86 - (y + 0.86) * 0.2); // flat seat
    }
    body.computeVertexNormals();
  }
  wobble(body, 0.03, 1.1, seed, 3);
  chisel(body, rng, 2, 0.16);
  paint(body, tintBody);
  put(b, stone, body, M4(0, BCY, 0), Y0 - 0.1, 0.9, 0.62);
  const surfZ = (x: number, y: number) => {
    const k = 1 + 0.2 * smoothstep(0.3, -0.7, y - BCY) - 0.12 * smoothstep(0.3, 1.0, y - BCY);
    const q = 1 - (x / (BX * k)) ** 2 - ((y - BCY) / BY) ** 2;
    return q > 0 ? BZ * k * Math.sqrt(q) : 0;
  };
  // chest feathers: overlapping carved scales in rows
  for (let row = 0; row < 4; row++) {
    const y = Y0 + 1.62 - row * 0.2;
    const n = 4 + (row % 2);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.235;
      const z = surfZ(x, y);
      if (z <= 0.2) continue;
      const g = blob(1, 1, 0.125, 0.15, 0.05);
      const pos = g.attributes.position;
      for (let k = 0; k < pos.count; k++) if (pos.getY(k) < 0) pos.setX(k, pos.getX(k) * (1 + pos.getY(k) * 3.2)); // pointed bottom
      g.computeVertexNormals();
      paint(g, (p, _n, o) => o.setScalar(lerp(0.74, 1.1, clamp(p.y / 0.15 * 0.5 + 0.5))));
      const nx = x / (BX * BX), ny = (y - BCY) / (BY * BY), nz = z / (BZ * BZ);
      const tiltX = -Math.atan2(ny, nz) * 0.9, yaw = Math.atan2(nx, nz);
      g.applyMatrix4(M4(x, y, z - 0.005, yaw, 1, tiltX));
      b.add(RS().stone, g);
    }
  }
  // mantle / cowl over the shoulders with a scalloped hem
  const mantle = lathe([[0.5, 0.62], [0.66, 0.5], [0.94, 0.26], [1.1, 0.06], [1.13, -0.02], [1.06, -0.1], [0.8, -0.06], [0.6, 0.1]], 28, 0, 0);
  {
    const pos = mantle.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getX(i), pos.getZ(i));
      const y = pos.getY(i);
      const hem = smoothstep(0.3, 0.0, y);
      pos.setY(i, y - hem * (0.05 * Math.cos(a * 9) + 0.05) - smoothstep(0.5, 1, Math.abs(Math.sin(a))) * hem * 0.06);
      // open at the front so the chest shows
      const front = smoothstep(0.75, 0.2, Math.abs(a)) * hem;
      pos.setY(i, pos.getY(i) + front * 0.26);
      pos.setZ(i, pos.getZ(i) * 0.9);
    }
    mantle.computeVertexNormals();
  }
  wobble(mantle, 0.018, 1.6, seed + 5);
  paint(mantle, (p, _n, o) => o.setScalar(lerp(0.8, 1.06, smoothstep(0, 0.5, p.y))));
  put(b, stone, mantle, M4(0, Y0 + 1.72, 0.0));
  // head inside a hood
  const HY = Y0 + 2.44, HZ = 0.1;
  const head = blob(0.62, 3, 1.04, 0.96, 1.0);
  wobble(head, 0.02, 1.6, seed + 9);
  paint(head, (p, _n, o) => o.setScalar(lerp(0.86, 1.05, smoothstep(-0.5, 0.5, p.y))));
  put(b, stone, head, M4(0, HY, HZ - 0.06));
  // ear tufts of the hood
  for (const s of [-1, 1]) {
    const ear = lathe([[0.21, 0], [0.19, 0.14], [0.12, 0.36], [0.045, 0.52], [0.001, 0.56]], 10, 0.008, s + 3);
    {
      const pos = ear.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) * 0.7);
      ear.computeVertexNormals();
    }
    paint(ear, (p, _n, o) => o.setScalar(lerp(0.85, 1.1, clamp(p.y / 0.5))));
    if (s > 0 && seed % 2 === 0) chisel(ear, rng, 1, 0.16); // one ear chipped
    put(b, stone, ear, M4(s * 0.4, HY + 0.4, HZ - 0.1, 0, 1, -0.12, -s * 0.42));
  }
  // facial disc (lighter, slightly recessed look via a raised rim)
  const FZ = HZ + 0.5, FY = HY - 0.03, FT = -0.2;
  const faceM = M4(0, FY, FZ, 0, 1, FT);
  const disc = blob(1, 2, 0.46, 0.43, 0.1);
  paint(disc, new THREE.Color(1.1, 1.12, 1.08));
  put(b, RS().stone, disc, faceM.clone());
  const rimPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * TAU;
    // heart-shaped owl disc: dip at the top centre
    const r = 0.47 * (1 - 0.14 * Math.pow(Math.max(0, Math.cos(a - Math.PI / 2)), 6));
    rimPts.push(V3(Math.cos(a) * r, Math.sin(a) * r * 0.95, 0.03).applyMatrix4(faceM));
  }
  const rim = tube(rimPts, () => 0.075, { radial: 6 });
  paint(rim, new THREE.Color(0.9, 0.92, 0.9));
  b.add(stone, rim);
  // brow ridges sweeping up to the ears, beak, closed eyes
  for (const s of [-1, 1]) {
    const brow = tube([V3(0, 0.02, 0.11), V3(s * 0.16, 0.13, 0.1), V3(s * 0.33, 0.25, 0.06), V3(s * 0.43, 0.4, -0.02)].map((p) => p.applyMatrix4(faceM)), [0.035, 0.05, 0.05, 0.03], { radial: 6 });
    paint(brow, new THREE.Color(0.95, 0.97, 0.95));
    b.add(RS().stone, brow);
    const eyePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * (1.12 + (i / 8) * 0.76);
      eyePts.push(V3(s * 0.2 + Math.cos(a) * 0.115, 0.05 + Math.sin(a) * 0.1, 0.1).applyMatrix4(faceM));
    }
    const eye = tube(eyePts, (t) => 0.014 + Math.sin(t * Math.PI) * 0.016, { radial: 5 });
    paint(eye, 0xffffff);
    b.add(glow, eye);
  }
  const beak = blob(1, 1, 0.07, 0.13, 0.11);
  paint(beak, new THREE.Color(0.9, 0.9, 0.86));
  put(b, RS().stone, beak, M4(0, -0.1, 0.12, 0, 1, 0.5).premultiply(faceM));
  // folded wings: broad slabs with layered feather tips
  for (const s of [-1, 1]) {
    const wing = blob(1, 3, 0.3, 0.88, 0.62);
    wobble(wing, 0.02, 1.4, seed + 20 + s);
    paint(wing, (p, _n, o) => o.setScalar(lerp(0.78, 1.04, smoothstep(-0.8, 0.4, p.y))));
    put(b, stone, wing, M4(s * 0.92, Y0 + 1.02, -0.02, 0, 1, 0.06, s * 0.14), Y0, 0.6, 0.66);
    for (let i = 0; i < 4; i++) {
      const f = blob(1, 1, 0.07, 0.3 - i * 0.02, 0.15);
      paint(f, (p, _n, o) => o.setScalar(lerp(0.7, 1.08, clamp(p.y * 2 + 0.5))));
      put(b, RS().stone, f, M4(s * (1.06 - i * 0.012), Y0 + 0.5 + i * 0.045, -0.36 + i * 0.24, 0, 1, 0.12 - i * 0.1, s * 0.2));
    }
    // carved feather grooves on the wing face (raised ribs)
    for (let i = 0; i < 3; i++) {
      const rib = tube([V3(s * 1.19, Y0 + 1.5 - i * 0.02, -0.3 + i * 0.27), V3(s * 1.235, Y0 + 1.05, -0.26 + i * 0.26), V3(s * 1.17, Y0 + 0.58, -0.2 + i * 0.24)], [0.03, 0.04, 0.025], { radial: 5 });
      paint(rib, new THREE.Color(1.04, 1.06, 1.03));
      b.add(RS().stone, rib);
    }
    // forearm wrapping to the bowl
    const arm = tube([V3(s * 0.9, Y0 + 1.3, 0.22), V3(s * 0.84, Y0 + 0.98, 0.62), V3(s * 0.56, Y0 + 0.78, 0.95), V3(s * 0.3, Y0 + 0.74, 1.08)], [0.2, 0.19, 0.16, 0.13], { radial: 8, capEnd: true });
    wobble(arm, 0.012, 2, seed + 30 + s);
    paint(arm, (p, _n, o) => o.setScalar(lerp(0.8, 1.05, smoothstep(Y0 + 0.6, Y0 + 1.2, p.y))));
    b.add(stone, arm);
    // talons gripping the plinth edge
    for (let i = 0; i < 3; i++) {
      const toe = blob(1, 1, 0.075, 0.08, 0.2);
      paint(toe, new THREE.Color(0.9, 0.92, 0.9));
      put(b, RS().stone, toe, M4(s * (0.4 + (i - 1) * 0.15), Y0 + 0.06, 0.9, (i - 1) * 0.25 * s, 1, 0.25), Y0 - 0.05, 0.15, 0.6);
    }
  }
  // offering bowl held at the belly
  const bowl = lathe([[0.1, 0], [0.3, 0.06], [0.46, 0.2], [0.5, 0.3], [0.43, 0.3], [0.36, 0.2], [0.2, 0.12], [0.001, 0.1]], 18, 0.01, 4);
  paint(bowl, (p, _n, o) => o.setScalar(Math.hypot(p.x, p.z) < 0.4 && p.y > 0.09 ? 0.5 : 1.06));
  chisel(bowl, rng, 1, 0.07);
  put(b, RS().stone, bowl, M4(0, Y0 + 0.62, 1.0, 0, 1, 0.1));
  const pool = new THREE.CircleGeometry(0.37, 16).rotateX(-Math.PI / 2);
  paint(pool, 0xffffff);
  put(b, glow, pool, M4(0, Y0 + 0.62 + 0.2, 1.0, 0, 1, 0.1));
  // chest rune
  {
    const y = Y0 + 1.02, z = surfZ(0, y);
    const q = runeQuad(0, 0.5, 0.85);
    q.applyMatrix4(M4(0, y + 0.12, z + 0.05, 0, 1, -0.02));
    b.add(rune, q);
  }
  // moss + ivy
  mossPad(b, rng, -0.55, Y0 + 2.02, 0.05, 0.3);
  mossPad(b, rng, 0.62, Y0 + 1.98, -0.1, 0.34);
  mossPad(b, rng, 0.1, HY + 0.56, HZ - 0.15, 0.26);
  mossPad(b, rng, -0.95, 0.63, 0.75, 0.24);
  mossPad(b, rng, 1.0, 0.33, -0.9, 0.3);
  ivy(b, rng, V3(-1.02, Y0 + 0.8, 0.5), V3(0, 0, 1), V3(0, 1, 0), V3(-1, 0, 0.3).normalize(), 1.0, 1.5, 24, 0.24);
  ivy(b, rng, V3(0.9, 0.42, 1.06), V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1), 0.9, 0.55, 12, 0.22);
  strands(b, rng, V3(0.86, Y0 + 1.72, 0.4), V3(1, 0, -0.4).normalize(), V3(0.4, 0, 1).normalize(), 0.5, 3, 1.0);
  const group = finish(b, 'guardianStatue');
  const setAwake = (t: number) => {
    t = clamp(t);
    rune.emissiveIntensity = 0.05 + t * 3.6;
    glow.emissiveIntensity = t * 2.6;
  };
  setAwake(0);
  group.userData.setAwake = setAwake;
  return {
    group,
    colliders: [box(0, 0, 1.36, 1.26)],
    lights: [{ pos: V3(0, Y0 + 1.3, 1.5), color: PAL.rune, intensity: 7, distance: 8, restoreOnly: true }],
    anchors: { bowl: V3(0, Y0 + 0.9, 1.0), chest: V3(0, Y0 + 1.15, 1.0) },
    footprint: { hw: 1.4, hd: 1.3 },
  };
}

// ---------------------------------------------------------------- obelisk / rubble / floor / stairs

export function buildObelisk(seed: number): Built {
  const rng = new Rng(seed * 577 + 5);
  const M = mats();
  const b = new Batch();
  const broken = seed % 2 === 1;
  const H = broken ? rng.range(1.5, 2.1) : 3.1;
  const colliders: Collider[] = [circle(0, 0, 0.62)];
  put(b, RS().mossy, block(1.2, 0.26, 1.2, rng, { chips: 3 }), M4(0, 0.13, 0, 0.1), 0, 0.25, 0.55);
  put(b, RS().stone, block(0.94, 0.2, 0.94, rng, { chips: 1 }), M4(0, 0.36, 0, 0.1));
  const shaft = softBox(0.7, H, 0.7, 0.05, 3);
  taper(shaft, -H / 2, H / 2, 1, broken ? 0.82 : 0.62);
  if (broken) {
    // jagged fracture
    const pos = shaft.attributes.position;
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > H / 2 - 0.06) pos.setY(i, pos.getY(i) - 0.45 * vnoise2(pos.getX(i) * 4 + seed, pos.getZ(i) * 4, seed) - (pos.getX(i) + 0.3) * 0.4);
    shaft.computeVertexNormals();
  }
  wobble(shaft, 0.014, 1.2, seed);
  chisel(shaft, rng, 3, 0.12);
  paint(shaft, stoneTint(rng, 1.02));
  put(b, RS().stone, shaft, M4(0, 0.46 + H / 2, 0, 0.1), 0.46, 0.5, 0.68);
  const nr = broken ? 2 : 4;
  for (let i = 0; i < nr; i++) {
    const y = 0.46 + 0.42 + i * 0.6;
    const k = lerp(1, broken ? 0.82 : 0.62, (y - 0.46) / H);
    put(b, decoRune(), runeQuad((i + seed) % 4, 0.36 * k + 0.06), M4(Math.sin(0.1) * 0.35 * k, y, Math.cos(0.1) * (0.35 * k + 0.035), 0.1, 1, -0.06));
  }
  if (!broken) {
    const tip = softBox(0.44, 0.5, 0.44, 0.03, 2);
    taper(tip, -0.25, 0.25, 1, 0.08);
    paint(tip, stoneTint(rng, 1.08));
    put(b, RS().mossy, tip, M4(0, 0.46 + H + 0.24, 0, 0.1));
  } else {
    const a = rng.range(0, TAU);
    const fx = Math.sin(a) * 1.5, fz = Math.cos(a) * 1.5;
    const piece = softBox(0.52, 1.25, 0.52, 0.05, 2);
    taper(piece, -0.62, 0.62, 1, 0.55);
    wobble(piece, 0.014, 1.3, seed + 4);
    chisel(piece, rng, 3, 0.14);
    paint(piece, stoneTint(rng));
    put(b, RS().mossy, piece, M4(fx, 0.2, fz, a + 1.2, 1, 0, Math.PI / 2 - 0.08), 0, 0.3, 0.55);
    colliders.push(circle(fx, fz, 0.5));
    mossPad(b, rng, fx, 0.44, fz, 0.22);
  }
  ivy(b, rng, V3(-0.36, 0.46 + H * 0.3, 0), V3(0, 0, 1), V3(0, 1, 0), V3(-1, 0, 0), 0.6, H * 0.55, 14, 0.22);
  return { group: finish(b, 'ruinObelisk'), colliders, footprint: { hw: 0.65, hd: 0.65 } };
}

export function buildRubble(seed: number, radius: number): Built {
  const rng = new Rng(seed * 911 + 17);
  const M = mats();
  const b = new Batch();
  const colliders: Collider[] = [];
  const n = Math.round(4 + radius * 3);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), d = Math.sqrt(rng.next()) * radius;
    const x = Math.sin(a) * d, z = Math.cos(a) * d;
    const big = i < 2;
    if (rng.chance(0.25)) {
      const r = rng.range(0.28, 0.4), h = rng.range(0.3, 0.7);
      const g = drum(r, h, rng, { flutes: 12, depth: 0.1, jag: rng.range(0.1, 0.4), capBottom: true });
      paintDrum(g, stoneTint(rng));
      g.translate(0, -h / 2, 0);
      const lying = rng.chance(0.6);
      g.applyMatrix4(M4(x, lying ? r * 0.7 : h / 2 - 0.05, z, rng.range(0, TAU), 1, lying ? 0 : rng.range(-0.15, 0.15), lying ? Math.PI / 2 + rng.range(-0.15, 0.15) : 0));
      ao(g, 0, 0.3, 0.55);
      b.add(RS().mossy, g);
      colliders.push(circle(x, z, r + 0.08));
    } else {
      const s = big ? rng.range(0.5, 0.8) : rng.range(0.14, 0.42);
      const w = s * rng.range(1.0, 1.7), h = s * rng.range(0.6, 1), dd = s * rng.range(0.8, 1.2);
      const g = block(w, h, dd, rng, { chips: rng.int(1, 3), chipSize: s * 0.36 });
      g.applyMatrix4(M4(x, h * 0.34, z, rng.range(0, TAU), 1, rng.range(-0.3, 0.3), rng.range(-0.3, 0.3)));
      ao(g, 0, 0.25, 0.55);
      b.add(rng.chance(0.6) ? RS().mossy : RS().stone, g);
      if (s > 0.36) colliders.push(circle(x, z, Math.max(w, dd) * 0.5));
      if (big && rng.chance(0.7)) mossPad(b, rng, x, h * 0.8, z, s * 0.4);
    }
  }
  return { group: finish(b, 'ruinRubble'), colliders, footprint: { hw: radius, hd: radius } };
}

/**
 * Cracked ancient paving in concentric rings with a carved rune ring. Tops are ≤ 6 cm above local y=0.
 * `heightFn(x, z)` (local coords → local y offset) lets tiles follow slightly uneven terrain.
 */
export function buildFloorTiles(radius: number, seed: number, heightFn?: (x: number, z: number) => number): Built {
  const rng = new Rng(seed * 733 + 1);
  const M = mats();
  const b = new Batch();
  const hub = Math.min(1.5, radius * 0.25);
  // centre medallion
  {
    const g = tileGeo(0.02, hub, 0, TAU - 0.0001, 0.05, 20, rng);
    g.translate(0, heightFn ? heightFn(0, 0) : 0, 0);
    b.add(RS().stone, g);
    put(b, decoRune(), runeFlat(3, hub * 1.25), M4(0, 0.062 + (heightFn ? heightFn(0, 0) : 0), 0));
  }
  const ringW = clamp((radius - hub) / Math.max(1, Math.round((radius - hub) / 1.35)), 0.9, 1.7);
  let r = hub + 0.05;
  let ringI = 0;
  const runeRing = Math.max(1, Math.round(((radius - hub) / ringW) * 0.5));
  while (r < radius - 0.3) {
    const isBand = ringI === runeRing;
    const w = isBand ? 0.5 : ringW;
    const r0 = r, r1 = Math.min(radius, r + w - 0.05);
    const n = Math.max(6, Math.round((TAU * (r0 + r1) * 0.5) / (isBand ? 0.9 : rng.range(1.25, 1.75))));
    const off = rng.range(0, TAU);
    for (let i = 0; i < n; i++) {
      const a0 = off + (i / n) * TAU, a1 = off + ((i + 1) / n) * TAU;
      const edge = smoothstep(0.62, 1.0, r1 / radius);
      if (!isBand && rng.chance(0.05 + edge * 0.42)) continue; // missing: grass pokes through
      const gapA = 0.03 / ((r0 + r1) * 0.5);
      const cx = Math.sin((a0 + a1) / 2) * (r0 + r1) * 0.5, cz = Math.cos((a0 + a1) / 2) * (r0 + r1) * 0.5;
      const yo = (heightFn ? heightFn(cx, cz) : 0) + rng.range(-0.012, 0.0);
      const h = isBand ? 0.06 : rng.range(0.035, 0.058);
      const segs = Math.max(1, Math.round(((a1 - a0) * r1) / 0.6));
      if (!isBand && rng.chance(0.2)) {
        // cracked in two with a visible fissure
        const am = lerp(a0, a1, rng.range(0.35, 0.65));
        for (const [p, q, dy] of [[a0 + gapA, am - gapA * 1.6, 0], [am + gapA * 1.6, a1 - gapA, rng.range(-0.02, 0.0)]] as Array<[number, number, number]>) {
          const g = tileGeo(r0, r1, p, q, h, Math.max(1, Math.round(segs / 2)), rng);
          g.translate(0, yo + dy, 0);
          b.add(RS().stone, g);
        }
      } else {
        const g = tileGeo(r0, r1, a0 + gapA, a1 - gapA, h, segs, rng);
        g.translate(0, yo, 0);
        b.add(isBand || rng.chance(0.75) ? RS().stone : RS().mossy, g);
        if (isBand && i % 2 === 0) {
          const am = (a0 + a1) / 2;
          put(b, decoRune(), runeFlat((i / 2) % 3, 0.34), M4(cx, yo + h + 0.014, cz, am + Math.PI));
        }
      }
    }
    r += w;
    ringI++;
  }
  return { group: finish(b, 'ruinFloor'), colliders: [], footprint: { hw: radius, hd: radius } };
}

/** Worn stone steps rising toward -Z. Step i occupies z ∈ [-(i+1)·0.42, -i·0.42], top at y = (i+1)·0.18. */
export function buildStairs(width: number, steps: number, seed: number): Built {
  const rng = new Rng(seed * 389 + 11);
  const M = mats();
  const b = new Batch();
  const RISE = 0.18, RUN = 0.42;
  for (let i = 0; i < steps; i++) {
    const top = (i + 1) * RISE;
    const zc = -(i + 0.5) * RUN;
    const parts = Math.max(1, Math.round(width / rng.range(0.95, 1.4)));
    let x = -width / 2;
    for (let p = 0; p < parts; p++) {
      const w = p === parts - 1 ? width / 2 - x : (width / parts) * rng.range(0.82, 1.18);
      const hh = RISE + 0.34;
      const g = block(w - 0.014, hh, RUN + 0.07, rng, { seg: 2, chips: rng.int(0, 2), chipSize: 0.09 });
      // foot-worn dip toward the middle of the stair
      const pos = g.attributes.position;
      for (let k = 0; k < pos.count; k++) {
        if (pos.getY(k) > hh / 2 - 0.04) {
          const wx = x + w / 2 + pos.getX(k);
          pos.setY(k, pos.getY(k) - 0.028 * smoothstep(width * 0.42, 0, Math.abs(wx)) - (pos.getZ(k) > 0.1 ? 0.012 : 0));
        }
      }
      g.computeVertexNormals();
      g.applyMatrix4(M4(x + w / 2, top - hh / 2 + rng.range(-0.012, 0.006), zc + rng.range(-0.012, 0.012), rng.range(-0.012, 0.012), 1, rng.range(-0.012, 0.012)));
      shade(g, (q) => lerp(0.66, 1, smoothstep(top - 0.2, top - 0.02, q.y)));
      b.add((i + p) % 4 === 0 ? RS().mossy : RS().stone, g);
      x += w;
    }
    // low cheek stones along both sides (broken here and there)
    for (const s of [-1, 1]) {
      if (rng.chance(0.2)) continue;
      const ch = rng.range(0.3, 0.52);
      const g = block(0.34, ch + 0.4, RUN * rng.range(0.9, 1.05), rng, { chips: rng.int(1, 2), chipSize: 0.1 });
      g.applyMatrix4(M4(s * (width / 2 + 0.16), top + ch / 2 - 0.2, zc, rng.range(-0.05, 0.05)));
      shade(g, (q) => lerp(0.62, 1, smoothstep(top - 0.25, top + 0.1, q.y)));
      b.add(RS().mossy, g);
      if (rng.chance(0.22)) mossPad(b, rng, s * (width / 2 + 0.16), top + ch - 0.01, zc, 0.15);
    }
  }
  // newel stones at the bottom with glyphs
  for (const s of [-1, 1]) {
    put(b, RS().stone, block(0.46, 0.8, 0.46, rng, { seg: 2, chips: 2, chipSize: 0.1 }), M4(s * (width / 2 + 0.2), 0.36, 0.26), 0, 0.3, 0.55);
    put(b, decoRune(), runeQuad(s < 0 ? 0 : 2, 0.3), M4(s * (width / 2 + 0.2), 0.48, 0.26 + 0.265));
  }
  const len = steps * RUN;
  return {
    group: finish(b, 'ruinStairs'),
    colliders: [box(-(width / 2 + 0.18), -len / 2 + 0.13, 0.2, len / 2 + 0.25), box(width / 2 + 0.18, -len / 2 + 0.13, 0.2, len / 2 + 0.25)],
    anchors: { top: V3(0, steps * RISE, -len), bottom: V3(0, 0, 0.3) },
    footprint: { hw: width / 2 + 0.4, hd: len / 2 },
  };
}

// ---------------------------------------------------------------- dev showcase

function place(parent: THREE.Group, built: Built | THREE.Object3D, x: number, z: number, ry = 0, y = 0): THREE.Object3D {
  const g = (built as Built).group ?? (built as THREE.Object3D);
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent.add(g);
  for (const l of (built as Built).lights ?? []) {
    if (l.restoreOnly) continue;
  }
  return g;
}

function courtShowcase(awake = 0): Built {
  const group = new THREE.Group();
  place(group, buildFloorTiles(9.5, 3), 0, 0);
  const spring = buildSpring();
  place(group, spring, 0, 0.5);
  spring.group.userData.setAwake(awake);
  const gate = buildGate();
  place(group, gate, 0, -8.2);
  for (let i = 0; i < 3; i++) gate.group.userData.setRuneLit(i, awake);
  const cols: Array<[number, number, boolean]> = [[-6.2, -3.5, false], [6.2, -3.5, true], [-7.0, 2.0, true], [7.0, 2.0, false], [-4.6, 6.6, false], [4.6, 6.6, true]];
  cols.forEach(([x, z, br], i) => place(group, buildColumn(3.6, br, i + 1), x, z, i));
  place(group, buildWall(5.5, 2.6, 2, 0.7), -5.6, -8.3);
  place(group, buildWall(5.0, 2.6, 5, 0.9), 5.6, -8.3);
  place(group, buildWall(4.5, 2.2, 7, 0.8), -9.6, -2.5, Math.PI / 2);
  place(group, buildRubble(4, 1.6), 8.2, -5.5);
  place(group, buildRubble(9, 1.2), -7.8, 5.2);
  place(group, buildObelisk(2), 9.2, 5.4);
  place(group, buildBrazier(), -2.6, -6.2);
  place(group, buildBrazier(), 2.6, -6.2);
  place(group, buildPedestal(1), -8.2, -6.2, 0.4);
  const stone = buildRuneStone(1);
  stone.position.set(-8.2, 1.25, -6.2);
  group.add(stone);
  const update = (t: number) => stone.userData.update(t);
  return { group, colliders: [], update, lights: awake > 0 ? [{ pos: V3(0, 1.8, 0.5), color: PAL.rune, intensity: 14, distance: 13 }] : [] };
}

export const DEV: Record<string, () => THREE.Object3D | Built> = {
  echo: () => { const g = new THREE.Group(); [1, 2, 3, 4].forEach((k) => { const e = buildEchoStone(k).group; e.position.x = (k - 2.5) * 1.5; e.userData.setLit(k > 2 ? 1 : 0); g.add(e); }); return g; },
  menhirs: () => { const g = new THREE.Group(); [1, 2, 3, 4, 5].forEach((k) => { const e = buildMenhir(k, 1.4 + k * 0.2).group; e.position.x = (k - 3) * 1.4; g.add(e); }); return g; },
  column: () => buildColumn(3.6, false, 1),
  columnBroken: () => buildColumn(3.6, true, 2),
  arch: () => buildArch(2.2, 3.4, 1),
  archCollapsed: () => buildArch(2.2, 3.4, 3),
  wall: () => buildWall(6, 2.6, 2, 0.7),
  wallLow: () => buildWall(7, 1.6, 4, 1.0),
  gate: () => buildGate(),
  gateOpen: () => {
    const g = buildGate();
    g.group.userData.setOpen(0.55);
    [0, 1, 2].forEach((i) => g.group.userData.setRuneLit(i, 1));
    return g;
  },
  spring: () => buildSpring(),
  springAwake: () => {
    const s = buildSpring();
    s.group.userData.setAwake(1);
    [0, 1, 2].forEach((i) => s.group.userData.setSocketLit(i, 1));
    return { ...s, lights: s.lights!.map((l) => ({ ...l, restoreOnly: false })) };
  },
  pedestal: () => {
    const g = new THREE.Group();
    [0, 1, 2].forEach((i) => {
      const p = buildPedestal(i);
      p.group.position.x = (i - 1) * 1.6;
      p.group.userData.setLit(i === 1 ? 1 : 0);
      g.add(p.group);
    });
    return g;
  },
  runeStone: () => {
    const g = new THREE.Group();
    const stones = [0, 1, 2, 3].map((i) => {
      const s = buildRuneStone(i);
      s.position.set((i - 1.5) * 0.7, 0.6, 0);
      g.add(s);
      return s;
    });
    g.userData.update = (t: number) => stones.forEach((s) => s.userData.update(t));
    return g;
  },
  plate: () => {
    const g = new THREE.Group();
    const a = buildPressurePlate(), c = buildPressurePlate();
    c.group.position.x = 2.2;
    c.group.userData.setPressed(1);
    const blk = buildPushBlock();
    blk.position.set(2.2, 0.02, 0);
    const blk2 = buildPushBlock();
    blk2.position.set(-2.2, 0, 0.2);
    blk2.rotation.y = 0.3;
    g.add(a.group, c.group, blk, blk2);
    return g;
  },
  pushBlock: () => buildPushBlock(),
  brazier: () => {
    const b = buildBrazier();
    b.group.userData.setLit(1);
    return b;
  },
  statue: () => buildStatue(1),
  statueAwake: () => {
    const s = buildStatue(1);
    s.group.userData.setAwake(1);
    return { ...s, lights: s.lights!.map((l) => ({ ...l, restoreOnly: false })) };
  },
  obelisk: () => {
    const g = new THREE.Group();
    const a = buildObelisk(2), c = buildObelisk(3);
    c.group.position.x = 3;
    a.group.position.x = -1.5;
    g.add(a.group, c.group);
    return g;
  },
  rubble: () => buildRubble(3, 2),
  floor: () => buildFloorTiles(8, 3),
  stairs: () => buildStairs(2.6, 8, 1),
  // enlarged copies for close inspection (the game camera's near plane is 6 m)
  runeStoneBig: () => { const g = DEV.runeStone() as THREE.Object3D; g.scale.setScalar(5); return g; },
  pedestalBig: () => { const g = DEV.pedestal() as THREE.Object3D; g.scale.setScalar(2.5); return g; },
  brazierBig: () => { const b = DEV.brazier() as Built; b.group.scale.setScalar(3); return b.group; },
  court: () => courtShowcase(0),
  courtAwake: () => courtShowcase(1),
};
