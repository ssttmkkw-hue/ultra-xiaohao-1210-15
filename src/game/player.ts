// The hero controller: responsive movement with acceleration, a three-hit sword combo with buffering,
// a dodge roll with invulnerability frames, hurt / knock-back, and scripted one-shot actions.
import * as THREE from 'three';
import { Character, createHero, Action as Anim } from './character';
import type { Input } from './input';
import type { Physics, DynCollider } from './physics';
import { clamp } from '../core/noise';

export type PState = 'free' | 'attack' | 'roll' | 'hurt' | 'act' | 'dead';

const RUN = 4.7;
const ATTACK_DUR = [0.4, 0.4, 0.56];
const ROLL_DUR = 0.52;
const angDiff = (a: number, b: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export interface PlayerEvents {
  swing(combo: number): void;
  roll(): void;
  /** the thrust out of a roll begins */
  dash(): void;
  footstep(): void;
  /** the hero is walking into a dynamic collider */
  touch(d: DynCollider, dirX: number, dirZ: number, dt: number): void;
  /** rolled / was knocked into a dynamic collider */
  bump(d: DynCollider): void;
}

export class Player {
  hero: Character = createHero();
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  facing = Math.PI;
  radius = 0.3;
  health = 3;
  maxHealth = 3;
  dew = 0;
  state: PState = 'free';
  stateT = 0;
  stateDur = 1;
  combo = 0;
  invuln = 0;
  /** scripted control (dialogue / cinematics): no input, hero idles */
  locked = false;
  /** sword hit window open this frame */
  swordActive = false;
  swingId = 0;
  wade = 0;
  pushing = 0;
  /** growth / tea / difficulty modifiers, owned by the rpg layer */
  speedMul = 1;
  rollCdCut = 0;
  hurtInvuln = 1.2;
  /** > 0: attacking out of a roll becomes a dashing thrust with this much extra power */
  dash = 0;
  /** the current swing is that thrust */
  dashing = false;
  /** hanging from the kite: the flight script owns the position, ground and walls do not matter */
  aloft = false;
  /** pose held while under scripted control (fishing, sitting) */
  pose: Anim | null = null;
  poseT = 0;
  speed = 0;
  private buffered = false;
  private rollCd = 0;
  private sinceRoll = 9;
  private rollDir = new THREE.Vector2();
  private knock = new THREE.Vector2();
  private anim: Anim = 'none';
  private turnRate = 0;
  private time = 0;
  private walkTo: THREE.Vector3 | null = null;
  private walkResolve: (() => void) | null = null;

  constructor(private physics: Physics, private ev: PlayerEvents) {
    this.hero.onFootstep = () => this.ev.footstep();
  }

  get group() {
    return this.hero.group;
  }
  get forward() {
    return new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
  }
  get isRolling() {
    return this.state === 'roll';
  }
  get attackIndex() {
    return this.combo;
  }

  teleport(x: number, z: number, facing = this.facing) {
    this.pos.set(x, this.physics.groundY(x, z), z);
    this.vel.set(0, 0, 0);
    this.facing = facing;
    this.sync(0);
  }

  /** Play a one-shot animation (pickup, interact, cheer...) during which the hero stands still. */
  act(anim: Anim, dur: number) {
    this.state = 'act';
    this.anim = anim;
    this.stateT = 0;
    this.stateDur = dur;
    this.vel.set(0, 0, 0);
  }
  face(x: number, z: number) {
    this.facing = Math.atan2(x - this.pos.x, z - this.pos.z);
  }
  /** Scripted walk to a point (cinematics). */
  walk(to: THREE.Vector3): Promise<void> {
    this.walkTo = to.clone();
    return new Promise((r) => (this.walkResolve = r));
  }

  hurt(amount: number, fromX: number, fromZ: number, knock = 6): boolean {
    if (this.invuln > 0 || this.state === 'dead' || this.locked) return false;
    this.health = Math.max(0, this.health - amount);
    let dx = this.pos.x - fromX, dz = this.pos.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    this.knock.set(dx * knock, dz * knock);
    this.invuln = this.hurtInvuln;
    this.buffered = false;
    this.swordActive = false;
    if (this.health <= 0) {
      this.state = 'dead';
      this.stateT = 0;
      this.stateDur = 1.3;
    } else {
      this.state = 'hurt';
      this.stateT = 0;
      this.stateDur = 0.38;
    }
    return true;
  }
  /** a ward caught the fall: back on the feet, briefly untouchable */
  rescue(health: number) {
    this.health = Math.min(this.maxHealth, health);
    this.state = 'hurt';
    this.stateT = 0;
    this.stateDur = 0.38;
    this.invuln = 2.2;
  }
  revive() {
    this.health = this.maxHealth;
    this.state = 'free';
    this.invuln = 1.5;
    this.knock.set(0, 0);
  }

  update(dt: number, input: Input) {
    this.time += dt;
    if (this.aloft) { this.vel.set(0, 0, 0); this.wade = this.speed = 0; this.lastAnim = 'cheer'; this.lastAnimT = 0.25; this.sync(dt); return; }
    const ph = this.physics;
    let mx = 0, mz = 0;
    if (!this.locked) { mx = input.moveX; mz = -input.moveY; }
    else if (this.walkTo) {
      const dx = this.walkTo.x - this.pos.x, dz = this.walkTo.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.15) { this.walkTo = null; const r = this.walkResolve; this.walkResolve = null; r?.(); }
      else { const k = Math.min(1, d / 0.8) * 0.62 / d; mx = dx * k; mz = dz * k; }
    }
    const ml = Math.hypot(mx, mz);
    const wantAttack = !this.locked && input.pressed('attack');
    const wantRoll = !this.locked && input.pressed('roll');
    this.invuln = Math.max(0, this.invuln - dt);
    this.rollCd = Math.max(0, this.rollCd - dt);
    this.stateT += dt;
    this.swordActive = false;
    this.wade = clamp(ph.wadeDepth(this.pos.x, this.pos.z) / 0.6);
    const maxSpeed = RUN * this.speedMul * (1 - this.wade * 0.42);
    let targetVX = 0, targetVZ = 0, accel = 30;
    let anim: Anim = 'none', animT = 0;
    let turnTarget: number | null = ml > 0.1 ? Math.atan2(mx, mz) : null;
    let turnSpeed = 13;

    const startAttack = (n: number) => {
      this.state = 'attack';
      this.combo = n;
      this.stateT = 0;
      this.stateDur = ATTACK_DUR[n];
      this.buffered = false;
      this.dashing = false;
      this.swingId++;
      if (turnTarget !== null) this.facing = turnTarget;
      this.ev.swing(n);
    };
    const startDash = () => {
      startAttack(0);
      this.dashing = true;
      this.stateDur = 0.46;
      this.sinceRoll = 9;
      this.invuln = Math.max(this.invuln, 0.24);
      this.ev.dash();
    };
    this.sinceRoll += dt;
    const startRoll = () => {
      this.state = 'roll';
      this.stateT = 0;
      this.stateDur = ROLL_DUR;
      this.rollCd = ROLL_DUR + 0.18 - this.rollCdCut;
      if (ml > 0.1) { this.rollDir.set(mx / ml, mz / ml); this.facing = Math.atan2(mx, mz); }
      else this.rollDir.set(Math.sin(this.facing), Math.cos(this.facing));
      this.invuln = Math.max(this.invuln, 0.36);
      this.ev.roll();
    };

    switch (this.state) {
      case 'free':
        targetVX = mx * maxSpeed; targetVZ = mz * maxSpeed;
        if (wantAttack) { if (this.dash && this.sinceRoll < 0.22) startDash(); else startAttack(0); }
        else if (wantRoll && this.rollCd <= 0) startRoll();
        break;
      case 'attack': {
        const t = this.stateT / this.stateDur;
        anim = (['attack1', 'attack2', 'attack3'] as Anim[])[this.combo];
        animT = t;
        // a short committed lunge
        const f = this.forward;
        const lunge = (t > 0.12 && t < 0.42 ? 1 : 0) * (this.dashing ? 13 : this.combo === 2 ? 4.4 : 3.0) * (1 - this.wade * 0.4);
        targetVX = f.x * lunge; targetVZ = f.z * lunge; accel = 60;
        const [a0, a1] = this.combo === 2 ? [0.16, 0.62] : this.dashing ? [0.1, 0.6] : [0.2, 0.55];
        this.swordActive = t >= a0 && t <= a1;
        if (wantAttack) this.buffered = true;
        turnTarget = t < 0.15 ? turnTarget : null;
        turnSpeed = 20;
        if (t > 0.6 && this.buffered && this.combo < 2) startAttack(this.combo + 1);
        else if (t > 0.5 && wantRoll && this.rollCd <= 0) startRoll();
        else if (t >= 1) { this.state = 'free'; this.combo = 0; }
        else if (t > 0.78 && ml > 0.3 && !this.buffered) { this.state = 'free'; this.combo = 0; }
        break;
      }
      case 'roll': {
        const t = this.stateT / this.stateDur;
        anim = 'roll'; animT = t;
        const sp = (t < 0.7 ? 8.6 - t * 3.2 : 6.4 * (1 - (t - 0.7) / 0.3) + 2.4) * (1 - this.wade * 0.35);
        targetVX = this.rollDir.x * sp; targetVZ = this.rollDir.y * sp; accel = 90;
        turnTarget = Math.atan2(this.rollDir.x, this.rollDir.y); turnSpeed = 30;
        if (wantAttack) this.buffered = true;
        if (this.dash && this.buffered && t > 0.62) startDash();
        else if (t >= 1) { this.state = 'free'; this.sinceRoll = 0; if (this.buffered) startAttack(0); }
        break;
      }
      case 'hurt':
        anim = 'hurt'; animT = this.stateT / this.stateDur;
        turnTarget = null;
        if (this.stateT >= this.stateDur) this.state = 'free';
        break;
      case 'act':
        anim = this.anim; animT = this.stateT / this.stateDur;
        turnTarget = null;
        if (this.stateT >= this.stateDur) this.state = 'free';
        break;
      case 'dead':
        anim = 'die'; animT = Math.min(1, this.stateT / this.stateDur);
        turnTarget = null;
        break;
    }

    // velocity
    const k = 1 - Math.exp(-accel * dt * (targetVX || targetVZ ? 0.5 : 0.42));
    this.vel.x += (targetVX - this.vel.x) * k;
    this.vel.z += (targetVZ - this.vel.z) * k;
    this.knock.multiplyScalar(Math.exp(-7 * dt));
    const vx = this.vel.x + this.knock.x, vz = this.vel.z + this.knock.y;
    const ox = this.pos.x, oz = this.pos.z;
    const touched = ph.move(this.pos, this.radius, vx * dt, vz * dt);
    this.pushing = Math.max(0, this.pushing - dt * 4);
    if (touched && this.state === 'free' && ml > 0.5) this.ev.touch(touched, mx / ml, mz / ml, dt);
    else if (touched && this.state === 'roll') this.ev.bump(touched);
    const realVX = (this.pos.x - ox) / Math.max(dt, 1e-4), realVZ = (this.pos.z - oz) / Math.max(dt, 1e-4);
    this.speed = Math.hypot(realVX, realVZ);
    const gy = ph.groundY(this.pos.x, this.pos.z);
    this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-20 * dt));

    // facing
    this.turnRate = 0;
    if (turnTarget !== null) {
      const d = angDiff(this.facing, turnTarget);
      const step = clamp(d, -turnSpeed * dt, turnSpeed * dt);
      this.facing += step;
      this.turnRate = step / Math.max(dt, 1e-4);
    }
    if (this.pushing > 0.3 && this.state === 'free') { anim = 'push'; animT = 0.5; }
    if (this.pose && this.state === 'free') { anim = this.pose; animT = this.poseT; }
    this.lastAnim = anim; this.lastAnimT = animT;
    this.sync(dt, maxSpeed);
  }
  private lastAnim: Anim = 'none';
  private lastAnimT = 0;

  private sync(dt: number, maxSpeed = RUN) {
    const g = this.hero.group;
    g.position.copy(this.pos);
    g.rotation.y = this.facing;
    // blink while invulnerable after a hit
    g.visible = !(this.invuln > 0 && this.state !== 'roll' && this.state !== 'dead' && this.health > 0 && this.invuln < 1.15 && Math.floor(this.time * 14) % 2 === 0 && this.hurtBlink);
    this.hero.setFlash(this.state === 'hurt' ? Math.max(0, 1 - this.stateT / 0.18) : 0);
    this.hero.update({
      speed: this.state === 'roll' ? 5.5 : this.speed, maxSpeed, turnRate: this.turnRate, action: this.lastAnim, actionT: this.lastAnimT,
      wade: this.wade, dt, time: this.time, facing: this.facing, velX: this.vel.x, velZ: this.vel.z,
    });
  }
  hurtBlink = true;
}
