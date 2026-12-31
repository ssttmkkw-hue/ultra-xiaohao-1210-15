// Mire frog: a broad, sulky marsh frog. The elder one carries a clay oil urn on its back.
import * as THREE from 'three';
import { Creature, Rig, C, sat, ease, kd, bump, seg, poses, rotTo, posTo, sclTo, sculpt, ball, at, limb, grad, solid, glowMat, lathe } from './creatures';
import { paint } from '../core/geo';
import { hash3, smoothstep, fbm3 } from '../core/noise';
import { surfMat } from '../art/materials';
import { textures } from '../art/textures';

/**
 * ≈0.75 m wide, 0.6 m tall at scale 1, faces +Z. The caller moves the group along the jump arc.
 * Looping (stateT seconds): 'idle', 'rest' (flat on its belly, panting).
 * One-shot (0..1): 'spawn', 'windup' (squats and trembles), 'leap', 'hop', 'hurt', 'die'.
 */
export function createMireFrog(urn = false): Creature {
  const T = textures(), rig = new Rig();
  const skin = surfMat({ tex: T.plaster, scale: 2.2, rough: 0.42, roughVar: 0.35, bump: 0.8, envIntensity: 0.7, side: THREE.DoubleSide });
  const clay = surfMat({ tex: T.plaster, scale: 1.6, rough: 0.7, roughVar: 0.3, bump: 1.2, moss: 0.25, mossColor: 0x5f8040, envIntensity: 0.4 });
  rig.bone('body', null, 0, 0.24, 0);
  rig.bone('head', 'body', 0, 0.32, 0.18);
  rig.bone('throat', 'body', 0, 0.18, 0.26);
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    rig.bone('leg' + n, 'body', s * 0.24, 0.18, -0.16);
    rig.bone('shin' + n, 'leg' + n, s * 0.46, 0.14, 0.04);
    rig.bone('arm' + n, 'body', s * 0.2, 0.2, 0.2);
  }
  const lo = C(urn ? 0xc9c08a : 0xd8d29a), mid = C(urn ? 0x4f7a5a : 0x5f8f4a), hi = C(urn ? 0x7fa67a : 0x93b85a), dk = C(urn ? 0x274638 : 0x33552c);
  const warts = (p: THREE.Vector3, c: THREE.Color) => {
    c.lerp(hi, smoothstep(0.36, 0.5, p.y) * 0.6);
    if (p.y > 0.24 && hash3(Math.floor(p.x * 13), Math.floor(p.y * 13), Math.floor(p.z * 13), 9) > 0.68) c.lerp(dk, 0.65);
  };
  const body = sculpt(ball(0.32, 4, 1.02, 0.74, 1.12), (p) => {
    p.x *= 1 - 0.22 * smoothstep(0.02, -0.36, p.z);
    p.y += 0.05 * smoothstep(-0.1, 0.3, p.z);
    if (p.y < -0.1) p.y = -0.1 + (p.y + 0.1) * 0.5;
    p.multiplyScalar(1 + (fbm3(p.x * 9, p.y * 9, p.z * 9, 2, 5) - 0.5) * 0.09);
  });
  rig.add(skin, grad(at(body, 0, 0.27, -0.03), lo, mid, 0.14, 0.31, (p, _n, c) => warts(p, c)), 'body');
  const head = sculpt(ball(0.25, 3, 1.14, 0.62, 0.92), (p) => { p.z += 0.03 * smoothstep(0.05, -0.05, Math.abs(p.y)); });
  rig.add(skin, grad(at(head, 0, 0.33, 0.24), lo, mid, 0.27, 0.34, (p, _n, c) => { warts(p, c); if (p.z > 0.24 && Math.abs(p.y - 0.305) < 0.014) c.multiplyScalar(0.35); }), 'head');
  rig.add(skin, solid(at(ball(0.17, 2, 1.15, 0.7, 0.8), 0, 0.2, 0.26), lo), 'throat');
  const eye = glowMat(0xffb040, 0.7);
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    rig.add(skin, solid(at(ball(0.085, 2), s * 0.15, 0.46, 0.25), hi), 'head');
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 9), eye);
    rig.attach('head', e, s * 0.175, 0.475, 0.3);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({ color: 0x120e08, roughness: 0.2 }));
    pupil.scale.set(1.3, 0.6, 0.6);
    rig.attach('head', pupil, s * 0.19, 0.48, 0.343);
    rig.add(skin, grad(limb([[s * 0.2, 0.2, -0.18], [s * 0.38, 0.24, -0.06], [s * 0.47, 0.13, 0.04]], [0.13, 0.115, 0.07], 8), lo, mid, 0.08, 0.2, (p, _n, c) => warts(p, c)), 'leg' + n);
    rig.add(skin, grad(limb([[s * 0.47, 0.13, 0.04], [s * 0.4, 0.07, -0.14], [s * 0.34, 0.035, -0.24]], [0.07, 0.058, 0.045], 7), lo, mid, 0.03, 0.12), 'shin' + n);
    rig.add(skin, grad(limb([[s * 0.19, 0.22, 0.2], [s * 0.28, 0.12, 0.3], [s * 0.26, 0.03, 0.38]], [0.072, 0.058, 0.045], 7), lo, mid, 0.03, 0.18), 'arm' + n);
    for (const t of [-0.5, 0, 0.5]) {
      rig.add(skin, solid(at(ball(0.038, 1, 0.75, 0.42, 1.9), s * (0.27 + t * 0.09), 0.018, 0.44, 0, t * 0.7, 0), hi), 'arm' + n);
      rig.add(skin, solid(at(ball(0.045, 1, 0.75, 0.4, 2.1), s * (0.38 + t * 0.12), 0.018, -0.2, 0, t * 0.7 + s * 0.3, 0), hi), 'shin' + n);
    }
  }
  if (urn) {
    const jar = lathe([[0, 0], [0.13, 0], [0.22, 0.1], [0.235, 0.2], [0.18, 0.32], [0.1, 0.37], [0.1, 0.41], [0.135, 0.44], [0.12, 0.45], [0.07, 0.4], [0, 0.38]], 18, 0.008, 4);
    paint(jar, (p, n, c) => c.copy(C(0xb06a42, 1.3)).lerp(C(0xe0b070, 1.2), Math.abs(p.y - 0.24) < 0.022 ? 0.8 : 0).multiplyScalar(0.7 + 0.3 * sat(n.y * 0.6 + 0.5)));
    rig.add(clay, at(jar, 0, 0.44, -0.14, -0.22), 'body');
    const rope = new THREE.TorusGeometry(0.3, 0.018, 6, 24);
    rope.rotateY(Math.PI / 2);
    rig.add(clay, solid(at(rope, 0, 0.36, -0.1, 0.1), C(0xcbb27a)), 'body');
    const oil = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 7), glowMat(0xffd070, 1.6));
    rig.attach('body', oil, 0, 0.83, -0.23);
  }
  const group = rig.build(0.8), B = rig.b, sd = Math.random() * 9;
  return new Creature(group, 0.36, 0.6, ({ dt, time, state, stateT }) => {
    const a = kd(20, dt), t = sat(stateT);
    let y = Math.sin(time * 2.1 + sd) * 0.006, pitch = 0, ext = 0, sq = 1, th = 1 + Math.max(0, Math.sin(time * 4 + sd)) * 0.12, tremble = 0, glow = 0.7, lid = 0;
    switch (state) {
      case 'spawn': y = -0.5 * (1 - ease(t)); break;
      case 'windup': sq = 1 - 0.3 * ease(seg(t, 0, 0.6)); y -= 0.07 * ease(seg(t, 0, 0.6)); tremble = Math.sin(time * 52) * 0.03 * t; pitch = -0.18 * t; glow = 0.8 + 3.4 * t; th = 1.3; break;
      case 'leap': case 'hop': ext = bump(t, -0.1, 0.8); pitch = -0.55 * bump(t, -0.2, 0.55) + 0.45 * bump(t, 0.5, 1.05); sq = 1 + 0.12 * bump(t, 0, 0.9); glow = 2.4; break;
      case 'rest': sq = 0.74 + Math.sin(time * 7) * 0.05; y = -0.09; pitch = 0.06; th = 1.25 + Math.sin(time * 7) * 0.22; glow = 0.15; lid = 1; break;
      case 'hurt': sq = 1 - 0.2 * bump(t, 0, 0.7); tremble = Math.sin(t * 34) * 0.16 * (1 - t); glow = 0.2; break;
      case 'die': { const f = ease(seg(t, 0, 0.5)); y = -0.12 * f - 0.4 * seg(t, 0.6, 1); sq = 1 - 0.4 * f; glow = 0; lid = 1; break; }
    }
    posTo(B.body, 0, y, 0, kd(34, dt));
    rotTo(B.body, pitch, tremble, 0, a);
    sclTo(B.body, 1 + (1 - sq) * 0.35, sq, 1 + (1 - sq) * 0.25, a);
    rotTo(B.head, lid * 0.2, 0, 0, a);
    sclTo(B.throat, th, th, th, a);
    for (const [n, s] of [['L', 1], ['R', -1]] as const) {
      rotTo(B['leg' + n], ext * 0.5, s * ext * 1.25, 0, a);
      rotTo(B['shin' + n], 0, -s * ext * 2.1, 0, a);
      rotTo(B['arm' + n], -ext * 1.1, 0, s * lid * 0.5, a);
    }
    eye.emissiveIntensity += (glow - eye.emissiveIntensity) * a;
  }, [skin, clay]);
}

const SEQ: Parameters<typeof poses>[1] = [['idle', 1], ['windup', 1, 0, true], ['leap', 1, 0, true], ['rest', 2], ['hurt', 1, 0, true], ['die', 1, 0, true]];
export const DEV: Record<string, () => THREE.Object3D> = {
  frogs: poses(() => createMireFrog(), SEQ, 1.3, 3),
  urnfrogs: poses(() => createMireFrog(true), SEQ, 1.3, 3),
};
