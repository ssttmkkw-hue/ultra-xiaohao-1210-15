// Interactive props: pickups, breakable pots, cuttable tall grass, chests, the push-block puzzle and rune stones.
import * as THREE from 'three';
import { Ctx, PickupKind, Swing, inArc } from './ctx';
import { mats } from '../art/materials';
import { PAL } from '../art/style';
import { Rng, clamp } from '../core/noise';
import { softBox, boxUV, paint, Batch, M4, lathe } from '../core/geo';
import { potGeometry } from '../world/buildings';
import { buildPushBlock, buildRuneStone } from '../world/ruins';
import { makeTallGrass } from '../world/flora';
import { heightAt, pathAt, waterDepthAt, slopeAt, SPOT } from '../world/layout';
import type { DynCollider } from './physics';

// ---------------------------------------------------------------- pickups

interface Pick {
  mesh: THREE.Mesh; kind: PickupKind; vx: number; vy: number; vz: number; t: number; grounded: boolean; life: number; phase: number;
}
export class Pickups {
  private list: Pick[] = [];
  private dewGeo: THREE.BufferGeometry;
  private dewMat: THREE.MeshStandardMaterial;
  private heartGeo: THREE.BufferGeometry;
  private heartMat: THREE.MeshStandardMaterial;
  private oreGeo: THREE.BufferGeometry;
  private oreMat: THREE.MeshStandardMaterial;
  /** how far the hero draws pickups in */
  reach = 1.9;
  onCollect: (k: PickupKind) => void = () => {};

