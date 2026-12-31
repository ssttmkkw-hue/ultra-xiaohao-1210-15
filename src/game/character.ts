// Hero "Wren" + villagers: procedural, layered animation on a skinned rig (see characterParts.ts).
// Every motion is computed from gameplay state each frame – walk/run cycles are stride-matched to the
// real ground speed, feet are planted by a small leg solver, and cape / scarf / hair / satchel follow
// with spring + verlet secondary motion.
import * as THREE from 'three';
import { G } from '../art/materials';
import { clamp, lerp, smoothstep, vnoise2 } from '../core/noise';
import { B, NB, Body, Look, VillagerKind, buildBody, heroLook, villagerLook } from './characterParts';

export type { VillagerKind } from './characterParts';
export type Action = 'none' | 'attack1' | 'attack2' | 'attack3' | 'roll' | 'hurt' | 'pickup' | 'interact' | 'cheer' | 'die' | 'talk' | 'push' | 'fish' | 'sit';

export interface CharacterInput {
  speed: number;
  maxSpeed: number;
  turnRate: number;
  action: Action;
  actionT: number;
  wade: number;
  dt: number;
  time: number;
  windX?: number;
  windZ?: number;
  facing: number;
  velX: number;
  velZ: number;
}

const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (t: number) => t * t * (3 - 2 * t);
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const TAU = Math.PI * 2;

class Pose {
  r = new Float32Array(NB * 3);
  rootY = 0; rootZ = 0; pitch = 0; yaw = 0; roll = 0;
  pivot = 0.3; // height the root pitch rotates around
  lift = 0; // extra hip height on top of the leg solver
  ground = 1; // 1 = feet planted by solver
  hipX = 0; hipZ = 0; hipDrop = 0;
  tuck = 0; // cape pulled in
  face = 0;
  reset() {
    this.r.fill(0);
    this.rootY = this.rootZ = this.pitch = this.yaw = this.roll = this.lift = this.hipX = this.hipZ = this.hipDrop = this.tuck = 0;
    this.pivot = 0.3; this.ground = 1; this.face = 0;
  }
  set(b: number, x: number, y = 0, z = 0) { this.r[b * 3] = x; this.r[b * 3 + 1] = y; this.r[b * 3 + 2] = z; }
  add(b: number, x: number, y = 0, z = 0) { this.r[b * 3] += x; this.r[b * 3 + 1] += y; this.r[b * 3 + 2] += z; }
  /** blend the bone toward a target rotation */
  mix(b: number, x: number, y: number, z: number, w: number) {
    const i = b * 3;
    this.r[i] += (x - this.r[i]) * w; this.r[i + 1] += (y - this.r[i + 1]) * w; this.r[i + 2] += (z - this.r[i + 2]) * w;
  }
  scale(b: number, k: number) { const i = b * 3; this.r[i] *= k; this.r[i + 1] *= k; this.r[i + 2] *= k; }
}

class Spring2 {
  x = 0; y = 0; vx = 0; vy = 0;
  update(tx: number, ty: number, dt: number, freq: number, damp: number) {
    const k = (TAU * freq) ** 2, c = 2 * damp * TAU * freq;
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vx += ((tx - this.x) * k - this.vx * c) * h;
      this.vy += ((ty - this.y) * k - this.vy * c) * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
    }
  }
}

