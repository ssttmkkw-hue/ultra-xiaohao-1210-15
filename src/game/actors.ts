// Living things: villagers, ambient animals and the three enemy types (thornling, sporecap, guardian).
import * as THREE from 'three';
import { Ctx, Swing, inArc } from './ctx';
import { Character, createVillager, VillagerKind, Action as Anim } from './character';
import {
  Creature, createChicken, createChick, createRabbit, createDuck, createFrog, createSquirrel, createCat, createDeer, createBird,
  createThornling, createSporecap, createSporeBall, createGuardian,
} from './creatures';
import { createBeetle } from './beetle';
import { createMireFrog } from './mirefrog';
import { createCrow } from './crow';
import type { DynCollider } from './physics';
import { clamp } from '../core/noise';
import { heightAt, waterDepthAt, WATER } from '../world/layout';
import { addRipple } from '../world/water';
import type { Sfx } from '../audio/audio';
import type { EliteDef, FoeKind } from '../content/types';

const TAU = Math.PI * 2;
const angDiff = (a: number, b: number) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
const turnTo = (cur: number, target: number, max: number) => cur + clamp(angDiff(cur, target), -max, max);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

// ================================================================ villagers

export class Npc {
  char: Character;
  pos: THREE.Vector3;
  facing: number;
  talking = false;
  private dyn: DynCollider;
  private time = Math.random() * 10;
  private target: THREE.Vector3 | null = null;
  private wait = 2;
  private speed = 0;
  private homeFacing: number;
  /** neighbours a wandering villager gives a wide berth, so talking to one never catches the other */
  avoid: THREE.Vector3[] = [];
  constructor(private ctx: Ctx, public kind: VillagerKind, public name: string, public home: THREE.Vector3, facing: number, private wander = 0) {
    this.char = createVillager(kind);
    this.pos = home.clone();
    this.facing = this.homeFacing = facing;
    ctx.root.add(this.char.group);
    this.dyn = ctx.physics.addDynamic({ kind: 'circle', x: this.pos.x, z: this.pos.z, r: 0.3 }, this);
  }
  update(dt: number) {
    const { player, physics } = this.ctx;
    this.time += dt;
    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    let anim: Anim = 'none', animT = 0;
    let want = this.homeFacing;
    let sp = 0;
    if (this.talking) { anim = 'talk'; animT = (this.time * 0.32) % 1; want = Math.atan2(dx, dz); }
    else if (d < 3.4) want = Math.atan2(dx, dz);
    else if (this.wander > 0) {
      if (this.target) {
        const tx = this.target.x - this.pos.x, tz = this.target.z - this.pos.z, td = Math.hypot(tx, tz);
        if (td < 0.2) { this.target = null; this.wait = rand(1.2, 4); }
        else {
          sp = this.kind === 'child' ? 2.5 : 1.1;
          want = Math.atan2(tx, tz);
          const nx = this.pos.x + (tx / td) * sp * dt, nz = this.pos.z + (tz / td) * sp * dt;
          this.dyn.enabled = false;
          const ok = physics.walkable(nx, nz) && !physics.blocked(nx, nz, 0.3) && Math.hypot(nx - player.pos.x, nz - player.pos.z) > 0.9
            && !this.avoid.some((a) => Math.hypot(nx - a.x, nz - a.z) < 2.6 && Math.hypot(nx - a.x, nz - a.z) < Math.hypot(this.pos.x - a.x, this.pos.z - a.z));
          this.dyn.enabled = true;
          if (ok) { this.pos.x = nx; this.pos.z = nz; } else { this.target = null; this.wait = 0.6; sp = 0; }
        }
      } else if ((this.wait -= dt) <= 0) {
        const a = rand(0, TAU), r = rand(0.8, this.wander);
        this.target = new THREE.Vector3(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
      }
    }
    this.speed += (sp - this.speed) * Math.min(1, dt * 8);
    const before = this.facing;
    this.facing = turnTo(this.facing, want, dt * (sp > 0 ? 9 : 5));
    this.pos.y = physics.groundY(this.pos.x, this.pos.z);
    this.dyn.c.x = this.pos.x; this.dyn.c.z = this.pos.z;
    const g = this.char.group;
    g.position.copy(this.pos);
    g.rotation.y = this.facing;
    if (d > 34) return; // off screen: skip the animation work
    this.char.update({
      speed: this.speed, maxSpeed: 3, turnRate: (this.facing - before) / Math.max(dt, 1e-4), action: anim, actionT: animT, wade: 0, dt, time: this.time,
      facing: this.facing, velX: Math.sin(this.facing) * this.speed, velZ: Math.cos(this.facing) * this.speed,
    });
  }
}

// ================================================================ ambient animals

type CritterKind = 'chicken' | 'chick' | 'rabbit' | 'duck' | 'frog' | 'squirrel' | 'cat' | 'deer' | 'bird';
interface CritterDef {
  make: (v: number) => Creature; idle: string[]; move: string; flee: string; walk: number; run: number; fleeR: number; roam: number; sfx?: Sfx;
  water?: boolean; frog?: boolean; bird?: boolean; lazy?: boolean;
}
const DEFS: Record<CritterKind, CritterDef> = {
  chicken: { make: createChicken, idle: ['idle', 'peck', 'peck'], move: 'walk', flee: 'flee', walk: 0.7, run: 3.4, fleeR: 1.7, roam: 2.4, sfx: 'chicken' },
  chick: { make: () => createChick(), idle: ['idle', 'peck'], move: 'walk', flee: 'flee', walk: 0.6, run: 2.4, fleeR: 1.4, roam: 1.8 },
  rabbit: { make: createRabbit, idle: ['idle', 'sit', 'eat'], move: 'hop', flee: 'flee', walk: 1.3, run: 5.6, fleeR: 3.6, roam: 3.5 },
  duck: { make: () => createDuck(), idle: ['idle', 'eat', 'idle'], move: 'swim', flee: 'flee', walk: 0.55, run: 2.2, fleeR: 2.6, roam: 4, water: true },
  frog: { make: () => createFrog(), idle: ['sit', 'croak', 'sit'], move: 'hop', flee: 'hop', walk: 2.2, run: 2.8, fleeR: 1.9, roam: 1.6, frog: true, sfx: 'frog' },
  squirrel: { make: () => createSquirrel(), idle: ['sit', 'eat', 'idle'], move: 'walk', flee: 'flee', walk: 2.0, run: 5.2, fleeR: 3.2, roam: 3.5 },
  cat: { make: () => createCat(), idle: ['sit', 'sleep', 'sleep'], move: 'walk', flee: 'walk', walk: 0.9, run: 1.4, fleeR: 0.9, roam: 1.5, lazy: true },
  deer: { make: () => createDeer(), idle: ['idle', 'eat', 'eat'], move: 'walk', flee: 'flee', walk: 1.0, run: 6.5, fleeR: 5.5, roam: 4.5 },
  bird: { make: createBird, idle: ['sit', 'peck', 'hop'], move: 'hop', flee: 'fly', walk: 0.8, run: 6.5, fleeR: 3.0, roam: 1.6, bird: true, sfx: 'birdFlap' },
};

class Critter {
  cr: Creature;
  pos: THREE.Vector3;
  facing = Math.random() * TAU;
  private state = 'idle';
  private anim = 'idle';
  private t = 0;
  private dur = 2;
  private target: THREE.Vector3 | null = null;
  private fleeing = false;
  private speed = 0;
  private alt = 0; // bird altitude
  private away = 0; // bird away timer
  private time = Math.random() * 20;
  constructor(private ctx: Ctx, public kind: CritterKind, public home: THREE.Vector3, variant: number) {
    const def = DEFS[kind];
    this.cr = def.make(variant);
    this.pos = home.clone();
    ctx.root.add(this.cr.group);
    this.dur = rand(1, 4);
    this.anim = def.idle[0];
  }
  private okSpot(x: number, z: number): boolean {
    const def = DEFS[this.kind];
    if (def.water) return waterDepthAt(x, z) > 0.28 && heightAt(x, z) < WATER;
    if (def.bird && this.alt > 0.5) return true;
    return this.ctx.physics.walkable(x, z) && waterDepthAt(x, z) < (def.frog ? 0.3 : 0.05) && !this.ctx.physics.blocked(x, z, 0.15);
  }
  update(dt: number) {
    const def = DEFS[this.kind], { player } = this.ctx;
    const dx = this.pos.x - player.pos.x, dz = this.pos.z - player.pos.z, d = Math.hypot(dx, dz);
    if (d > 42) return;
    this.time += dt;
    this.t += dt;
    let sp = 0;
    let stateT = this.t;
    // --- birds: fly off, stay away a while, come back
    if (def.bird && this.away > 0) {
      this.away -= dt;
      if (this.away <= 0) { this.pos.copy(this.home); this.alt = 5; this.cr.group.visible = true; this.state = 'land'; }
      else if (this.alt < 7) {
        this.alt += dt * 3.2;
        this.pos.x += Math.sin(this.facing) * def.run * dt; this.pos.z += Math.cos(this.facing) * def.run * dt;
        this.anim = 'fly';
        if (this.alt >= 7) this.cr.group.visible = false;
      }
    } else if (def.bird && this.state === 'land') {
      this.alt = Math.max(0, this.alt - dt * 2.6);
      this.anim = 'fly';
      if (this.alt <= 0) { this.state = 'idle'; this.t = 0; this.dur = 2; this.anim = 'sit'; }
    } else if (d < def.fleeR && player.state !== 'dead' && (!def.lazy || player.speed > 3)) {
      // --- startled
      if (!this.fleeing) {
        this.fleeing = true;
        if (def.sfx && this.kind !== 'frog') this.ctx.sfx(def.sfx, this.pos, 0.7);
        if (def.bird) { this.away = rand(9, 16); this.facing = Math.atan2(dx, dz) + rand(-0.6, 0.6); this.ctx.fx.burst('leaf', this.pos.x, this.pos.y + 0.1, this.pos.z, 2, { color: 0xd8d0c0, speed: 1, up: 1.5, size: 0.06 }); return; }
        if (def.frog) { this.state = 'hop'; this.t = 0; this.dur = 0.45; this.facing = Math.atan2(dx, dz); this.ctx.sfx('frog', this.pos, 0.6); }
      }
      if (!def.frog) { this.state = 'flee'; this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 10); sp = def.run; this.anim = def.flee; }
    } else if (this.fleeing && d > def.fleeR * 1.7) { this.fleeing = false; this.state = 'idle'; this.t = 0; this.dur = rand(1, 2.5); this.anim = def.idle[0]; this.target = null; }
    else if (this.fleeing && !def.frog) { sp = def.run * 0.8; this.anim = def.flee; }