  constructor(private ctx: Ctx) {
    this.dewGeo = lathe([[0, 0], [0.06, 0.012], [0.095, 0.07], [0.085, 0.14], [0.045, 0.21], [0.012, 0.27], [0, 0.285]], 12);
    this.dewGeo.translate(0, -0.11, 0);
    this.dewMat = new THREE.MeshStandardMaterial({ color: 0xbff4ee, emissive: 0x4fd8c6, emissiveIntensity: 1.5, roughness: 0.12, envMapIntensity: 1.6 });
    const s = new THREE.Shape();
    s.moveTo(0, -0.17);
    s.bezierCurveTo(-0.2, -0.02, -0.19, 0.17, -0.07, 0.17);
    s.bezierCurveTo(-0.02, 0.17, 0, 0.13, 0, 0.1);
    s.bezierCurveTo(0, 0.13, 0.02, 0.17, 0.07, 0.17);
    s.bezierCurveTo(0.19, 0.17, 0.2, -0.02, 0, -0.17);
    this.heartGeo = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: true, bevelSize: 0.022, bevelThickness: 0.022, bevelSegments: 2, curveSegments: 8 });
    this.heartGeo.translate(0, 0, -0.018);
    this.oreGeo = new THREE.OctahedronGeometry(0.17, 0);
    this.oreGeo.scale(0.8, 1.35, 0.8);
    this.oreMat = new THREE.MeshStandardMaterial({ color: 0xa8cdee, emissive: 0x4f9cff, emissiveIntensity: 1.1, roughness: 0.15, metalness: 0.4, flatShading: true, envMapIntensity: 1.6 });
    this.heartMat = new THREE.MeshStandardMaterial({ color: 0x9fdc62, emissive: 0x58b23a, emissiveIntensity: 1.3, roughness: 0.4 });
  }

  spawn(kind: PickupKind, x: number, y: number, z: number, pop = true, life = 22) {
    const mesh = new THREE.Mesh(kind === 'dew' ? this.dewGeo : kind === 'ore' ? this.oreGeo : this.heartGeo, kind === 'dew' ? this.dewMat : kind === 'ore' ? this.oreMat : this.heartMat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.ctx.root.add(mesh);
    const a = Math.random() * 6.28, sp = pop ? 1.2 + Math.random() * 1.4 : 0;
    this.list.push({ mesh, kind, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: pop ? 4.2 + Math.random() * 1.5 : 0, t: 0, grounded: !pop, life, phase: Math.random() * 6 });
  }

  update(dt: number) {
    const { player, physics } = this.ctx;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i], m = p.mesh;
      p.t += dt;
      if (!p.grounded) {
        p.vy -= 15 * dt;
        const nx = m.position.x + p.vx * dt, nz = m.position.z + p.vz * dt;
        if (physics.walkable(nx, nz) && !physics.blocked(nx, nz, 0.12)) { m.position.x = nx; m.position.z = nz; }
        m.position.y += p.vy * dt;
        const gy = physics.groundY(m.position.x, m.position.z) + Math.max(0, physics.wadeDepth(m.position.x, m.position.z)) + 0.3;
        if (m.position.y <= gy && p.vy < 0) {
          m.position.y = gy;
          if (p.vy < -3) { p.vy *= -0.35; p.vx *= 0.5; p.vz *= 0.5; } else p.grounded = true;
        }
      } else {
        const gy = physics.groundY(m.position.x, m.position.z) + Math.max(0, physics.wadeDepth(m.position.x, m.position.z)) + 0.34;
        m.position.y += (gy + Math.sin(p.t * 3 + p.phase) * 0.05 - m.position.y) * Math.min(1, dt * 8);
      }
      m.rotation.y = p.t * 2.2 + p.phase;
      const dx = player.pos.x - m.position.x, dz = player.pos.z - m.position.z, dy = player.pos.y + 0.6 - m.position.y;
      const d = Math.hypot(dx, dz);
      if (p.t > 0.4 && d < this.reach && player.state !== 'dead') {
        const sp = (10 * dt) / Math.max(d, 0.01);
        m.position.x += dx * Math.min(1, sp); m.position.z += dz * Math.min(1, sp); m.position.y += dy * Math.min(1, dt * 8);
        if (d < 0.45) {
          this.onCollect(p.kind);
          this.ctx.fx.burst('glow', m.position.x, m.position.y, m.position.z, 5, { color: p.kind === 'dew' ? 0x8ff0e0 : p.kind === 'ore' ? 0x9cc8ff : 0xb8f080, speed: 1.2, up: 1.2, size: 0.1, life: 0.5 });
          this.ctx.root.remove(m);
          this.list.splice(i, 1);
          continue;
        }
      }
      if (p.life > 0 && p.t > p.life - 3) m.visible = Math.floor(p.t * 10) % 2 === 0;
      if (p.life > 0 && p.t > p.life) { this.ctx.root.remove(m); this.list.splice(i, 1); }
    }
  }
}

// ---------------------------------------------------------------- pots

export class Pots {
  private pots: Array<{ mesh: THREE.Mesh; x: number; z: number; dyn: DynCollider; alive: boolean }> = [];
  constructor(private ctx: Ctx, spots: Array<[number, number, number]>) {
    const geos = [0, 1, 2].map((v) => potGeometry(v));
    const M = mats();
    for (const [x, z, v] of spots) {
      const mesh = new THREE.Mesh(geos[v % 3], M.pottery);
      mesh.position.set(x, heightAt(x, z) - 0.02, z);
      mesh.rotation.y = x * 3.1 + z;
      mesh.scale.setScalar(1.05 + ((x * 7 + z * 3) % 1) * 0.12);
      mesh.castShadow = mesh.receiveShadow = true;
      ctx.root.add(mesh);
      this.pots.push({ mesh, x, z, alive: true, dyn: ctx.physics.addDynamic({ kind: 'circle', x, z, r: 0.27 }, 'pot') });
    }
  }
  swing(s: Swing): number {
    let n = 0;
    for (const p of this.pots) {
      if (!p.alive || !inArc(s.x, s.z, s.fx, s.fz, s.reach, s.cosArc, p.x, p.z, 0.27)) continue;
      this.smash(p);
      n++;
    }
    return n;
  }
  /** rolling into a pot also breaks it */
  bump(d: DynCollider): boolean {
    const p = this.pots.find((q) => q.dyn === d);
    if (!p || !p.alive) return false;
    this.smash(p);
    return true;
  }
  private smash(p: (typeof this.pots)[number]) {
    const { ctx } = this;
    p.alive = false;
    p.mesh.visible = false;
    ctx.physics.removeDynamic(p.dyn);
    const y = p.mesh.position.y + 0.3;
    ctx.fx.burst('shard', p.x, y, p.z, 12, { color: 0xc27448, speed: 3.4, up: 3.6, size: 0.14, ground: p.mesh.position.y + 0.03 });
    ctx.fx.burst('dust', p.x, y, p.z, 5, { color: 0xd8c4a8, speed: 1.2, up: 0.6, size: 0.42 });
    ctx.sfx('potBreak', p.mesh.position);
    ctx.loot(p.x, y, p.z, 0.6);
  }
}

