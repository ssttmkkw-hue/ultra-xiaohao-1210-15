// Windchime Bluff: the kite maker's camp on the eastern plateau, three wind vanes, chimes, the big glider at the edge and
// the kites that fly over it later. Built after carveBluff(), with its own random sequence, like marsh.ts.
import * as THREE from 'three';
import { Batch, M4, lathe, paint, softBox, timber } from '../core/geo';
import { Rng, fbm2 } from '../core/noise';
import { mats } from '../art/materials';
import type { Physics } from '../game/physics';
import { makeFlame } from '../game/fx';
import type { World } from './world';
import * as B from './buildings';
import { FOLIAGE, finishFoliage, makeBush, makeFern, makeFlowers, makeLog, makePine } from './flora';
import { makeRock } from './rocks';
import { BLUFF, BLUFF_RAMP, bluffAt, heightAt, pathAt, slopeAt } from './layout';
import { stampOcclusion } from './terrain';
import { ALIGNS, GLIDES } from '../content/places';

const cloth = (hex: number) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, side: THREE.DoubleSide });

/** A diamond kite about 1.3 m tall at scale 1, facing +Z, with a ribbon tail. `flap(t)` moves the tail. */
export function buildKite(a: number, b: number, scale = 1): { group: THREE.Group; flap(t: number): void } {
  const group = new THREE.Group(), pts: Array<[number, number]> = [[0, 0.7], [0.5, 0.2], [0, -0.6], [-0.5, 0.2]];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % 4], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.2, 0.09, p[0], p[1], 0, q[0], q[1], 0], 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, cloth(i % 2 ? a : b));
    m.castShadow = true;
    group.add(m);
  });
  const stick = new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.8 });
  const v = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.3, 5), stick), h = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 5), stick);
  v.position.set(0, 0.05, -0.02);
  h.rotation.z = Math.PI / 2;
  h.position.set(0, 0.2, -0.02);
  group.add(v, h);
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 1.5, 1, 10).translate(0, -1.35, 0), cloth(a)), tp = tail.geometry.attributes.position as THREE.BufferAttribute;
  group.add(tail);
  group.scale.setScalar(scale);
  return { group, flap(t) { for (let i = 0; i < tp.count; i++) { const k = (-0.6 - tp.getY(i)) / 1.5; tp.setZ(i, Math.sin(t * 5 - k * 6) * 0.16 * k); tp.setX(i, (i % 2 ? 0.045 : -0.045) + Math.sin(t * 3.4 - k * 5) * 0.12 * k); } tp.needsUpdate = true; } };
}

/** Wind vane on a stone foot. `setDir` takes quarters clockwise from north (fractions while turning); `setLit` when it has locked. */
export function buildVane(seed: number): { group: THREE.Group; setDir(q: number): void; setLit(k: number): void } {
  const M = mats(), b = new Batch();
  b.add(M.rockMossy, paint(lathe([[0, 0], [0.5, 0], [0.46, 0.2], [0.28, 0.3], [0.2, 0.34], [0, 0.34]], 9, 0.03, seed), 0xd8d2c4), M4(0, -0.05, 0));
  b.add(M.wood, timber(0.12, 1.9, 0.12, seed, 0xb89a74), M4(0, 1.15, 0));
  const group = b.build({ name: 'vane' }), head = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a63c, metalness: 0.35, roughness: 0.45, emissive: 0xff9a20, emissiveIntensity: 0 }), red = cloth(0xc8482e);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 7).rotateX(Math.PI / 2), gold);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 4).rotateX(-Math.PI / 2), gold);
  tip.position.z = -0.95;
  // a flat, wide tail: the camera looks down on it, so the arrow has to read from above
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.42), red), fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.4, 0.42), red);
  tail.position.z = fin.position.z = 0.68;
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 9), gold);
  head.add(shaft, tip, tail, fin, hub);
  head.position.y = 2.15;
  head.traverse((o) => { o.castShadow = true; });
  group.add(head);
  return { group, setDir(q) { head.rotation.y = -q * Math.PI / 2; }, setLit(k) { gold.emissiveIntensity = k * 0.9; } };
}