    if (!this.fleeing && !(def.bird && (this.away > 0 || this.state === 'land'))) {
      if (this.state === 'idle') {
        if (this.t > this.dur) {
          if (Math.random() < 0.55) {
            const a = rand(0, TAU), r = rand(0.5, def.roam);
            const tx = this.home.x + Math.cos(a) * r, tz = this.home.z + Math.sin(a) * r;
            if (this.okSpot(tx, tz)) { this.target = new THREE.Vector3(tx, 0, tz); this.state = 'move'; this.anim = def.move; this.t = 0; }
          } else {
            this.anim = def.idle[Math.floor(Math.random() * def.idle.length)]; this.t = 0; this.dur = rand(1.5, 5);
            if (this.kind === 'frog' && this.anim === 'croak' && d < 12) this.ctx.sfx('frog', this.pos, 0.45);
          }
        }
      } else if (this.state === 'move' && this.target) {
        const tx = this.target.x - this.pos.x, tz = this.target.z - this.pos.z, td = Math.hypot(tx, tz);
        if (td < 0.15 || this.t > 6) { this.state = 'idle'; this.t = 0; this.dur = rand(1.2, 4); this.anim = def.idle[0]; this.target = null; }
        else {
          this.facing = turnTo(this.facing, Math.atan2(tx, tz), dt * 6);
          sp = def.walk;
          if (def.frog) { stateT = (this.t % 0.5) / 0.5; }
        }
      }
    }
    if (this.state === 'hop' && def.frog) {
      stateT = Math.min(1, this.t / this.dur);
      sp = def.run;
      this.anim = 'hop';
      if (this.t >= this.dur) { this.state = 'idle'; this.t = 0; this.dur = rand(1, 3); this.anim = 'sit'; this.fleeing = d < def.fleeR; if (waterDepthAt(this.pos.x, this.pos.z) > 0.05) addRipple(this.pos.x, this.pos.z, 0.6); }
    }
    if (sp > 0) {
      const nx = this.pos.x + Math.sin(this.facing) * sp * dt, nz = this.pos.z + Math.cos(this.facing) * sp * dt;
      if (this.okSpot(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
      else { this.facing += dt * 6; sp *= 0.2; if (this.state === 'move') { this.state = 'idle'; this.t = 0; this.dur = 1; this.anim = def.idle[0]; } }
    }
    this.speed += (sp - this.speed) * Math.min(1, dt * 8);
    this.pos.y = (def.water ? WATER : Math.max(heightAt(this.pos.x, this.pos.z), def.frog ? WATER - 0.03 : -9)) + this.alt;
    const g = this.cr.group;
    g.position.copy(this.pos);
    g.rotation.y = this.facing;
    if (d < 32 && g.visible) this.cr.update({ dt, time: this.time, speed: this.speed, state: this.anim, stateT });
  }
}

export class Critters {
  list: Critter[] = [];
  constructor(private ctx: Ctx) {}
  add(kind: CritterKind, x: number, z: number, n = 1, spread = 1.2) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = n > 1 ? rand(0.2, spread) : 0;
      const hx = x + Math.cos(a) * r, hz = z + Math.sin(a) * r;
      this.list.push(new Critter(this.ctx, kind, new THREE.Vector3(hx, heightAt(hx, hz), hz), i + Math.floor(Math.abs(x))));
    }
  }
  update(dt: number) {
    for (const c of this.list) c.update(dt);
  }
}

// ================================================================ enemies

export abstract class Foe {
  cr!: Creature;
  pos = new THREE.Vector3();
  home = new THREE.Vector3();
  facing = 0;
  hp = 2;
  state = 'idle';
  t = 0;
  radius = 0.32;
  flash = 0;
  gone = false;
  lastSwing = -1;
  abstract readonly kind: FoeKind;
  protected kb = new THREE.Vector2();
  protected time = Math.random() * 10;
  constructor(protected ctx: Ctx) {}
  get alive() { return !this.gone && this.state !== 'die'; }
  protected set(state: string) { this.state = state; this.t = 0; }
  protected place() {
    const g = this.cr.group;
    g.position.copy(this.pos);
    g.rotation.y = this.facing;
    this.flash = Math.max(0, this.flash - 0.09);
    this.cr.setFlash(this.flash);
  }
  protected toPlayer() {
    const p = this.ctx.player.pos;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    return { dx, dz, d: Math.hypot(dx, dz) };
  }
  abstract update(dt: number): void;
  /** returns true if the blow connected (false = deflected / ignored) */
  abstract hit(dmg: number, fromX: number, fromZ: number): boolean;
}

/** a named foe, whatever its style of fighting */
export interface Elite extends Foe { readonly maxHp: number; onBrood: () => void }