// ---------------------------------------------------------------- cuttable tall grass

export class TallGrass {
  private tufts: Array<{ im: THREE.InstancedMesh; idx: number; x: number; y: number; z: number; rot: number; s: number; cut: boolean; regrow: number }> = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  constructor(private ctx: Ctx) {
    const M = mats();
    const geos = [makeTallGrass(1, 1), makeTallGrass(2, 1.15), makeTallGrass(3, 0.9)];
    const rng = new Rng(4242);
    const fields: Array<[number, number, number, number]> = [
      [SPOT.meadow.x + 1.5, SPOT.meadow.y + 0.5, 5.5, 34], [33, -3.5, 2.6, 10], [39.5, 17, 2.8, 12], [-21.5, 1.5, 2.6, 10], [-30.5, -8, 3.2, 14], [-33, 14, 3, 12],
      [-3.5, 36.5, 2.8, 12], [5.5, 43.5, 2.6, 10], [11.5, 33.5, 2.4, 9], [-7.5, -7.5, 2.6, 10], [13.5, -3.5, 2.6, 10], [27.5, -9.5, 2.2, 8],
      [9.5, -29.5, 2.4, 8], [-17.5, -31.5, 2.4, 8], [14.5, -41.5, 2.8, 10], [-36.5, 19.5, 2.4, 9],
    ];
    const spots: Array<{ g: number; x: number; y: number; z: number; rot: number; s: number }> = [];
    for (const [cx, cz, r, n] of fields) {
      let placed = 0;
      for (let k = 0; k < n * 5 && placed < n; k++) {
        const a = rng.range(0, 6.28), d = Math.sqrt(rng.next()) * r;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (pathAt(x, z) > 0.18 || waterDepthAt(x, z) > 0 || slopeAt(x, z) > 0.5 || heightAt(x, z) < -0.3) continue;
        if (spots.some((t) => Math.hypot(t.x - x, t.z - z) < 0.55)) continue;
        if (ctx.physics.blocked(x, z, 0.3)) continue;
        spots.push({ g: rng.int(0, 2), x, y: heightAt(x, z) - 0.03, z, rot: rng.range(0, 6.28), s: rng.range(0.95, 1.3) });
        placed++;
      }
    }
    // one instanced draw per tuft shape instead of a mesh per tuft
    geos.forEach((geo, gi) => {
      const list = spots.filter((t) => t.g === gi);
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, M.plant, list.length);
      im.receiveShadow = true;
      im.customDepthMaterial = M.plantDepth;
      im.frustumCulled = false;
      list.forEach((t, idx) => {
        const tuft = { im, idx, x: t.x, y: t.y, z: t.z, rot: t.rot, s: t.s, cut: false, regrow: 0 };
        this.tufts.push(tuft);
        this.place(tuft);
      });
      ctx.root.add(im);
    });
  }
  private place(t: TallGrass['tufts'][number]) {
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.rot);
    this.m.compose(new THREE.Vector3(t.x, t.y, t.z), this.q, new THREE.Vector3(t.s, t.cut ? t.s * 0.2 : t.s, t.s));
    t.im.setMatrixAt(t.idx, this.m);
    t.im.instanceMatrix.needsUpdate = true;
  }
  swing(s: Swing): number {
    let n = 0;
    for (const t of this.tufts) {
      if (t.cut || !inArc(s.x, s.z, s.fx, s.fz, s.reach + 0.1, s.cosArc, t.x, t.z, 0.3)) continue;
      t.cut = true;
      t.regrow = 75 + Math.random() * 40;
      this.place(t);
      const y = t.y + 0.5;
      this.ctx.fx.burst('leaf', t.x, y, t.z, 9, { color: 0x8fc050, speed: 2.4, up: 2.6, dirX: s.fx * 0.6, dirZ: s.fz * 0.6 });
      this.ctx.loot(t.x, y, t.z, 0.22);
      n++;
    }
    if (n) this.ctx.sfx('cutGrass', this.ctx.player.pos, 0.9, 0.9 + Math.random() * 0.25);
    return n;
  }
  update(dt: number) {
    for (const t of this.tufts) {
      if (!t.cut) continue;
      t.regrow -= dt;
      if (t.regrow <= 0 && Math.hypot(t.x - this.ctx.player.pos.x, t.z - this.ctx.player.pos.z) > 14) {
        t.cut = false;
        this.place(t);
      }
    }
  }
}

