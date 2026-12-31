// The firefly marsh: keeper's camp, stone lotus lamps, reeds, willows and the fireflies themselves.
// Built after carveMarsh(), with its own random sequence, so nothing here disturbs the rest of the valley.
import * as THREE from 'three';
import { Batch, M4, lathe, paint } from '../core/geo';
import { Rng } from '../core/noise';
import { mats, G } from '../art/materials';
import { textures } from '../art/textures';
import type { Physics } from '../game/physics';
import { makeFlame } from '../game/fx';
import type { World } from './world';
import * as B from './buildings';
import { makeBush, makeFern, makeFlowers, makeGroundCard, makeLog, makeMushrooms, makeReeds, makeStump, makeWillow, mushroomMat, finishFoliage, FOLIAGE } from './flora';
import { makeRock } from './rocks';
import { HUMMOCKS, MARSH, WATER, heightAt, marshAt, waterDepthAt } from './layout';
import { stampOcclusion } from './terrain';
import { SEQUENCES } from '../content/places';

/** A knee-high stone lotus. setLit(0..1) opens the glow; `tint` is the colour of its flame. */
export function buildLotusLamp(seed: number, tint: number): { group: THREE.Group; setLit(k: number): void } {
  const M = mats(), rng = new Rng(seed * 57 + 5), b = new Batch();
  const stone = (g: THREE.BufferGeometry, k: number) => paint(g, (p, n, c) => c.setRGB(0.92, 0.96, 0.9).multiplyScalar(k * (0.72 + 0.28 * Math.max(0, n.y)) * (0.8 + Math.min(0.2, p.y * 0.3))));
  b.add(M.rockMossy, stone(lathe([[0, 0], [0.42, 0], [0.38, 0.14], [0.2, 0.22], [0.14, 0.42], [0.2, 0.58], [0.3, 0.66], [0, 0.68]], 12), 1.05), M4(0, -0.06, 0));
  for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 7; i++) {
    const s = new THREE.SphereGeometry(0.15, 8, 6);
    s.scale(0.62, 1.25, 0.26);
    s.translate(0, 0.15, 0);
    const a = ((i + ring * 0.5) / 7) * 6.283, lean = ring ? 0.4 : 0.92;
    b.add(M.rockMossy, stone(s, 1.15 + rng.range(-0.08, 0.08)), new THREE.Matrix4().makeRotationY(a).multiply(M4(0, 0.58 + ring * 0.05, ring ? 0.1 : 0.17, 0, ring ? 0.85 : 1, lean)));
  }
  const group = b.build({ name: 'lotusLamp' });
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a5a50, emissive: tint, emissiveIntensity: 0, roughness: 0.4 });
  const bud = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 9), mat);
  bud.position.y = 0.8;
  bud.scale.y = 1.25;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures().particle, color: tint, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.y = 0.85;
  halo.scale.setScalar(2.8);
  group.add(bud, halo);
  return { group, setLit(k) { mat.emissiveIntensity = k * 1.7; halo.material.opacity = k * 0.6; halo.visible = k > 0.01; } };
}