export class Thornling extends Foe {
  readonly kind: FoeKind;
  readonly maxHp: number;
  /** elite: lunges left in the current chain, and broods already called */
  private chain = 0;
  private broods = 0;
  onBrood: () => void = () => {};
  private dir = new THREE.Vector2();
  private pause = 1;
  private hopDist = 1;
  private hopSfx = false;
  private struck = false;
  constructor(ctx: Ctx, x: number, z: number, sprout: boolean, private elite?: EliteDef) {
    super(ctx);
    this.kind = elite ? 'elite' : 'thornling';
    this.cr = createThornling();
    this.pos.set(x, heightAt(x, z), z);
    this.home.copy(this.pos);
    this.radius = 0.32 * (elite?.scale ?? 1);
    this.hp = this.maxHp = elite?.hp ?? 2;
    if (elite) this.cr.group.scale.setScalar(elite.scale);
    this.facing = rand(0, TAU);
    ctx.root.add(this.cr.group);
    if (sprout) this.set('spawn');
    this.pause = rand(0.5, 2.5);
  }
  update(dt: number) {
    const { ctx } = this;
    const { player, physics } = ctx;
    this.t += dt;
    this.time += dt;
    const { dx, dz, d } = this.toPlayer();
    if (d > 45) return;
    const homeD = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
    const aggro = d < 7.5 && homeD < 12 && player.state !== 'dead' && !player.locked;
    let anim = this.state, st = this.t, sp = 0, mvx = 0, mvz = 0;
    switch (this.state) {
      case 'spawn': st = Math.min(1, this.t / 0.8); if (this.t >= 0.8) this.set('idle'); break;
      case 'rest': anim = 'idle'; if (this.t > (this.elite?.rest ?? 0.75)) this.set('idle'); else if (this.elite && Math.random() < dt * 6) ctx.fx.burst('spark', this.pos.x + rand(-0.5, 0.5), this.pos.y + 1.5, this.pos.z + rand(-0.4, 0.4), 1, { color: 0xfff0a8, speed: 0.5, up: 0.7, size: 0.1 }); break;
      case 'idle':
        if (aggro) {
          this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 7);
          if (this.t > this.pause) {
            if (d < (this.elite ? 3.8 : 2.9)) { this.chain = this.elite?.chain ?? 1; this.set('windup'); ctx.sfx('enemyWindup', this.pos, 0.8); }
            else { this.dir.set(dx / d, dz / d).rotateAround(new THREE.Vector2(), rand(-0.5, 0.5)); this.hopDist = Math.min(1.5, d - 1.9); this.hopSfx = false; this.set('hop'); this.pause = rand(0.12, 0.35); }
          }
        } else if (this.t > this.pause) {
          const a = rand(0, TAU);
          const back = homeD > 3.2;
          this.dir.set(back ? (this.home.x - this.pos.x) / homeD : Math.cos(a), back ? (this.home.z - this.pos.z) / homeD : Math.sin(a));
          this.hopDist = 0.9; this.hopSfx = false;
          this.set('hop');
          this.pause = rand(1.2, 3.4);
        }
        break;
      case 'hop': {
        const p = this.t / 0.5;
        st = Math.min(1, p);
        this.facing = turnTo(this.facing, Math.atan2(this.dir.x, this.dir.y), dt * 12);
        if (p > 0.22 && p < 0.8) { sp = this.hopDist / (0.58 * 0.5); mvx = this.dir.x * sp; mvz = this.dir.y * sp; if (!this.hopSfx) { this.hopSfx = true; if (d < 12) ctx.sfx('enemyHop', this.pos, 0.5); } }
        if (p >= 1) this.set('idle');
        break;
      }
      case 'windup': {
        const p = this.t / (this.elite ? 0.8 : 0.55);
        st = Math.min(1, p);
        if (p < 0.75) this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 9);
        if (p >= 1) { this.dir.set(Math.sin(this.facing), Math.cos(this.facing)); this.struck = false; this.set('lunge'); }
        break;
      }
      case 'lunge': {
        const p = this.t / 0.36;
        st = Math.min(1, p);
        sp = (this.elite ? 12 : 9.5) * (1 - p * 0.55);
        mvx = this.dir.x * sp; mvz = this.dir.y * sp;
        if (!this.struck && d < 0.4 + this.radius) { this.struck = true; ctx.damagePlayer(1, this.pos.x, this.pos.z, 6.5); }
        if (p >= 1) { if (--this.chain > 0) { this.set('windup'); ctx.sfx('enemyWindup', this.pos, 0.8, 0.7); } else this.set('rest'); }
        break;
      }
      case 'hurt': st = Math.min(1, this.t / 0.3); if (this.t >= 0.3) { this.set('idle'); this.pause = 0.25; } break;
      case 'die':
        st = Math.min(1, this.t / 0.8);
        if (this.t >= 0.95) {
          this.gone = true;
          ctx.root.remove(this.cr.group);
          ctx.fx.burst('leaf', this.pos.x, this.pos.y + 0.3, this.pos.z, 14, { color: 0x6f9a48, speed: 2.6, up: 3 });
          ctx.fx.burst('dust', this.pos.x, this.pos.y + 0.2, this.pos.z, 5, { color: 0x9a8a70, speed: 1, up: 0.5, size: 0.45 });
          if (this.elite) { ctx.drop('dew', this.pos.x, this.pos.y + 0.6, this.pos.z, this.elite.drop.dew); ctx.drop('heart', this.pos.x, this.pos.y + 0.6, this.pos.z, this.elite.drop.heart); }
          else ctx.loot(this.pos.x, this.pos.y + 0.4, this.pos.z, 0.85);
        }
        break;
    }
    this.kb.multiplyScalar(Math.exp(-8 * dt));
    mvx += this.kb.x; mvz += this.kb.y;
    if (mvx || mvz) physics.move(this.pos, this.radius, mvx * dt, mvz * dt);
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.place();
    if (d < 34) this.cr.update({ dt, time: this.time, speed: sp, state: anim, stateT: st });
  }
  hit(dmg: number, fromX: number, fromZ: number) {
    if (this.state === 'die' || this.state === 'spawn') return false;
    this.hp -= dmg;
    this.flash = 1;
    const dx = this.pos.x - fromX, dz = this.pos.z - fromZ, l = Math.hypot(dx, dz) || 1;
    const push = this.elite ? 1.5 : 7.5;
    this.kb.set((dx / l) * push, (dz / l) * push);
    this.ctx.fx.burst('leaf', this.pos.x, this.pos.y + 0.35, this.pos.z, 6, { color: 0x7fae4c, speed: 2.4, up: 2.2, dirX: dx / l, dirZ: dz / l });
    if (this.hp <= 0) { this.set('die'); this.ctx.sfx('enemyDie', this.pos, 1, this.elite ? 0.7 : 1); }
    else if (!this.elite) this.set('hurt');
    else if (this.broods < 2 && this.hp <= this.maxHp * (this.broods ? 1 / 3 : 2 / 3)) { this.broods++; this.onBrood(); }
    return true;
  }
}

interface Spore { obj: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number }

class Sporecap extends Foe {
  readonly kind = 'sporecap';
  private cd = rand(0.8, 2);
  private fired = false;
  constructor(ctx: Ctx, x: number, z: number, private spores: Spore[]) {
    super(ctx);
    this.cr = createSporecap();
    this.pos.set(x, heightAt(x, z), z);
    this.home.copy(this.pos);
    this.radius = 0.4;
    this.hp = 2;
    ctx.root.add(this.cr.group);
    this.dyn = ctx.physics.addDynamic({ kind: 'circle', x, z, r: 0.34 }, this);
  }
  private dyn: DynCollider;
  update(dt: number) {
    const { ctx } = this;
    this.t += dt;
    this.time += dt;
    const { dx, dz, d } = this.toPlayer();
    if (d > 45) return;
    const see = d < 10 && ctx.player.state !== 'dead' && !ctx.player.locked;
    let st = this.t, anim = this.state;
    switch (this.state) {
      case 'idle':
        this.cd -= dt;
        if (see) { this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 3.5); if (this.cd <= 0 && d > 1.6) { this.set('windup'); ctx.sfx('enemyWindup', this.pos, 0.6, 0.8); } }
        break;
      case 'windup': st = Math.min(1, this.t / 0.6); this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 5); if (this.t >= 0.6) { this.set('shoot'); this.fired = false; } break;
      case 'shoot':
        st = Math.min(1, this.t / 0.5);
        if (!this.fired && st >= 0.15) {
          this.fired = true;
          const muzzle = this.cr.group.userData.muzzle as THREE.Object3D | undefined;
          const from = muzzle ? muzzle.getWorldPosition(new THREE.Vector3()) : this.pos.clone().setY(this.pos.y + 0.8);
          const p = ctx.player;
          const to = new THREE.Vector3(p.pos.x + p.vel.x * 0.45, 0, p.pos.z + p.vel.z * 0.45);
          to.y = ctx.physics.groundY(to.x, to.z) + 0.1;
          const obj = createSporeBall();
          obj.position.copy(from);
          ctx.root.add(obj);
          this.spores.push({ obj, from, to, t: 0, dur: 0.8 + d * 0.035 });
          ctx.sfx('spore', this.pos, 0.8);
        }
        if (this.t >= 0.5) { this.set('idle'); this.cd = rand(1.9, 2.8); }
        break;
      case 'hurt': st = Math.min(1, this.t / 0.3); if (this.t >= 0.3) { this.set('idle'); this.cd = Math.max(this.cd, 0.6); } break;
      case 'die':
        st = Math.min(1, this.t / 0.9);
        if (this.t >= 1.3) {
          this.gone = true;
          ctx.root.remove(this.cr.group);
          ctx.fx.burst('glow', this.pos.x, this.pos.y + 0.3, this.pos.z, 10, { color: 0xc9a2e8, speed: 1.4, up: 1.6 });
          ctx.loot(this.pos.x, this.pos.y + 0.4, this.pos.z, 0.9);
        }
        break;
    }
    this.place();
    if (d < 34) this.cr.update({ dt, time: this.time, speed: 0, state: anim, stateT: st });
  }
  hit(dmg: number) {
    if (this.state === 'die') return false;
    this.hp -= dmg;
    this.flash = 1;
    this.ctx.fx.burst('glow', this.pos.x, this.pos.y + 0.6, this.pos.z, 6, { color: 0xd8b6f0, speed: 2, up: 1.5, size: 0.1, life: 0.5 });
    if (this.hp <= 0) { this.set('die'); this.ctx.sfx('enemyDie', this.pos, 1, 0.8); this.ctx.physics.removeDynamic(this.dyn); } else this.set('hurt');
    return true;
  }
}