// ---------------------------------------------------------------- chests

export function makeChest(): { group: THREE.Group; lid: THREE.Group } {
  const M = mats();
  const wood = new THREE.Color(PAL.plank ?? 0x9a6b3f), dark = wood.clone().multiplyScalar(0.72);
  const W = 0.92, H = 0.46, D = 0.6;
  const b = new Batch();
  const body = boxUV(softBox(W, H, D, 0.035, 2), 1.4, 'x');
  paint(body, (p, _n, c) => c.copy(wood).multiplyScalar(0.8 + clamp((p.y + H / 2) / H) * 0.3));
  b.add(M.wood, body, M4(0, H / 2, 0));
  for (const x of [-W / 2 + 0.1, W / 2 - 0.1]) b.add(M.iron, paint(softBox(0.09, H + 0.02, D + 0.03, 0.012, 1), 0xb8bcc4), M4(x, H / 2, 0));
  b.add(M.brass, paint(softBox(0.14, 0.17, 0.05, 0.015, 1), 0xffffff), M4(0, H - 0.06, D / 2 + 0.02));
  const group = b.build({ name: 'chest' });
  const lb = new Batch();
  const arch = new THREE.CylinderGeometry(D / 2, D / 2, W, 14, 1, false, 0, Math.PI);
  arch.rotateZ(Math.PI / 2);
  arch.rotateX(-Math.PI / 2);
  arch.scale(1, 0.62, 1);
  paint(arch, (p, _n, c) => c.copy(dark).lerp(wood, clamp(p.y / 0.18)));
  lb.add(M.wood, arch, M4(0, 0, D / 2));
  for (const x of [-W / 2 + 0.1, W / 2 - 0.1]) {
    const band = new THREE.CylinderGeometry(D / 2 + 0.012, D / 2 + 0.012, 0.09, 14, 1, false, 0, Math.PI);
    band.rotateZ(Math.PI / 2);
    band.rotateX(-Math.PI / 2);
    band.scale(1, 0.64, 1);
    lb.add(M.iron, paint(band, 0xb8bcc4), M4(x, 0, D / 2));
  }
  const lid = lb.build({ name: 'lid' });
  lid.position.set(0, H, -D / 2);
  group.add(lid);
  return { group, lid };
}