export function buildMarsh(W: World, physics: Physics) {
  const M = mats(), rng = new Rng(8128), group = W.group, b = new Batch();
  const at = (x: number, z: number, s = 1, dy = 0) => M4(x, heightAt(x, z) + dy, z, rng.range(0, 6.28), s);
  const lamps = Object.values(SEQUENCES).flatMap((q) => q.nodes).map((n) => n.at);
  const near = (x: number, z: number, r: number) => lamps.some(([lx, lz]) => Math.hypot(x - lx, z - lz) < r);

  // ------------------------------------------------ the keeper's camp on the eastern bank
  W.place(B.buildTent(), -15.2, 33.7, 0.25);
  const lamp = W.place(B.buildLantern(), -14.0, 35.6, 2.6);
  const flame = makeFlame(0.2);
  flame.position.copy(lamp.anchor('flame')).y -= 0.1;
  group.add(flame);
  W.place(B.buildBarrel(31), -17.0, 34.8, 0.4);
  W.place(B.buildCrate(32), -12.7, 34.3, 0.7);
  W.signs.push({ pos: new THREE.Vector3(-12.4, heightAt(-12.4, 36.4), 36.4), title: '萤沼的木牌', lines: ['「水浅，路慢，灯常亮。」', '下面用炭笔补了一行：「蛙要跳之前，水面会先画一个圈。圈里别站人。」'] });
  W.place(B.buildSignpost(), -12.4, 36.0, 0.2);
  {
    const x = -13.4, z = 39.0 - 0.6;
    W.rests.push({ pos: new THREE.Vector3(x - 0.2, heightAt(x, z), z + 0.1), camp: false });
    b.addBatch(makeLog(973, 1.7, 0.21), M4(x, heightAt(x, z - 0.7) - 0.03, z - 0.7, 0.1));
    physics.addStatic({ kind: 'box', x, z: z - 0.7, hw: 0.85, hd: 0.2, rot: 0.1 });
  }

  // boardwalk from the bank to the middle, for dry (and quick) feet
  {
    const x0 = -17.4, x1 = -23.8, z = 37.9, y = WATER + 0.02, len = x0 - x1;
    W.place(B.buildPier(len), x0, z, Math.PI, { y, occlude: 0 });
    physics.decks.push({ x: (x0 + x1) / 2, z, hw: len / 2 + 0.25, hd: 0.8, rot: Math.PI, height: () => y + B.PIER_DECK_Y, surface: 'wood' });
  }

  // ------------------------------------------------ plants
  const tree = (seed: number, x: number, z: number, s: number) => {
    const t = makeWillow(seed, s);
    b.addBatch(t.batch, at(x, z, 1, -0.05));
    physics.addStatic({ kind: 'circle', x, z, r: t.radius });
    stampOcclusion(x, z, t.radius * 2.2 + 1.2, 0.55, 0.2);
  };
  tree(321, -20.4, 29.6, 1.0); tree(322, -30.6, 29.8, 1.1); tree(323, -36.4, 34.2, 0.95);
  for (const [x, z, k] of [[-28.4, 41.4, 1], [-22.6, 36.4, 1.2], [-33.8, 41.6, 1.1], [-18.0, 43.8, 0.9]]) {
    b.addBatch(makeStump(Math.round(-x)), at(x, z, k));
    physics.addStatic({ kind: 'circle', x, z, r: 0.4 * k });
  }
  const reeds = [makeReeds(21, 1.1), makeReeds(22, 1.35), makeReeds(23, 0.9)], pads = makeGroundCard('lilypad', 1, 0), lily = makeFlowers(29, 'lily', 1, 0.01);
  const fern = [makeFern(31), makeFern(32, 1.3)], blue = [makeFlowers(33, 'bluebell', 5, 0.35), makeFlowers(34, 'daisy', 4, 0.3)], glow = [makeMushrooms(35, 2, 1.5), makeMushrooms(36, 2, 1.1)];
  const bushes = [makeBush(37, 1, FOLIAGE.bushBlue), makeBush(38, 1.2, FOLIAGE.bush)], stones = [makeRock(3, 'boulder'), makeRock(13, 'slab')];
  const padSpots: Array<[number, number]> = [];
  for (let i = 0; i < 5200; i++) {
    const x = rng.range(MARSH.x - 14, MARSH.x + 13), z = rng.range(MARSH.z - 11.5, MARSH.z + 11.5), m = marshAt(x, z);
    if (m > 1.35 || physics.deckAt(x, z) || physics.blocked(x, z, 0.3)) continue;
    // keep the way in, the camp and the lamps open; the middle is a fighting ground, so only low plants there
    if (Math.hypot(x + 14.4, z - 37.2) < 3.6 || near(x, z, 1.15)) continue;
    const d = waterDepthAt(x, z), open = Math.hypot(x + 26, z - 39) < 4.6;
    const r = rng.next();
    if (d > 0.02) {
      const edge = m > 0.78 || HUMMOCKS.some(([hx, hz, hr]) => Math.abs(Math.hypot(x - hx, z - hz) - hr) < 0.4);
      if (!open && edge && r < 0.24) b.add(M.plant, rng.pick(reeds).clone(), at(x, z, rng.range(0.8, 1.25)));
      else if (d > 0.12 && r > 0.955 && !padSpots.some(([a, c]) => Math.hypot(a - x, c - z) < 0.8)) {
        padSpots.push([x, z]);
        b.add(M.plant, pads.clone(), M4(x, WATER + 0.025, z, rng.range(0, 6.28), rng.range(0.55, 1)));
        if (rng.chance(0.25)) b.add(M.plant, lily.clone(), M4(x + 0.12, WATER - 0.2, z, 0, 1.5));
      }
    } else if (r < 0.1) b.add(M.plant, rng.pick(blue).clone(), at(x, z, rng.range(0.8, 1.2), -0.01));
    else if (r < 0.16) b.add(M.plant, rng.pick(fern).clone(), at(x, z, rng.range(0.7, 1.2), -0.02));
    else if (r < 0.178) b.add(mushroomMat(), rng.pick(glow).clone(), at(x, z, rng.range(0.8, 1.4)));
    else if (r < 0.2 && m > 1.12 && x < -18) { b.addBatch(rng.pick(bushes), at(x, z, rng.range(0.8, 1.2), -0.05)); physics.addStatic({ kind: 'circle', x, z, r: 0.42 }); }
    else if (r < 0.206 && m > 1.0) { const s = rng.range(0.35, 0.7); b.add(M.rockMossy, rng.pick(stones).clone(), at(x, z, s, -0.1)); physics.addStatic({ kind: 'circle', x, z, r: s * 0.8 }); }
  }
  group.add(finishFoliage(b.build({ name: 'marsh' })));

  // ------------------------------------------------ fireflies: one draw call, shown once they have found each other again
  {
    const n = 46, seed: number[] = [], pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0; i < n * 4; i++) seed.push(rng.next());
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', pos);
    const mat = new THREE.PointsMaterial({ map: textures().particle, color: 0xa8f03c, size: 0.34, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = false;
    group.add(pts);
    let want = 0;
    W.scenery.marshFlies = (on) => { want = on ? 1 : 0; };
    W.updates.push((t, dt) => {
      mat.opacity += (want * (0.62 + G.uNight.value * 0.38) - mat.opacity) * Math.min(1, dt * 1.2);
      pts.visible = mat.opacity > 0.01;
      if (!pts.visible) return;
      for (let i = 0; i < n; i++) {
        const a = seed[i * 4] * 6.283 + t * (0.05 + seed[i * 4 + 1] * 0.09), r = 0.25 + seed[i * 4 + 2] * 0.72, w = seed[i * 4 + 3] * 40;
        pos.setXYZ(i, MARSH.x + Math.cos(a) * r * MARSH.rx + Math.sin(t * 0.7 + w) * 0.6, WATER + 1.0 + Math.sin(t * 0.9 + w) * 0.5 + seed[i * 4 + 1], MARSH.z + Math.sin(a) * r * MARSH.rz + Math.cos(t * 0.6 + w) * 0.6);
      }
      pos.needsUpdate = true;
    });
  }
}