/** Jumper of the marsh. The spot it will land on is marked from the moment it squats, so stepping aside always works. */
export class MireFrog extends Foe {
  readonly kind: FoeKind;
  readonly maxHp: number;
  onBrood: () => void = () => {};
  private broods = 0;
  private chain = 0;
  private pause = rand(0.6, 1.8);
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private ring = new THREE.Group();
  private fill: THREE.Mesh;
  private edge: THREE.Mesh;
  private lift = 0;
  constructor(ctx: Ctx, x: number, z: number, sprout = false, private elite?: EliteDef) {
    super(ctx);
    this.kind = elite ? 'elite' : 'mirefrog';
    this.cr = createMireFrog(!!elite);
    this.pos.set(x, this.ground(x, z), z);
    this.home.copy(this.pos);
    const s = elite?.scale ?? 1;
    this.radius = 0.38 * s;
    this.cr.group.scale.setScalar(s);
    this.hp = this.maxHp = elite?.hp ?? 3;
    this.facing = rand(0, TAU);
    const mat = (o: number) => new THREE.MeshBasicMaterial({ color: 0xffb648, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
    this.fill = new THREE.Mesh(new THREE.RingGeometry(0.001, 1, 36, 5).rotateX(-Math.PI / 2), mat(0.34));
    this.edge = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), mat(0.95));
    this.ring.add(this.fill, this.edge);
    this.ring.visible = false;
    this.fill.renderOrder = this.edge.renderOrder = 7;
    this.fill.frustumCulled = this.edge.frustumCulled = false;
    ctx.root.add(this.cr.group, this.ring);
    if (sprout) this.set('spawn');
  }
  /** it floats: never lower than just under the surface */
  private ground(x: number, z: number) { return Math.max(this.ctx.physics.groundY(x, z), WATER - 0.1); }
  /** the last jump of an elite's chain is the heavy one */
  private get heavy() { return !!this.elite && this.chain === 1; }
  private get blast() { return this.elite ? (this.heavy ? 2.5 : 1.75) : 1.0; }
  private aim() {
    const { physics } = this.ctx, { dx, dz, d } = this.toPlayer();
    let k = Math.min(1, (this.elite ? 7.5 : 4.6) / Math.max(d, 0.01));
    // the first standable point on the way back from the hero
    for (; k > 0.05; k -= 0.1) if (!physics.blocked(this.pos.x + dx * k, this.pos.z + dz * k, 0.3)) break;
    this.to.set(this.pos.x + dx * k, 0, this.pos.z + dz * k);
    this.to.y = this.ground(this.to.x, this.to.z);
  }
  /** lay a unit disc over ground and water at the landing spot, so no hummock swallows part of the mark */
  private drape(m: THREE.Mesh, r: number) {
    const p = m.geometry.attributes.position as THREE.BufferAttribute, flat = (m.userData.flat ??= (p.array as Float32Array).slice()) as Float32Array, ph = this.ctx.physics;
    for (let i = 0; i < p.count; i++) { const x = this.to.x + flat[i * 3] * r, z = this.to.z + flat[i * 3 + 2] * r; p.setXYZ(i, x, Math.max(ph.groundY(x, z), WATER) + 0.09, z); }
    p.needsUpdate = true;
  }
  private splash(n: number) {
    const { ctx, pos } = this, wet = waterDepthAt(pos.x, pos.z) > 0.04;
    if (wet) { addRipple(pos.x, pos.z, n); ctx.fx.burst('drop', pos.x, WATER + 0.1, pos.z, Math.round(9 * n), { color: 0xdff6f2, speed: 2.2 * n, up: 3 }); }
    else ctx.fx.burst('dust', pos.x, pos.y + 0.1, pos.z, Math.round(6 * n), { color: 0x9a9070, speed: 2 * n, up: 0.7, size: 0.5 });
    ctx.sfx(wet ? 'splash' : 'enemyHop', pos, Math.min(1, 0.6 * n), 0.8);
  }
  update(dt: number) {
    const { ctx, elite } = this, { player } = ctx;
    this.t += dt;
    this.time += dt;
    const { dx, dz, d } = this.toPlayer();
    if (d > 45) { this.ring.visible = false; return; }
    const homeP = Math.hypot(player.pos.x - this.home.x, player.pos.z - this.home.z);
    const aggro = d < (elite ? 9 : 6) && homeP < (elite ? 12 : 9) && player.state !== 'dead' && !player.locked;
    let st = this.t, anim = this.state;
    const upT = elite ? (this.heavy ? 1.05 : 0.75) : 0.7, airT = elite ? 0.72 : 0.6;
    this.lift = 0;
    switch (this.state) {
      case 'spawn': st = Math.min(1, this.t / 0.7); if (this.t < dt * 2) this.splash(1.4); if (this.t >= 0.7) this.set('idle'); break;
      case 'idle':
        if (aggro) {
          this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 6);
          if (this.t > this.pause) { this.chain = elite?.chain ?? 1; this.set('windup'); ctx.sfx('frog', this.pos, 1, elite ? 0.45 : 0.7); }
        } else if (this.t > this.pause) {
          const back = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z) > 2.4, a = rand(0, TAU), r = back ? 0 : rand(0.6, 1.4);
          this.to.set(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
          this.pause = rand(2, 4.5);
          if (!ctx.physics.blocked(this.to.x, this.to.z, 0.3)) {
            const hx = this.to.x - this.pos.x, hz = this.to.z - this.pos.z, hl = Math.hypot(hx, hz), k = Math.min(1, 1.8 / Math.max(0.01, hl));
            this.to.set(this.pos.x + hx * k, 0, this.pos.z + hz * k);
            this.from.copy(this.pos);
            this.facing = Math.atan2(hx, hz);
            this.set('hop');
          } else this.t = 0;
        }
        break;
      case 'hop': {
        st = Math.min(1, this.t / 0.5);
        this.pos.x = THREE.MathUtils.lerp(this.from.x, this.to.x, st); this.pos.z = THREE.MathUtils.lerp(this.from.z, this.to.z, st);
        this.lift = Math.sin(st * Math.PI) * 0.45;
        if (st >= 1) { this.set('idle'); if (d < 14) this.splash(0.5); }
        break;
      }
      case 'windup': {
        st = Math.min(1, this.t / upT);
        // follows the hero for the first half, then the mark stays put: that is the moment to walk out of it
        if (st < 0.5 || this.t <= dt) { this.aim(); this.facing = turnTo(this.facing, Math.atan2(this.to.x - this.pos.x, this.to.z - this.pos.z), dt * 12); }
        if (st >= 1) { this.from.copy(this.pos); this.set('leap'); ctx.sfx('enemyHop', this.pos, 1, elite ? 0.6 : 0.9); this.splash(0.7); }
        break;
      }
      case 'leap': {
        st = Math.min(1, this.t / airT);
        this.pos.x = THREE.MathUtils.lerp(this.from.x, this.to.x, st); this.pos.z = THREE.MathUtils.lerp(this.from.z, this.to.z, st);
        this.lift = Math.sin(st * Math.PI) * (elite ? 3.0 : 1.9);
        if (st >= 1) {
          const r = this.blast;
          this.lift = 0;
          this.splash(elite ? (this.heavy ? 2.4 : 1.7) : 1);
          if (elite) { ctx.sfx('guardianSlam', this.pos, this.heavy ? 0.9 : 0.5, 1.2); if (d < 16) ctx.cam.shake(this.heavy ? 0.55 : 0.3); }
          if (Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z) < r) ctx.damagePlayer(1, this.pos.x, this.pos.z, elite ? 8 : 5.5);
          if (--this.chain > 0) { this.set('windup'); ctx.sfx('frog', this.pos, 1, 0.5); } else this.set('rest');
        }
        break;
      }
      case 'rest':
        if (this.t > (elite?.rest ?? 1.5)) { this.set('idle'); this.pause = elite ? 0.5 : rand(0.5, 1.1); }
        else if (Math.random() < dt * 5) ctx.fx.burst('spark', this.pos.x + rand(-0.4, 0.4), this.pos.y + 0.7 * (elite?.scale ?? 1), this.pos.z + rand(-0.3, 0.3), 1, { color: 0xfff0a8, speed: 0.5, up: 0.7, size: 0.1 });
        break;
      case 'hurt': st = Math.min(1, this.t / 0.3); if (this.t >= 0.3) { this.set('idle'); this.pause = 0.4; } break;
      case 'die':
        st = Math.min(1, this.t / 0.9);
        if (this.t >= 1.05) {
          this.gone = true;
          ctx.root.remove(this.cr.group, this.ring);
          this.splash(1.5);
          if (elite) { ctx.drop('dew', this.pos.x, this.pos.y + 0.6, this.pos.z, elite.drop.dew); ctx.drop('heart', this.pos.x, this.pos.y + 0.6, this.pos.z, elite.drop.heart); }
          else ctx.loot(this.pos.x, this.pos.y + 0.4, this.pos.z, 0.95);
        }
        break;
    }
    // landing mark: an outline at full size, filled up as the moment comes closer
    const mark = this.state === 'windup' || this.state === 'leap';
    this.ring.visible = mark;
    if (mark) {
      const k = this.state === 'leap' ? 1 : st * 0.75, r = this.blast;
      this.drape(this.edge, r);
      this.drape(this.fill, r * Math.max(0.02, k));
    }
    this.kb.multiplyScalar(Math.exp(-8 * dt));
    if (this.state !== 'leap' && this.state !== 'hop' && Math.abs(this.kb.x) + Math.abs(this.kb.y) > 0.05) ctx.physics.move(this.pos, 0.3, this.kb.x * dt, this.kb.y * dt);
    this.pos.y = this.ground(this.pos.x, this.pos.z) + this.lift;
    this.place();
    if (d < 34) this.cr.update({ dt, time: this.time, speed: 0, state: anim, stateT: st });
  }
  hit(dmg: number, fromX: number, fromZ: number) {
    // out of reach at the top of the jump
    if (this.state === 'die' || this.state === 'spawn' || this.lift > 0.9) return false;
    this.hp -= dmg;
    this.flash = 1;
    const dx = this.pos.x - fromX, dz = this.pos.z - fromZ, l = Math.hypot(dx, dz) || 1, push = this.elite ? 1 : 5.5;
    this.kb.set((dx / l) * push, (dz / l) * push);
    this.ctx.fx.burst('drop', this.pos.x, this.pos.y + 0.4, this.pos.z, 6, { color: 0xbfe0a0, speed: 2.4, up: 2.2 });
    if (this.hp <= 0) { this.set('die'); this.ctx.sfx('enemyDie', this.pos, 1, this.elite ? 0.6 : 0.85); this.ctx.sfx('frog', this.pos, 1, this.elite ? 0.5 : 0.9); }
    else if (!this.elite && this.state !== 'leap') this.set('hurt');
    else if (this.elite && this.broods < 2 && this.hp <= this.maxHp * (this.broods ? 1 / 3 : 2 / 3)) { this.broods++; this.onBrood(); }
    return true;
  }
}

