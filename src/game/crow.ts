// Bluff crow: a ragged, big-billed bird that hovers, swoops and gets its beak stuck. The elder one carries a brass bell.
import * as THREE from 'three';
import { Creature, Rig, C, sat, ease, kd, bump, seg, poses, rotTo, posTo, sculpt, ball, at, limb, grad, solid, glowMat, lathe } from './creatures';
import { smoothstep } from '../core/noise';
import { surfMat } from '../art/materials';
import { textures } from '../art/textures';

/**
 * ≈0.7 m long, wings 1.5 m across at scale 1, faces +Z, origin on its feet. The caller moves the group (height included).
 * Looping (stateT seconds): 'hover', 'rest' (beak in the ground, struggling).
 * One-shot (0..1): 'windup' (rears up, wings high), 'dive' (wings swept back), 'hurt', 'die'.
 */
export function createCrow(bell = false): Creature {
  const T = textures(), rig = new Rig();
  const coat = surfMat({ tex: T.cloth, scale: 4, rough: 0.8, roughVar: 0.15, bump: 0.6, side: THREE.DoubleSide, envIntensity: 0.6 });
  rig.bone('body', null, 0, 0.3, 0);
  rig.bone('head', 'body', 0, 0.4, 0.2);
  rig.bone('tail', 'body', 0, 0.3, -0.24);
  rig.bone('legs', 'body', 0, 0.18, 0);
  for (const s of [1, -1]) { const n = s > 0 ? 'L' : 'R'; rig.bone('wing' + n, 'body', s * 0.1, 0.36, 0.04); rig.bone('tip' + n, 'wing' + n, s * 0.42, 0.36, 0.02); }
  const dark = C(bell ? 0x3a3550 : 0x2e3850, 1.3), mid = C(bell ? 0x5a5070 : 0x4a5a7c, 1.3), pale = C(bell ? 0xb8b0b8 : 0x7f90b4, 1.2), horn = C(0xd9a848, 1.2);
  const body = sculpt(ball(0.19, 3, 0.95, 0.9, 1.45), (p) => { p.x *= 1 - 0.3 * smoothstep(-0.05, -0.28, p.z); p.y += 0.04 * smoothstep(0.05, 0.25, p.z); });
  rig.add(coat, grad(at(body, 0, 0.31, 0), mid, dark, 0.18, 0.36), 'body');
  // a shaggy ruff in the paler colour separates head and body from above
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; rig.add(coat, solid(at(ball(0.07, 1, 0.7, 0.5, 1.5), Math.cos(a) * 0.12, 0.38 + Math.sin(a) * 0.09, 0.15, 0, 0, a), pale), 'body'); }
  rig.add(coat, grad(at(ball(0.13, 2, 1, 0.95, 1.1), 0, 0.44, 0.27), mid, dark, 0.38, 0.5), 'head');
  rig.add(coat, solid(limb([[0, 0.44, 0.36], [0, 0.43, 0.49], [0, 0.385, 0.6]], [0.062, 0.045, 0.012], 7), horn), 'head');
  for (let i = -1; i <= 1; i++) rig.add(coat, solid(at(ball(0.04, 1, 0.5, 0.6, 1.9), i * 0.05, 0.55, 0.2, -0.6, i * 0.3, 0), pale), 'head');
  const eye = glowMat(0xffc040, 1);
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R', e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 7), eye);
    rig.attach('head', e, s * 0.095, 0.475, 0.34);
    // wings are authored spread; feathers fan out along the trailing edge
    rig.add(coat, solid(limb([[s * 0.08, 0.36, 0.08], [s * 0.42, 0.37, 0.12]], [0.055, 0.04], 6), dark), 'wing' + n);
    rig.add(coat, solid(limb([[s * 0.42, 0.37, 0.12], [s * 0.74, 0.36, 0.02]], [0.04, 0.02], 6), dark), 'tip' + n);
    for (let i = 0; i < 4; i++) rig.add(coat, grad(at(ball(0.16, 2, 0.42, 0.09, 1.15), s * (0.14 + i * 0.09), 0.355, -0.06, 0, s * -0.08 * i, 0), i % 2 ? mid : dark, mid, 0.34, 0.37), 'wing' + n);
    for (let i = 0; i < 5; i++) rig.add(coat, solid(at(ball(0.17, 2, 0.34, 0.08, 1.2), s * (0.48 + i * 0.065), 0.355, -0.05 + i * 0.012, 0, s * -(0.15 + i * 0.2), 0), i % 2 ? dark : mid), 'tip' + n);
    rig.add(coat, solid(limb([[s * 0.07, 0.2, 0], [s * 0.08, 0.02, 0.03]], [0.02, 0.014], 5), horn), 'legs');
    for (const t of [-0.5, 0, 0.5]) rig.add(coat, solid(limb([[s * 0.08, 0.02, 0.03], [s * 0.08 + t * 0.09, 0.01, 0.12]], [0.014, 0.006], 4), horn), 'legs');
  }
  for (let i = -2; i <= 2; i++) rig.add(coat, solid(at(ball(0.15, 2, 0.34, 0.1, 1.3), i * 0.045, 0.3, -0.36, 0, i * 0.2, 0), i % 2 ? mid : dark), 'tail');
  if (bell) {
    const g = lathe([[0, 0.17], [0.04, 0.165], [0.07, 0.1], [0.085, 0.03], [0.115, 0], [0.09, 0.005], [0, 0.03]], 14);
    rig.add(coat, solid(at(g, 0, 0.1, 0.3), C(0xe8b440, 1.4)), 'body');
    rig.attach('body', new THREE.Mesh(new THREE.SphereGeometry(0.035, 9, 7), glowMat(0xffd070, 1.4)), 0, 0.1, 0.3);
  }
  const group = rig.build(0.7), B = rig.b, sd = Math.random() * 9;
  let phase = sd;
  return new Creature(group, 0.32, 0.6, ({ dt, time, state, stateT }) => {
    const a = kd(20, dt), t = sat(stateT);
    phase += dt * (state === 'windup' ? 17 : 11);
    let y = Math.sin(phase) * 0.04, pitch = -0.1, roll = 0, flap = Math.sin(phase) * 0.6 + 0.1, tip = Math.sin(phase - 0.9) * 0.5, sweep = 0, head = 0, legs = 0.9, glow = 1;
    switch (state) {
      case 'windup': y += 0.22 * ease(t); pitch = -0.75 * ease(seg(t, 0, 0.6)); flap = 0.55 + Math.sin(phase) * 0.35; head = 0.5 * t; glow = 1 + 3.4 * t; roll = Math.sin(time * 46) * 0.05 * t; break;
      case 'dive': y = 0; pitch = 0.5 * (1 - seg(t, 0.3, 0.6)) + 0.12; flap = 0.12; tip = 0.1; sweep = 0.95; head = -0.2; legs = 1.4; glow = 3.4; break;
      case 'rest': y = -0.06 + Math.abs(Math.sin(time * 9)) * 0.03; pitch = 0.95; flap = 0.35 + Math.sin(time * 15) * 0.28; tip = -0.3; roll = Math.sin(time * 9) * 0.1; head = 0.25; legs = -0.5; glow = 0.15; break;
      case 'hurt': roll = Math.sin(t * 30) * 0.3 * (1 - t); flap = 0.9 * bump(t, 0, 0.9); glow = 0.2; break;
      case 'die': { const f = ease(seg(t, 0, 0.5)); y = -0.12 * f; roll = f * 1.2; flap = -0.3 * f; sweep = 0.6 * f; glow = 0; break; }
    }
    posTo(B.body, 0, y, 0, kd(34, dt));
    rotTo(B.body, pitch, 0, roll, a);
    rotTo(B.head, head, 0, 0, a);
    rotTo(B.tail, state === 'windup' ? 0.5 : -0.1, 0, 0, a);
    rotTo(B.legs, legs, 0, 0, a);
    for (const [n, s] of [['L', 1], ['R', -1]] as const) { rotTo(B['wing' + n], 0, s * sweep, s * flap, kd(40, dt)); rotTo(B['tip' + n], 0, s * sweep * 0.5, s * tip, kd(40, dt)); }
    eye.emissiveIntensity += (glow - eye.emissiveIntensity) * a;
  }, [coat]);
}

const SEQ: Parameters<typeof poses>[1] = [['hover', 1], ['windup', 1, 0, true], ['dive', 1, 0, true], ['rest', 2], ['hurt', 1, 0, true], ['die', 1, 0, true]];
export const DEV: Record<string, () => THREE.Object3D> = { crows: poses(() => createCrow(), SEQ, 1.8, 3), bellcrows: poses(() => createCrow(true), SEQ, 1.8, 3) };