export class Chest {
  group: THREE.Group;
  private lid: THREE.Group;
  opened = false;
  private t = 0;
  private glow: THREE.PointLight | null = null;
  constructor(private ctx: Ctx, public pos: THREE.Vector3, rot: number, public id: string) {
    const c = makeChest();
    this.group = c.group;
    this.lid = c.lid;
    this.group.position.copy(pos);
    this.group.rotation.y = rot;
    ctx.root.add(this.group);
    const bx = { kind: 'box' as const, x: pos.x, z: pos.z, hw: 0.5, hd: 0.34, rot };
    ctx.physics.addStatic(bx);
  }
  /** point the hero should stand at / face */
  get front(): THREE.Vector3 {
    const r = this.group.rotation.y;
    return new THREE.Vector3(this.pos.x + Math.sin(r) * 0.95, this.pos.y, this.pos.z + Math.cos(r) * 0.95);
  }
  /** already looted in a saved journey */
  openNow() {
    this.opened = true;
    this.t = 1;
    this.lid.rotation.x = -1.9;
  }
  open() {
    this.opened = true;
    this.t = 0.0001;
    this.ctx.sfx('chestOpen', this.pos);
  }
  update(dt: number) {
    if (this.t > 0 && this.t < 1) {
      this.t = Math.min(1, this.t + dt / 0.7);
      const e = 1 - Math.pow(1 - this.t, 3);
      this.lid.rotation.x = -e * 1.9 + Math.sin(this.t * Math.PI) * 0.12;
      if (this.t > 0.3 && this.t < 0.5) this.ctx.fx.burst('glow', this.pos.x, this.pos.y + 0.5, this.pos.z, 2, { color: 0xffe9a0, speed: 0.8, up: 2.2, size: 0.14, life: 1.0 });
    }
  }
}

// ---------------------------------------------------------------- push blocks