/** Swooper of the bluff. The lane it will take is drawn on the ground; a step to the side is enough. A miss leaves its beak in the soil. */
export class Crow extends Foe {
  readonly kind: FoeKind;
  readonly maxHp: number;
  onBrood: () => void = () => {};
  private broods = 0;
  private chain = 0;
  private pause = rand(0.8, 2);
  private alt: number;
  private dir = new THREE.Vector2(0, 1);
  private len = 5;
  private from = new THREE.Vector3();
  private struck = false;
  private lane = new THREE.Group();
  private fill: THREE.Mesh;
  private edge: THREE.Mesh;
  private orbit = rand(0, TAU);
  constructor(ctx: Ctx, x: number, z: number, sprout = false, private elite?: EliteDef) {
    super(ctx);
    this.kind = elite ? 'elite' : 'crow';
    this.cr = createCrow(!!elite);
    const s = elite?.scale ?? 1;
    this.cr.group.scale.setScalar(s);
    this.radius = 0.36 * s;
    this.alt = sprout ? 5 : this.high;
    this.pos.set(x, heightAt(x, z) + this.alt, z);
    this.home.set(x, heightAt(x, z), z);
    this.hp = this.maxHp = elite?.hp ?? 3;
    this.facing = rand(0, TAU);
    const mat = (o: number) => new THREE.MeshBasicMaterial({ color: 0xffb648, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
    this.fill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 3, 20), mat(0.34));
    this.edge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 3, 20), mat(0.3));
    for (const m of [this.fill, this.edge]) { m.renderOrder = 7; m.frustumCulled = false; }
    this.lane.add(this.edge, this.fill);
    this.lane.visible = false;
    ctx.root.add(this.cr.group, this.lane);
  }
  private get high() { return this.elite ? 2.1 : 1.5; }
  /** half width of the lane; the last swoop of a chain is the broad one */
  get half() { return this.elite ? (this.chain === 1 ? 1.25 : 0.95) : 0.7; }
  private aim() {
    const { physics } = this.ctx, { dx, dz, d } = this.toPlayer(), l = d || 1;
    this.dir.set(dx / l, dz / l);
    this.len = clamp(d + 2.4, 5, 10);
    // it has to come down somewhere the hero can reach it
    while (this.len > 2 && physics.blocked(this.pos.x + this.dir.x * this.len, this.pos.z + this.dir.y * this.len, 0.4)) this.len -= 0.4;
  }
  /** lay a strip from the start of the swoop to `k` of its length over the terrain */
  private drape(m: THREE.Mesh, k: number, half: number) {
    const p = m.geometry.attributes.position as THREE.BufferAttribute, ph = this.ctx.physics;
    for (let i = 0; i < p.count; i++) {
      const u = ((i % 4) / 3 - 0.5) * 2 * half, v = (Math.floor(i / 4) / 20) * this.len * k;
      const x = this.from.x + this.dir.x * v - this.dir.y * u, z = this.from.z + this.dir.y * v + this.dir.x * u;
      p.setXYZ(i, x, ph.groundY(x, z) + 0.09, z);
    }
    p.needsUpdate = true;
  }
  /** true if this point lies in the marked lane (used by the hit test and by the test scripts) */
  covers(x: number, z: number, pad = 0) {
    const ax = x - this.from.x, az = z - this.from.z, v = ax * this.dir.x + az * this.dir.y;
    return v > -pad && v < this.len + pad && Math.abs(ax * this.dir.y - az * this.dir.x) < this.half + pad;
  }
  update(dt: number) {
    const { ctx, elite } = this, { player, physics } = ctx;
    this.t += dt;
    this.time += dt;
    const { dx, dz, d } = this.toPlayer();
    if (d > 45) { this.lane.visible = false; return; }
    const homeP = Math.hypot(player.pos.x - this.home.x, player.pos.z - this.home.z);
    const aggro = d < (elite ? 11 : 7) && homeP < (elite ? 13 : 6.5) && player.state !== 'dead' && !player.locked;
    let st = this.t, anim = 'hover', want = this.high, vx = 0, vz = 0;
    const upT = elite ? (this.chain === 1 ? 1.05 : 0.8) : 0.85;
    switch (this.state) {
      case 'idle': {
        // keeps its distance while it waits: far enough to be out of reach, near enough to threaten
        let gx: number, gz: number;
        if (aggro) {
          const keep = elite ? 5 : 4, l = d || 1;
          this.orbit += dt * 0.5;
          gx = player.pos.x - (dx / l) * keep + (dz / l) * 0.8 * Math.sin(this.orbit); gz = player.pos.z - (dz / l) * keep - (dx / l) * 0.8 * Math.sin(this.orbit);
          this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 6);
          if (this.t > this.pause) { this.chain = elite?.chain ?? 1; this.begin(); }
        } else {
          this.orbit += dt * 0.7;
          gx = this.home.x + Math.cos(this.orbit) * 1.8; gz = this.home.z + Math.sin(this.orbit) * 1.8;
          this.facing = turnTo(this.facing, Math.atan2(gx - this.pos.x, gz - this.pos.z), dt * 3);
          this.t = Math.min(this.t, this.pause * 0.4);
        }
        vx = clamp((gx - this.pos.x) * 2, -3.2, 3.2); vz = clamp((gz - this.pos.z) * 2, -3.2, 3.2);
        break;
      }
      case 'windup':
        st = Math.min(1, this.t / upT);
        anim = 'windup';
        // whoever has left its ground is let go
        if (!aggro && st < 0.5) { this.chain = 0; this.set('idle'); break; }
        // follows the hero for the first half, then the lane stays put
        if (st < 0.5 || this.t <= dt) { this.from.copy(this.pos); this.aim(); this.facing = turnTo(this.facing, Math.atan2(this.dir.x, this.dir.y), dt * 14); }
        if (st >= 1) { this.struck = false; this.set('dive'); ctx.sfx('windBlade', this.pos, 0.6, elite ? 0.7 : 1.1); }
        break;
      case 'dive': {
        const dur = this.len / 12.5;
        st = Math.min(1, this.t / dur);
        anim = 'dive';
        this.pos.x = this.from.x + this.dir.x * this.len * st; this.pos.z = this.from.z + this.dir.y * this.len * st;
        this.facing = Math.atan2(this.dir.x, this.dir.y);
        want = 0.15;
        this.alt = THREE.MathUtils.lerp(this.high, 0.15, Math.min(1, st / 0.4));
        if (!this.struck && Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z) < this.half + 0.1 && this.covers(player.pos.x, player.pos.z, 0.05)) this.struck = ctx.damagePlayer(1, this.pos.x - this.dir.x, this.pos.z - this.dir.y, elite ? 7 : 5);
        if (st >= 1) {
          ctx.fx.burst('dust', this.pos.x, heightAt(this.pos.x, this.pos.z) + 0.1, this.pos.z, elite ? 14 : 7, { color: 0xb8a888, speed: 2.2, up: 0.9, size: 0.5 });
          ctx.sfx('hitWood', this.pos, 0.7, elite ? 0.6 : 0.9);
          if (elite && d < 16) ctx.cam.shake(this.chain === 1 ? 0.45 : 0.22);
          if (--this.chain > 0) this.set('rise'); else this.set('rest');
        }
        break;
      }
      case 'rise':
        if (this.t >= 0.55) { if (this.chain > 0 && player.state !== 'dead') this.begin(); else { this.chain = 0; this.set('idle'); this.pause = elite ? 0.7 : rand(0.8, 1.6); } }
        break;
      case 'rest':
        anim = 'rest';
        want = this.alt = 0;
        if (this.t > (elite?.rest ?? 1.6)) this.set('rise');
        else if (Math.random() < dt * 5) ctx.fx.burst('spark', this.pos.x + rand(-0.3, 0.3), this.pos.y + 0.8 * (elite?.scale ?? 1), this.pos.z + rand(-0.3, 0.3), 1, { color: 0xfff0a8, speed: 0.5, up: 0.7, size: 0.1 });
        break;
      case 'hurt':
        st = Math.min(1, this.t / 0.35); anim = 'hurt'; want = 0.7;
        if (st >= 1) { this.set('rise'); this.chain = 0; }
        break;
      case 'die':
        st = Math.min(1, this.t / 0.8); anim = 'die'; want = 0;
        if (this.t >= 0.95) {
          this.gone = true;
          ctx.root.remove(this.cr.group, this.lane);
          ctx.fx.burst('leaf', this.pos.x, this.pos.y + 0.3, this.pos.z, elite ? 18 : 8, { color: 0x4a5a80, speed: 2, up: 2.4 });
          if (elite) { ctx.drop('dew', this.pos.x, this.pos.y + 0.6, this.pos.z, elite.drop.dew); ctx.drop('heart', this.pos.x, this.pos.y + 0.6, this.pos.z, elite.drop.heart); }
          else ctx.loot(this.pos.x, this.pos.y + 0.4, this.pos.z, 0.95);
        }
        break;
    }
    // the lane: full outline at once, filled from the bird outwards as the moment comes closer
    this.lane.visible = this.state === 'windup' || this.state === 'dive';
    if (this.lane.visible) { this.drape(this.edge, 1, this.half); this.drape(this.fill, this.state === 'dive' ? 1 : Math.max(0.02, st), this.half); }
    this.kb.multiplyScalar(Math.exp(-7 * dt));
    if (this.state !== 'dive') {
      const nx = this.pos.x + (vx + this.kb.x) * dt, nz = this.pos.z + (vz + this.kb.y) * dt;
      if (physics.walkable(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
      this.alt += (want - this.alt) * (1 - Math.exp(-(want < this.alt ? 7 : 5) * dt));
    }
    this.pos.y = physics.groundY(this.pos.x, this.pos.z) + this.alt;
    this.place();
    if (d < 34) this.cr.update({ dt, time: this.time, speed: 0, state: anim, stateT: st });
  }
  private begin() { this.set('windup'); this.ctx.sfx('birdFlap', this.pos, 1, this.elite ? 0.5 : 0.8); this.ctx.sfx(this.elite ? 'coin' : 'enemyWindup', this.pos, 0.6, this.elite ? 0.5 : 1.5); }
  hit(dmg: number, fromX: number, fromZ: number) {
    if (this.state === 'die') return false;
    this.hp -= dmg;
    this.flash = 1;
    const dx = this.pos.x - fromX, dz = this.pos.z - fromZ, l = Math.hypot(dx, dz) || 1, push = this.elite ? 1 : 6;
    this.kb.set((dx / l) * push, (dz / l) * push);
    this.ctx.fx.burst('leaf', this.pos.x, this.pos.y + 0.4, this.pos.z, 5, { color: 0x4a5a80, speed: 2.4, up: 2 });
    if (this.hp <= 0) { this.set('die'); this.ctx.sfx('enemyDie', this.pos, 1, this.elite ? 0.8 : 1.3); }
    else if (!this.elite) { if (this.state !== 'rest') this.set('hurt'); }
    else if (this.broods < 2 && this.hp <= this.maxHp * (this.broods ? 1 / 3 : 2 / 3)) { this.broods++; this.onBrood(); }
    return true;
  }
}

