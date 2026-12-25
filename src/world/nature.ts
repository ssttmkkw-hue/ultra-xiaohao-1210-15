// Nature dressing: hand-placed hero trees + rule-driven scatter (trees, bushes, ferns, flowers, mushrooms,
// reeds, lily pads, rocks, cliff boulders, flagstones). Rules follow the designed layout fields, so the
// composition stays authored: clear paths and sight-lines, dense rims, flowers where the light falls.
import * as THREE from 'three';
import { Batch, M4, slab, paint, prep } from '../core/geo';
import { Rng, fbm2, clamp, smoothstep, lerp, hash2 } from '../core/noise';
import { mats } from '../art/materials';
import {
  makeOak, makeBirch, makePine, makeWillow, makeBlossom, makeAncient, makeBush, makeFern, makeFlowers, makeMushrooms,
  makeReeds, makeGroundCard, makeStump, makeLog, mushroomMat, finishFoliage, FOLIAGE, Tree, FlowerKind,
} from './flora';
import { makeRock, RockKind } from './rocks';
import {
  heightAt, pathAt, pavedAt, forestAt, soilAt, slopeAt, waterDepthAt, isPlateau, cliffZ, lakeDistance, pathSamples, streamPath,
  SPOT, PATHS, WATER, WATER_UP, HALF, GARDENS, cleared,
} from './layout';
import { stampOcclusion as stampGround } from './terrain';
import type { Collider } from './types';

const CELL = 24;
const stampOcclusion: typeof stampGround = (x, z, ...rest) => { if (!cleared(x, z)) stampGround(x, z, ...rest); };

/** Static geometry bucketed into spatial chunks so frustum culling keeps draw cost low. */
export class ChunkSet {
  private cells = new Map<string, Batch>();
  put(mat: THREE.Material, geo: THREE.BufferGeometry, m: THREE.Matrix4) {
    const x = m.elements[12], z = m.elements[14];
    if (cleared(x, z)) return;
    this.cell(x, z).add(mat, geo, m);
  }
  putBatch(b: Batch, m: THREE.Matrix4) {
    if (cleared(m.elements[12], m.elements[14])) return;
    this.cell(m.elements[12], m.elements[14]).addBatch(b, m);
  }
  private cell(x: number, z: number): Batch {
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    let c = this.cells.get(key);
    if (!c) this.cells.set(key, (c = new Batch()));
    return c;
  }
  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [key, b] of this.cells) {
      const cg = finishFoliage(b.build({ name: `chunk_${key}` }));
      g.add(cg);
    }
    return g;
  }
}

export interface NatureResult {
  group: THREE.Group;
  colliders: Collider[];
  /** canopy positions for falling leaves / birds: x, y, z, radius */
  canopies: Array<[number, number, number, number]>;
  flowerSpots: Array<[number, number, number]>;
  lilyPads: Array<[number, number]>;
}

/** Areas that must stay free of trees/rocks: x, z, r */
export const KEEPOUT: Array<[number, number, number]> = [
  [SPOT.plaza.x, SPOT.plaza.y, 6], [SPOT.elderHouse.x, SPOT.elderHouse.y, 6.5], [SPOT.bakery.x, SPOT.bakery.y, 6.6], [SPOT.workshop.x, SPOT.workshop.y, 6.6],
  [SPOT.mill.x, SPOT.mill.y, 5.2], [SPOT.well.x, SPOT.well.y, 2.2], [SPOT.bridge.x, SPOT.bridge.y, 5], [SPOT.pier.x, SPOT.pier.y, 3.5],
  [SPOT.ruinCourt.x, SPOT.ruinCourt.y - 1, 13], [SPOT.puzzle.x, SPOT.puzzle.y, 6.5], [SPOT.statue.x, SPOT.statue.y, 3.4], [SPOT.start.x, SPOT.start.y, 3],
  [SPOT.ruinGate.x, SPOT.ruinGate.y, 4], [SPOT.grove.x, SPOT.grove.y, 3.2], [SPOT.meadow.x, SPOT.meadow.y, 3], [SPOT.island.x, SPOT.island.y, 1.2],
  [SPOT.waterfall.x, SPOT.waterfall.y, 4], [SPOT.ancientTree.x, SPOT.ancientTree.y, 5.5], [SPOT.heartTree.x, SPOT.heartTree.y, 3],
];
const keptOut = (x: number, z: number, pad = 0) => KEEPOUT.some(([kx, kz, r]) => Math.hypot(x - kx, z - kz) < r + pad);
for (const g of GARDENS) KEEPOUT.push([g[0], g[1], g[2] + 0.8]);