/** Verlet ribbon (scarf tail) simulated in a world-aligned frame centred on the character. */
class Ribbon {
  mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private prev: THREE.Vector3[] = [];
  private side = new THREE.Vector3(1, 0, 0);
  private started = false;
  constructor(private n: number, private segLen: number, private width: number, mat: THREE.Material, color: THREE.Color) {
    for (let i = 0; i < n; i++) { this.pts.push(new THREE.Vector3()); this.prev.push(new THREE.Vector3()); }
    const g = new THREE.BufferGeometry();
    const U = new Float32Array(n * 4), C = new Float32Array(n * 6), I: number[] = [];
    for (let i = 0; i < n; i++) {
      const w = this.wAt(i);
      U.set([-w / 2, i * segLen * 0.5, w / 2, i * segLen * 0.5], i * 4);
      const c = color.clone().multiplyScalar(0.8 + 0.2 * ((i * 0.37) % 1) + (i === n - 1 ? -0.2 : 0));
      C.set([c.r * 0.9, c.g * 0.9, c.b * 0.9, c.r, c.g, c.b], i * 6);
      if (i < n - 1) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    g.setAttribute('aux', new THREE.BufferAttribute(new Float32Array(n * 4), 2));
    g.setIndex(I);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }
  private wAt(i: number) {
    const t = i / (this.n - 1);
    return this.width * (0.55 + 0.45 * Math.sin(Math.min(1, t * 1.6 + 0.15) * Math.PI * 0.5)) * (i === this.n - 1 ? 0.8 : 1);
  }
  update(anchor: THREE.Vector3, dt: number, fx: number, fy: number, fz: number, time: number, bodyY0: number, bodyY1: number, bodyR: number) {
    const { pts, prev, n, segLen } = this;
    if (!this.started) {
      for (let i = 0; i < n; i++) { pts[i].set(anchor.x, anchor.y - i * segLen, anchor.z - i * 0.01); prev[i].copy(pts[i]); }
      this.started = true;
    }
    const steps = Math.max(1, Math.min(4, Math.ceil(dt / 0.012)));
    const h = Math.min(dt, 0.05) / steps;
    const fm = Math.hypot(fx, fz);
    for (let s = 0; s < steps; s++) {
      pts[0].copy(anchor);
      for (let i = 1; i < n; i++) {
        const p = pts[i], q = prev[i];
        const vx = (p.x - q.x) * 0.9, vy = (p.y - q.y) * 0.9, vz = (p.z - q.z) * 0.9;
        q.copy(p);
        const tt = time * 7 + i * 0.9;
        const turb = (0.25 + fm * 0.35) * (i / n);
        p.x += vx + (fx + Math.sin(tt) * turb + Math.sin(tt * 0.43 + 2) * turb * 0.6) * h * h * 60;
        p.y += vy + (fy - 3.4 + Math.cos(tt * 1.3) * turb * 0.9 + fm * 0.5) * h * h * 60;
        p.z += vz + (fz + Math.cos(tt * 0.8 + 1) * turb) * h * h * 60;
      }
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < n; i++) {
          const a = pts[i - 1], p = pts[i];
          let dx = p.x - a.x, dy = p.y - a.y, dz = p.z - a.z;
          const l = Math.hypot(dx, dy, dz) || 1e-5;
          const k = segLen / l;
          p.set(a.x + dx * k, a.y + dy * k, a.z + dz * k);
          // keep out of the torso (vertical capsule) and above the ground
          if (p.y > bodyY0 && p.y < bodyY1) {
            // elliptical body volume, deeper at the back (cape + buckler)
            const rz = p.z < 0 ? bodyR * 1.4 : bodyR;
            const e = Math.hypot(p.x / (bodyR * 1.45), p.z / rz);
            if (e < 1) { const m = 1 / Math.max(e, 0.08); p.x *= m; p.z *= m; }
          }
          if (p.y < 0.02) p.y = 0.02;
        }
      }
    }
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const T = _rT, S = _rS, P = _rP;
    // root side vector: horizontal perpendicular of the overall flow, smoothed over time
    T.subVectors(pts[n - 1], pts[0]);
    S.set(T.z, 0, -T.x);
    if (S.lengthSq() > 1e-4) {
      S.normalize();
      if (S.dot(this.side) < 0) S.negate();
      this.side.lerp(S, Math.min(1, dt * 6)).normalize();
    }
    P.copy(this.side);
    for (let i = 0; i < n; i++) {
      if (i === 0) T.subVectors(pts[1], pts[0]); else if (i === n - 1) T.subVectors(pts[i], pts[i - 1]); else T.subVectors(pts[i + 1], pts[i - 1]);
      T.normalize();
      // parallel transport keeps the band from flipping between segments
      S.copy(P).addScaledVector(T, -P.dot(T));
      if (S.lengthSq() < 1e-4) S.copy(P); else S.normalize();
      P.copy(S);
      S.applyAxisAngle(T, Math.sin(time * 4 + i * 0.7) * 0.22 * (i / n));
      const w = this.wAt(i) / 2;
      pos.setXYZ(i * 2, pts[i].x - S.x * w, pts[i].y - S.y * w, pts[i].z - S.z * w);
      pos.setXYZ(i * 2 + 1, pts[i].x + S.x * w, pts[i].y + S.y * w, pts[i].z + S.z * w);
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const GROUND_PROBES = [B.hair, 0.19, B.chest, 0.135, B.hips, 0.125, B.footL, 0.085, B.footR, 0.085, B.shinL, 0.06, B.shinR, 0.06, B.handL, 0.045, B.handR, 0.045];
const _rT = new THREE.Vector3(), _rS = new THREE.Vector3(), _rP = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _s1 = new THREE.Vector3();

export class Character {
  group: THREE.Group;
  swordTip: THREE.Object3D;
  swordBase: THREE.Object3D;
  handR: THREE.Object3D;
  onFootstep?: (foot: 'L' | 'R') => void;
  height: number;
  readonly look: Look;
  readonly tris: number;

  private body: Body;
  private target = new Pose();
  private cur = new Pose();
  private phase = 0;
  private idleSeed: number;
  private capeS = new Spring2();
  private hairS = new Spring2();
  private bagS = new Spring2();
  private hoodS = new Spring2();
  private ribbons: Array<{ r: Ribbon; anchor: THREE.Object3D }> = [];
  private hasSword = true;
  private drawn = 0; // seconds the sword stays in hand
  private blinkT = 2;
  private blink = 0;
  private flash = 0;
  private lastAction: Action = 'none';
  private first = true;
  private faceFrame = -1;

  constructor(look: Look) {
    this.look = look;
    this.body = buildBody(look);
    this.group = this.body.group;
    this.swordTip = this.body.swordTip;
    this.swordBase = this.body.swordBase;
    this.handR = this.body.handR;
    this.height = 1.15 * look.scale;
    this.tris = this.body.tris;
    this.idleSeed = look.seed * 1.37;
    if (this.body.scarfAnchor) {
      const long = new Ribbon(look.hero ? 11 : 6, look.hero ? 0.05 : 0.042, look.hero ? 0.07 : 0.06, this.body.clothDyn, this.body.scarfColor);
      this.group.add(long.mesh);
      this.ribbons.push({ r: long, anchor: this.body.scarfAnchor });
      if (look.hero) {
        const short = new Ribbon(6, 0.045, 0.06, this.body.clothDyn, this.body.scarfColor.clone().multiplyScalar(0.9));
        const a2 = new THREE.Object3D();
        a2.position.copy(this.body.scarfAnchor.position).add(new THREE.Vector3(-0.025, -0.005, -0.006));
        this.body.scarfAnchor.parent!.add(a2);
        this.group.add(short.mesh);
        this.ribbons.push({ r: short, anchor: a2 });
      }
    }
    if (look.prop === 'rod') this.body.bones[B.prop].rotation.x = 1.5; // rod held upright in the bent arm
    this.applySword();
  }

  setSwordVisible(v: boolean) {
    this.hasSword = v;
    this.applySword();
  }
  private applySword() {
    const b = this.body.bones;
    if (!this.look.hero) { b[B.sword].scale.setScalar(1); return; }
    const inHand = this.hasSword && this.drawn > 0;
    b[B.sword].scale.setScalar(inHand ? 1 : 0.0001);
    b[B.hipSword].scale.setScalar(this.hasSword && !inHand ? 1 : 0.0001);
  }
  setFlash(amount: number) {
    if (Math.abs(amount - this.flash) < 1e-3) return;
    this.flash = amount;
    const a = amount * 1.3;
    for (const m of this.body.flashMats) m.emissive.setRGB(a, a, a * 0.95);
  }

  // ------------------------------------------------------------ pose synthesis

  private locomotion(P: Pose, inp: CharacterInput, mv: number, run: number) {
    const t = inp.time + this.idleSeed;
    const p = this.phase * TAU;
    const sL = Math.sin(p), cL = Math.cos(p);
    const wade = inp.wade;
    const A = lerp(0.42, 0.92, run) * mv * (1 - wade * 0.25);
    const kneeK = lerp(0.8, 1.55, run) + wade * 0.5;
    const idle = 1 - mv;

    for (const s of [1, -1]) {
      const sn = s * sL, cs = s * cL;
      const ps = p + (s > 0 ? 0 : Math.PI);
      const th = s > 0 ? B.thighL : B.thighR, sh = s > 0 ? B.shinL : B.shinR, ft = s > 0 ? B.footL : B.footR;
      const thigh = -A * sn - lerp(0.04, 0.3, run) * mv - wade * 0.25 * mv * Math.max(0, cs);
      const knee = mv * (lerp(0.12, 0.3, run) + kneeK * Math.pow(Math.max(0, Math.cos(ps + 0.35)), 1.5)) + idle * 0.07;
      const flat = smoothstep(0.25, -0.15, cs);
      const foot = -(thigh + knee) * (idle + mv * flat) + mv * (1 - flat) * 0.5 * -sn;
      P.set(th, thigh - idle * 0.035, 0, s * (0.045 * idle + 0.02));
      P.set(sh, knee, 0, 0);
      P.set(ft, foot, s * 0.12 * idle, -s * (0.045 * idle + 0.02));
      // arms swing opposite to the legs
      const ua = s > 0 ? B.armL : B.armR, fa = s > 0 ? B.foreL : B.foreR, ha = s > 0 ? B.handL : B.handR;
      const sw = lerp(0.4, 0.95, run) * mv * (1 - wade * 0.4);
      const breathe = Math.sin(t * 1.7 + s) * 0.015;
      P.set(ua, sw * sn + idle * (0.08 + breathe) - run * mv * 0.1, 0, s * (-0.04 * idle + 0.02 + 0.12 * run * mv + wade * 0.35 * mv));
      P.set(fa, -(lerp(0.25, 1.25, run) * mv + idle * 0.32) - 0.3 * mv * Math.max(0, -sn) * (0.5 + run * 0.5), 0, -s * 0.08 * run * mv);
      P.set(ha, 0.1, 0, s * 0.1);
    }
    // pelvis + torso counter rotation
    P.set(B.hips, 0, -0.2 * A * sL, -0.07 * mv * cL + idle * 0.025 * Math.sin(t * 0.45));
    P.hipX = idle * 0.012 * Math.sin(t * 0.45) + mv * 0.012 * cL;
    P.set(B.spine, mv * lerp(0.07, 0.2, run) + idle * 0.015 * Math.sin(t * 1.7), 0.14 * A * sL, 0.05 * mv * cL - idle * 0.02 * Math.sin(t * 0.45));
    P.set(B.chest, mv * lerp(0.03, 0.1, run) + idle * (0.02 + 0.022 * Math.sin(t * 1.7 + 0.6)), 0.26 * A * sL, 0.03 * mv * cL);
    const lookA = (vnoise2(t * 0.22, 3.1, 5) - 0.5) * 2;
    const lookB = (vnoise2(t * 0.17, 9.4, 8) - 0.5) * 2;
    P.set(B.neck, -mv * lerp(0.03, 0.1, run), -0.14 * A * sL + idle * lookA * 0.22, 0);
    P.set(B.head, -mv * lerp(0.04, 0.12, run) + idle * (lookB * 0.08 - 0.02) + Math.sin(p * 2) * 0.02 * mv, -0.14 * A * sL + idle * lookA * 0.3, idle * lookA * -0.05 - 0.03 * mv * cL);
    // run: brief flight when the legs are spread
    P.lift = run * mv * 0.045 * sL * sL - wade * 0.01;
    P.roll = clamp(-inp.turnRate * 0.035, -0.22, 0.22) * (0.3 + 0.7 * run) * mv;
    P.hipDrop = idle * 0.004 * (1 + Math.sin(t * 1.7));

    if (this.look.hero && this.drawn > 0) {
      // combat-ready carry
      const w = 0.85 * (1 - 0.35 * run * mv);
      P.mix(B.armR, -0.35, 0.1, -0.32, w);
      P.mix(B.foreR, -0.85, 0, 0, w);
      P.mix(B.handR, 0.45, 0, -0.2, w);
    }
    this.villagerIdle(P, t, 1 - mv * 0.65);
  }

  private villagerIdle(P: Pose, t: number, w: number) {
    switch (this.look.kind) {
      case 'elder':
        P.add(B.spine, 0.22 * w); P.add(B.chest, 0.16 * w); P.add(B.neck, -0.16 * w); P.add(B.head, -0.14 * w);
        P.mix(B.armR, -0.62, 0, -0.1, w); P.mix(B.foreR, -0.5, 0, 0, w); P.mix(B.handR, 0.25, 0, 0, w);
        P.add(B.shinL, 0.14 * w); P.add(B.shinR, 0.14 * w); P.add(B.thighL, -0.1 * w); P.add(B.thighR, -0.1 * w);
        break;
      case 'baker':
        P.mix(B.armL, -0.3, 0, 0.2, w); P.mix(B.foreL, -1.25, 0, -0.75, w);
        P.mix(B.armR, -0.45, 0, -0.25, w); P.mix(B.foreR, -1.45 + Math.sin(t * 1.3) * 0.06, 0, 0.5, w); P.mix(B.handR, 0.3, 0, 0, w);
        P.add(B.spine, -0.06 * w);
        break;
      case 'smith':
      case 'merchant':
        P.mix(B.armL, 0.32, 0, 0.78, w); P.mix(B.foreL, -0.25, 0, -1.75, w);
        P.mix(B.armR, 0.32, 0, -0.78, w); P.mix(B.foreR, -0.25, 0, 1.75, w);
        P.add(B.chest, -0.06 * w);
        break;
      case 'child':
        P.lift += Math.abs(Math.sin(t * 2.6)) * 0.018 * w;
        P.add(B.armL, Math.sin(t * 2.6) * 0.2 * w, 0, 0.15 * w); P.add(B.armR, -Math.sin(t * 2.6) * 0.2 * w, 0, -0.15 * w);
        P.add(B.head, 0, 0, Math.sin(t * 1.3) * 0.12 * w);
        break;
      case 'fisher':
        // the rod arm stays put while walking so the rod is carried upright
        P.mix(B.armR, -0.5, 0, -0.18, 0.9 + 0.1 * w); P.mix(B.foreR, -0.95, 0, 0, 0.9 + 0.1 * w); P.mix(B.handR, -0.25, 0, 0, 0.9 + 0.1 * w);
        P.mix(B.armL, 0.3, 0, 0.7, w); P.mix(B.foreL, -0.25, 0, -1.7, w);
        break;
      case 'herbalist':
        P.mix(B.armL, -0.2, 0, 0.12, 0.85 + 0.15 * w); P.mix(B.foreL, -1.4, 0, -0.25, 0.85 + 0.15 * w);
        P.add(B.head, 0, 0, 0.06 * w);
        break;
    }
  }

  private legsStance(P: Pose, k: number, crouch: number, lunge: number) {
    // braced fighting stance: right foot forward when lunge > 0
    P.mix(B.thighR, -0.25 - 0.45 * lunge - crouch * 0.5, 0, -0.1, k);
    P.mix(B.shinR, 0.3 + 0.35 * lunge + crouch * 0.9, 0, 0, k);
    P.mix(B.footR, -0.05 + 0.1 * lunge - crouch * 0.4, 0, 0, k);
    P.mix(B.thighL, 0.22 + 0.25 * lunge - crouch * 0.5, 0, 0.12, k);
    P.mix(B.shinL, 0.25 + 0.2 * lunge + crouch * 0.9, 0, 0, k);
    P.mix(B.footL, -0.47 - 0.45 * lunge - crouch * 0.4, 0.3, 0, k);
  }

  private action(P: Pose, inp: CharacterInput, mv: number) {
    const a = inp.action, t = clamp(inp.actionT);
    const time = inp.time;
    switch (a) {
      case 'attack1': {
        const wind = easeOut(seg(t, 0, 0.16)), sl = ease(seg(t, 0.16, 0.44)), rec = ease(seg(t, 0.62, 1));
        const yawC = lerp(lerp(0, -0.8, wind), 0.85, sl) * (1 - rec * 0.7);
        const b = lerp(lerp(0.3, -0.75, wind), 2.05, sl) - rec * 0.5;
        const k = 1 - rec * 0.5;
        P.mix(B.armR, 0.0, b, lerp(-1.5, -1.2, sl), 1);
        P.mix(B.foreR, lerp(-0.7, -0.15, sl) - rec * 0.5, 0, 0, 1);
        P.mix(B.handR, lerp(0.5, 1.2, sl), 0, 0, 1);
        P.mix(B.armL, 0.55, 0, 0.55 + 0.3 * sl, k);
        P.mix(B.foreL, -0.7, 0, 0, k);
        P.mix(B.hips, 0, yawC * 0.3, 0, 1);
        P.mix(B.spine, 0.1 + 0.16 * sl, yawC * 0.35, 0, 1);
        P.mix(B.chest, 0.05, yawC * 0.45, -0.08 * sl, 1);
        P.mix(B.neck, 0, -yawC * 0.35, 0, 1);
        P.mix(B.head, 0.03, -yawC * 0.4, 0, 1);
        this.legsStance(P, (1 - mv * 0.6) * k, 0.12 * wind * (1 - sl), sl * (1 - rec));
        P.hipZ = 0.05 * sl * (1 - rec);
        break;
      }
      case 'attack2': {
        const wind = easeOut(seg(t, 0, 0.14)), sl = ease(seg(t, 0.14, 0.42)), rec = ease(seg(t, 0.62, 1));
        const yawC = lerp(lerp(0.3, 0.85, wind), -0.75, sl) * (1 - rec * 0.7);
        const b = lerp(lerp(1.4, 2.15, wind), -0.35, sl) + rec * 0.4;
        const k = 1 - rec * 0.5;
        P.mix(B.armR, 0.0, b, lerp(-1.15, -1.5, sl), 1);
        P.mix(B.foreR, lerp(-0.8, -0.12, sl) - rec * 0.5, 0, 0, 1);
        P.mix(B.handR, lerp(0.7, 1.25, sl), 0, 0, 1);
        P.mix(B.armL, 0.3 - 0.5 * sl, 0, 0.5, k);
        P.mix(B.foreL, -0.9, 0, 0, k);
        P.mix(B.hips, 0, yawC * 0.3, 0, 1);
        P.mix(B.spine, 0.12 + 0.1 * sl, yawC * 0.35, 0, 1);
        P.mix(B.chest, 0.05, yawC * 0.45, 0.08 * sl, 1);
        P.mix(B.neck, 0, -yawC * 0.35, 0, 1);
        P.mix(B.head, 0.03, -yawC * 0.4, 0, 1);
        this.legsStance(P, (1 - mv * 0.6) * k, 0.1 * wind * (1 - sl), 0.6 + 0.4 * sl * (1 - rec));
        P.hipZ = 0.05 * (1 - rec);
        break;
      }
      case 'attack3': {
        const wind = easeOut(seg(t, 0, 0.14)), sp = ease(seg(t, 0.14, 0.62)), rec = ease(seg(t, 0.66, 1));
        const hop = Math.sin(Math.PI * seg(t, 0.14, 0.6));
        P.yaw = TAU * sp;
        P.mix(B.armR, 0, lerp(-0.6, 0.55, sp) - rec * 0.3, -1.45, 1);
        P.mix(B.foreR, -0.1 - rec * 0.6, 0, 0, 1);
        P.mix(B.handR, 1.3, 0, 0, 1);
        P.mix(B.armL, 0.2, -0.4, 1.2 * (1 - rec), 1);
        P.mix(B.foreL, -0.4, 0, 0, 1);
        P.mix(B.spine, 0.14 + 0.2 * wind * (1 - sp), lerp(-0.5 * wind, 0.3, sp) * (1 - rec), 0, 1);
        P.mix(B.chest, 0.05, lerp(-0.4 * wind, 0.25, sp) * (1 - rec), 0, 1);
        P.mix(B.head, 0, 0.2 * (1 - rec), 0, 1);
        const cr = wind * (1 - sp) * 0.5 + rec * (1 - rec) * 1.2;
        this.legsStance(P, 1, cr, 0.25 * (1 - hop));
        P.mix(B.thighL, -0.35, 0, 0.25, hop * 0.8); P.mix(B.shinL, 0.9, 0, 0, hop * 0.8);
        P.lift = hop * 0.07;
        P.tuck = 0;
        break;
      }
      case 'roll': {
        const inK = ease(seg(t, 0, 0.14)), out = ease(seg(t, 0.8, 1));
        const k = inK * (1 - out);
        P.pitch = TAU * ease(seg(t, 0.05, 0.86));
        P.pivot = lerp(0.42, 0.25, k);
        P.ground = 1 - smoothstep(0.02, 0.12, t) * (1 - smoothstep(0.84, 0.98, t));
        P.rootY = -0.0;
        P.hipDrop = 0.2 * k * (1 - P.ground) ;
        for (const s of [1, -1]) {
          P.mix(s > 0 ? B.thighL : B.thighR, -1.95, 0, s * 0.12, k);
          P.mix(s > 0 ? B.shinL : B.shinR, 2.3, 0, 0, k);
          P.mix(s > 0 ? B.footL : B.footR, 0.4, 0, 0, k);
          P.mix(s > 0 ? B.armL : B.armR, -0.9, 0, s * 0.25, k);
          P.mix(s > 0 ? B.foreL : B.foreR, -1.9, 0, -s * 0.5, k);
        }
        P.mix(B.spine, 0.75, 0, 0, k); P.mix(B.chest, 0.45, 0, 0, k); P.mix(B.neck, 0.35, 0, 0, k); P.mix(B.head, 0.45, 0, 0, k);
        P.mix(B.hips, 0, 0, 0, k);
        P.tuck = k;
        P.lift *= 1 - k;
        break;
      }
      case 'hurt': {
        const k = smoothstep(0, 0.12, t) * (1 - ease(seg(t, 0.25, 1)));
        P.mix(B.spine, -0.35, 0.2, 0, k); P.mix(B.chest, -0.25, 0.25, 0.1, k); P.mix(B.head, -0.35, -0.3, 0.15, k);
        P.mix(B.armL, -0.5, 0, 1.0, k); P.mix(B.armR, -0.3, 0, -1.1, k); P.mix(B.foreL, -0.9, 0, 0, k); P.mix(B.foreR, -0.6, 0, 0, k);
        this.legsStance(P, k, 0.35, -0.6);
        P.rootZ = -0.06 * k; P.lift = 0.03 * Math.sin(Math.PI * seg(t, 0, 0.3));
        P.face = t < 0.85 ? 3 : 0;
        break;
      }
      case 'pickup': {
        const bend = ease(seg(t, 0, 0.26)), up = ease(seg(t, 0.3, 0.56)), end = ease(seg(t, 0.9, 1));
        const dn = bend * (1 - up), hi = up * (1 - end);
        P.mix(B.spine, 0.8, 0, 0, dn); P.mix(B.chest, 0.4, 0, 0, dn); P.mix(B.head, 0.3, 0, 0, dn);
        for (const s of [1, -1]) {
          const ua = s > 0 ? B.armL : B.armR, fa = s > 0 ? B.foreL : B.foreR;
          P.mix(s > 0 ? B.thighL : B.thighR, -1.0, 0, s * 0.12, dn); P.mix(s > 0 ? B.shinL : B.shinR, 1.5, 0, 0, dn); P.mix(s > 0 ? B.footL : B.footR, -0.5, 0, 0, dn);
          P.mix(ua, -0.75, 0, -s * 0.1, dn); P.mix(fa, -0.3, 0, 0, dn);
          P.mix(ua, -2.85 + Math.sin(time * 6) * 0.03, 0, s * 0.3, hi); P.mix(fa, -0.3, 0, -s * 0.35, hi); P.mix(s > 0 ? B.handL : B.handR, 0.3, 0, 0, hi);
        }
        P.mix(B.spine, -0.1, 0, 0, hi); P.mix(B.chest, -0.1, 0, 0, hi); P.mix(B.head, -0.3, 0, 0, hi); P.mix(B.neck, -0.1, 0, 0, hi);
        P.lift = hi * (0.02 + 0.015 * Math.abs(Math.sin(time * 6)));
        if (up > 0.5 && end < 0.5) P.face = 2;
        break;
      }
      case 'interact': {
        const k = Math.sin(Math.PI * t);
        P.mix(B.armR, -1.05, 0.2, -0.1, k); P.mix(B.foreR, -0.7 + Math.sin(t * 9) * 0.08, 0, 0, k); P.mix(B.handR, -0.2, 0, 0, k);
        P.mix(B.spine, 0.14, -0.1, 0, k); P.mix(B.head, 0.12, 0, 0, k);
        break;
      }
      case 'talk': {
        const g1 = Math.sin(time * 3.1) * 0.5 + 0.5, g2 = Math.sin(time * 2.3 + 1) * 0.5 + 0.5;
        const k = smoothstep(0, 0.06, t);
        const armR = this.look.prop === 'cane' || this.look.prop === 'rod' ? B.armL : B.armR;
        const foreR = armR === B.armL ? B.foreL : B.foreR;
        const s = armR === B.armL ? -1 : 1;
        P.mix(armR, -0.55 - g1 * 0.3, 0, -s * 0.25, k); P.mix(foreR, -1.35 + g2 * 0.5, 0, s * 0.3 * g1, k);
        P.add(B.head, Math.sin(time * 2.6) * 0.07 * k, Math.sin(time * 1.1) * 0.08 * k, 0);
        P.add(B.spine, 0.04 * k);
        break;
      }
      case 'fish': {
        // t: 0 draw back · .5 rod out over the water · 1 leaning back against a fish
        const back = 1 - seg(t, 0, 0.5), pull = seg(t, 0.5, 1), br = Math.sin(time * 1.4) * 0.03;
        P.mix(B.armR, -1.05 - back * 1.5 - pull * 0.45 + br, 0, -0.12, 1); P.mix(B.foreR, -0.55 - back * 0.5 - pull * 0.55, 0, 0.2, 1); P.mix(B.handR, 0.25 - back * 0.5 - pull * 0.45, 0, 0, 1);
        P.mix(B.armL, -0.85 - pull * 0.25 + br, 0, -0.35, 1); P.mix(B.foreL, -0.95 - pull * 0.35 + Math.sin(time * 11) * 0.16 * pull, 0, -0.5, 1);
        P.mix(B.spine, 0.06 - pull * 0.22 - back * 0.12, -0.12, 0, 1); P.mix(B.head, 0.14, 0.06, 0, 1);
        this.legsStance(P, 1, 0.22, 0.35 + pull * 0.45);
        break;
      }
      case 'sit': {
        const k = ease(seg(t, 0, 0.35));
        for (const s of [1, -1]) {
          P.mix(s > 0 ? B.thighL : B.thighR, s > 0 ? -1.5 : -2.05, 0, s * 0.16, k); P.mix(s > 0 ? B.shinL : B.shinR, s > 0 ? 0.12 : 1.25, 0, 0, k); P.mix(s > 0 ? B.footL : B.footR, -0.1, 0, 0, k);
          P.mix(s > 0 ? B.armL : B.armR, -0.62, 0, s * 0.02, k); P.mix(s > 0 ? B.foreL : B.foreR, -0.7, 0, -s * 0.3, k);
        }
        P.mix(B.spine, 0.12 + Math.sin(time * 1.3) * 0.015, 0, 0, k); P.mix(B.head, -0.08, Math.sin(time * 0.5) * 0.2, 0, k);
        break;
      }
      case 'push': {
        const k = smoothstep(0, 0.1, t === 0 ? 1 : t + 0.1);
        P.mix(B.spine, 0.42, 0, 0, k); P.mix(B.chest, 0.2, 0, 0, k); P.mix(B.neck, -0.2, 0, 0, k); P.mix(B.head, -0.25, 0, 0, k);
        for (const s of [1, -1]) {
          P.mix(s > 0 ? B.armL : B.armR, -1.85 + Math.sin(time * 5 + s) * 0.03 * mv, 0, -s * 0.1, k); P.mix(s > 0 ? B.foreL : B.foreR, -0.28, 0, 0, k); P.mix(s > 0 ? B.handL : B.handR, -0.9, 0, 0, k);
        }
        if (mv < 0.5) this.legsStance(P, k * (1 - mv * 2), 0.25, 0.8);
        P.hipZ = -0.04 * k;
        break;
      }
      case 'cheer': {
        const j = Math.abs(Math.sin(Math.PI * t * 2)), k = smoothstep(0, 0.08, t) * (1 - smoothstep(0.92, 1, t));
        for (const s of [1, -1]) {
          P.mix(s > 0 ? B.armL : B.armR, -2.75, 0, s * (0.45 + 0.2 * Math.sin(time * 9 + s)), k); P.mix(s > 0 ? B.foreL : B.foreR, -0.35, 0, 0, k);
          P.mix(s > 0 ? B.thighL : B.thighR, -0.3 * (1 - j), 0, s * 0.08, k); P.mix(s > 0 ? B.shinL : B.shinR, 0.6 * (1 - j), 0, 0, k); P.mix(s > 0 ? B.footL : B.footR, 0.5 * j - 0.3 * (1 - j), 0, 0, k);
        }
        P.mix(B.spine, -0.12, 0, 0, k); P.mix(B.head, -0.25, 0, 0, k);
        P.lift = 0.13 * j * k;
        P.face = 2;
        break;
      }
      case 'die': {
        const kneel = ease(seg(t, 0, 0.32)), fall = easeIn(seg(t, 0.25, 0.7)), settle = seg(t, 0.7, 1);
        for (const s of [1, -1]) {
          P.mix(s > 0 ? B.thighL : B.thighR, lerp(-0.55, -0.25 - s * 0.15, fall), 0, s * 0.2, kneel); P.mix(s > 0 ? B.shinL : B.shinR, lerp(1.7, 0.5 + s * 0.2, fall), 0, 0, kneel);
          P.mix(s > 0 ? B.armL : B.armR, -0.2 * fall, 0, s * (0.3 + 1.1 * fall), kneel); P.mix(s > 0 ? B.foreL : B.foreR, -0.5, 0, 0, kneel);
        }
        P.mix(B.spine, 0.3 * (1 - fall) - 0.1 * fall, 0, 0, kneel); P.mix(B.head, 0.4 * (1 - fall) - 0.2 * fall, 0.3 * fall, 0, kneel);
        P.pitch = -1.5 * fall + Math.sin(settle * Math.PI) * 0.05 * (1 - settle);
        P.pivot = 0.0;
        P.ground = 1 - fall;
        P.hipDrop = 0;
        P.rootY = 0.095 * fall;
        P.face = t > 0.2 ? 1 : 3;
        P.tuck = 0.5 * fall;
        break;
      }
    }
  }

  // ------------------------------------------------------------ update

  update(inp: CharacterInput) {
    const dt = Math.min(Math.max(inp.dt, 0), 0.05);
    const b = this.body.bones, bind = this.body.bind, d = this.body.dims;
    const mv = smoothstep(0.08, 0.7, inp.speed);
    const run = smoothstep(0.3, 0.85, inp.speed / Math.max(inp.maxSpeed, 0.01));
    const attacking = inp.action === 'attack1' || inp.action === 'attack2' || inp.action === 'attack3';

    // stride-matched gait phase
    const stride = lerp(0.62, 1.42, run) * (1 - inp.wade * 0.25) * this.look.scale;
    const prevPhase = this.phase;
    this.phase += (inp.speed / stride) * dt;
    if (mv > 0.3 && this.onFootstep) {
      const a = prevPhase % 1, c = this.phase % 1;
      if ((a < 0.25 && c >= 0.25) || (a > c && c >= 0.25 && a < 0.25)) this.onFootstep('L');
      if (a < 0.75 && c >= 0.75) this.onFootstep('R');
    }

    if (this.look.hero) {
      const was = this.drawn > 0;
      if (attacking) this.drawn = 1.6; else this.drawn = Math.max(0, this.drawn - dt);
      if (inp.action === 'roll' || inp.action === 'pickup' || inp.action === 'die' || inp.action === 'push' || inp.action === 'cheer') this.drawn = 0;
      if (was !== this.drawn > 0 || this.first) this.applySword();
    }

    const P = this.target;
    P.reset();
    this.locomotion(P, inp, mv, run);
    if (inp.action !== 'none') this.action(P, inp, mv);
    this.lastAction = inp.action;

    // critically damped blend toward the target pose (fast for attacks so the arc keeps its snap)
    const C = this.cur;
    const rate = attacking ? 42 : inp.action === 'roll' ? 30 : 20;
    const k = this.first ? 1 : 1 - Math.exp(-rate * dt);
    for (let i = 0; i < NB * 3; i++) C.r[i] += (P.r[i] - C.r[i]) * k;
    C.lift += (P.lift - C.lift) * k; C.hipX += (P.hipX - C.hipX) * k; C.hipZ += (P.hipZ - C.hipZ) * k; C.hipDrop += (P.hipDrop - C.hipDrop) * k;
    C.roll += (P.roll - C.roll) * k; C.rootY += (P.rootY - C.rootY) * k; C.rootZ += (P.rootZ - C.rootZ) * k;
    C.ground += (P.ground - C.ground) * k; C.tuck += (P.tuck - C.tuck) * k; C.pivot += (P.pivot - C.pivot) * k;
    C.pitch = P.pitch; C.yaw = P.yaw;
    this.first = false;

    for (let i = 1; i < NB; i++) {
      if (i === B.sword || i === B.hipSword || i === B.buckler || i === B.satchel || i === B.hair || i === B.hood || i === B.prop) continue;
      b[i].rotation.set(C.r[i * 3], C.r[i * 3 + 1], C.r[i * 3 + 2]);
    }

    // leg solver: hips sit exactly as high as the more extended leg needs
    const need = (th: number, sh: number, ft: number) => {
      const hx = C.r[B.hips * 3];
      const t = C.r[th * 3] + hx, kk = C.r[sh * 3], f = C.r[ft * 3];
      const cz = Math.cos(C.r[th * 3 + 2]);
      const fp = t + kk + f;
      const drop = d.ankleH * Math.cos(fp) + (fp > 0 ? d.toeLen * Math.sin(Math.min(fp, 1.5)) : d.heelLen * Math.sin(Math.min(-fp, 1.5)));
      return (d.thighLen * Math.cos(t) + d.shinLen * Math.cos(t + kk)) * cz + drop;
    };
    const solved = Math.max(need(B.thighL, B.shinL, B.footL), need(B.thighR, B.shinR, B.footR)) + 0.005;
    const hipY = lerp(d.hipY, solved, clamp(C.ground)) + C.lift - C.hipDrop;
    b[B.hips].position.set(bind[B.hips].x + C.hipX, hipY, bind[B.hips].z + C.hipZ);

    // root: whole-body transforms (roll somersault, spin, fall)
    const root = b[B.root];
    root.rotation.order = 'YXZ';
    root.rotation.set(C.pitch, C.yaw, C.roll);
    const cy = C.pivot;
    root.position.set(0, C.rootY + cy * (1 - Math.cos(C.pitch)), C.rootZ - cy * Math.sin(C.pitch));
    if (inp.action === 'roll') {
      // keep the tucked ball resting on the ground through the whole somersault
      const w = smoothstep(0, 0.1, inp.actionT) * (1 - smoothstep(0.9, 1, inp.actionT));
      if (w > 0) root.position.y -= this.lowestPoint() * w;
    }

    // ---- secondary motion
    const cf = Math.cos(inp.facing), sf = Math.sin(inp.facing);
    const wx = inp.windX ?? G.uWind.value.x * G.uWind.value.z * 0.8, wz = inp.windZ ?? G.uWind.value.y * G.uWind.value.z * 0.8;
    // local-space velocity / wind (character faces +Z; yaw rotates +Z toward +X)
    const lvx = inp.velX * cf - inp.velZ * sf, lvz = inp.velX * sf + inp.velZ * cf;
    const lwx = wx * cf - wz * sf, lwz = wx * sf + wz * cf;
    const gust = 0.6 + 0.4 * Math.sin(inp.time * 1.3) + 0.25 * Math.sin(inp.time * 3.7);
    const spinKick = inp.action === 'attack3' ? Math.sin(Math.PI * seg(inp.actionT, 0.14, 0.62)) : 0;
    this.capeS.update(clamp(-lvx * 0.2 + lwx * 0.22 * gust - inp.turnRate * 0.06 + spinKick * 0.9, -1.3, 1.3), clamp(-lvz * 0.24 + lwz * 0.22 * gust - spinKick * 0.5, -1.4, 1.0), dt, 2.6, 0.38);
    this.hairS.update(clamp(-lvx * 0.2 + lwx * 0.15 * gust, -1, 1), clamp(-lvz * 0.22 + lwz * 0.15 * gust, -1, 1), dt, 3.4, 0.35);
    this.bagS.update(clamp(-lvx * 0.12 - inp.turnRate * 0.03, -0.6, 0.6), clamp(-lvz * 0.1 + Math.sin(this.phase * TAU * 2) * 0.12 * mv, -0.6, 0.6), dt, 2.8, 0.25);
    this.hoodS.update(0, clamp(-lvz * 0.1 + Math.sin(this.phase * TAU * 2 + 0.6) * 0.16 * mv, -0.6, 0.6), dt, 3.0, 0.3);

    const hb = b[B.hair];
    hb.position.set(bind[B.hair].x + this.hairS.x * 0.022, bind[B.hair].y + Math.abs(this.hairS.y) * 0.006 + Math.sin(this.phase * TAU * 2) * 0.004 * mv, bind[B.hair].z + this.hairS.y * 0.026);
    b[B.satchel].rotation.set(this.bagS.y * 0.7, 0, this.bagS.x * 0.7);
    b[B.hood].rotation.set(-this.hoodS.y * 0.5 + C.tuck * 0.3, 0, this.capeS.x * 0.12);
    this.updateCape(inp.time, C.tuck, mv);

    // ---- face
    this.blinkT -= dt;
    if (this.blinkT < 0) { this.blink = 0.13; this.blinkT = 2.2 + ((inp.time * 7.31 + this.idleSeed) % 1) * 3.2; }
    this.blink = Math.max(0, this.blink - dt);
    let frame = P.face;
    if (frame === 0 && this.blink > 0) frame = 1;
    if (frame !== this.faceFrame && this.body.faceMat?.map) {
      this.faceFrame = frame;
      this.body.faceMat.map.offset.set((frame % 2) * 0.5, frame < 2 ? 0.5 : 0);
    }

    // ---- scarf tails (after bones are final)
    if (this.ribbons.length) {
      this.group.updateWorldMatrix(true, true);
      this.group.matrixWorld.decompose(_v3, _q1, _s1);
      const inv = 1 / (_s1.x || 1);
      const drag = 0.9;
      for (const { r, anchor } of this.ribbons) {
        anchor.getWorldPosition(_v1).sub(_v3).multiplyScalar(inv);
        r.mesh.quaternion.copy(_q1).invert();
        r.update(_v1, dt, wx * 0.8 * gust - inp.velX * drag, 0, wz * 0.8 * gust - inp.velZ * drag, inp.time, 0.36, 0.76, 0.158);
      }
    }
  }

  /** lowest body point in character space (y, metres) from a few bone spheres */
  private lowestPoint(): number {
    const b = this.body.bones, d = this.body.dims;
    this.group.updateWorldMatrix(true, true);
    const e = this.group.matrixWorld.elements;
    const sc = Math.hypot(e[4], e[5], e[6]) || 1;
    let lo = Infinity;
    for (let i = 0; i < GROUND_PROBES.length; i += 2) {
      const bi = GROUND_PROBES[i];
      const r = bi === B.hair ? d.headR + 0.02 : GROUND_PROBES[i + 1];
      const y = (b[bi].matrixWorld.elements[13] - e[13]) / sc - r;
      if (y < lo) lo = y;
    }
    return lo;
  }

  private updateCape(time: number, tuck: number, mv: number) {
    const cape = this.body.cape;
    const b = this.body.bones, bind = this.body.bind;
    const sx = this.capeS.x, sz = this.capeS.y;
    const mag = Math.min(1.4, Math.hypot(sx, sz));
    if (cape) {
      const pos = cape.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const { rest, hang, theta, cols, rows } = cape;
      const armL = b[B.armL].rotation, armR = b[B.armR].rotation;
      const liftL = clamp((Math.abs(armL.x) + Math.abs(armL.z) - 0.25) / 1.6), liftR = clamp((Math.abs(armR.x) + Math.abs(armR.z) - 0.25) / 1.6);
      const fwdL = -Math.sin(clamp(armL.x, -1.5, 1.5)) * 0.07, fwdR = -Math.sin(clamp(armR.x, -1.5, 1.5)) * 0.07;
      const cy = bind[B.chest].y;
      for (let c = 0; c < cols; c++) {
        const th = theta[c], st = Math.sin(th), ct = Math.cos(th);
        const sideL = smoothstep(0.45, 0.95, st), sideR = smoothstep(0.45, 0.95, -st);
        for (let r = 0; r < rows; r++) {
          const i = c * rows + r;
          const h = hang[i];
          const dd = Math.pow(h, 1.5) * (1 - tuck * 0.85);
          let x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
          const back = smoothstep(0.2, -0.6, -ct * -1); // 1 on the back panel
          x += sx * 0.24 * dd;
          z += sz * 0.3 * dd * (0.35 + 0.65 * back) - tuck * 0.02 * h;
          y += (mag * 0.13 * dd + Math.max(0, -sz) * 0.1 * dd) * back;
          const fl = (0.004 + 0.02 * mag) * dd * Math.sin(time * 8.5 + th * 3.2 + h * 5.5) + 0.006 * dd * Math.sin(time * 2.1 + th * 2);
          x += st * fl; z += -ct * fl;
          // shoulders lift / swing the capelet with the arms
          const shoulder = Math.sin(Math.PI * clamp((r / (rows - 1)) / 0.75));
          const lf = sideL * liftL + sideR * liftR;
          y += lf * 0.07 * shoulder;
          x += (sideL * liftL - sideR * liftR) * 0.03 * shoulder;
          z += (sideL * fwdL + sideR * fwdR) * shoulder;
          // stay outside the torso
          const yy = y + cy;
          if (yy < 0.7) {
            const e = (x / 0.155) ** 2 + (z / 0.118) ** 2;
            if (e < 1) { const m = 1 / Math.sqrt(Math.max(e, 0.05)); x *= m; z *= m; }
          }
          pos.setXYZ(i, x, y, z);
        }
      }
      pos.needsUpdate = true;
      cape.mesh.geometry.computeVertexNormals();
      // buckler rides on the cape's back panel
      const dd = Math.pow(0.42, 1.5) * (1 - tuck * 0.85);
      const bk = b[B.buckler];
      bk.position.set(bind[B.buckler].x + sx * 0.24 * dd, bind[B.buckler].y + (mag * 0.13 + Math.max(0, -sz) * 0.1) * dd, bind[B.buckler].z + Math.min(0, sz * 0.3 * dd) - 0.004);
      bk.rotation.set(clamp(-sz * 0.22, -0.1, 0.5) + Math.sin(this.phase * TAU * 2) * 0.03 * mv, 0, sx * 0.15);
    }
  }
}

export function createHero(): Character {
  return new Character(heroLook());
}
export function createVillager(kind: VillagerKind): Character {
  return new Character(villagerLook(kind));
}

// ---------------------------------------------------------------- dev viewer entries

function devInput(time: number, dt: number, o: Partial<CharacterInput> = {}): CharacterInput {
  return { speed: 0, maxSpeed: 4.6, turnRate: 0, action: 'none', actionT: 0, wade: 0, dt, time, facing: 0, velX: 0, velZ: 0, ...o };
}
function devChar(c: Character, fn: (time: number, dt: number) => Partial<CharacterInput>): THREE.Object3D {
  c.group.userData.update = (time: number, dt: number) => {
    const o = fn(time, dt);
    const sp = o.speed ?? 0;
    c.update(devInput(time, dt, { velZ: sp, ...o }));
  };
  c.group.userData.character = c;
  return c.group;
}
function lineup(items: Array<[Character, (time: number, dt: number) => Partial<CharacterInput>, number?]>, gap = 0.9): THREE.Object3D {
  const g = new THREE.Group();
  const ups: Array<(t: number, dt: number) => void> = [];
  items.forEach(([c, fn, rot], i) => {
    const o = devChar(c, fn);
    o.position.x = (i - (items.length - 1) / 2) * gap;
    o.rotation.y = rot ?? 0;
    ups.push(o.userData.update);
    g.add(o);
  });
  g.userData.update = (t: number, dt: number) => ups.forEach((u) => u(t, dt));
  return g;
}
const loopT = (time: number, dur: number, gap = 0.5) => clamp((time % (dur + gap)) / dur);

export const DEV: Record<string, () => THREE.Object3D> = {
  hero: () => devChar(createHero(), () => ({})),
  heroWalk: () => devChar(createHero(), () => ({ speed: 1.7 })),
  heroRun: () => devChar(createHero(), () => ({ speed: 4.6 })),
  heroAttack: () => devChar(createHero(), (time) => {
    const cyc = time % 1.8;
    const n = Math.min(2, Math.floor(cyc / 0.42));
    return cyc < 1.26 ? { action: (['attack1', 'attack2', 'attack3'] as Action[])[n], actionT: clamp((cyc - n * 0.42) / 0.42) } : {};
  }),
  heroRoll: () => devChar(createHero(), (time) => ({ action: 'roll', actionT: loopT(time, 0.55), speed: 5.5 })),
  heroPoses: () => {
    const mk = (fn: (time: number) => Partial<CharacterInput>, rot = 0): [Character, (t: number, dt: number) => Partial<CharacterInput>, number] => [createHero(), fn, rot];
    return lineup([
      mk(() => ({})),
      mk(() => ({ speed: 1.7 })),
      mk(() => ({ speed: 4.6 })),
      mk((t) => ({ action: 'attack1', actionT: t % 1 })),
      mk((t) => ({ action: 'attack2', actionT: t % 1 })),
      mk((t) => ({ action: 'attack3', actionT: t % 1 })),
      mk((t) => ({ action: 'roll', actionT: t % 1, speed: 5 })),
      mk((t) => ({ action: 'pickup', actionT: t % 1 })),
      mk((t) => ({ action: 'hurt', actionT: t % 1 })),
      mk((t) => ({ action: 'push', actionT: 0.5, speed: (t % 1) > 0.5 ? 1 : 0 })),
      mk((t) => ({ action: 'cheer', actionT: t % 1 })),
      mk((t) => ({ action: 'die', actionT: t % 1 })),
    ], 0.95);
  },
  villagers: () => lineup((['elder', 'baker', 'smith', 'child', 'fisher', 'herbalist', 'merchant', 'keeper', 'kitemaker'] as VillagerKind[]).map((k) => [createVillager(k), () => ({})] as [Character, () => Partial<CharacterInput>]), 0.8),
  villagersTalk: () => lineup((['elder', 'baker', 'smith', 'child', 'fisher', 'herbalist', 'merchant', 'keeper', 'kitemaker'] as VillagerKind[]).map((k) => [createVillager(k), (t: number) => ({ action: 'talk' as Action, actionT: (t * 0.3) % 1 })] as [Character, (t: number) => Partial<CharacterInput>]), 0.8),
  villagersWalk: () => lineup((['elder', 'baker', 'smith', 'child', 'fisher', 'herbalist', 'merchant', 'keeper', 'kitemaker'] as VillagerKind[]).map((k) => [createVillager(k), () => ({ speed: 1.2, maxSpeed: 3 })] as [Character, () => Partial<CharacterInput>]), 0.8),
};