/** Boulder-backed charger: armoured in front, helpless once it has rammed something. */
export class Beetle extends Foe {
  readonly kind = 'beetle';
  private dyn: DynCollider;
  private dir = new THREE.Vector2();
  private target: THREE.Vector3 | null = null;
  private wait = rand(1, 3);
  private struck = false;
  private dustT = 0;
  constructor(ctx: Ctx, x: number, z: number) {
    super(ctx);
    this.cr = createBeetle();
    this.pos.set(x, heightAt(x, z), z);
    this.home.copy(this.pos);
    this.radius = 0.6;
    this.hp = 4;
    this.facing = rand(0, TAU);
    ctx.root.add(this.cr.group);
    this.dyn = ctx.physics.addDynamic({ kind: 'circle', x, z, r: 0.5 }, this);
  }
  get open() { return this.state === 'dazed' || this.state === 'recover'; }
  private step(speed: number, dt: number): number {
    const ox = this.pos.x, oz = this.pos.z;
    const want = speed * dt;
    this.ctx.physics.move(this.pos, 0.46, Math.sin(this.facing) * want, Math.cos(this.facing) * want, this.dyn);
    return want > 1e-5 ? ((this.pos.x - ox) * Math.sin(this.facing) + (this.pos.z - oz) * Math.cos(this.facing)) / want : 1;
  }
  update(dt: number) {
    const { ctx } = this;
    const { player } = ctx;
    this.t += dt;
    this.time += dt;
    const { dx, dz, d } = this.toPlayer();
    if (d > 45) return;
    const homeD = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
    // territorial: it loses interest once the hero has left its patch
    const aggro = d < 8.5 && Math.hypot(player.pos.x - this.home.x, player.pos.z - this.home.z) < 10 && player.state !== 'dead' && !player.locked;
    let st = this.t, anim = this.state, sp = 0;
    switch (this.state) {
      case 'idle':
        if (aggro && homeD < 13) {
          this.target = null;
          this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 3);
          if (this.t > this.wait && Math.abs(angDiff(this.facing, Math.atan2(dx, dz))) < 0.3) { this.set('windup'); ctx.sfx('beetleWindup', this.pos, 0.9); }
        } else if (this.target) {
          const tx = this.target.x - this.pos.x, tz = this.target.z - this.pos.z;
          if (Math.hypot(tx, tz) < 0.3 || this.t > 6) { this.target = null; this.set('idle'); this.wait = rand(1.5, 4); break; }
          this.facing = turnTo(this.facing, Math.atan2(tx, tz), dt * 2.5);
          sp = 0.9;
          if (this.step(sp, dt) < 0.3) { this.target = null; this.wait = 1; }
        } else if (this.t > this.wait) {
          const a = rand(0, TAU), r = rand(0.8, 2.6);
          this.target = new THREE.Vector3(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
          this.t = 0;
        }
        break;
      case 'windup':
        st = Math.min(1, this.t / 0.85);
        if (st < 0.7) this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * 4.5);
        if ((this.dustT -= dt) <= 0) { this.dustT = 0.12; ctx.fx.burst('dust', this.pos.x - Math.sin(this.facing) * 0.5, this.pos.y + 0.1, this.pos.z - Math.cos(this.facing) * 0.5, 1, { color: 0xcbb99a, speed: 1.2, up: 0.5, size: 0.35 }); }
        if (st >= 1) { this.dir.set(Math.sin(this.facing), Math.cos(this.facing)); this.struck = false; this.set('charge'); ctx.sfx('beetleCharge', this.pos); }
        break;
      case 'charge': {
        sp = Math.min(8.6, 3 + this.t * 24);
        const made = this.step(sp, dt);
        if ((this.dustT -= dt) <= 0) { this.dustT = 0.05; ctx.fx.burst('dust', this.pos.x, this.pos.y + 0.1, this.pos.z, 1, { color: 0xcbb99a, speed: 0.8, up: 0.6, size: 0.42 }); }
        if (!this.struck && d < 0.95 && (dx * this.dir.x + dz * this.dir.y) > -0.2) { this.struck = true; if (ctx.damagePlayer(1, this.pos.x, this.pos.z, 9)) { this.set('rest'); break; } }
        if (this.t > 0.1 && made < 0.45) {
          this.set('dazed');
          ctx.sfx('beetleCrash', this.pos);
          if (d < 14) ctx.cam.shake(0.32);
          const hx = this.pos.x + this.dir.x * 0.6, hz = this.pos.z + this.dir.y * 0.6;
          ctx.fx.burst('shard', hx, this.pos.y + 0.5, hz, 9, { color: 0xb8b2a4, speed: 3.4, up: 3.6, size: 0.12, ground: this.pos.y });
          ctx.fx.burst('dust', hx, this.pos.y + 0.3, hz, 8, { color: 0xd4cbb8, speed: 2, up: 1, size: 0.55 });
        } else if (this.t > 1.25) this.set('rest');
        break;
      }
      case 'rest': anim = 'idle'; if (this.t > 1.0) { this.set('idle'); this.wait = rand(0.15, 0.5); } break;
      case 'dazed':
        if (this.t > 3.1) this.set('recover');
        else if (Math.random() < dt * 5) ctx.fx.burst('spark', this.pos.x + rand(-0.4, 0.4), this.pos.y + 0.95, this.pos.z + rand(-0.4, 0.4), 1, { color: 0xfff0a8, speed: 0.5, up: 0.7, size: 0.1 });
        break;
      case 'recover': st = Math.min(1, this.t / 0.55); if (st >= 1) { this.set('idle'); this.wait = 0.5; } break;
      case 'hurt': st = Math.min(1, this.t / 0.35); if (st >= 1) { this.set('idle'); this.wait = 0.35; } break;
      case 'die':
        st = Math.min(1, this.t / 1.0);
        if (this.t >= 1.25) {
          this.gone = true;
          ctx.root.remove(this.cr.group);
          ctx.fx.burst('shard', this.pos.x, this.pos.y + 0.4, this.pos.z, 16, { color: 0xb8b2a4, speed: 3, up: 4, size: 0.15, ground: this.pos.y });
          ctx.fx.burst('dust', this.pos.x, this.pos.y + 0.3, this.pos.z, 9, { color: 0xcfc6b4, speed: 1.6, up: 0.8, size: 0.6 });
          ctx.drop('ore', this.pos.x, this.pos.y + 0.5, this.pos.z);
          ctx.drop('dew', this.pos.x, this.pos.y + 0.5, this.pos.z, 2);
        }
        break;
    }
    this.kb.multiplyScalar(Math.exp(-9 * dt));
    if (Math.abs(this.kb.x) + Math.abs(this.kb.y) > 0.05) ctx.physics.move(this.pos, 0.46, this.kb.x * dt, this.kb.y * dt, this.dyn);
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.dyn.c.x = this.pos.x; this.dyn.c.z = this.pos.z;
    this.place();
    if (d < 34) this.cr.update({ dt, time: this.time, speed: sp, state: anim, stateT: st });
  }
  hit(dmg: number, fromX: number, fromZ: number) {
    if (this.state === 'die') return false;
    const { ctx } = this;
    const dx = fromX - this.pos.x, dz = fromZ - this.pos.z, l = Math.hypot(dx, dz) || 1;
    const front = (dx * Math.sin(this.facing) + dz * Math.cos(this.facing)) / l;
    if (!this.open && front > -0.15) {
      ctx.sfx('hitStone', this.pos, 0.85, 1.25);
      ctx.fx.burst('spark', this.pos.x + (dx / l) * 0.5, this.pos.y + 0.5, this.pos.z + (dz / l) * 0.5, 7, { color: 0xffe2a0, speed: 3.4, up: 2 });
      return false;
    }
    this.hp -= dmg;
    this.flash = 1;
    ctx.fx.burst('shard', this.pos.x, this.pos.y + 0.5, this.pos.z, 5, { color: 0xb8b2a4, speed: 2.6, up: 2.6, size: 0.1, ground: this.pos.y });
    if (this.hp <= 0) { this.set('die'); ctx.sfx('beetleCrash', this.pos, 0.7, 1.2); ctx.sfx('enemyDie', this.pos, 0.9, 0.7); ctx.physics.removeDynamic(this.dyn); }
    else if (!this.open) { this.set('hurt'); this.kb.set((-dx / l) * 5, (-dz / l) * 5); }
    return true;
  }
}

