import * as THREE from 'three';

/** Static collision primitives in world (or prop-local) XZ space. */
export type Collider =
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'box'; x: number; z: number; hw: number; hd: number; rot: number };

export interface PointLightDef {
  pos: THREE.Vector3;
  color: number;
  intensity: number;
  distance: number;
  /** only lit after the spring is restored / at dusk */
  restoreOnly?: boolean;
}

/** Result of a prop / building generator. Local space: origin on the ground, +Z is the front. */
export interface Built {
  group: THREE.Group;
  colliders: Collider[];
  lights?: PointLightDef[];
  /** local positions where chimney smoke should spawn */
  smoke?: THREE.Vector3[];
  /** per-frame animation hook (water wheels, flags, ...) */
  update?: (time: number, dt: number) => void;
  /** named local anchor points (door, sign, ...) */
  anchors?: Record<string, THREE.Vector3>;
  /** footprint half extents for baked ground occlusion */
  footprint?: { hw: number; hd: number };
}
