// Fixed-angle diorama camera: smooth follow with look-ahead, per-zone framing, cinematic focus shots,
// trauma-based shake. Also feeds the shadow rig, depth-of-field focus and the foliage see-through cut-out.
import * as THREE from 'three';
import { CAMERA } from '../art/style';
import { G } from '../art/materials';
import type { Stage } from '../render/stage';
import { clamp, lerp } from '../core/noise';
import { Zone } from '../world/layout';

const ZONE_DIST: Record<Zone, number> = { village: 25, forest: 25.5, lake: 29, ruins: 28, meadow: 27, stream: 26, marsh: 27, bluff: 27.5 };

export interface Shot {
  target: THREE.Vector3;
  distance: number;
  /** seconds to blend in */
  ease: number;
  pitch?: number;
}

const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));

export class CameraRig {
  focus = new THREE.Vector3();
  distance = CAMERA.distance;
  pitch = CAMERA.pitch;
  private look = new THREE.Vector3();
  private shot: Shot | null = null;
  private shotBlend = 0;
  private trauma = 0;
  private time = 0;
  private zoomBias = 0;
  /** camera never frames beyond these world limits */
  bounds = { minX: -46, maxX: 46, minZ: -46, maxZ: 47 };
  private _v = new THREE.Vector3();
  private _p = new THREE.Vector3();

  constructor(private stage: Stage) {}

  snap(target: THREE.Vector3, zone: Zone) {
    this.focus.copy(target);
    this.look.set(0, 0, 0);
    this.distance = ZONE_DIST[zone];
  }
  /** Start (or replace) a cinematic shot; pass null to return to the player. */
  setShot(s: Shot | null) {
    this.shot = s;
    if (s) this.shotEase = Math.max(0.01, s.ease);
  }
  private shotEase = 1;
  /** Hard cut to a shot (no easing) – title screen, debug views. */
  cut(s: Shot) {
    this.setShot(s);
    this.shotBlend = 1;
    this.focus.copy(s.target);
    this.look.set(0, 0, 0);
    this.distance = s.distance;
    this.pitch = s.pitch ?? CAMERA.pitch;
  }
  shake(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }
  setZoomBias(b: number) {
    this.zoomBias = b;
  }

  update(dt: number, target: THREE.Vector3, velocity: THREE.Vector3, zone: Zone) {
    this.time += dt;
    const cam = this.stage.camera;
    // look-ahead in the direction of travel (stronger sideways than vertically on screen)
    const la = CAMERA.lookAhead;
    this.look.x = damp(this.look.x, clamp(velocity.x * 0.42, -la, la), 2.2, dt);
    this.look.z = damp(this.look.z, clamp(velocity.z * 0.34, -la, la), 2.2, dt);
    const want = this._v.copy(target).add(this.look);
    want.x = clamp(want.x, this.bounds.minX, this.bounds.maxX);
    want.z = clamp(want.z, this.bounds.minZ, this.bounds.maxZ);

    let wantDist = ZONE_DIST[zone] + this.zoomBias;
    let wantPitch = CAMERA.pitch;
    this.shotBlend = damp(this.shotBlend, this.shot ? 1 : 0, 3.2 / this.shotEase, dt);
    if (this.shotBlend > 0.001) {
      const s = this.shot;
      if (s) {
        this.shotTarget.copy(s.target);
        this.shotDist = s.distance;
        this.shotPitch = s.pitch ?? CAMERA.pitch;
      }
      const b = this.shotBlend * this.shotBlend * (3 - 2 * this.shotBlend);
      want.lerp(this.shotTarget, b);
      wantDist = lerp(wantDist, this.shotDist, b);
      wantPitch = lerp(wantPitch, this.shotPitch, b);
    }
    // critically damped follow – snappy horizontally, softer vertically so slopes don't bob the frame
    this.focus.x = damp(this.focus.x, want.x, 5.2, dt);
    this.focus.z = damp(this.focus.z, want.z, 5.2, dt);
    this.focus.y = damp(this.focus.y, want.y, 2.4, dt);
    this.distance = damp(this.distance, wantDist, 1.4, dt);
    this.pitch = damp(this.pitch, wantPitch, 2.0, dt);

    const d = this.distance;
    // responsive framing: portrait / narrow screens pull back a little
    const aspect = cam.aspect;
    const dAdj = d * (aspect < 1.5 ? lerp(1.35, 1.0, clamp((aspect - 0.6) / 0.9)) : 1);
    cam.position.set(this.focus.x, this.focus.y + Math.sin(this.pitch) * dAdj, this.focus.z + Math.cos(this.pitch) * dAdj);
    this._p.copy(this.focus);
    this._p.y += 0.6;
    cam.lookAt(this._p);
    // shake
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = this.time * 38;
      cam.position.x += Math.sin(t * 1.1) * 0.22 * s;
      cam.position.y += Math.sin(t * 1.7 + 1) * 0.16 * s;
      cam.rotation.z += Math.sin(t * 1.3 + 2) * 0.012 * s;
    }
    cam.updateMatrixWorld();

    this.stage.shadowFocus.set(this.focus.x, this.focus.y, this.focus.z - 3.5);
    this.stage.shadowExtent = dAdj * 0.86;
    this.stage.post.focus = dAdj;

    // player screen position for the foliage cut-out
    const sz = this.stage.post.size;
    this._p.copy(target);
    this._p.y += 0.6;
    this._p.project(cam);
    G.uPlayerScreen.value.set((this._p.x * 0.5 + 0.5) * sz.x, (this._p.y * 0.5 + 0.5) * sz.y, this._p.z * 0.5 + 0.5, sz.y * 0.085);
  }
  private shotTarget = new THREE.Vector3();
  private shotDist = 30;
  private shotPitch = CAMERA.pitch;

  /** Convert screen-space stick input into a world-space direction (camera is yaw-fixed, so trivial). */
  static toWorld(mx: number, my: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(mx, 0, -my);
  }
}