export class Guardian extends Foe {
  readonly kind = 'guardian';
  maxHp = 10;
  onDeath: () => void = () => {};
  onSummon: () => void = () => {};
  private dyn: DynCollider;
  private impact = false;
  private swept = false;
  private chase = 0;
  private summoned = false;
  private core: (hex: number, i: number) => void;
  constructor(ctx: Ctx, pos: THREE.Vector3) {
    super(ctx);
    this.cr = createGuardian();
    this.pos.copy(pos);
    this.home.copy(pos);
    this.radius = 0.95;
    this.hp = this.maxHp;
    this.state = 'dormant';
    this.facing = 0;
    ctx.root.add(this.cr.group);
    this.dyn = ctx.physics.addDynamic({ kind: 'circle', x: pos.x, z: pos.z, r: 0.95 }, this);
    this.core = (this.cr.group.userData.setCoreColor as (hex: number, i: number) => void) ?? (() => {});
    this.core(0xffa040, 0);
    this.cr.onStomp = () => {
      const d = this.toPlayer().d;
      if (d < 22) { ctx.sfx('guardianStomp', this.pos, 0.8); ctx.cam.shake(0.16); ctx.fx.burst('dust', this.pos.x, this.pos.y + 0.1, this.pos.z, 4, { color: 0xcfc6b4, speed: 1.6, up: 0.5, size: 0.5 }); }
    };
    this.place();
    this.cr.update({ dt: 0.016, time: 0, speed: 0, state: 'dormant', stateT: 0 });
  }
  release() { this.ctx.physics.removeDynamic(this.dyn); }
  get dormant() { return this.state === 'dormant'; }
  get vulnerable() { return this.state === 'stagger' || this.state === 'recover'; }
  wake() {
    if (this.state !== 'dormant') return;
    this.set('awaken');
    this.ctx.sfx('guardianWake', this.pos);
  }
  /** reset after the hero falls */
  reset() {
    if (this.state === 'die' || this.gone) return;
    this.pos.copy(this.home);
    this.hp = this.maxHp;
    this.facing = 0;
    this.set('idle');
  }
  update(dt: number) {
    const { ctx } = this;
    const { player, physics } = ctx;
    this.t += dt;
    this.time += dt;
    const { dx, dz, d } = this.toPlayer();
    const rage = this.hp <= this.maxHp / 2 ? 0.8 : 1;
    let st = this.t, anim = this.state, sp = 0;
    const face = (rate: number) => (this.facing = turnTo(this.facing, Math.atan2(dx, dz), dt * rate));
    const fwd = () => new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    switch (this.state) {
      case 'dormant': st = this.time; break;
      case 'awaken': {
        const p = this.t / 2.4;
        st = Math.min(1, p);
        this.core(0xffa040, Math.min(1, p * 1.5) * 2.2);
        if (p >= 1) this.set('idle');
        break;
      }
      case 'idle':
        face(2.5);
        if (this.t > 0.5 * rage && player.state !== 'dead' && !player.locked) { this.set('walk'); this.chase = 0; }
        break;
      case 'walk':
        face(2.6);
        sp = 1.3 / rage;
        this.chase += dt;
        if (player.state === 'dead' || player.locked) this.set('idle');
        else if (d < 2.7) { this.set(Math.random() < 0.62 ? 'slamWindup' : 'sweepWindup'); ctx.sfx('enemyWindup', this.pos, 1, 0.55); }
        else if (this.chase > 5) { this.set('slamWindup'); ctx.sfx('enemyWindup', this.pos, 1, 0.55); }
        break;
      case 'slamWindup': {
        const dur = 0.8 * rage;
        st = Math.min(1, this.t / dur);
        if (st < 0.7) face(3.2);
        if (this.t >= dur) { this.set('slam'); this.impact = false; }
        break;
      }
      case 'slam': {
        st = Math.min(1, this.t / 0.95);
        if (!this.impact && st >= 0.35) {
          this.impact = true;
          const f = fwd(), ix = this.pos.x + f.x * 1.6, iz = this.pos.z + f.z * 1.6;
          ctx.sfx('guardianSlam', this.pos);
          ctx.cam.shake(0.7);
          ctx.hitStop(0.05);
          ctx.fx.burst('dust', ix, this.pos.y + 0.15, iz, 16, { color: 0xd4cbb8, speed: 4.2, up: 1.2, size: 0.6, life: 0.8 });
          ctx.fx.burst('shard', ix, this.pos.y + 0.2, iz, 10, { color: 0x9aa39a, speed: 4, up: 4.5, size: 0.12, ground: this.pos.y });
          if (Math.hypot(player.pos.x - ix, player.pos.z - iz) < 1.75) ctx.damagePlayer(1, ix, iz, 9);
        }
        if (this.t >= 0.95) this.set('stagger');
        break;
      }
      case 'stagger':
        st = Math.min(1, this.t / 1.5);
        this.core(0xfff0a0, 2.6 + Math.sin(this.time * 18) * 0.8);
        if (this.t >= 1.5) { this.set('idle'); this.core(0xffa040, 2.2); }
        break;
      case 'sweepWindup': {
        const dur = 0.62 * rage;
        st = Math.min(1, this.t / dur);
        face(3.5);
        if (this.t >= dur) { this.set('sweep'); this.swept = false; ctx.sfx('swing3', this.pos, 1, 0.5); }
        break;
      }
      case 'sweep': {
        st = Math.min(1, this.t / 0.75);
        if (!this.swept && st > 0.15 && st < 0.5) {
          const f = fwd();
          if (d < 2.55 && (dx * f.x + dz * f.z) / (d || 1) > -0.25) { this.swept = true; ctx.damagePlayer(1, this.pos.x, this.pos.z, 10); }
        }
        if (this.t >= 0.75) this.set('recover');
        break;
      }
      case 'recover':
        anim = 'idle';
        this.core(0xfff0a0, 2.4);
        if (this.t >= 0.7) { this.set('idle'); this.core(0xffa040, 2.2); }
        break;
      case 'hurt': st = Math.min(1, this.t / 0.25); if (this.t >= 0.25) this.set('stagger2'); break;
      case 'stagger2': anim = 'stagger'; st = 0.6; if (this.t >= 0.25) { this.set('idle'); this.core(0xffa040, 2.2); } break;
      case 'die':
        st = Math.min(1, this.t / 2.4);
        this.core(0x7ff0d0, 1.5 * (1 - st) + 0.6);
        if (this.t > 0.2 && this.t < 1.6 && Math.random() < 0.4) ctx.fx.burst('dust', this.pos.x + rand(-0.8, 0.8), this.pos.y + rand(0.2, 1.6), this.pos.z + rand(-0.8, 0.8), 2, { color: 0xcfc6b4, speed: 1.2, up: 0.4, size: 0.55 });
        break;
    }
    if (!this.summoned && this.hp <= this.maxHp / 2 && this.state === 'idle') { this.summoned = true; this.onSummon(); }
    if (sp > 0) {
      const f = fwd();
      this.dyn.enabled = false;
      physics.move(this.pos, 0.8, f.x * sp * dt, f.z * sp * dt);
      this.dyn.enabled = true;
      // stay inside the court
      const hx = this.pos.x - this.home.x, hz = this.pos.z - (this.home.z + 1), hd = Math.hypot(hx, hz);
      if (hd > 7.2) { this.pos.x = this.home.x + (hx / hd) * 7.2; this.pos.z = this.home.z + 1 + (hz / hd) * 7.2; }
    }
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.dyn.c.x = this.pos.x; this.dyn.c.z = this.pos.z;
    this.place();
    this.cr.update({ dt, time: this.time, speed: sp, state: anim, stateT: st });
  }
  hit(dmg: number, fromX: number, fromZ: number) {
    if (this.state === 'die' || this.state === 'dormant' || this.state === 'awaken') return false;
    const { ctx } = this;
    if (!this.vulnerable && this.state !== 'stagger2' && this.state !== 'hurt') {
      ctx.sfx('hitStone', this.pos, 0.9);
      ctx.fx.burst('spark', (this.pos.x + fromX) / 2, this.pos.y + 1.0, (this.pos.z + fromZ) / 2, 7, { color: 0xffe2a0, speed: 3.5, up: 2 });
      return false;
    }
    this.hp -= dmg;
    this.flash = 1;
    ctx.fx.burst('shard', this.pos.x, this.pos.y + 1.2, this.pos.z, 6, { color: 0xa8b0a4, speed: 3, up: 3, ground: this.pos.y });
    ctx.fx.burst('glow', this.pos.x, this.pos.y + 1.3, this.pos.z, 5, { color: 0xffd890, speed: 2, up: 1.5 });
    if (this.hp <= 0) {
      this.set('die');
      ctx.physics.removeDynamic(this.dyn);
      ctx.sfx('guardianDie', this.pos);
      ctx.cam.shake(0.8);
      this.onDeath();
    }
    return true;
  }
}

