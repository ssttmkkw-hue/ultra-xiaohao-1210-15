// World assembly: places the village, bridge, pier, props and the ruin site onto the terrain layout, registers
// collision, decks, lights and smoke, and exposes the interactive pieces (gate, spring, plates...) to gameplay.
import * as THREE from 'three';
import { SPOT, SITES, ECHO_SPOTS, heightAt, WATER, pathSamples, isPlateau, GARDENS } from './layout';
import { makeBush, makeFern, makeFlowers, makeLog, makeMushrooms, mushroomMat, finishFoliage, FOLIAGE } from './flora';
import { Batch, M4 } from '../core/geo';
import { Rng } from '../core/noise';
import * as B from './buildings';
import * as R from './ruins';
import { stampOcclusion, stampOcclusionBox } from './terrain';
import { mats, G } from '../art/materials';
import { textures } from '../art/textures';
import { PAL } from '../art/style';
import type { Built, Collider, PointLightDef } from './types';
import { Physics, transformCollider, DynCollider } from '../game/physics';
import { makeFlame } from '../game/fx';
import type { PuffSource } from './life';

export interface LightRef extends PointLightDef {
  /** 0..1 gameplay-driven level (lanterns start unlit) */
  level: number;
}
export interface Lantern {
  pos: THREE.Vector3;
  lit: boolean;
  setLit(on: boolean): void;
}
export interface Brazier {
  pos: THREE.Vector3;
  setLit(t: number): void;
}
export interface Sign {
  pos: THREE.Vector3;
  title: string;
  lines: string[];
}
/** A chime stone the hero can ring with the sword. */
export interface EchoStone {
  pos: THREE.Vector3;
  setLit(t: number): void;
  swing(angle: number): void;
}
/** Somewhere to sit down and let time pass. */
export interface RestSpot {
  pos: THREE.Vector3;
  camp: boolean;
}
export interface PlaceOpts { y?: number; sink?: number; scale?: number; occlude?: number; noCollide?: boolean; lightLevel?: number }
export interface Placed { built: Built; anchor(name: string): THREE.Vector3; lights: LightRef[]; group: THREE.Group }
export interface World {
  /** put a generated prop into the world: collision, lights, smoke and ground occlusion included */
  place(b: Built, x: number, z: number, rot?: number, o?: PlaceOpts): Placed;
  updates: Array<(t: number, dt: number) => void>;
  /** switches for SCENERY entries (content/places.ts), by id */
  scenery: Record<string, (on: boolean) => void>;
  group: THREE.Group;
  lights: LightRef[];
  lanterns: Lantern[];
  braziers: Brazier[];
  signs: Sign[];
  smoke: PuffSource[];
  gate: { pos: THREE.Vector3; rot: number; door: DynCollider; setOpen(t: number): void; setRuneLit(i: number, t: number): void };
  spring: { pos: THREE.Vector3; sockets: THREE.Vector3[]; setAwake(t: number): void; setSocketLit(i: number, t: number): void; bud: THREE.Vector3 };
  statue: { pos: THREE.Vector3; setAwake(t: number): void };
  echoes: EchoStone[];
  rests: RestSpot[];
  /** 0 day → 1 night: windows and lamps burn brighter against the dark */
  setNight(k: number): void;
  plates: Array<{ pos: THREE.Vector3; cell: [number, number]; setPressed(t: number): void }>;
  puzzle: { origin: THREE.Vector2; cell: number };
  pedestals: { forest: { pos: THREE.Vector3; socket: THREE.Vector3; setLit(t: number): void }; stone: { pos: THREE.Vector3; socket: THREE.Vector3; setLit(t: number): void } };
  /** named world-space points for NPCs, chests and so on */
  spots: Record<string, THREE.Vector3>;
  potSpots: Array<[number, number, number]>;
  update(time: number, dt: number): void;
  /** 0..1: grows the flowers that return with the spring */
  setBloom(k: number): void;
  /** fades the small pool of real point lights toward the lights nearest the focus */
  updateLights(focus: THREE.Vector3, restore: number, dt: number): void;
}

const POOL = 5;