export function buildBluff(W: World, physics: Physics) {
  const M = mats(), rng = new Rng(5150), group = W.group, b = new Batch();
  const at = (x: number, z: number, s = 1, dy = 0) => M4(x, heightAt(x, z) + dy, z, rng.range(0, 6.28), s);
  const wpt = (x: number, z: number, dy = 0) => new THREE.Vector3(x, heightAt(x, z) + dy, z);
  const glide = GLIDES[0].at, vanes = Object.values(ALIGNS).flatMap((v) => v.nodes).map((n) => n.at);

  // ------------------------------------------------ the kite maker's camp
  W.place(B.buildTent(), 31.0, -30.4, 0.35);
  const lamp = W.place(B.buildLantern(), 35.2, -30.6, 2.6), flame = makeFlame(0.2);
  flame.position.copy(lamp.anchor('flame')).y -= 0.1;
  group.add(flame);
  W.place(B.buildCrate(52), 32.9, -31.4, 0.5);
  W.place(B.buildBarrel(53), 32.0, -28.6, 0.2);
  W.place(B.buildFlagPole(0x5f9fb8), 29.4, -27.4, 0.1);
  W.place(B.buildFlagPole(0xd9843a), 41.4, -43.2, -0.1);
  W.place(B.buildSignpost(), 35.0, -15.4, -0.2);
  W.signs.push({ pos: wpt(35.0, -15.0), title: '坡下的木牌', lines: ['「由此上风铃崖。风大，扶稳帽子。」'] });
  W.place(B.buildSignpost(), 39.4, -36.6, 0.15);
  W.signs.push({ pos: wpt(39.4, -36.2), title: '风标的木牌', lines: ['「泉标望西，日标望东，湖标望南。」', '背面画着一只鸦和一道长长的影子：「影子落在脚下，就往旁边让。」'] });
  {
    const x = 36.6, z = -31.6;
    W.rests.push({ pos: wpt(x - 0.1, z + 0.75), camp: false });
    b.addBatch(makeLog(983, 1.7, 0.21), M4(x, heightAt(x, z) - 0.03, z, -0.1));
    physics.addStatic({ kind: 'box', x, z, hw: 0.85, hd: 0.2, rot: -0.1 });
  }

  // ------------------------------------------------ chime racks: they start to swing once the vanes are right
  const chimes: THREE.Object3D[] = [], brass = new THREE.MeshStandardMaterial({ color: 0xd9b25a, metalness: 0.4, roughness: 0.4 });
  for (const [x, z, rot] of [[33.4, -34.6, 0.3], [42.6, -40.4, -0.35], [46.2, -33.0, -0.6]] as const) {
    const y = heightAt(x, z), m = M4(x, y, z, rot);
    for (const s of [-1, 1]) b.add(M.wood, timber(0.1, 2.0, 0.1, x + s, 0xa88a64), m.clone().multiply(M4(s * 0.8, 1.0, 0)));
    b.add(M.wood, timber(1.9, 0.1, 0.12, x, 0xb89a74), m.clone().multiply(M4(0, 1.95, 0)));
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9 - i * 0.12, 7).translate(0, -(0.9 - i * 0.12) / 2 - 0.12, 0), brass), p = new THREE.Vector3(-0.56 + i * 0.28, 1.9, 0).applyMatrix4(m);
      c.position.copy(p);
      c.rotation.y = rot;
      c.castShadow = true;
      group.add(c);
      chimes.push(c);
    }
    physics.addStatic({ kind: 'box', x, z, hw: 0.9, hd: 0.12, rot });
  }

  // ------------------------------------------------ the launch frame with the big glider
  {
    const [x, z] = glide, y = heightAt(x, z);
    for (const s of [-1, 1]) { b.add(M.wood, timber(0.14, 1.5, 0.14, 7 + s, 0x9a7a54), M4(x + s * 1.1, y + 0.7, z - 0.9)); physics.addStatic({ kind: 'circle', x: x + s * 1.1, z: z - 0.9, r: 0.16 }); }
    b.add(M.wood, timber(2.5, 0.12, 0.14, 9, 0xb08c62), M4(x, y + 1.45, z - 0.9));
    for (let i = 0; i < 6; i++) b.add(M.wood, paint(softBox(0.37, 0.12, 2.0 + rng.range(-0.12, 0.12), 0.03), new THREE.Color(1.5, 1.3, 1.08).multiplyScalar(rng.range(0.85, 1.15))), M4(x - 1 + i * 0.4, y + 0.05, z, rng.range(-0.015, 0.015)));
    const big = buildKite(0xe8a23a, 0x3f8fa8, 2.1);
    big.group.position.set(x, y + 2.1, z - 1.05);
    big.group.rotation.x = -0.75;
    big.group.visible = false;
    group.add(big.group);
    W.scenery.gliderKite = (on) => { big.group.visible = on; };
    W.updates.push((t) => { if (big.group.visible) { big.flap(t); big.group.rotation.z = Math.sin(t * 0.9) * 0.05; } });
  }

  // ------------------------------------------------ shoring for the cut of the ramp, so it reads as a path between rocks
  const rocks = [makeRock(21, 'chunk'), makeRock(22, 'chunk'), makeRock(23, 'boulder'), makeRock(24, 'slab')];
  for (let i = 0; i < 40; i++) {
    const u = (i >> 1) / 19, side = i % 2 ? 1 : -1, k = u * (BLUFF_RAMP.length - 1), j = Math.min(BLUFF_RAMP.length - 2, Math.floor(k)), f = k - j;
    const x0 = BLUFF_RAMP[j][0] * (1 - f) + BLUFF_RAMP[j + 1][0] * f, z = BLUFF_RAMP[j][1] * (1 - f) + BLUFF_RAMP[j + 1][1] * f;
    let best = 0, bx = 0;
    for (let d = 2.4; d < 5; d += 0.2) { const s = slopeAt(x0 + d * side, z); if (s > best) { best = s; bx = x0 + d * side; } }
    if (best < 0.36) continue;
    const s = rng.range(0.8, 1.35);
    b.add(rng.chance(0.5) ? M.rock : M.rockMossy, rocks[i % 3].clone(), M4(bx, heightAt(bx, z) - s * 0.35, z, rng.range(0, 6.28), s, rng.range(-0.1, 0.1), rng.range(-0.1, 0.1), s * rng.range(0.9, 1.3), s));
    physics.addStatic({ kind: 'circle', x: bx + side * 0.25, z, r: s * 0.6 });
  }

  // ------------------------------------------------ plants: wind-cropped, open in the middle, pines only at the back
  for (const [x, z, s, seed] of [[28.6, -40.6, 0.95, 61], [33.0, -44.4, 1.1, 62], [44.0, -44.8, 1.05, 63], [48.8, -40.0, 1.0, 64]]) {
    const t = makePine(seed, s);
    b.addBatch(t.batch, at(x, z, 1, -0.05));
    physics.addStatic({ kind: 'circle', x, z, r: t.radius });
    stampOcclusion(x, z, t.radius * 2.2 + 1.2, 0.5, 0.2);
  }
  const keep = (x: number, z: number) => vanes.some(([a, c]) => Math.hypot(x - a, z - c) < 1.4) || Math.hypot(x - glide[0], z - glide[1]) < 2.2 || Math.hypot(x - 33.6, z + 29.6) < 2.6;
  const daisies = [makeFlowers(71, 'daisy', 5, 0.4), makeFlowers(72, 'bluebell', 4, 0.35), makeFlowers(73, 'daisy', 3, 0.25)], ferns = [makeFern(74, 0.8), makeFern(75)], bushes = [makeBush(76, 0.9, FOLIAGE.bushBlue), makeBush(77, 1.0, FOLIAGE.birch)];
  for (let i = 0; i < 2600; i++) {
    const x = rng.range(BLUFF.x - 14, BLUFF.x + 14), z = rng.range(BLUFF.z - 12, -13), m = bluffAt(x, z), r = rng.next();
    if (heightAt(x, z) < 3.9 || slopeAt(x, z) > 0.5 || pathAt(x, z) > 0.25 || keep(x, z) || physics.blocked(x, z, 0.3)) continue;
    const drift = fbm2(x * 0.22, z * 0.22, 2, 31);
    if (m < 1.25 && r < 0.05 + Math.max(0, drift - 0.5) * 1.1) b.add(M.plant, rng.pick(daisies).clone(), at(x, z, rng.range(0.8, 1.15), -0.01));
    else if (m > 0.85 && r < 0.1) b.add(M.plant, rng.pick(ferns).clone(), at(x, z, rng.range(0.7, 1.1), -0.02));
    else if (m > 1.0 && r < 0.115) { b.addBatch(rng.pick(bushes), at(x, z, rng.range(0.7, 1.1), -0.05)); physics.addStatic({ kind: 'circle', x, z, r: 0.42 }); }
    else if (m > 0.95 && r > 0.991) { const s = rng.range(0.4, 0.9); b.add(M.rockMossy, rocks[2 + (i % 2)].clone(), at(x, z, s, -0.1)); physics.addStatic({ kind: 'circle', x, z, r: s * 0.8 }); }
  }
  group.add(finishFoliage(b.build({ name: 'bluff' })));

  // ------------------------------------------------ five letter kites on their lines
  const kites = ([[0xd8573e, 0xf0d9a0], [0x3f8fa8, 0xe8e2cc], [0xe8a23a, 0x7a4a8a], [0x6f9f4a, 0xf0d9a0], [0xc86a8a, 0x4a6a9a]] as const).map(([a, c], i) => {
    const k = buildKite(a, c, 1.15), foot = wpt([30.0, 35.6, 40.4, 45.6, 47.4][i], [-34.6, -38.4, -37.0, -37.6, -34.0][i]);
    const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ color: 0xf0e8d0, transparent: true, opacity: 0.55 }));
    line.frustumCulled = false;
    k.group.visible = line.visible = false;
    k.group.rotation.x = -0.6;
    group.add(k.group, line);
    return { ...k, foot, line, i };
  });
  let ringing = 0;
  W.scenery.letterKites = (on) => { for (const k of kites) k.group.visible = k.line.visible = on; };
  W.scenery.chimes = (on) => { ringing = on ? 1 : 0; };
  let sway = 0;
  W.updates.push((t, dt) => {
    sway += (ringing - sway) * Math.min(1, dt);
    if (sway > 0.01) chimes.forEach((c, i) => { c.rotation.x = Math.sin(t * 2.3 + i * 0.7) * 0.16 * sway; c.rotation.z = Math.sin(t * 1.7 + i) * 0.1 * sway; });
    for (const k of kites) {
      if (!k.group.visible) continue;
      const w = k.i * 1.7;
      k.group.position.set(k.foot.x + 1.4 + Math.sin(t * 0.5 + w) * 0.9, k.foot.y + 4.4 + (k.i % 2) * 0.8 + Math.sin(t * 0.8 + w) * 0.4, k.foot.z - 1.6 + Math.cos(t * 0.4 + w) * 0.6);
      k.group.rotation.z = Math.sin(t * 0.9 + w) * 0.25;
      k.flap(t + w);
      const p = k.line.geometry.attributes.position as THREE.BufferAttribute;
      p.setXYZ(0, k.foot.x, k.foot.y, k.foot.z);
      p.setXYZ(1, k.group.position.x, k.group.position.y + 0.15, k.group.position.z);
      p.needsUpdate = true;
    }
  });
}
