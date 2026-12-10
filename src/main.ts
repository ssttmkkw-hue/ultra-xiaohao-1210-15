import * as THREE from 'three';
import { Stage, QUALITY, QualityName } from './render/stage';
import { textures } from './art/textures';
import { mats } from './art/materials';
import { CAMERA } from './art/style';
import { buildTerrain } from './world/terrain';
import { heightAt } from './world/layout';
import { Grass } from './world/grass';
import { buildNature } from './world/nature';
import { buildWater, buildWaterfall } from './world/water';
import { SPOT } from './world/layout';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const qn = (params.get('q') as QualityName) || 'high';
textures();
mats();
const stage = new Stage(canvas, QUALITY[qn] ?? QUALITY.high);
stage.resize();
window.addEventListener('resize', () => stage.resize());

const nature = buildNature();
stage.scene.add(nature.group);
stage.scene.add(buildTerrain());
stage.scene.add(buildWater());
stage.scene.add(buildWaterfall(SPOT.waterfall.x, -23.4, -20.6, 2.8));
const grass = new Grass();
grass.setDensity(stage.quality.grass);
stage.scene.add(grass.group);
console.log('grass tufts', grass.total);

const view = (params.get('view') || '0,16,30').split(',').map(Number);
const target = new THREE.Vector3(view[0], heightAt(view[0], view[1]), view[1]);
const dist = view[2] || CAMERA.distance;
const pitch = params.get('pitch') ? THREE.MathUtils.degToRad(+params.get('pitch')!) : CAMERA.pitch;
stage.camera.position.set(target.x, target.y + Math.sin(pitch) * dist, target.z + Math.cos(pitch) * dist);
stage.camera.lookAt(target);
stage.shadowFocus.copy(target);
stage.post.focus = dist;

const maxFrames = +(params.get('frames') || 0);
if (maxFrames) (window as any).__done = false;
let last = performance.now();
let frames = 0;
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  stage.render(dt);
  frames++;
  if (frames === 3) (window as any).__ready = true;
  if (maxFrames && frames >= maxFrames) { (window as any).__done = true; return; }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
(window as any).__stats = () => ({ calls: stage.renderer.info.render.calls, tris: stage.renderer.info.render.triangles, frames });