export class Enemies {
  list: Foe[] = [];
  spores: Spore[] = [];
  guardian: Guardian | null = null;
  /** < 1 slows every foe down (relaxed difficulty) */
  pace = 1;
  onDefeat: (f: Foe) => void = () => {};
  constructor(private ctx: Ctx) {}
  thornling(x: number, z: number, sprout = false): Foe {
    const f = new Thornling(this.ctx, x, z, sprout);
    this.list.push(f);
    return f;
  }
  sporecap(x: number, z: number): Foe {
    const f = new Sporecap(this.ctx, x, z, this.spores);
    this.list.push(f);
    return f;
  }
  beetle(x: number, z: number): Beetle {
    const f = new Beetle(this.ctx, x, z);
    this.list.push(f);
    return f;
  }
  mirefrog(x: number, z: number, sprout = false): Foe {
    const f = new MireFrog(this.ctx, x, z, sprout);
    this.list.push(f);
    return f;
  }
  crow(x: number, z: number, sprout = false): Foe {
    const f = new Crow(this.ctx, x, z, sprout);
    this.list.push(f);
    return f;
  }
  elite(x: number, z: number, def: EliteDef): Elite {
    const f = new { leaper: MireFrog, diver: Crow, lunger: Thornling }[def.style](this.ctx, x, z, true, def);
    this.list.push(f);
    return f;
  }
  /** take a foe out of the world without a fight (loading a saved journey) */
  banish(f: Foe) {
    f.gone = true;
    f.state = 'die';
    this.ctx.root.remove(f.cr.group);
    if (f instanceof Guardian) f.release();
  }
  addGuardian(pos: THREE.Vector3): Guardian {
    const g = new Guardian(this.ctx, pos);
    this.guardian = g;
    this.list.push(g);
    return g;
  }
  /** `seen` lets a projectile keep its own list of foes already struck */
  swing(s: Swing, seen?: Set<Foe>): { hits: number; clang: boolean } {
    let hits = 0, clang = false;
    for (const f of this.list) {
      if (f.gone || (seen ? seen.has(f) : f.lastSwing === s.id)) continue;
      if (!inArc(s.x, s.z, s.fx, s.fz, s.reach, s.cosArc, f.pos.x, f.pos.z, f.radius)) continue;
      if (seen) seen.add(f); else f.lastSwing = s.id;
      if (f.hit(s.power, s.x, s.z)) { hits++; if (!f.alive) this.onDefeat(f); }
      else if ((f instanceof Guardian && !f.dormant) || (f instanceof Beetle && f.alive)) clang = true;
    }
    return { hits, clang };
  }
  /** nearest living enemy within range (for music / camera) */
  threat(range: number): number {
    const p = this.ctx.player.pos;
    let n = 0;
    for (const f of this.list) if (f.alive && !(f instanceof Guardian && f.dormant) && Math.hypot(f.pos.x - p.x, f.pos.z - p.z) < range) n++;
    return n;
  }
  update(dt: number) {
    const { ctx } = this;
    for (const f of [...this.list]) if (!f.gone) f.update(dt * this.pace);
    // soft separation so thornlings don't stack
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (a.gone || !(a instanceof Thornling)) continue;
      for (let j = i + 1; j < this.list.length; j++) {
        const b = this.list[j];
        if (b.gone || !(b instanceof Thornling)) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.7 && d > 1e-3) { const k = ((0.7 - d) / d) * 0.5; a.pos.x -= dx * k; a.pos.z -= dz * k; b.pos.x += dx * k; b.pos.z += dz * k; }
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].gone && !(this.list[i] instanceof Guardian)) this.list.splice(i, 1);
    // spore projectiles
    for (let i = this.spores.length - 1; i >= 0; i--) {
      const s = this.spores[i];
      s.t += dt / s.dur;
      const u = Math.min(1, s.t);
      s.obj.position.lerpVectors(s.from, s.to, u);
      s.obj.position.y += Math.sin(u * Math.PI) * (2.0 + s.dur);
      (s.obj.userData.update as ((t: number) => void) | undefined)?.(ctx.time);
      if (u >= 1) {
        ctx.root.remove(s.obj);
        this.spores.splice(i, 1);
        ctx.fx.burst('glow', s.to.x, s.to.y + 0.2, s.to.z, 12, { color: 0xc9a2e8, speed: 2.6, up: 1.4, size: 0.14, life: 0.7 });
        ctx.fx.burst('dust', s.to.x, s.to.y + 0.1, s.to.z, 5, { color: 0xb9a0c8, speed: 1.4, up: 0.3, size: 0.5 });
        ctx.sfx('spore', s.to, 0.7, 0.7);
        if (Math.hypot(ctx.player.pos.x - s.to.x, ctx.player.pos.z - s.to.z) < 1.0) ctx.damagePlayer(1, s.to.x, s.to.z, 5);
      }
    }
  }
}