export function buildWorld(physics: Physics): World {
  const group = new THREE.Group();
  group.name = 'world';
  const M = mats();
  const lights: LightRef[] = [];
  const smoke: PuffSource[] = [];
  const updates: Array<(t: number, dt: number) => void> = [];
  const spots: Record<string, THREE.Vector3> = {};
  const signs: Sign[] = [];
  const lanterns: Lantern[] = [];
  const braziers: Brazier[] = [];

  const place = (b: Built, x: number, z: number, rot = 0, o: PlaceOpts = {}): Placed => {
    const y = o.y ?? heightAt(x, z) - (o.sink ?? 0);
    b.group.position.set(x, y, z);
    b.group.rotation.y = rot;
    if (o.scale) b.group.scale.setScalar(o.scale);
    b.group.updateMatrixWorld(true);
    group.add(b.group);
    if (!o.noCollide) physics.addStatics(b.colliders, b.group.matrixWorld);
    const refs: LightRef[] = [];
    for (const l of b.lights ?? []) {
      const ref: LightRef = { ...l, pos: l.pos.clone().applyMatrix4(b.group.matrixWorld), level: o.lightLevel ?? 1 };
      lights.push(ref);
      refs.push(ref);
    }
    for (const s of b.smoke ?? []) smoke.push({ pos: s.clone().applyMatrix4(b.group.matrixWorld), kind: 'smoke' });
    if (b.update) updates.push(b.update);
    if (b.footprint && o.occlude !== 0) stampOcclusionBox(x, z, b.footprint.hw + 0.25, b.footprint.hd + 0.25, rot, o.occlude ?? 0.62, 1.1);
    const anchor = (name: string) => (b.anchors?.[name] ?? new THREE.Vector3()).clone().applyMatrix4(b.group.matrixWorld);
    return { built: b, anchor, lights: refs, group: b.group };
  };
  const wpt = (x: number, z: number, dy = 0) => new THREE.Vector3(x, heightAt(x, z) + dy, z);

  // ================================================================ village
  const elder = place(B.buildHouse('elder'), SPOT.elderHouse.x, SPOT.elderHouse.y, 0);
  const bakery = place(B.buildHouse('bakery'), SPOT.bakery.x, SPOT.bakery.y, 0);
  const workshop = place(B.buildHouse('workshop'), SPOT.workshop.x, SPOT.workshop.y, 0.06);
  const mill = place(B.buildHouse('mill'), SPOT.mill.x, SPOT.mill.y, 0, { y: -0.22 });
  spots.elderDoor = elder.anchor('door');
  spots.bakeryDoor = bakery.anchor('door');
  spots.bakeryStall = bakery.anchor('stall');
  spots.workshopDoor = workshop.anchor('door');
  spots.workshopBench = workshop.anchor('bench');
  spots.millDoor = mill.anchor('door');
  spots.millWheel = mill.anchor('wheel');

  const well = place(B.buildWell(), SPOT.well.x, SPOT.well.y, 0.3);
  spots.well = well.anchor('use');
  stampOcclusion(SPOT.well.x, SPOT.well.y, 1.6, 0.5);

  // bridge over the stream
  {
    const L = 6.8, bx = SPOT.bridge.x, bz = SPOT.bridge.y;
    const base = (heightAt(bx - L / 2 - 0.2, bz) + heightAt(bx + L / 2 + 0.2, bz)) / 2 - 0.03;
    place(B.buildBridge(L), bx, bz, 0, { y: base, occlude: 0 });
    physics.decks.push({ x: bx, z: bz, hw: L / 2 + 0.15, hd: 0.98, rot: 0, height: (lx) => base + B.bridgeDeckY(lx, L) + 0.02, surface: 'wood' });
    stampOcclusion(bx - L / 2, bz, 1.4, 0.4);
    stampOcclusion(bx + L / 2, bz, 1.4, 0.4);
  }
  // fishing pier into the lake
  {
    const len = 6.4, rot = -0.62, py = WATER + 0.14;
    const p = place(B.buildPier(len), SPOT.pier.x, SPOT.pier.y, rot, { y: py, occlude: 0 });
    const c = new THREE.Vector3(len / 2, 0, 0).applyMatrix4(p.group.matrixWorld);
    physics.decks.push({ x: c.x, z: c.z, hw: len / 2 + 0.1, hd: 0.8, rot, height: () => py + B.PIER_DECK_Y, surface: 'wood' });
    spots.pierEnd = p.anchor('end');
  }

  // fences (world-space polylines)
  const fence = (pts: Array<[number, number]>) => {
    const b = B.buildFence(pts.map(([x, z]) => [x, heightAt(x, z), z] as [number, number, number]));
    group.add(b.group);
    physics.addStatics(b.colliders);
    for (let i = 0; i < pts.length - 1; i++) {
      const n = Math.ceil(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / 1.2);
      for (let k = 0; k <= n; k++) stampOcclusion(pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * k) / n, pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * k) / n, 0.55, 0.22);
    }
  };
  fence([[-14.4, 19.2], [-18.3, 19.5], [-18.6, 26.3], [-15.0, 26.7]]);
  fence([[-15.0, 30.5], [-10.8, 30.6], [-10.5, 28.0]]);
  fence([[14.7, 2.9], [18.1, 3.2], [18.4, 9.8], [15.0, 9.9]]);
  fence([[-4.4, 20.3], [-1.5, 20.5], [-1.3, 24.4]]);
  fence([[2.6, 36.2], [2.9, 41.5], [3.4, 46.5]]);
  fence([[-2.4, 43.5], [-2.2, 48.5]]);
  fence([[30.2, 14.4], [33.8, 12.9], [36.6, 10.2]]);
  fence([[-17.2, 14.9], [-20.6, 12.6]]);

  // kitchen gardens: rows of cabbages, leafy greens and flowers on the soil beds
  {
    const gb = new Batch();
    const rng = new Rng(907);
    const cabbage = [makeBush(601, 0.3, FOLIAGE.bushBlue), makeBush(602, 0.34, FOLIAGE.bush), makeBush(603, 0.27, FOLIAGE.birch)];
    const greens = [makeFern(611, 0.42), makeFern(612, 0.36)];
    const blooms = [makeFlowers(621, 'poppy', 3, 0.16), makeFlowers(622, 'daisy', 4, 0.18), makeFlowers(623, 'bluebell', 4, 0.16)];
    GARDENS.forEach(([gx, gz, gr], gi) => {
      let row = 0;
      for (let z = gz - gr + 0.35; z <= gz + gr - 0.3; z += 0.62, row++) {
        const half = Math.sqrt(Math.max(0, gr * gr - (z - gz) * (z - gz))) - 0.3;
        const type = (row + gi) % 3;
        for (let x = gx - half; x <= gx + half; x += type === 0 ? 0.58 : 0.44) {
          const px = x + rng.range(-0.06, 0.06), pz = z + rng.range(-0.06, 0.06);
          const m = M4(px, heightAt(px, pz) + 0.03, pz, rng.range(0, 6.28), rng.range(0.85, 1.15));
          if (type === 0) gb.addBatch(cabbage[rng.int(0, 2)], m);
          else if (type === 1) gb.add(M.plant, greens[rng.int(0, 1)], m);
          else gb.add(M.plant, blooms[(gi + row) % 3], m);
        }
      }
    });
    group.add(finishFoliage(gb.build({ name: 'gardens' })));
  }

  // lanterns (unlit at first – the hero can light them)
  const lanternAt = (x: number, z: number, rot: number) => {
    const p = place(B.buildLantern(), x, z, rot, { lightLevel: 0 });
    let glass: THREE.MeshStandardMaterial | null = null;
    p.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material === M.lanternGlow) {
        glass = M.lanternGlow.clone();
        glass.emissiveIntensity = 0.04;
        m.material = glass;
      }
    });
    const flame = makeFlame(0.2);
    flame.position.copy(p.anchor('flame'));
    flame.position.y -= 0.1;
    flame.visible = false;
    group.add(flame);
    const lan: Lantern = {
      pos: wpt(x, z),
      lit: false,
      setLit(on) {
        this.lit = on;
        if (glass) glass.emissiveIntensity = on ? 3.0 : 0.04;
        flame.visible = on;
        for (const l of p.lights) l.level = on ? 1 : 0;
      },
    };
    lanterns.push(lan);
    stampOcclusion(x, z, 0.5, 0.3);
    return lan;
  };
  lanternAt(2.6, 13.2, -0.6);
  lanternAt(-2.4, 20.0, 2.4);
  lanternAt(18.4, 13.9, 0.3);
  lanternAt(2.2, 33.6, -0.4);
  lanternAt(-16.4, 14.2, 2.2);

  // sign posts
  const signAt = (x: number, z: number, rot: number, title: string, lines: string[]) => {
    const p = place(B.buildSignpost(), x, z, rot);
    signs.push({ pos: p.anchor('read'), title, lines });
    stampOcclusion(x, z, 0.5, 0.3);
  };
  signAt(1.9, 21.6, 0.2, '路牌', ['← 西：林间小径 · 古树', '→ 东：木桥 · 花甸 · 镜湖', '↑ 北：听风石像 · 遗迹坡道']);
  signAt(2.2, 43.6, -0.2, '村口路牌', ['苔溪村 —— 沿石板路向北。', '（空格 挥剑 · Shift 翻滚 · E 互动）']);
  signAt(-14.0, 10.9, 0.5, '路牌', ['前方：向阳林。', '林中荆棘精出没，挥剑要果断。']);
  signAt(34.6, 8.0, -0.3, '路牌', ['↑ 北：瀑布潭', '↓ 南：镜湖东岸 —— 水浅处可涉水而行。']);
  signAt(-8.4, -19.6, 0.4, '石碑旁的木牌', ['坡道尽头是心泉遗迹。', '古门只为携符文者开启。']);

  // village dressing
  const prop = (b: Built, x: number, z: number, rot = 0, o: PlaceOpts = {}) => {
    const p = place(b, x, z, rot, o);
    if (!b.footprint) stampOcclusion(x, z, 0.7, 0.3);
    return p;
  };
  spots.stall = new THREE.Vector3(-3.0, heightAt(-3.0, 12.3), 12.3);
  prop(B.buildMarketStall(), -3.0, 12.3, 0.22);
  prop(B.buildBench(), -3.7, 18.3, Math.PI / 2 + 0.2);
  prop(B.buildBench(), 4.4, 20.9, -0.5);
  prop(B.buildFlagPole(PAL.heroScarf), -1.9, 13.2, 0.3);
  prop(B.buildCart(), 4.6, 26.3, 0.5);
  prop(B.buildHaystack(), 6.4, 28.2, 0.2);
  prop(B.buildHaystack(), 7.6, 26.6, 1.3, { scale: 0.85 });
  prop(B.buildWoodpile(), -18.6, 3.9, 0.2);
  prop(B.buildClothesline(4.2), -11.6, 16.6, 0.12);
  prop(B.buildScarecrow(), -17.4, 22.9, 0.5);
  prop(B.buildBeehive(), 31.4, 0.6, 0.6);
  prop(B.buildBeehive(), 30.2, 2.4, 0.2);
  const barrels: Array<[number, number, number]> = [[4.1, 10.4, 1], [14.5, 11.4, 2], [-7.2, 9.6, 3], [-3.9, 26.9, 4], [16.3, 26.2, 5], [16.9, 25.4, 6], [15.4, 30.4, 7]];
  barrels.forEach(([x, z, s]) => prop(B.buildBarrel(s), x, z, s * 1.3));
  const crates: Array<[number, number, number]> = [[4.8, 11.1, 1], [-6.4, 10.3, 2], [15.2, 12.1, 3], [-1.6, 12.9, 4], [14.6, 29.8, 5], [-19.2, 8.2, 6]];
  crates.forEach(([x, z, s]) => prop(B.buildCrate(s), x, z, s * 0.7));
  // breakable pots are spawned by gameplay at these spots: x, z, variant
  const potSpots: Array<[number, number, number]> = [
    [5.5, 11.6, 0], [6.1, 12.3, 1], [-4.2, 27.6, 0], [-12.2, 26.9, 2], [-11.5, 27.3, 0], [-9.8, 9.7, 1], [-10.6, 10.2, 2], [13.2, 12.4, 0],
    [17.2, 27.5, 1], [-4.4, 13.6, 2], [-1.2, 11.4, 0], [3.6, 23.6, 1],
    [-24.2, -6.4, 0], [-30.6, -3.2, 1], [-38.2, 24.2, 2], [-40.4, 22.8, 0], [36.4, 3.8, 1], [29.6, -11.4, 0], [30.6, 37.6, 2], [40.2, 27.6, 1],
    [-4.6, -33.4, 2], [4.4, -33.0, 0], [5.2, -33.9, 1], [-14.6, -34.6, 2], [-15.2, -40.6, 0], [7.6, -41.2, 1], [8.4, -40.2, 2], [-7.2, -43.4, 0],
  ];

  // ================================================================ ruin site (plateau)
  const U = <T>(g: THREE.Group, k: string) => g.userData[k] as T;
  // gate at the top of the ramp
  const gateRot = -0.34;
  const gateP = place(R.buildGate(), SPOT.ruinGate.x, SPOT.ruinGate.y, gateRot, { scale: 0.92, occlude: 0 });
  stampOcclusion(SPOT.ruinGate.x, SPOT.ruinGate.y, 3.2, 0.5);
  const doorC = transformCollider(U<Collider>(gateP.group, 'doorCollider'), gateP.group.matrixWorld);
  const door = physics.addDynamic(doorC, 'gate');
  // wing walls + flanking detail
  const gdir = new THREE.Vector3(Math.cos(gateRot), 0, -Math.sin(gateRot));
  for (const s of [-1, 1]) {
    const cx = SPOT.ruinGate.x + gdir.x * s * 5.6, cz = SPOT.ruinGate.y + gdir.z * s * 5.6 - 0.2;
    place(R.buildWall(6.2, 2.5, 30 + s, 0.55), cx, cz, gateRot + s * 0.12);
    stampOcclusionBox(cx, cz, 3.3, 0.9, gateRot, 0.5, 1.0);
    const ox = SPOT.ruinGate.x + gdir.x * s * 9.6, oz = SPOT.ruinGate.y + gdir.z * s * 9.6 + 0.6;
    place(R.buildObelisk(s > 0 ? 2 : 3), ox, oz, s * 0.4);
    stampOcclusion(ox, oz, 1.0, 0.4);
  }
  // court
  const cx = SPOT.ruinCourt.x, cz = SPOT.ruinCourt.y - 0.6;
  place(R.buildFloorTiles(9.2, 5, (lx, lz) => heightAt(cx + lx, cz + lz) - heightAt(cx, cz)), cx, cz, 0, { y: heightAt(cx, cz) + 0.015, occlude: 0 });
  physics.surfaces.push({ x: cx, z: cz, r: 9.4, s: 'stone' });
  const colAngles: Array<[number, number, boolean]> = [[38, 4.2, false], [-38, 3.9, true], [78, 4.4, true], [-64, 4.4, false], [118, 4.0, false], [-122, 4.2, false], [150, 4.4, false], [-150, 3.6, true]];
  colAngles.forEach(([deg, h, broken], i) => {
    const a = (deg * Math.PI) / 180, r = 9.7;
    const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
    place(R.buildColumn(h, broken, 40 + i), x, z, i * 1.7);
    stampOcclusion(x, z, 1.1, 0.5);
  });
  // spring
  const sp = place(R.buildSpring(), SPOT.spring.x, SPOT.spring.y, 0, { occlude: 0 });
  stampOcclusion(SPOT.spring.x, SPOT.spring.y, 3.9, 0.5, 0.7);
  const springWater = U<THREE.Mesh>(sp.group, 'water');
  const wmat = new THREE.MeshStandardMaterial({
    color: 0x1f6a72, roughness: 0.16, metalness: 0, transparent: true, opacity: 0.86, normalMap: textures().waterN, normalScale: new THREE.Vector2(0.2, 0.2),
    emissive: PAL.rune, emissiveIntensity: 0, envMapIntensity: 0.45,
  });
  if (springWater) springWater.material = wmat;
  let springAwake = 0;
  updates.push((t) => {
    const nm = wmat.normalMap!;
    nm.offset.set(t * 0.012, t * 0.017);
    wmat.emissiveIntensity = springAwake * (0.5 + Math.sin(t * 1.7) * 0.12);
    wmat.opacity = 0.86 - springAwake * 0.1;
  });
  for (const s of [-1, 1]) {
    place(R.buildObelisk(s > 0 ? 4 : 6), SPOT.spring.x + s * 5.4, SPOT.spring.y - 1.4, s * 0.3);
    stampOcclusion(SPOT.spring.x + s * 5.4, SPOT.spring.y - 1.4, 1.0, 0.4);
    const bz = place(R.buildBrazier(), cx + s * 3.9, cz - 1.6, 0, { lightLevel: 0 });
    const bz2 = place(R.buildBrazier(), cx + s * 2.6, SPOT.ruinGate.y - 4.2, 0, { lightLevel: 0 });
    for (const b of [bz, bz2]) {
      const fl = makeFlame(0.55);
      fl.position.copy(b.anchor('flame'));
      fl.visible = false;
      group.add(fl);
      const pos = b.group.position.clone();
      stampOcclusion(pos.x, pos.z, 0.7, 0.35);
      braziers.push({
        pos,
        setLit(t) {
          U<(t: number) => void>(b.group, 'setLit')(t);
          fl.visible = t > 0.05;
          fl.scale.setScalar(0.55 * Math.max(0.01, t));
          for (const l of b.lights) l.level = t;
        },
      });
    }
  }
  // back walls behind the spring, and an arch toward the puzzle court
  place(R.buildWall(7.5, 2.9, 51, 0.35), -6.3, SPOT.spring.y - 4.6, 0.14);
  place(R.buildWall(7.5, 3.1, 52, 0.5), 6.3, SPOT.spring.y - 4.6, -0.14);
  stampOcclusionBox(0, SPOT.spring.y - 4.4, 10, 0.9, 0, 0.45, 1.2);
  place(R.buildArch(2.6, 3.4, 7), -8.6, -37.3, Math.PI / 2 + 0.12);
  stampOcclusion(-8.6, -37.3, 1.8, 0.4);
  place(R.buildRubble(3, 1.3), 7.6, -31.4, 0.4);
  place(R.buildRubble(5, 1.0), -6.8, -31.0, 1.4);
  place(R.buildRubble(8, 1.5), 10.6, -37.2, 2.2);
  place(R.buildColumn(2.2, true, 61), 12.6, -30.6, 0.8);
  place(R.buildStairs(3.0, 3, 9), 0, cz + 9.9, Math.PI, { sink: 0.5, noCollide: true, occlude: 0 });

  // puzzle court
  const px = SPOT.puzzle.x, pz = SPOT.puzzle.y, CELL = 1.2;
  place(R.buildFloorTiles(4.6, 11, (lx, lz) => heightAt(px + lx, pz + lz) - heightAt(px, pz)), px, pz, 0.3, { y: heightAt(px, pz) + 0.015, occlude: 0 });
  physics.surfaces.push({ x: px, z: pz, r: 4.8, s: 'stone' });
  const plates: World['plates'] = [];
  for (const cell of [[-1, -1], [1, 1]] as Array<[number, number]>) {
    const x = px + cell[0] * CELL, z = pz + cell[1] * CELL;
    const p = place(R.buildPressurePlate(), x, z, 0, { y: heightAt(x, z) + 0.02, occlude: 0 });
    plates.push({ pos: p.group.position.clone(), cell, setPressed: U<(t: number) => void>(p.group, 'setPressed') });
  }
  const stonePed = place(R.buildPedestal(2), px, pz, 0);
  stampOcclusion(px, pz, 0.9, 0.4);
  place(R.buildWall(7, 2.4, 71, 0.6), px - 0.4, pz - 5.4, 0.05);
  place(R.buildColumn(3.4, false, 72), px - 5.2, pz - 3.6, 0.4);
  place(R.buildColumn(3.0, true, 73), px - 5.4, pz + 3.4, 1.4);
  place(R.buildColumn(2.6, true, 74), px + 2.6, pz + 5.2, 2.4);
  place(R.buildRubble(12, 1.1), px - 5.7, pz + 0.3, 0.5);
  for (const [x, z] of [[px - 5.2, pz - 3.6], [px - 5.4, pz + 3.4], [px + 2.6, pz + 5.2]]) stampOcclusion(x, z, 1.1, 0.5);
  stampOcclusionBox(px - 0.4, pz - 5.4, 3.7, 0.9, 0.05, 0.45, 1.0);

  // forest rune pedestal beneath the ancient tree
  const fx = SPOT.ancientTree.x + 0.4, fz = SPOT.ancientTree.y + 4.3;
  const forestPed = place(R.buildPedestal(0), fx, fz, 0.1);
  stampOcclusion(fx, fz, 0.9, 0.4);
  place(R.buildRubble(21, 0.9), fx - 2.6, fz + 0.6, 0.7);

  // listening statue in the forest clearing + a few lost stones along the way
  const st = place(R.buildStatue(3), SPOT.statue.x, SPOT.statue.y, 0.18);
  stampOcclusion(SPOT.statue.x, SPOT.statue.y, 2.3, 0.55);
  place(R.buildColumn(2.4, true, 81), SPOT.statue.x + 3.8, SPOT.statue.y - 1.4, 0.6);
  place(R.buildObelisk(5), -22.4, 4.6, 0.3);
  place(R.buildRubble(31, 1.0), -19.4, -12.6, 0.2);
  place(R.buildColumn(1.9, true, 82), SPOT.grove.x - 2.6, SPOT.grove.y - 2.2, 0.2);
  place(R.buildArch(2.2, 2.9, 4), SPOT.grove.x + 0.2, SPOT.grove.y - 3.0, 0.1);
  place(R.buildObelisk(8), SPOT.island.x - 1.2, SPOT.island.y - 0.9, 0.5);
  place(R.buildRubble(41, 0.8), 33.4, -13.4, 0.2);
  // valley entrance: old boundary stones hint at the ruins from the very first screen
  place(R.buildObelisk(10), -2.7, 43.6, 0.25);
  stampOcclusion(-2.7, 43.6, 1.1, 0.4);
  place(R.buildColumn(1.3, true, 83), 3.7, 46.0, 0.9);
  place(R.buildRubble(51, 0.9), -3.9, 42.3, 1.1);
  prop(B.buildBench(), -3.3, 36.6, Math.PI / 2 - 0.15);
  prop(B.buildBeehive(), 6.3, 38.4, 0.4);
  prop(B.buildBeehive(), 7.5, 39.9, -0.3);
  prop(B.buildCrate(8), 4.7, 44.7, 0.4);

  // ================================================================ later sites: lakeside camp, hill circle, mushroom ring
  const rests: RestSpot[] = [];
  const echoes: EchoStone[] = [];
  const echoAt = (x: number, z: number, rot: number) => {
    const e = place(R.buildEchoStone(echoes.length + 1), x, z, rot, { sink: 0.02 });
    echoes.push({ pos: e.group.position.clone(), setLit: U<(t: number) => void>(e.group, 'setLit'), swing: U<(a: number) => void>(e.group, 'swing') });
  };
  {
    const { x, y: z } = SITES.camp;
    place(B.buildTent(), x - 2.4, z - 1.3, 0.62);
    const fire = place(B.buildCampfire(), x, z, 0.3, { occlude: 0 });
    stampOcclusion(x, z, 1.0, 0.35);
    const fl = makeFlame(0.75);
    fl.position.copy(fire.anchor('flame'));
    group.add(fl);
    smoke.push({ pos: fire.anchor('flame').setY(fire.anchor('flame').y + 1.1), kind: 'smoke' });
    const lb = new Batch();
    for (const [lx, lz, a, len, sd] of [[1.75, -0.35, 1.45, 1.7, 971], [-0.1, 1.75, 0.08, 1.8, 972]] as Array<[number, number, number, number, number]>) {
      lb.addBatch(makeLog(sd, len, 0.21), M4(x + lx, heightAt(x + lx, z + lz) - 0.03, z + lz, a));
      physics.addStatic({ kind: 'box', x: x + lx, z: z + lz, hw: len / 2, hd: 0.2, rot: a });
      stampOcclusion(x + lx, z + lz, 1.0, 0.35);
    }
    group.add(finishFoliage(lb.build({ name: 'campLogs' })));
    prop(B.buildCrate(21), x - 0.6, z - 2.7, 0.5, { scale: 0.9 });
    prop(B.buildBarrel(22), x + 0.4, z - 2.9, 0.2, { scale: 0.9 });
    rests.push({ pos: wpt(x + 1.0, z + 0.95), camp: true });
    signs.push({ pos: wpt(x - 2.0, z + 0.5), title: '旅人的营地', lines: ['帐篷里没有人，炉火却一直没有熄。', '木牌上刻着一行字：「累了就坐下。天黑也好，天亮也好，路都会等你。」'] });
    spots.campChest = wpt(x + 1.7, z - 2.5);
  }
  {
    const { x, y: z } = SITES.circle;
    const hs = [2.1, 1.7, 2.3, 1.5, 2.0, 1.8, 2.4];
    hs.forEach((h, i) => {
      const a = (i / hs.length) * Math.PI * 2 + 0.45;
      const sx = x + Math.sin(a) * 3.5, sz = z + Math.cos(a) * 3.2;
      place(R.buildMenhir(20 + i, h * (Math.cos(a) > 0.3 ? 0.62 : 1)), sx, sz, a + Math.PI + (Math.cos(a) < 0 ? 0 : Math.PI));
      stampOcclusion(sx, sz, 1.0, 0.45);
    });
  }
  {
    // fairy ring: big toadstools in a circle, pale glowing ones between them
    const { x, y: z } = SITES.ring;
    const rb = new Batch();
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + 0.3;
      if (i === 0) continue; // the way in
      const rr = 2.35 + Math.sin(i * 2.3) * 0.18;
      const mx = x + Math.sin(a) * rr, mz = z + Math.cos(a) * rr;
      const big = i % 3 !== 1;
      rb.add(mushroomMat(), makeMushrooms(980 + i, big ? 0 : 2, big ? 2.0 + (i % 4) * 0.25 : 1.5), M4(mx, heightAt(mx, mz) - 0.02, mz, i * 1.7));
      if (big) physics.addStatic({ kind: 'circle', x: mx, z: mz, r: 0.3 });
      stampOcclusion(mx, mz, 0.6, 0.35);
    }
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9, mx = x + Math.sin(a) * 1.5, mz = z + Math.cos(a) * 1.4;
      rb.add(M.plant, makeFlowers(990 + i, i % 2 ? 'bluebell' : 'daisy', 3, 0.22), M4(mx, heightAt(mx, mz) - 0.02, mz, i));
    }
    group.add(finishFoliage(rb.build({ name: 'fairyRing' })));
    spots.ringChest = wpt(x, z - 0.4);
  }
  for (const [x, z, rot] of ECHO_SPOTS) echoAt(x, z, rot);
  for (const [x, z] of [[-2.75, 18.5], [4.05, 21.75], [-2.35, 36.5]]) rests.push({ pos: wpt(x, z), camp: false });
  spots.fishPier = spots.pierEnd.clone().add(new THREE.Vector3(-1.9, 0, -1.36));

  // flowers that only bloom once the spring is restored (scaled up from nothing by setBloom)
  const bloomMeshes: THREE.Mesh[] = [];
  {
    const rng = new Rng(555);
    const geos = [makeFlowers(701, 'poppy', 5, 0.3), makeFlowers(702, 'daisy', 6, 0.32), makeFlowers(703, 'bluebell', 6, 0.3), makeFlowers(704, 'blossom', 5, 0.28)];
    const rings: Array<[number, number, number, number, number]> = [
      [SPOT.spring.x, SPOT.spring.y, 3.9, 5.6, 16], [cx, cz, 9.8, 12.2, 22], [px, pz, 5.0, 6.4, 10], [SPOT.statue.x, SPOT.statue.y, 2.4, 4.2, 10],
      [SPOT.plaza.x, SPOT.plaza.y, 5.6, 7.6, 14], [SPOT.ancientTree.x, SPOT.ancientTree.y + 2, 4.5, 7, 12], [SPOT.ruinGate.x, SPOT.ruinGate.y + 3, 2.4, 5, 8], [SPOT.start.x, SPOT.start.y, 2.5, 6, 10],
    ];
    for (const [rx, rz, r0, r1, n] of rings) {
      for (let i = 0; i < n; i++) {
        const a = rng.range(0, 6.28), r = rng.range(r0, r1);
        const x = rx + Math.cos(a) * r, z = rz + Math.sin(a) * r;
        if (physics.blocked(x, z, 0.35) || heightAt(x, z) < WATER + 0.35) continue;
        const m = new THREE.Mesh(geos[rng.int(0, 3)], M.plant);
        m.position.set(x, heightAt(x, z) - 0.02, z);
        m.rotation.y = rng.range(0, 6.28);
        m.userData.s = rng.range(0.9, 1.35);
        m.userData.delay = rng.range(0, 0.55);
        m.scale.setScalar(0.0001);
        m.visible = false;
        m.customDepthMaterial = M.plantDepth;
        m.receiveShadow = true;
        group.add(m);
        bloomMeshes.push(m);
      }
    }
  }

  // named gameplay spots
  spots.elder = wpt(-1.3, 17.6);
  spots.child = wpt(-4.6, 15.6);
  spots.herbalist = wpt(-3.1, 13.4);
  spots.fisher = spots.pierEnd.clone().add(new THREE.Vector3(-0.5, 0, -0.1));
  spots.groveChest = wpt(SPOT.grove.x + 0.2, SPOT.grove.y - 0.6);
  spots.islandChest = wpt(SPOT.island.x + 0.5, SPOT.island.y + 0.3);
  spots.fallsChest = wpt(32.2, -13.6);
  spots.guardian = wpt(cx, cz - 1.2);
  spots.court = wpt(cx, cz);
  void pathSamples; void isPlateau;

  // ================================================================ light pool
  const pool: Array<{ light: THREE.PointLight; ref: LightRef | null; k: number }> = [];
  for (let i = 0; i < POOL; i++) {
    const l = new THREE.PointLight(PAL.lantern, 0, 7, 1.6);
    group.add(l);
    pool.push({ light: l, ref: null, k: 0 });
  }
  let lightTimer = 0;
  let nightK = 0;
  // a small warm glow the hero carries after dark (level follows the night)
  const heroLight: LightRef = { pos: new THREE.Vector3(), color: 0xffc98a, intensity: 5.5, distance: 7.5, level: 0 };
  lights.push(heroLight);
  let wanted: LightRef[] = [];
  const weight = (l: LightRef, restore: number) => l.level * (l.restoreOnly ? restore : 1);

  return {
    place, updates, scenery: {},
    group, lights, lanterns, braziers, signs, smoke, spots, potSpots, plates,
    puzzle: { origin: new THREE.Vector2(px, pz), cell: CELL },
    gate: {
      pos: gateP.group.position.clone(), rot: gateRot, door,
      setOpen: U<(t: number) => void>(gateP.group, 'setOpen'),
      setRuneLit: U<(i: number, t: number) => void>(gateP.group, 'setRuneLit'),
    },
    spring: {
      pos: sp.group.position.clone(),
      sockets: [0, 1, 2].map((i) => sp.anchor('socket' + i)),
      bud: sp.anchor('bud'),
      setAwake(t) { springAwake = t; U<(t: number) => void>(sp.group, 'setAwake')(t); },
      setSocketLit: U<(i: number, t: number) => void>(sp.group, 'setSocketLit'),
    },
    echoes, rests,
    setNight(k) {
      M.windowGlow.emissiveIntensity = 1.6 + k * 2.2;
      nightK = k;
      heroLight.level = k > 0.5 ? k : 0;
    },
    statue: { pos: st.group.position.clone(), setAwake: U<(t: number) => void>(st.group, 'setAwake') },
    pedestals: {
      forest: { pos: forestPed.group.position.clone(), socket: forestPed.anchor('socket'), setLit: U<(t: number) => void>(forestPed.group, 'setLit') },
      stone: { pos: stonePed.group.position.clone(), socket: stonePed.anchor('socket'), setLit: U<(t: number) => void>(stonePed.group, 'setLit') },
    },
    update(time, dt) {
      for (const u of updates) u(time, dt);
    },
    setBloom(k) {
      for (const m of bloomMeshes) {
        const t = Math.min(1, Math.max(0, (k - m.userData.delay) / 0.45));
        const e = 1 - Math.pow(1 - t, 3);
        m.visible = e > 0.01;
        m.scale.setScalar(Math.max(0.0001, e * m.userData.s));
      }
    },
    updateLights(focus, restore, dt) {
      lightTimer -= dt;
      if (lightTimer <= 0) {
        lightTimer = 0.3;
        wanted = lights
          .filter((l) => weight(l, restore) > 0.02)
          .sort((a, b) => a.pos.distanceToSquared(focus) - b.pos.distanceToSquared(focus))
          .slice(0, POOL);
        for (const s of pool) if (s.ref && !wanted.includes(s.ref)) s.ref = null;
        for (const w of wanted) {
          if (pool.some((s) => s.ref === w)) continue;
          const free = pool.find((s) => !s.ref && s.k < 0.02);
          if (free) {
            free.ref = w;
            free.light.position.copy(w.pos);
            free.light.color.set(w.color);
            free.light.distance = w.distance;
          }
        }
      }
      heroLight.pos.set(G.uPlayer.value.x + 0.35, G.uPlayer.value.y + 1.5, G.uPlayer.value.z + 0.7);
      for (const s of pool) {
        if (s.ref === heroLight) s.light.position.copy(heroLight.pos);
        const target = s.ref ? weight(s.ref, restore) : 0;
        s.k += (target - s.k) * Math.min(1, dt * 4);
        const base = s.ref ? s.ref.intensity : s.light.userData.base ?? 0;
        if (s.ref) s.light.userData.base = s.ref.intensity;
        s.light.intensity = base * s.k * (1 + nightK * 1.1) * (0.92 + Math.sin(performance.now() * 0.013 + s.light.id) * 0.05);
      }
    },
  };
}
