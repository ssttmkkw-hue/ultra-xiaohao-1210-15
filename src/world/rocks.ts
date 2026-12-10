// Sculpted rocks: noise-displaced icospheres chiselled by random planes into faceted, weathered forms.
import * as THREE from 'three';
import { blob, paint } from '../core/geo';
import { Rng, fbm3, clamp, smoothstep } from '../core/noise';
import { mats } from '../art/materials';

export type RockKind = 'boulder' | 'slab' | 'spire' | 'pebble' | 'chunk';

const _v = new THREE.Vector3(), _n = new THREE.Vector3();

/** Unit-scale rock (≈1 m radius), sitting on y=0 with its foot slightly buried. */
export function makeRock(seed: number, kind: RockKind = 'boulder'): THREE.BufferGeometry {
  const rng = new Rng(seed * 7 + 3);
  const detail = kind === 'pebble' ? 1 : kind === 'chunk' ? 3 : 2;
  const sx = kind === 'slab' ? rng.range(1.2, 1.6) : kind === 'spire' ? rng.range(0.55, 0.75) : rng.range(0.85, 1.25);
  const sy = kind === 'slab' ? rng.range(0.32, 0.5) : kind === 'spire' ? rng.range(1.5, 2.2) : kind === 'chunk' ? rng.range(0.9, 1.3) : rng.range(0.6, 0.9);
  const sz = kind === 'slab' ? rng.range(0.9, 1.3) : kind === 'spire' ? rng.range(0.55, 0.75) : rng.range(0.8, 1.15);
  const g = blob(1, detail, sx, sy, sz);
  const pos = g.attributes.position;
  // 1. lumpy displacement
  const f = kind === 'chunk' ? 1.1 : 0.9;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    const d = (fbm3(_v.x * f + seed, _v.y * f, _v.z * f, 3, seed) - 0.5) * 0.55;
    _n.copy(_v).normalize();
    pos.setXYZ(i, _v.x + _n.x * d, _v.y + _n.y * d, _v.z + _n.z * d);
  }
  // 2. chisel planes → flat facets with crisp edges
  const cuts = kind === 'pebble' ? 3 : kind === 'chunk' ? 12 : 8;
  for (let c = 0; c < cuts; c++) {
    _n.set(rng.range(-1, 1), rng.range(-0.25, 1), rng.range(-1, 1)).normalize();
    if (kind === 'slab' && c < 2) _n.set(rng.range(-0.15, 0.15), 1, rng.range(-0.15, 0.15)).normalize();
    // support distance along n
    let sup = 0;
    for (let i = 0; i < pos.count; i++) sup = Math.max(sup, _v.fromBufferAttribute(pos, i).dot(_n));
    const d = sup * rng.range(0.62, 0.86);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i);
      const over = _v.dot(_n) - d;
      if (over > 0) pos.setXYZ(i, _v.x - _n.x * over, _v.y - _n.y * over, _v.z - _n.z * over);
    }
  }
  // 3. flat-ish foot
  let minY = 1e9;
  for (let i = 0; i < pos.count; i++) minY = Math.min(minY, pos.getY(i));
  const foot = minY + (kind === 'spire' ? 0.25 : 0.3) * sy;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setY(i, (y < foot ? foot - (foot - y) * 0.25 : y) - foot - 0.02);
  }
  g.computeVertexNormals();
  // 4. painted tone: cool/warm variation, darker foot + crevices, lighter worn tops
  const warm = rng.range(0, 1);
  let maxY = 0;
  for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
  paint(g, (p, n, out) => {
    const ao = 0.55 + 0.45 * smoothstep(-0.05, 0.45 * maxY + 0.1, p.y);
    const cav = fbm3(p.x * 2.2, p.y * 2.2, p.z * 2.2, 2, seed + 9);
    const k = ao * (0.84 + cav * 0.3) * (0.92 + clamp(n.y) * 0.16);
    out.setRGB(1.0 + warm * 0.06, 1.0, 1.0 - warm * 0.1 + (1 - warm) * 0.05).multiplyScalar(k);
  });
  return g;
}

/** Pile of small stones merged into one geometry (footprint radius ≈ r). */
export function rockMaterial(mossy = false) {
  return mossy ? mats().rockMossy : mats().rock;
}

export const DEV: Record<string, () => THREE.Object3D> = {
  rocks: () => {
    const g = new THREE.Group();
    const kinds: RockKind[] = ['boulder', 'slab', 'spire', 'pebble', 'chunk'];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(makeRock(i + 1, kinds[i % 5]), i % 2 ? mats().rock : mats().rockMossy);
      m.position.set((i % 5) * 2.6 - 5.2, 0, i < 5 ? 0 : 2.6);
      m.scale.setScalar(i % 5 === 3 ? 0.4 : 1);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    return g;
  },
};
