// The art bible in code: one place for palette, light direction and camera feel.
// Every asset generator pulls its colours from here so the world stays unified.
import * as THREE from 'three';

/** Direction TO the sun. Late-morning light from the west/south-west → form-revealing side light. */
export const SUN_DIR = new THREE.Vector3(-0.62, 0.72, 0.32).normalize();

export const PAL = {
  // light
  sun: 0xfff0d2,
  skyFill: 0x9fc4ff,
  groundBounce: 0x8f8a5a,
  // vegetation
  grassLush: 0x6a9a3c,
  grassSun: 0xa7ba4e,
  grassDeep: 0x3d6a36,
  grassDry: 0xb2a352,
  oakDark: 0x2f5a2a,
  oakMid: 0x4f8232,
  oakLight: 0x94b548,
  pineDark: 0x24493c,
  pineLight: 0x4f8262,
  birchLeaf: 0xa8bf52,
  birchGold: 0xdcc65a,
  blossom: 0xf0b4c2,
  blossomDeep: 0xd9869e,
  willow: 0x8fae56,
  moss: 0x6f8f3c,
  mossDeep: 0x48682f,
  // earth
  dirt: 0x8c6a49,
  pathLight: 0xb89c74,
  mud: 0x5c4834,
  sand: 0xcdb98c,
  // stone
  rock: 0x8f897d,
  rockWarm: 0xa59a84,
  rockCool: 0x6c727a,
  ruin: 0x97a096,
  ruinDark: 0x55605e,
  // wood
  beam: 0x5b4130,
  plank: 0x9a7450,
  woodGrey: 0x8b7c69,
  woodRed: 0x7c4a32,
  // architecture
  plaster: 0xeadfc6,
  roofRust: 0xa5583e,
  roofTeal: 0x4c6f74,
  roofOchre: 0xb98a3c,
  roofPlum: 0x6e4a5c,
  // water
  waterShallow: 0x7fd6c4,
  waterDeep: 0x1c5c68,
  // accents
  lantern: 0xffc56e,
  rune: 0x7ff0d0,
  heroCape: 0xd6a23a,
  heroTunic: 0x2f7c80,
  heroScarf: 0xd4543a,
} as const;

export const CAMERA = {
  fov: 20,
  pitch: THREE.MathUtils.degToRad(52), // angle below horizontal
  distance: 30,
  lookAhead: 1.6,
};