/** Is a path (or its near surroundings) at / near this point? */
function nearPath(x: number, z: number, r: number): number {
  let m = pathAt(x, z);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    m = Math.max(m, pathAt(x + Math.cos(a) * r, z + Math.sin(a) * r));
  }
  return m;
}

export function buildNature(): NatureResult {
  const t0 = performance.now();
  const M = mats();
  const rng = new Rng(4242);
  const chunks = new ChunkSet();
  const colliders: Collider[] = [];
  const canopies: NatureResult['canopies'] = [];
  const flowerSpots: NatureResult['flowerSpots'] = [];
  const lilyPads: NatureResult['lilyPads'] = [];
  const treeSpots: Array<[number, number, number]> = [];

  const placeTree = (t: Tree, x: number, z: number, s = 1, rot = rng.range(0, 6.28), solid = true) => {
    KEEPOUT.push([x, z, t.radius * s + 0.6]);
    treeSpots.push([x, z, t.radius * s]);
    if (cleared(x, z, true)) return;
    const y = heightAt(x, z);
    chunks.putBatch(t.batch, M4(x, y - 0.05, z, rot, s));
    if (solid) colliders.push({ kind: 'circle', x, z, r: t.radius * s });
    stampOcclusion(x, z, t.radius * s * 2.2 + 1.3, 0.55, 0.2);
    stampOcclusion(x, z, t.canopyR * s * 0.9, 0.16, 0.5);
    canopies.push([x, y + t.height * s * 0.75, z, t.canopyR * s]);
  };

  // ------------------------------------------------------------ hero trees (hand placed)
  placeTree(makeOak(101, 1.75, FOLIAGE.oak, 0, 1.25), SPOT.heartTree.x, SPOT.heartTree.y, 1, 0.6);
  placeTree(makeAncient(77), SPOT.ancientTree.x, SPOT.ancientTree.y, 1, 0);
  const blossoms: Array<[number, number, number]> = [[-14.6, 17.4, 0.85], [12.8, 12.2, 0.8], [33.5, 2.2, 0.9], [12.2, 31.4, 0.75], [-5.8, 34.2, 0.7], [39.5, 9.5, 0.8]];
  blossoms.forEach(([x, z, s], i) => placeTree(makeBlossom(200 + i, s), x, z));
  const willows: Array<[number, number, number]> = [[13.0, 38.8, 1.05], [30.0, 35.3, 0.62], [19.4, -13.2, 0.95], [38.5, 34.5, 1.0]];
  willows.forEach(([x, z, s], i) => placeTree(makeWillow(300 + i, s), x, z));
  const birches: Array<[number, number, number]> = [
    [19.2, 6.5, 1], [19.6, 17.2, 0.9], [26.4, 8.2, 1.05], [27.2, 17.5, 0.95], [25.8, 1.5, 0.9], [-2.8, 30.2, 1], [5.6, 30.5, 0.9], [13.5, 17.2, 0.85],
    [28.6, -6.5, 1], [19.6, -4.2, 0.95], [-17.5, 16.5, 1], [-5.5, 3.2, 0.95], [33, 16.5, 0.9], [42.5, 3.5, 1], [8, 36, 1], [-8, 38, 0.95],
  ];
  const birchVariants = [makeBirch(41), makeBirch(42), makeBirch(43)];
  birches.forEach(([x, z, s], i) => placeTree(birchVariants[i % 3], x, z, s));

  // ------------------------------------------------------------ forest fill
  const oaks = [makeOak(1), makeOak(2), makeOak(3, 1.15), makeOak(4, 0.9), makeOak(5, 1.1, FOLIAGE.oakDeep, 1), makeOak(6, 1.25, FOLIAGE.oakDeep, 1), makeOak(7, 1, FOLIAGE.oakDeep, 0)];
  const pines = [makePine(11), makePine(12, 1.1), makePine(13, 0.85), makePine(14, 1.2)];
  const goldOak = makeOak(21, 1.05, FOLIAGE.gold, 1);
  const STEP = 3.4;
  for (let gz = -HALF + 2; gz < HALF - 2; gz += STEP) {
    for (let gx = -HALF + 2; gx < HALF - 2; gx += STEP) {
      const x = gx + rng.range(0, STEP * 0.85), z = gz + rng.range(0, STEP * 0.85);
      const f = forestAt(x, z);
      if (f < 0.22 || rng.next() > f * 0.92) continue;
      if (waterDepthAt(x, z) > 0 || heightAt(x, z) < WATER + 0.5) continue;
      if (slopeAt(x, z) > 0.55) continue;
      if (keptOut(x, z, 1.2)) continue;
      if (nearPath(x, z, 2.0) > 0.12) continue;
      const rim = Math.max(Math.abs(x), Math.abs(z)) > 47;
      const plateau = isPlateau(x, z);
      // don't let canopies hide walkable paths: the patch of ground a crown covers on screen lies north of the trunk
      if (!rim) {
        const cover = Math.max(nearPath(x, z - 4.2, 2.6), nearPath(x, z - 2.2, 1.8), nearPath(x, z - 6.4, 2.2));
        if (cover > 0.25 && rng.next() < 0.9) continue;
      }
      const piney = clamp(smoothstep(-20, -45, x) * 0.5 + (rim ? 0.45 : 0) + (plateau ? 0.6 : 0) + smoothstep(-5, -20, z) * 0.25);
      const s = rng.range(0.85, 1.25) * (rim ? 1.15 : 1);
      if (rng.next() < piney) placeTree(rng.pick(pines), x, z, s);
      else if (rng.next() < 0.05 && !rim) placeTree(goldOak, x, z, s * 0.9);
      else if (rng.next() < 0.14) placeTree(rng.pick(birchVariants), x, z, s);
      else placeTree(rng.pick(oaks), x, z, s);
    }
  }

  // ------------------------------------------------------------ rocks
  const rockVar: Record<RockKind, THREE.BufferGeometry[]> = { boulder: [], slab: [], spire: [], pebble: [], chunk: [] };
  (Object.keys(rockVar) as RockKind[]).forEach((k, ki) => { for (let i = 0; i < (k === 'pebble' ? 4 : 5); i++) rockVar[k].push(makeRock(ki * 10 + i + 1, k)); });
  const placeRock = (kind: RockKind, x: number, z: number, s: number, mossy = false, sink = 0.12, yOverride?: number, solid = true, sy = 1) => {
    const g = rng.pick(rockVar[kind]).clone();
    const y = (yOverride ?? heightAt(x, z)) - sink * s;
    chunks.put(mossy ? M.rockMossy : M.rock, g, M4(x, y, z, rng.range(0, 6.28), s, rng.range(-0.12, 0.12), rng.range(-0.12, 0.12), s * sy, s));
    if (solid && s > 0.45) colliders.push({ kind: 'circle', x, z, r: s * 0.82 });
    if (s > 0.3) stampOcclusion(x, z, s * 1.7, 0.5, 0.45);
  };
  // cliff line: big chunks half-buried in the face, boulders at the foot
  for (let x = -58; x < 58; x += rng.range(1.5, 2.6)) {
    const cz = cliffZ(x);
    if (Math.abs(x - 24) < 3.2) continue; // waterfall
    if (nearPath(x, cz, 2.6) > 0.1 || nearPath(x, cz - 2, 2.2) > 0.1) continue; // the ramp
    const s = rng.range(1.5, 2.6);
    placeRock('chunk', x + rng.range(-0.4, 0.4), cz + rng.range(-0.2, 0.9), s, rng.chance(0.5), 0, heightAt(x, cz + 0.2) - s * 0.35, false, rng.range(1.0, 1.5));
    if (rng.chance(0.55)) placeRock(rng.chance(0.5) ? 'boulder' : 'slab', x + rng.range(-1, 1), cz + rng.range(2.2, 4.2), rng.range(0.5, 1.2), true);
  }
  // the ramp cut: chunks shoring up both embankments so the cut isn't a bare textured slope
  {
    const keep = rng.state; // don't disturb the hand-checked scatter that follows
    rng.state = 90417;
    const ramp = pathSamples('deep').filter((q) => q[1] < -18.5 && q[1] > -29.5);
    let acc = 0;
    for (let i = 1; i < ramp.length - 1; i++) {
      acc += Math.hypot(ramp[i][0] - ramp[i - 1][0], ramp[i][1] - ramp[i - 1][1]);
      if (acc < 1.6) continue;
      acc = 0;
      const tx = ramp[i + 1][0] - ramp[i - 1][0], tz = ramp[i + 1][1] - ramp[i - 1][1];
      const tl = Math.hypot(tx, tz) || 1;
      for (const side of [-1, 1]) {
        let best = 0, bx = 0, bz = 0;
        for (let d = 2.3; d <= 5.2; d += 0.3) {
          const x = ramp[i][0] + (-tz / tl) * d * side, z = ramp[i][1] + (tx / tl) * d * side;
          const sl = slopeAt(x, z);
          if (sl > best) { best = sl; bx = x; bz = z; }
        }
        if (best < 0.33 || nearPath(bx, bz, 1.3) > 0.08) continue;
        const sz = rng.range(0.85, 1.5);
        placeRock(rng.chance(0.7) ? 'chunk' : 'boulder', bx + rng.range(-0.2, 0.2), bz + rng.range(-0.2, 0.2), sz, rng.chance(0.5), 0, heightAt(bx, bz) - sz * 0.32, false, rng.range(0.9, 1.3));
      }
    }
    rng.state = keep;
  }
  // flanking the waterfall
  for (const [x, z, s] of [[21.2, -21.2, 2.4], [26.9, -21.4, 2.6], [20.6, -19.4, 1.3], [27.6, -19.2, 1.5], [22.2, -22.6, 1.8], [25.8, -22.8, 1.9]] as const) {
    placeRock('chunk', x, z, s, true, 0, heightAt(x, z) - s * 0.3, false, 1.4);
  }
  // stream: boulders on the banks and a few in the current
  const st = streamPath();
  for (let i = 4; i < st.length - 4; i += 3) {
    const [sx, sz, w] = st[i];
    const nx = st[i + 1][1] - st[i - 1][1], nz = -(st[i + 1][0] - st[i - 1][0]);
    const l = Math.hypot(nx, nz) || 1;
    for (const side of [-1, 1]) {
      if (!rng.chance(0.5)) continue;
      const d = w + rng.range(-0.2, 0.9);
      const x = sx + (nx / l) * d * side, z = sz + (nz / l) * d * side;
      if (keptOut(x, z, -2)) continue;
      placeRock(rng.chance(0.3) ? 'slab' : 'boulder', x, z, rng.range(0.35, 0.95), rng.chance(0.6), 0.25);
    }
    if (rng.chance(0.22) && Math.abs(sz - SPOT.bridge.y) > 4) placeRock('boulder', sx + rng.range(-0.6, 0.6), sz + rng.range(-0.6, 0.6), rng.range(0.4, 0.7), true, 0.3, WATER - 0.25);
  }
  // lake shore slabs & forest boulders, pebbles by the paths
  for (let i = 0; i < 520; i++) {
    const x = rng.range(-56, 56), z = rng.range(-56, 56);
    if (keptOut(x, z, 0.5) || waterDepthAt(x, z) > 0.1) continue;
    const pth = nearPath(x, z, 1.0);
    const ld = lakeDistance(x, z);
    const f = forestAt(x, z);
    if (ld > 0.2 && ld < 2.2 && rng.chance(0.5)) placeRock(rng.chance(0.5) ? 'slab' : 'boulder', x, z, rng.range(0.3, 0.9), rng.chance(0.4), 0.2);
    else if (f > 0.4 && pth < 0.05 && rng.chance(0.28)) placeRock(rng.chance(0.25) ? 'spire' : 'boulder', x, z, rng.range(0.5, 1.5), true, 0.2);
    else if (pth > 0.1 && pth < 0.45 && rng.chance(0.4)) placeRock('pebble', x, z, rng.range(0.12, 0.3), false, 0.3, undefined, false);
    else if (isPlateau(x, z) && pth < 0.05 && rng.chance(0.2)) placeRock(rng.chance(0.4) ? 'spire' : 'boulder', x, z, rng.range(0.5, 1.4), rng.chance(0.5), 0.2);
  }
  // pebble clusters at path edges (denser, authored along the routes)
  for (const p of PATHS) {
    const samples = pathSamples(p.name);
    for (let i = 0; i < samples.length; i += 3) {
      if (!rng.chance(0.35)) continue;
      const [sx, sz] = samples[i];
      const a = rng.range(0, 6.28), d = p.width + rng.range(-0.2, 0.5);
      const x = sx + Math.cos(a) * d, z = sz + Math.sin(a) * d;
      if (waterDepthAt(x, z) > 0 || keptOut(x, z, -1.5)) continue;
      const n = rng.int(1, 3);
      for (let k = 0; k < n; k++) placeRock('pebble', x + rng.range(-0.3, 0.3), z + rng.range(-0.3, 0.3), rng.range(0.1, 0.24), false, 0.35, undefined, false);
    }
  }

  // ------------------------------------------------------------ flagstones on paved routes + plaza
  const stoneTint = [0xf2e6cf, 0xe0d6c4, 0xfbeed4, 0xd6d0c6, 0xe9dcc4];
  const placeFlag = (x: number, z: number, r: number) => {
    if (waterDepthAt(x, z) > 0 || heightAt(x, z) < WATER + 0.25) return;
    const g = slab(r, 0.075, rng.int(5, 7), rng, 0.2, 0.45);
    const c = new THREE.Color(rng.pick(stoneTint)).multiplyScalar(rng.range(1.2, 1.55));
    c.r *= 1.12; c.b *= 0.86;
    paint(g, (p, n, out) => out.copy(c).multiplyScalar(n.y > 0.5 ? 1 : 0.55));
    chunks.put(M.flagstone, g, M4(x, heightAt(x, z) - 0.015, z, rng.range(0, 6.28), 1, rng.range(-0.03, 0.03), rng.range(-0.03, 0.03)));
  };
  for (const p of PATHS) {
    if (p.paved <= 0) continue;
    const samples = pathSamples(p.name);
    for (let i = 1; i < samples.length - 1; i++) {
      const [sx, sz] = samples[i];
      const tx = samples[i + 1][0] - samples[i - 1][0], tz = samples[i + 1][1] - samples[i - 1][1];
      const l = Math.hypot(tx, tz) || 1;
      const nx = -tz / l, nz = tx / l;
      const lanes = 3;
      for (let k = 0; k < lanes; k++) {
        const off = ((k + 0.5) / lanes - 0.5) * 2 * (p.width - 0.25) + rng.range(-0.12, 0.12);
        const x = sx + nx * off + (tx / l) * rng.range(-0.15, 0.15), z = sz + nz * off + (tz / l) * rng.range(-0.15, 0.15);
        const pv = pavedAt(x, z);
        if (rng.next() > pv * p.paved * 1.15) continue;
        if (Math.hypot(x - SPOT.plaza.x, z - SPOT.plaza.y) < 4.9) continue;
        if (Math.hypot(x - SPOT.bridge.x, z - SPOT.bridge.y) < 3.6) continue;
        placeFlag(x, z, rng.range(0.3, 0.46));
      }
    }
  }
  // plaza: concentric rings of flagstones around a centre stone
  for (let ring = 0; ring < 9; ring++) {
    const r = 0.3 + ring * 0.56;
    const n = Math.max(1, Math.round((2 * Math.PI * r) / 0.62));
    const a0 = rng.range(0, 6.28);
    for (let k = 0; k < n; k++) {
      if (ring > 5 && rng.chance(0.18 + (ring - 5) * 0.12)) continue;
      const a = a0 + (k / n) * Math.PI * 2;
      placeFlag(SPOT.plaza.x + Math.cos(a) * r + rng.range(-0.04, 0.04), SPOT.plaza.y + Math.sin(a) * r + rng.range(-0.04, 0.04), ring === 0 ? 0.46 : rng.range(0.27, 0.34));
    }
  }

  // ------------------------------------------------------------ undergrowth
  const fernVar = [makeFern(1), makeFern(2, 1.2), makeFern(3, 0.8), makeFern(4, 1.4)];
  const bushVar = [makeBush(1), makeBush(2, 1.2), makeBush(3, 0.85, FOLIAGE.bushBlue), makeBush(4, 1.1, FOLIAGE.bushBlue, 1), makeBush(5, 1.0, FOLIAGE.bush, 3), makeBush(6, 1.3, FOLIAGE.oakDeep)];
  const flowerKinds: FlowerKind[] = ['daisy', 'bluebell', 'poppy', 'blossom'];
  const flowerVar: Record<string, THREE.BufferGeometry[]> = {};
  for (const k of flowerKinds) flowerVar[k] = [makeFlowers(1, k, 4), makeFlowers(2, k, 6, 0.45), makeFlowers(3, k, 3, 0.25)];
  const shroomVar = [makeMushrooms(1, 0), makeMushrooms(2, 1), makeMushrooms(3, 1), makeMushrooms(4, 2), makeMushrooms(5, 0, 1.3)];
  const reedVar = [makeReeds(1), makeReeds(2, 1.2)];
  const clover = makeGroundCard('clover', 0.55, 0);
  const leafA = makeGroundCard('leafAutumn', 0.16, 0), leafG = makeGroundCard('leafGreen', 0.16, 0);
  const pad = makeGroundCard('lilypad', 1, 0);
  const lilyFlower = makeFlowers(9, 'lily', 1, 0.01);
  const shMat = mushroomMat();

  const free = (x: number, z: number, pathMax = 0.12) => waterDepthAt(x, z) <= 0 && heightAt(x, z) > (isPlateau(x, z) ? WATER_UP : WATER) + 0.3 && pathAt(x, z) < pathMax && soilAt(x, z) < 0.2 && slopeAt(x, z) < 0.6;

  // bushes: forest edges, along cliff feet, hedging the hidden grove, around houses' backs
  for (let i = 0; i < 2600; i++) {
    const x = rng.range(-57, 57), z = rng.range(-57, 57);
    if (!free(x, z, 0.05) || keptOut(x, z, 0.2)) continue;
    const f = forestAt(x, z);
    const edge = smoothstep(0.08, 0.3, f) * smoothstep(0.75, 0.4, f);
    const cliff = smoothstep(5, 1.5, z - cliffZ(x)) * (z > cliffZ(x) ? 1 : 0);
    const grove = smoothstep(7.5, 5.5, Math.hypot(x - SPOT.grove.x, z - SPOT.grove.y)) * smoothstep(3.8, 4.6, Math.hypot(x - SPOT.grove.x, z - SPOT.grove.y));
    const prob = Math.max(edge * 0.22, cliff * 0.2, grove * 0.9, f * 0.06);
    if (rng.next() > prob) continue;
    if (nearPath(x, z, 1.1) > 0.15 && grove < 0.5) continue;
    const y = heightAt(x, z);
    chunks.putBatch(rng.pick(bushVar), M4(x, y - 0.05, z, rng.range(0, 6.28), rng.range(0.8, 1.35)));
    colliders.push({ kind: 'circle', x, z, r: 0.42 });
    stampOcclusion(x, z, 1.1, 0.4, 0.3);
  }
  // ferns: shaded forest floor, tree bases, stream banks
  for (let i = 0; i < 5200; i++) {
    const x = rng.range(-57, 57), z = rng.range(-57, 57);
    if (!free(x, z, 0.2)) continue;
    const f = forestAt(x, z);
    const n = fbm2(x * 0.12, z * 0.12, 2, 5);
    const prob = f * smoothstep(0.35, 0.65, n) * 0.55 + (isPlateau(x, z) ? 0.03 : 0);
    if (rng.next() > prob) continue;
    chunks.put(M.plant, rng.pick(fernVar).clone(), M4(x, heightAt(x, z) - 0.02, z, rng.range(0, 6.28), rng.range(0.8, 1.4)));
  }
  for (const [tx, tz, tr] of treeSpots) {
    const n = rng.int(0, 3);
    for (let k = 0; k < n; k++) {
      const a = rng.range(0, 6.28), d = tr + rng.range(0.3, 1.1);
      const x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d;
      if (!free(x, z, 0.2)) continue;
      if (rng.chance(0.55)) chunks.put(M.plant, rng.pick(fernVar).clone(), M4(x, heightAt(x, z) - 0.02, z, rng.range(0, 6.28), rng.range(0.7, 1.2)));
      else chunks.put(shMat, rng.pick(shroomVar).clone(), M4(x, heightAt(x, z), z, rng.range(0, 6.28), rng.range(0.6, 1.05)));
    }
  }
  // flowers: authored colour fields
  const flowerField = (x: number, z: number): [FlowerKind, number] | null => {
    const n = fbm2(x * 0.16 + 3, z * 0.16 + 9, 3, 12);
    const n2 = fbm2(x * 0.3 + 30, z * 0.3 + 1, 2, 14);
    const f = forestAt(x, z);
    // east meadow: sweeping poppy + daisy drifts
    const dm = Math.hypot(x - SPOT.meadow.x, z - SPOT.meadow.y);
    if (dm < 12 && x > 27) return [n > 0.56 ? 'poppy' : n < 0.42 ? 'daisy' : 'blossom', smoothstep(12, 5, dm) * (0.25 + smoothstep(0.35, 0.7, n2) * 0.75) * 0.6];
    // bluebells carpet the ancient tree's glade and forest shade
    const da = Math.hypot(x - SPOT.ancientTree.x, z - SPOT.ancientTree.y);
    if (da < 11) return ['bluebell', smoothstep(11, 4, da) * smoothstep(0.4, 0.6, n) * 0.5];
    if (f > 0.35) return ['bluebell', smoothstep(0.58, 0.72, n) * 0.22];
    // hidden grove sparkles with everything
    const dg = Math.hypot(x - SPOT.grove.x, z - SPOT.grove.y);
    if (dg < 4.5) return [n2 > 0.5 ? 'blossom' : 'daisy', 0.55];
    // village verges & stream banks: daisies and pink blossoms in small drifts
    if (isPlateau(x, z)) return ['daisy', smoothstep(0.6, 0.75, n) * 0.25];
    return [n2 > 0.55 ? 'daisy' : 'blossom', smoothstep(0.55, 0.7, n) * 0.3 + smoothstep(0.5, 0.15, nearPath(x, z, 0.9)) * 0.0];
  };
  for (let i = 0; i < 16000; i++) {
    const x = rng.range(-57, 57), z = rng.range(-57, 57);
    if (!free(x, z, 0.22)) continue;
    const ff = flowerField(x, z);
    if (!ff || rng.next() > ff[1]) continue;
    chunks.put(M.plant, rng.pick(flowerVar[ff[0]]).clone(), M4(x, heightAt(x, z) - 0.01, z, rng.range(0, 6.28), rng.range(0.85, 1.25)));
    if (rng.chance(0.08)) flowerSpots.push([x, heightAt(x, z) + 0.4, z]);
  }
  // clover patches + fallen leaves under trees
  for (let i = 0; i < 2600; i++) {
    const x = rng.range(-57, 57), z = rng.range(-57, 57);
    if (!free(x, z, 0.5)) continue;
    const f = forestAt(x, z);
    if (rng.chance(0.3 + f * 0.5)) {
      const g = (rng.chance(0.6) ? leafA : leafG).clone();
      chunks.put(M.plant, g, M4(x, heightAt(x, z) + 0.035, z, rng.range(0, 6.28), rng.range(0.8, 1.4), rng.range(-0.25, 0.25), rng.range(-0.25, 0.25)));
    }
  }
  // reeds at the water's edge
  for (let i = 0; i < 9000; i++) {
    const x = rng.range(12, 50), z = rng.range(-22, 52);
    const d = waterDepthAt(x, z);
    const h = heightAt(x, z);
    if (!(d > 0.02 && d < 0.3) && !(d <= 0 && h < WATER + 0.16)) continue;
    if (keptOut(x, z, -1) || pathAt(x, z) > 0.2) continue;
    const n = fbm2(x * 0.25, z * 0.25, 2, 77);
    if (n < 0.52 || rng.next() > 0.5) continue;
    chunks.put(M.plant, rng.pick(reedVar).clone(), M4(x, Math.max(h, WATER - 0.25), z, rng.range(0, 6.28), rng.range(0.8, 1.3)));
  }
  // lily pads drifting in the calm shallows of the lake
  for (let i = 0; i < 1500; i++) {
    const x = rng.range(14, 46), z = rng.range(24, 50);
    const d = waterDepthAt(x, z);
    if (d < 0.25 || d > 1.5 || lakeDistance(x, z) > -0.8) continue;
    const n = fbm2(x * 0.22 + 5, z * 0.22, 2, 91);
    if (n < 0.58 || rng.next() > 0.32) continue;
    if (lilyPads.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < 0.75)) continue;
    const s = rng.range(0.5, 0.95);
    chunks.put(M.plant, pad.clone(), M4(x, WATER + 0.025, z, rng.range(0, 6.28), s));
    lilyPads.push([x, z]);
    if (rng.chance(0.22)) chunks.put(M.plant, lilyFlower.clone(), M4(x + rng.range(-0.2, 0.2), WATER - 0.2, z + rng.range(-0.2, 0.2), rng.range(0, 6.28), 1.5));
  }
  // stumps and logs in the woods
  for (let i = 0; i < 60; i++) {
    const x = rng.range(-56, 20), z = rng.range(-22, 50);
    if (!free(x, z, 0.05) || forestAt(x, z) < 0.3 || keptOut(x, z, 0.5)) continue;
    if (rng.chance(0.5)) {
      chunks.putBatch(makeStump(i), M4(x, heightAt(x, z), z, rng.range(0, 6.28), rng.range(0.9, 1.4)));
      colliders.push({ kind: 'circle', x, z, r: 0.45 });
    } else {
      chunks.putBatch(makeLog(i, rng.range(1.8, 3)), M4(x, heightAt(x, z) - 0.06, z, rng.range(0, 6.28), 1));
      colliders.push({ kind: 'circle', x, z, r: 0.7 });
    }
    stampOcclusion(x, z, 1.2, 0.4);
  }
  void clover; void lerp; void hash2; void prep;

  const group = chunks.build();
  group.name = 'nature';
  // eslint-disable-next-line no-console
  console.log(`[nature] ${treeSpots.length} trees, ${colliders.length} colliders, built in ${(performance.now() - t0).toFixed(0)}ms`);
  return { group, colliders: colliders.filter((c) => !cleared(c.x, c.z)), canopies, flowerSpots, lilyPads };
}