interface Block {
  group: THREE.Group; cell: [number, number]; dyn: DynCollider; fromX: number; fromZ: number; t: number; push: number; pdx: number; pdz: number;
}
export class PushBlocks {
  blocks: Block[] = [];
  solved = false;
  onSolved: () => void = () => {};
  private pressed = [0, 0];
  constructor(private ctx: Ctx, cells: Array<[number, number]>) {
    for (const cell of cells) {
      const group = buildPushBlock();
      const p = this.cellPos(cell);
      group.position.copy(p);
      ctx.root.add(group);
      const dyn = ctx.physics.addDynamic({ kind: 'box', x: p.x, z: p.z, hw: 0.56, hd: 0.56, rot: 0 }, 'block');
      this.blocks.push({ group, cell: [cell[0], cell[1]], dyn, fromX: p.x, fromZ: p.z, t: 1, push: 0, pdx: 0, pdz: 0 });
    }
  }
  private cellPos(c: [number, number]): THREE.Vector3 {
    const { origin, cell } = this.ctx.world.puzzle;
    const x = origin.x + c[0] * cell, z = origin.y + c[1] * cell;
    return new THREE.Vector3(x, heightAt(x, z), z);
  }
  owns(d: DynCollider) {
    return this.blocks.some((b) => b.dyn === d);
  }
  /** called while the hero leans on a block */
  lean(d: DynCollider, dirX: number, dirZ: number, dt: number) {
    const b = this.blocks.find((q) => q.dyn === d);
    if (!b || b.t < 1 || this.solved) return;
    const ax = Math.abs(dirX) > Math.abs(dirZ);
    const dx = ax ? Math.sign(dirX) : 0, dz = ax ? 0 : Math.sign(dirZ);
    if (Math.max(Math.abs(dirX), Math.abs(dirZ)) < 0.8) return;
    // the hero must be roughly behind the block on that axis
    const pp = this.ctx.player.pos, bp = b.group.position;
    const side = ax ? Math.abs(pp.z - bp.z) : Math.abs(pp.x - bp.x);
    if (side > 0.5) return;
    if (b.pdx !== dx || b.pdz !== dz) { b.push = 0; b.pdx = dx; b.pdz = dz; }
    b.push += dt;
    this.ctx.player.pushing = 1;
    if (b.push < 0.3) return;
    b.push = 0;
    const nc: [number, number] = [b.cell[0] + dx, b.cell[1] + dz];
    const free = Math.abs(nc[0]) <= 2 && Math.abs(nc[1]) <= 2 && !(nc[0] === 0 && nc[1] === 0) && !this.blocks.some((q) => q !== b && q.cell[0] === nc[0] && q.cell[1] === nc[1]);
    if (!free) { this.ctx.sfx('hitStone', bp, 0.5); return; }
    b.fromX = bp.x; b.fromZ = bp.z;
    b.cell = nc;
    b.t = 0;
    this.ctx.sfx('blockPush', bp);
  }
  update(dt: number) {
    const { world, fx } = this.ctx;
    for (const b of this.blocks) {
      if (b.t >= 1) { b.push = Math.max(0, b.push - dt * 0.5); continue; }
      b.t = Math.min(1, b.t + dt / 0.42);
      const e = b.t * b.t * (3 - 2 * b.t);
      const to = this.cellPos(b.cell);
      const x = b.fromX + (to.x - b.fromX) * e, z = b.fromZ + (to.z - b.fromZ) * e;
      b.group.position.set(x, to.y, z);
      b.dyn.c.x = x; b.dyn.c.z = z;
      if (Math.random() < 0.5) fx.burst('dust', x - (to.x - b.fromX) * 0.4, to.y + 0.1, z - (to.z - b.fromZ) * 0.4, 1, { color: 0xcfc6b4, speed: 0.6, up: 0.4, size: 0.35 });
      if (b.t >= 1) this.check();
    }
    world.plates.forEach((p, i) => {
      const on = this.blocks.some((b) => b.t >= 1 && b.cell[0] === p.cell[0] && b.cell[1] === p.cell[1]) ? 1 : 0;
      this.pressed[i] += (on - this.pressed[i]) * Math.min(1, dt * 10);
      p.setPressed(this.pressed[i]);
    });
  }
  /** put the blocks back where a saved journey left them */
  restoreCells(cells: Array<[number, number]>, solved: boolean) {
    this.blocks.forEach((b, i) => {
      if (!cells[i]) return;
      b.cell = [cells[i][0], cells[i][1]];
      b.t = 1;
      const p = this.cellPos(b.cell);
      b.group.position.copy(p);
      b.dyn.c.x = p.x; b.dyn.c.z = p.z;
    });
    this.solved = solved;
    this.count = this.ctx.world.plates.filter((p) => this.blocks.some((b) => b.cell[0] === p.cell[0] && b.cell[1] === p.cell[1])).length;
  }
  private check() {
    const { world } = this.ctx;
    let n = 0;
    for (const p of world.plates) if (this.blocks.some((b) => b.cell[0] === p.cell[0] && b.cell[1] === p.cell[1])) { n++; }
    if (n > this.count) this.ctx.sfx('platePress', this.ctx.player.pos);
    this.count = n;
    if (n === world.plates.length && !this.solved) { this.solved = true; this.onSolved(); }
  }
  private count = 0;
}

// ---------------------------------------------------------------- rune stones

export class RuneStone {
  group: THREE.Group;
  taken = false;
  private shown = 0;
  private want = 0;
  constructor(private ctx: Ctx, public glyph: number, public base: THREE.Vector3, visible: boolean) {
    this.group = buildRuneStone(glyph);
    this.group.position.copy(base);
    this.want = visible ? 1 : 0;
    this.shown = this.want;
    this.group.visible = visible;
    ctx.root.add(this.group);
  }
  show() { this.want = 1; }
  hide() { this.want = 0; }
  get available() { return !this.taken && this.shown > 0.9; }
  update(dt: number, time: number) {
    this.shown += (this.want - this.shown) * Math.min(1, dt * 2.5);
    this.group.visible = this.shown > 0.02;
    if (!this.group.visible) return;
    const s = this.shown;
    this.group.scale.setScalar(Math.max(0.001, s));
    this.group.position.set(this.base.x, this.base.y + 0.42 + Math.sin(time * 1.6 + this.glyph) * 0.06 + (1 - s) * -0.3, this.base.z);
    this.group.rotation.y = time * 0.7 + this.glyph;
    (this.group.userData.update as ((t: number) => void) | undefined)?.(time);
  }
}
