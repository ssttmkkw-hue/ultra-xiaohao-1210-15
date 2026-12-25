// Stoneback beetle: a boulder-shelled bruiser of the open ground. Its slate wing-cases shrug off anything that
// comes from the front; bait the charge into a rock (or slip behind it) and it ends up on its back, legs in the air.
import * as THREE from 'three';
import { Creature, Rig, TAU, C, ease, sat, kd, bump, seg, poses, rotTo, posTo, sclTo, sculpt, ball, at, limb, grad, solid, glowMat } from './creatures';
import { merge, paint, softBox, wobble } from '../core/geo';
import { Rng, fbm3, smoothstep, lerp } from '../core/noise';
import { surfMat } from '../art/materials';
import { textures } from '../art/textures';

/**
 * ≈1.25 m long, 0.75 m tall, faces +Z.
 * Looping (stateT seconds): 'idle', 'walk' / 'charge' (gait from speed), 'dazed' (on its back, kicking).
 * One-shot (0..1): 'windup' (rears back, scrapes), 'recover' (rolls upright again), 'hurt', 'die'.
 */
export function createBeetle(): Creature {
  const T = textures();
  const rng = new Rng(3131);
  const rig = new Rig();
  const stone = surfMat({ tex: T.ruin, scale: 0.9, rough: 0.9, roughVar: 0.3, bump: 2.0, moss: 0.2, mossColor: 0x5f8040, envIntensity: 0.4 });
  const chitin = surfMat({ tex: T.plaster, scale: 2.4, rough: 0.55, roughVar: 0.35, bump: 1.0, envIntensity: 0.6, side: THREE.DoubleSide });
  rig.bone('body', null, 0, 0.36, 0);
  rig.bone('shell', 'body', 0, 0.42, -0.1);
  rig.bone('head', 'body', 0, 0.32, 0.46);
  const LEGS: Array<[string, number, number]> = [];
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
    const n = (s > 0 ? 'l' : 'r') + i, z = 0.3 - i * 0.3;
    LEGS.push([n, s, i]);
    rig.bone(n, 'body', s * 0.3, 0.3, z);
    rig.bone(n + 'k', n, s * 0.54, 0.36, z + (1 - i) * 0.08);
  }
  const dark = C(0x2e2a2c, 1.1), brown = C(0x5a4236, 1.1), tan = C(0x9a7a56, 1.1), slate = C(0xb9b8b0, 1.35), slateD = C(0x7a8088, 1.2), warm = C(0xd2bf9a, 1.35);

  // underbelly with segment grooves
  const belly = sculpt(ball(0.4, 3, 0.9, 0.52, 1.28), (p) => { p.y += Math.sin(p.z * 26) * 0.008 * smoothstep(0.05, -0.1, p.y); });
  at(belly, 0, 0.32, -0.04);
  grad(belly, tan, brown, 0.1, 0.36, (p, _n, c) => { c.multiplyScalar(0.86 + 0.14 * Math.sin(p.z * 26)); });
  rig.add(chitin, belly, 'body');

  // wing cases: one boulder split by a seam, faceted into slabs
  const shell = sculpt(ball(0.52, 4, 0.98, 0.9, 1.22), (p) => {
    const a = Math.atan2(p.x, p.y);
    const ridge = Math.abs(Math.sin(a * 2.5 + 0.2)) ;
    const slabs = Math.floor((p.z + 0.7) / 0.27);
    const lip = ((p.z + 0.7) / 0.27) % 1;
    const k = 1 + 0.05 * ridge + 0.055 * smoothstep(0.55, 1, lip) + (fbm3(p.x * 3, p.y * 3, slabs * 3.1, 2, 4) - 0.5) * 0.2;
    p.multiplyScalar(k);
    p.y -= 0.05 * Math.exp(-(p.x * p.x) / 0.0012); // central seam
    if (p.y < -0.02) p.y = -0.02 + (p.y + 0.02) * 0.16;
    p.z -= 0.02;
  });
  at(shell, 0, 0.4, -0.1);
  paint(shell, (p, n, c) => {
    const f = fbm3(p.x * 4, p.y * 4, p.z * 4, 3, 12);
    c.copy(slate).lerp(warm, smoothstep(0.45, 0.7, f)).lerp(slateD, smoothstep(0.62, 0.42, p.y) * 0.7);
    c.multiplyScalar((0.72 + 0.28 * sat(n.y * 0.7 + 0.5)) * (Math.abs(p.x) < 0.02 ? 0.5 : 1));
  });
  rig.add(stone, shell, 'shell');
  // loose slabs riding on the back
  for (const [x, y, z, w, d, ry, rz] of [[0.23, 0.78, -0.12, 0.3, 0.34, 0.3, -0.5], [-0.24, 0.77, 0.1, 0.28, 0.3, -0.2, 0.52], [-0.2, 0.74, -0.38, 0.26, 0.28, 0.5, 0.42], [0.13, 0.84, 0.17, 0.2, 0.22, 0.7, -0.22]] as const) {
    const g = softBox(w * 1.15, 0.17, d * 1.15, 0.035, 2);
    wobble(g, 0.02, 4, x * 10);
    paint(g, slate.clone().lerp(warm, rng.next()).multiplyScalar(rng.range(1.0, 1.2)));
    rig.add(stone, at(g, x, y, z, 0.05, ry, rz), 'shell');
  }

  // head: blunt plate with a forked horn
  const head = sculpt(ball(0.2, 3, 1.15, 0.8, 0.95), (p) => { p.y -= 0.05 * smoothstep(0, 0.2, p.z); });
  at(head, 0, 0.31, 0.56);
  grad(head, dark, brown, 0.18, 0.42);
  rig.add(chitin, head, 'head');
  const plate = sculpt(ball(0.21, 3, 1.2, 0.5, 0.9), (p) => { if (p.y < 0) p.y *= 0.3; p.multiplyScalar(1 + (fbm3(p.x * 8, p.y * 8, p.z * 8, 2, 3) - 0.5) * 0.16); });
  at(plate, 0, 0.4, 0.55, 0.28);
  paint(plate, (p, n, c) => c.copy(slateD).lerp(slate, sat(n.y) * 0.8).multiplyScalar(0.9));
  rig.add(stone, plate, 'head');
  const horn = [limb([[0, 0.42, 0.68], [0, 0.5, 0.86], [0, 0.63, 0.98]], [0.075, 0.056, 0.042], 8)];
  for (const s of [1, -1]) horn.push(limb([[0, 0.61, 0.965], [s * 0.07, 0.7, 1.0], [s * 0.15, 0.8, 0.98]], [0.04, 0.032, 0.012], 7));
  const hornG = merge(horn);
  grad(hornG, slateD, warm, 0.45, 0.8);
  rig.add(stone, hornG, 'head');
  for (const s of [1, -1]) {
    rig.add(chitin, grad(limb([[s * 0.09, 0.24, 0.68], [s * 0.15, 0.21, 0.79], [s * 0.06, 0.2, 0.85]], [0.036, 0.03, 0.01], 6), dark, brown, 0.18, 0.26), 'head');
    rig.add(chitin, solid(limb([[s * 0.12, 0.36, 0.7], [s * 0.24, 0.42, 0.84], [s * 0.36, 0.4, 0.9]], [0.013, 0.01, 0.006], 4), dark), 'head');
  }

  // six stout legs
  for (const [n, s, i] of LEGS) {
    const z = 0.3 - i * 0.3, dz = (1 - i) * 0.08;
    rig.add(chitin, grad(limb([[s * 0.24, 0.28, z], [s * 0.42, 0.4, z + dz * 0.6], [s * 0.54, 0.36, z + dz]], [0.062, 0.058, 0.044], 7), dark, brown, 0.25, 0.42), n);
    rig.add(chitin, grad(limb([[s * 0.54, 0.36, z + dz], [s * 0.6, 0.18, z + dz * 1.6], [s * 0.6, 0.02, z + dz * 1.8], [s * 0.63, 0.012, z + dz * 1.8 + 0.07]], [0.046, 0.036, 0.024, 0.012], 7), dark, brown, 0, 0.36), n + 'k');
  }
  const group = rig.build(0.95);
  const eyeMat = glowMat(0xffa030, 2.2);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), eyeMat);
    e.scale.set(1, 0.8, 0.8);
    rig.attach('head', e, s * 0.135, 0.325, 0.715);
  }
  // star-iron crystals growing out of the tail: the soft spot, and what the smith is after
  const oreMat = new THREE.MeshStandardMaterial({ color: 0x9fc6e8, emissive: 0x4f9cff, emissiveIntensity: 0.9, roughness: 0.18, metalness: 0.5, flatShading: true, envMapIntensity: 1.4 });
  for (const [x, y, z, h, rx, rz] of [[0, 0.62, -0.68, 0.36, -0.85, 0], [0.12, 0.54, -0.68, 0.25, -1.05, -0.4], [-0.12, 0.52, -0.69, 0.28, -1.0, 0.45], [0.05, 0.44, -0.72, 0.18, -1.35, -0.15]] as const) {
    const g = new THREE.CylinderGeometry(h * 0.1, h * 0.24, h * 0.7, 6);
    const tip = new THREE.ConeGeometry(h * 0.1, h * 0.2, 6);
    const m = new THREE.Mesh(g, oreMat), t = new THREE.Mesh(tip, oreMat);
    t.position.y = h * 0.45;
    m.add(t);
    m.castShadow = true;
    rig.attach('shell', m, x, y, z);
    m.rotation.set(rx, 0, rz);
  }

  const B = rig.b;
  let phase = rng.range(0, 1);
  const seed = Math.random() * 10;
  return new Creature(group, 0.55, 0.85, ({ dt, time, speed, state, stateT }) => {
    const a = kd(16, dt), t = sat(stateT);
    phase = (phase + dt * (0.5 + speed * 0.62)) % 1;
    const moving = speed > 0.08 && state !== 'dazed';
    const br = Math.sin(time * 1.7 + seed);
    let y = br * 0.008, pitch = 0, roll = 0, yaw = 0, headX = br * 0.03, headY = Math.sin(time * 0.6 + seed) * 0.12, shellY = 1, glow = 2.0, kick = 0, squash = 1, legSpread = 0;
    if (moving) { y += Math.abs(Math.sin(phase * TAU * 2)) * 0.02; roll = Math.sin(phase * TAU) * 0.04; }
    switch (state) {
      case 'windup': {
        const e = ease(t);
        pitch = -0.2 * e; y -= 0.07 * e; headX = 0.42 * e; headY = 0;
        yaw = Math.sin(time * 46) * 0.03 * e;
        shellY = 1 + 0.07 * e;
        glow = 2 + 7 * e;
        break;
      }
      case 'charge': pitch = 0.09; headX = 0.3; headY = 0; glow = 8; y += 0.02; break;
      case 'dazed': {
        const f = ease(seg(stateT, 0, 0.32));
        roll = Math.PI * f; y += Math.sin(f * Math.PI) * 0.42 + 0.2 * f + Math.abs(Math.sin(time * 5)) * 0.015;
        kick = f; yaw = Math.sin(time * 3.1) * 0.1; headX = -0.25 + Math.sin(time * 9) * 0.12;
        glow = 0.6;
        break;
      }
      case 'recover': {
        const f = 1 - ease(t);
        roll = Math.PI * f; y += Math.sin(f * Math.PI) * 0.45 + 0.2 * f; kick = f * 0.6;
        break;
      }
      case 'hurt': pitch = -0.12 * bump(t, 0, 0.8); yaw = Math.sin(t * 30) * 0.14 * (1 - t); squash = 1 - 0.1 * bump(t, 0, 0.5); glow = 0.8; break;
      case 'die': {
        const f = ease(seg(t, 0, 0.45));
        roll = Math.PI * f; y += Math.sin(f * Math.PI) * 0.55 + 0.2 * f;
        kick = f * (1 - seg(t, 0.5, 0.9)); legSpread = -0.8 * seg(t, 0.6, 1);
        glow = 2 * (1 - t);
        break;
      }
    }
    posTo(B.body, 0, y, 0, kd(26, dt));
    // roll must track exactly (no damping) or the flip would cut the corner
    B.body.rotation.x += (pitch - B.body.rotation.x) * a;
    B.body.rotation.y += (yaw - B.body.rotation.y) * a;
    B.body.rotation.z += (roll - B.body.rotation.z) * kd(34, dt);
    sclTo(B.body, 1, squash, 1, a);
    sclTo(B.shell, shellY, shellY, shellY, a);
    rotTo(B.head, headX, headY, 0, a);
    for (const [n, s, i] of LEGS) {
      const ph = (phase + ((i + (s > 0 ? 0 : 1)) % 2) * 0.5) * TAU;
      const amp = moving ? Math.min(1, 0.45 + speed * 0.09) : 0;
      const wig = kick * Math.sin(time * 15 + i * 2.1 + s) * 0.55;
      const swing = Math.sin(ph) * 0.42 * amp, lift = Math.max(0, Math.cos(ph)) * 0.36 * amp;
      rotTo(B[n], wig * 0.5, -s * swing + wig, s * (lift + kick * 0.35 + legSpread), kd(30, dt));
      rotTo(B[n + 'k'], 0, 0, s * (-lift * 0.7 + wig * 0.8 + legSpread), kd(30, dt));
    }
    eyeMat.emissiveIntensity += (glow - eyeMat.emissiveIntensity) * kd(14, dt);
    oreMat.emissiveIntensity = lerp(0.7, 1.3, Math.sin(time * 2.2 + seed) * 0.5 + 0.5) + (state === 'dazed' ? 1.2 : 0);
  }, [stone, chitin]);
}

export const DEV: Record<string, () => THREE.Object3D> = {
  beetlePoses: poses(createBeetle, [['idle', 1], ['charge', 1, 7], ['windup', 1, 0, true], ['dazed', 3], ['hurt', 1, 0, true], ['die', 1, 0, true]], 1.7, 3),
};
