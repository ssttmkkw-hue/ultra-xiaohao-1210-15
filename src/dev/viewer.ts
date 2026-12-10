// Asset viewer for art iteration: shows one generator under the real game lighting, camera and post FX.
//   /dev.html?asset=<module>:<name>&dist=14&pitch=52&yaw=0&ty=1
// Every asset module may export `DEV: Record<string, () => THREE.Object3D | Built>`.
import * as THREE from 'three';
import { Stage, QUALITY } from '../render/stage';
import { textures } from '../art/textures';
import { mats, G, surfMat } from '../art/materials';
import { CAMERA } from '../art/style';
import type { Built } from '../world/types';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const T = textures();
mats();
const stage = new Stage(canvas, QUALITY.high);
stage.resize();
window.addEventListener('resize', () => stage.resize());

// simple ground so assets sit on something
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60, 1, 1).rotateX(-Math.PI / 2), surfMat({ tex: T.grass, scale: 0.21, rough: 0.95, bump: 1.5 }));
ground.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(4 * 3).fill(1), 3));
ground.geometry.setAttribute('aux', new THREE.BufferAttribute(new Float32Array(4 * 2), 2));
ground.receiveShadow = true;
if (params.get('ground') !== '0') stage.scene.add(ground);

const modules = import.meta.glob(['../world/*.ts', '../game/*.ts']) as Record<string, () => Promise<any>>;
const [modName, assetName] = (params.get('asset') || '').split(':');
let update: ((t: number, dt: number) => void) | undefined;

async function load() {
  const key = Object.keys(modules).find((k) => k.endsWith(`/${modName}.ts`));
  if (!key) { console.error('module not found', modName, Object.keys(modules)); return; }
  const mod = await modules[key]();
  const fn = mod.DEV?.[assetName];
  if (!fn) { console.error('asset not found', assetName, Object.keys(mod.DEV || {})); return; }
  const res = fn() as THREE.Object3D | Built;
  const obj = (res as Built).group ?? (res as THREE.Object3D);
  update = (res as Built).update ?? (obj.userData.update as typeof update);
  obj.rotation.y += THREE.MathUtils.degToRad(+(params.get('rot') || 0));
  stage.scene.add(obj);
  for (const l of (res as Built).lights ?? []) {
    const pl = new THREE.PointLight(l.color, l.intensity, l.distance, 1.6);
    pl.position.copy(l.pos);
    obj.add(pl);
  }
}

const dist = +(params.get('dist') || 16);
const pitch = THREE.MathUtils.degToRad(+(params.get('pitch') || 52));
const yaw = THREE.MathUtils.degToRad(+(params.get('yaw') || 0));
const target = new THREE.Vector3(+(params.get('tx') || 0), +(params.get('ty') || 1), +(params.get('tz') || 0));
stage.camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
stage.camera.lookAt(target);
stage.shadowFocus.copy(target);
stage.shadowExtent = Math.max(8, dist * 0.7);
stage.post.focus = dist;
stage.post.params.tilt = 0;
stage.post.params.cloud = 0;
void CAMERA;

let last = performance.now(), frames = 0;
const freeze = params.get('t');
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (freeze !== null) G.uTime.value = +freeze;
  update?.(G.uTime.value, dt);
  stage.render(freeze !== null ? 0 : dt);
  frames++;
  if (frames === 4) (window as any).__ready = true;
  requestAnimationFrame(loop);
}
load().then(() => requestAnimationFrame(loop));
(window as any).__stats = () => ({ calls: stage.renderer.info.render.calls, tris: stage.renderer.info.render.triangles });
