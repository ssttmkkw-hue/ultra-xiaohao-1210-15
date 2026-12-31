// Side content layered over the main quest: echo stones and the wind blade, three village errands, fishing on the
// lake, resting to move the day along, and everything that has to be remembered between visits.
import * as THREE from 'three';
import type { Game } from './game';
import type { Foe } from './actors';
import type { DialogLine, JournalData } from '../ui/ui';
import type { Swing } from './ctx';
import { inArc } from './ctx';
import { createChick, Creature } from './creatures';
import { FISH, ECHOES, ECHO_NOTES, TIME_NAMES, HERBS_NEEDED, ORE_NEEDED, HONE_COST, TimeOfDay, fishSvg } from './content';
import { heightAt, waterDepthAt, WATER, SITES, SPOT, CHICK_SPOTS } from '../world/layout';
import { addRipple } from '../world/water';
import { mats } from '../art/materials';
import { textures } from '../art/textures';
import { Batch, M4, lathe, paint, tube } from '../core/geo';
import { Rng, clamp, lerp } from '../core/noise';

export interface ExtrasSave {
  echoes: boolean[]; wind: boolean; hints: boolean; tod: TimeOfDay;
  herb: number; herbs: boolean[]; chick: number; chicks: boolean[]; ore: number; smith: number; rod: boolean; fish: number[]; fishDone: boolean;
}
type Vec = THREE.Vector3;
const angTo = (from: Vec, to: Vec) => Math.atan2(to.x - from.x, to.z - from.z);

// ---------------------------------------------------------------- moonbell flower

function makeMoonbell(seed: number): { group: THREE.Group; setBloom(k: number): void } {
  const rng = new Rng(seed * 91 + 3);
  const M = mats();
  const group = new THREE.Group();
  const petal = new THREE.MeshStandardMaterial({ color: 0xcfe0ff, emissive: 0x7fa8ff, emissiveIntensity: 0, roughness: 0.6, side: THREE.DoubleSide });
  const stem = new Batch();
  const bells: THREE.Mesh[] = [];
  const bellGeo = lathe([[0.012, 0.0], [0.034, -0.012], [0.05, -0.045], [0.056, -0.085], [0.082, -0.112]], 10);
  for (let i = 0; i < 3; i++) {
    const a = rng.range(0, 6.28), lean = rng.range(0.1, 0.2), h = rng.range(0.38, 0.56);
    const x = Math.cos(a), z = Math.sin(a);
    const pts = [new THREE.Vector3(x * 0.03, 0, z * 0.03), new THREE.Vector3(x * lean * 0.5, h * 0.7, z * lean * 0.5), new THREE.Vector3(x * lean, h, z * lean), new THREE.Vector3(x * (lean + 0.09), h - 0.03, z * (lean + 0.09))];
    const g = tube(pts, [0.013, 0.011, 0.008, 0.006], { radial: 5 });
    paint(g, 0x5f8a56);
    stem.add(M.leaf ?? M.plant, g);
    for (const [t, s] of [[1, 1], [0.86, 0.78]] as const) {
      const b = new THREE.Mesh(bellGeo, petal);
      const p = pts[2].clone().lerp(pts[3], t === 1 ? 1 : 0).lerp(pts[1], t === 1 ? 0 : 0.35);
      b.position.copy(p);
      b.scale.setScalar(s * 1.15);
      b.castShadow = true;
      group.add(b);
      bells.push(b);
    }
  }
  group.add(...stem.build({ name: 'moonbell' }).children.slice());
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures().particle, color: 0x8fb4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.y = 0.42;
  halo.scale.setScalar(1.7);
  group.add(halo);
  return {
    group,
    setBloom(k) {
      petal.emissiveIntensity = k * 2.0;
      (halo.material as THREE.SpriteMaterial).opacity = k * 0.42;
      halo.visible = k > 0.01;
      for (const b of bells) b.scale.set(0.55 + k * 0.6, 1.0 + k * 0.15, 0.55 + k * 0.6);
    },
  };
}

// ---------------------------------------------------------------- wind blade

interface Wave { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; x: number; z: number; fx: number; fz: number; t: number; seen: Set<Foe>; id: number }
const WAVE_LIFE = 0.72;
function waveGeo(): THREE.BufferGeometry {
  // flat crescent, bulging toward +Z
  const P: number[] = [], U: number[] = [], I: number[] = [], N = 20;
  for (let i = 0; i <= N; i++) {
    const u = i / N, a = lerp(-1.15, 1.15, u), w = Math.sin(u * Math.PI);
    P.push(Math.sin(a) * 1.0, 0, Math.cos(a) * 1.0 - 0.75, Math.sin(a) * 0.9 * (1 - w * 0.1), 0, Math.cos(a) * (1 - 0.5 * w) - 0.75);
    U.push(u, 1, u, 0);
    if (i < N) { const k = i * 2; I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

// ---------------------------------------------------------------- fishing

type FishPhase = 'cast' | 'wait' | 'bite' | 'reel' | 'end';
interface Fishing {
  phase: FishPhase; t: number; dur: number; spot: Vec; float: Vec; from: Vec; def: number; size: number;
  zone: number; zv: number; mark: number; target: number; hop: number; prog: number; width: number; nibble: number; click: number;
}

const HERB_SPOTS: Array<[number, number]> = [[-23.5, 9.5], [-42.6, 42.6], [36.5, 11.0], [-13.0, -15.0], [8.5, 38.0]];
const BEETLE_SPOTS: Array<[number, number]> = [[42.0, -8.0], [45.0, 8.5], [-38.0, 2.0], [5.0, -4.5], [31.5, 46.0]];

export class Extras {
  s: ExtrasSave = {
    echoes: ECHOES.map(() => false), wind: false, hints: false, tod: 0,
    herb: 0, herbs: HERB_SPOTS.map(() => false), chick: 0, chicks: CHICK_SPOTS.map(() => false), ore: 0, smith: 0, rod: false, fish: FISH.map(() => 0), fishDone: false,
  };
  power = 0;
  private echoFx = ECHOES.map(() => ({ lit: 0, sw: 0, last: -1 }));
  private herbs: Array<{ pos: Vec; group: THREE.Group; setBloom(k: number): void; bloom: number }> = [];
  private chicks: Array<{ cr: Creature; pos: Vec; facing: number; follow: boolean; speed: number; peep: number; seed: number; lx: number; lz: number; stuck: number }> = [];
  private coop = new THREE.Vector3(-2.9, 0, 22.4);
  private waves: Wave[] = [];
  /** spent blades are kept so the shader is compiled only once */
  private spare: THREE.Mesh[] = [];
  private waveGeo = waveGeo();
  private waveFor = -1;
  private spots: Vec[] = [];
  private fishing: Fishing | null = null;
  private rod = new THREE.Group();
  private tip = new THREE.Object3D();
  private line: THREE.Line;
  private bobber: THREE.Group;
  private v = new THREE.Vector3();

  constructor(private g: Game) {
    const { root } = g;
    HERB_SPOTS.forEach(([x, z], i) => {
      const p = this.free(x, z);
      const m = makeMoonbell(i + 1);
      m.group.position.copy(p);
      root.add(m.group);
      m.setBloom(0);
      this.herbs.push({ pos: p, ...m, bloom: 0 });
    });
    CHICK_SPOTS.forEach(([x, z], i) => {
      const p = this.free(x, z), cr = createChick();
      cr.group.position.copy(p);
      cr.group.scale.setScalar(1.7);
      root.add(cr.group);
      this.chicks.push({ cr, pos: p, facing: i * 2, follow: false, speed: 0, peep: 1 + i, seed: i * 3.7, lx: 0, lz: 0, stuck: 0 });
    });
    for (const [x, z] of BEETLE_SPOTS) { const p = this.free(x, z, 0.7); g.enemies.beetle(p.x, p.z); }
    { const p = this.free(14.5, -30.5, 0.7); g.enemies.beetle(p.x, p.z); }
    this.buildTackle();
    this.bobber = this.buildBobber();
    root.add(this.bobber);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18 * 3), 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xe8ecdf, transparent: true, opacity: 0.55 }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    root.add(this.line);
    this.findFishingSpots();
  }

  /** nearest open ground to a wished-for position */
  private free(x: number, z: number, r = 0.4): Vec {
    const ph = this.g.physics;
    for (let d = 0; d < 6; d += 0.4) for (let k = 0, n = Math.max(1, Math.round(d * 6)); k < n; k++) {
      const a = (k / n) * 6.283, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (ph.walkable(px, pz) && waterDepthAt(px, pz) <= 0 && !ph.blocked(px, pz, r)) return new THREE.Vector3(px, heightAt(px, pz), pz);
    }
    return new THREE.Vector3(x, heightAt(x, z), z);
  }

  /** this villager's errand is under way and not ready to hand in: talking would only repeat it */
  waiting(key: string): boolean {
    const s = this.s, dew = this.g.player.dew;
    return (key === 'herbalist' && s.herb === 1 && this.herbCount < HERBS_NEEDED) || (key === 'child' && s.chick === 1 && this.chickCount < 3) || (key === 'smith' && s.smith === 1 && (s.ore < ORE_NEEDED || dew < HONE_COST));
  }
  /** a villager with an errand nobody has taken yet */
  hasNews(key: string): boolean {
    const s = this.s;
    return this.g.f.metElder && ((key === 'herbalist' && !s.herb) || (key === 'child' && !s.chick) || (key === 'smith' && !s.smith) || (key === 'fisher' && !s.rod));
  }

  // ================================================================ day & night
  get night() { return this.s.tod === 2; }
  private async rest(camp: boolean, at: Vec) {
    const g = this.g, p = g.player;
    if (g.enemies.threat(12) > 0) { await g.talk(g.say(undefined, '附近还有危险，现在坐不下来。')); return; }
    g.busy = true;
    p.locked = true;
    if (camp) p.face(SITES.camp.x, SITES.camp.y); else p.facing = 0;
    void at;
    p.pose = 'sit';
    p.poseT = 0;
    g.cam.setZoomBias(-5);
    void g.tween(0.7, (k) => { p.poseT = k; });
    await g.wait(1.3);
    await g.ui.fade(1, 0.9);
    this.setTime(((this.s.tod + 1) % 3) as TimeOfDay);
    p.health = Math.min(p.maxHealth, p.health + (camp ? 99 : 1));
    g.syncHud();
    g.rpg.rested();
    await g.wait(0.5);
    void g.ui.fade(0, 1.3);
    g.ui.showArea(...TIME_NAMES[this.s.tod]);
    await g.wait(1.2);
    p.pose = null;
    g.cam.setZoomBias(0);
    p.locked = false;
    g.busy = false;
    g.refreshMusic();
    if (this.night && this.s.herb === 1) g.ui.toast('月铃草开了', `${this.herbCount}/${HERBS_NEEDED}`);
    g.save();
  }
  setTime(t: TimeOfDay) {
    this.s.tod = t;
    this.g.setSky(t === 1 ? 1 : 0, t === 2 ? 1 : 0);
  }
  private get herbCount() { return this.s.herbs.filter(Boolean).length; }
  private get chickCount() { return this.s.chicks.filter(Boolean).length; }
  private get echoCount() { return this.s.echoes.filter(Boolean).length; }

  // ================================================================ interactions
  offers(offer: (pos: Vec, range: number, label: string, run: () => void | Promise<void>) => void) {
    const { g, s } = this;
    for (const r of g.world.rests) offer(r.pos, 1.45, '坐下歇息', () => this.rest(r.camp, r.pos));
    this.herbs.forEach((h, i) => { if (!s.herbs[i] && h.bloom > 0.8 && s.herb === 1) offer(h.pos, 1.4, '采下月铃草', () => this.pickHerb(i)); });
    if (s.chick === 1) this.chicks.forEach((c, i) => { if (!s.chicks[i] && !c.follow) offer(c.pos, 1.7, '招呼小鸡', () => { c.follow = true; g.audio.play('chick'); g.ui.toast('小鸡跟上来了，带它回村里的鸡舍'); }); });
    if (s.rod) for (const p of this.spots) offer(p, 1.6, '垂钓', () => this.startFishing(p));
  }
  private async pickHerb(i: number) {
    const { g, s } = this, h = this.herbs[i];
    g.player.face(h.pos.x, h.pos.z);
    g.player.act('interact', 0.6);
    s.herbs[i] = true;
    g.audio.play('pickup', { pitch: 0.8 });
    g.fx.burst('glow', h.pos.x, h.pos.y + 0.4, h.pos.z, 12, { color: 0x9cc0ff, speed: 1.3, up: 1.6, size: 0.13, life: 1.1 });
    g.ui.toast('月铃草', `${this.herbCount}/${HERBS_NEEDED}`);
    if (this.herbCount === HERBS_NEEDED) { g.audio.play('secret'); g.ui.toast('够了，带回去给苓吧'); }
    g.save();
  }

  /** Errand dialogue. Returns true when it took over the conversation. */
  async talk(key: string): Promise<boolean> {
    const { g, s } = this, npc = g.npcs[key], f = g.f, p = g.player;
    if (!f.metElder) return false;
    const say = (...t: string[]) => g.talk(g.say(npc.name, ...t), npc);
    if (key === 'herbalist') {
      if (s.herb === 0) {
        await say('你来得正好。我在配一服药，独独缺了月铃草。', '那花白天闭得紧紧的，只有月亮出来才肯开，开的时候会发一点蓝光。', `在长椅或者营火边坐一坐，天就黑了。帮我采 ${HERBS_NEEDED} 株回来，好吗？`);
        s.herb = 1;
        this.quest('苓的药方');
        return true;
      }
      if (s.herb === 1 && this.herbCount >= HERBS_NEEDED) {
        await say('就是它们……还带着月光的凉意。', '药配好了，第一碗该给你。');
        s.herb = 2;
        await g.itemGet('月铃药露', '生命上限 +1', () => { p.maxHealth++; p.health = p.maxHealth; });
        g.save();
        return true;
      }
      if (s.herb === 1) { await say(`月铃草采到 ${this.herbCount} 株了，还差 ${HERBS_NEEDED - this.herbCount} 株。`, this.night ? '趁着月亮还在，往林子里和水边找找蓝色的光。' : '现在是找不到的。等天黑吧，去长椅上坐一会儿。'); return true; }
    }
    if (key === 'child') {
      if (s.chick === 0) {
        await say('呜……我开门喂食的时候，三只小鸡跑出去了！', '一只往湖那边，一只往西边林子，还有一只过了桥……', '你看见它们就喊一声，它们会跟着你走的。把它们带回鸡舍好不好？');
        s.chick = 1;
        this.quest('走失的小鸡');
        return true;
      }
      if (s.chick === 1 && this.chickCount === 3) {
        await say('一、二、三……都回来啦！', '这个给你！是我自己编的网，露珠看见它就会自己跳进来。');
        s.chick = 2;
        await g.itemGet('露珠网', '远处的露珠也会朝你飞来', () => this.apply());
        g.save();
        return true;
      }
      if (s.chick === 1) { await say(`还有 ${3 - this.chickCount} 只没回来……`, '湖边、西边林子、桥那头，都找过了吗？'); return true; }
    }
    if (key === 'smith') {
      if (s.smith === 0) {
        await say('剑拿来我看看。……刃口还行，就是钢软了点。', '最近有种背着石头的甲虫，尾巴上长着星铁。正面砍它是砍不动的——引它撞上东西，它就翻过来了。', `带 ${ORE_NEEDED} 块星铁矿和 ${HONE_COST} 颗露珠来，我给你重新锻一遍。`);
        s.smith = 1;
        this.quest('星铁之刃');
        return true;
      }
      if (s.smith === 1 && s.ore >= ORE_NEEDED && p.dew >= HONE_COST) {
        await say('好矿！站远些，火星子不长眼。');
        s.smith = 2;
        s.ore -= ORE_NEEDED;
        p.dew -= HONE_COST;
        g.syncHud();
        g.busy = p.locked = true;
        g.audio.play('hitStone');
        await g.wait(0.25);
        g.audio.play('hitStone', { pitch: 1.1 });
        await g.wait(0.25);
        await g.itemGet('星铁之刃', '挥剑的威力提升了', () => this.apply());
        g.save();
        return true;
      }
      if (s.smith === 1) { await say(s.ore >= ORE_NEEDED ? `矿够了，露珠还差 ${HONE_COST - p.dew} 颗。炉子可不吃空气。` : `星铁矿 ${s.ore} / ${ORE_NEEDED}。石头甲虫爱待在开阔的地方：花甸、村子北边、湖南岸都有。`, '记住，别跟它硬碰。让它冲，让它撞。'); return true; }
    }
    if (key === 'fisher') {
      if (!s.rod) {
        await g.talk(g.npcLines('fisher'), npc);
        await say('对了，我这儿有根旧竿子，闲着也是闲着。你拿去用。', '甩出去，等浮漂猛地一沉再提竿。鱼拽的时候，按住就是收线，松手就是放线——让它一直待在你的劲道里。', '这湖里有六种鱼。有的只在黄昏出来，有的只在夜里。都钓到了，来跟我说一声。');
        s.rod = true;
        await g.itemGet('旧钓竿', '可以在栈桥和湖边营地垂钓', () => {});
        this.quest('镜湖鱼谱');
        return true;
      }
      const n = s.fish.filter((x) => x > 0).length;
      if (n === FISH.length && !s.fishDone) {
        await say('六种都齐了？连星斑鱼都……', '我钓了四十年，只见过它两回。来，这碗鱼汤你得喝了。');
        s.fishDone = true;
        await g.itemGet('镜湖鱼汤', '生命上限 +1', () => { p.maxHealth++; p.health = p.maxHealth; });
        g.save();
        return true;
      }
      if (!s.fishDone && f.fisherTalk++ % 2 === 0) { await say(`鱼谱上有 ${n} 种了。`, n < 3 ? '白天也有好几种，别急着换时辰。' : '天色变一变，鱼也跟着换一拨。去长椅上歇会儿再来。'); return true; }
    }
    if (key === 'baker' && f.bread && p.health < p.maxHealth) {
      if (p.dew >= 6) {
        await say('脸色不太好呀。来碗热汤吧，六颗露珠。');
        p.dew -= 6;
        p.health = p.maxHealth;
        g.audio.play('heart');
        g.fx.burst('glow', p.pos.x, p.pos.y + 0.8, p.pos.z, 8, { color: 0xffd9a0, speed: 1, up: 1.4 });
        g.syncHud();
      } else await say('想给你盛碗热汤的……六颗露珠一碗，攒够了再来。');
      return true;
    }
    if (key === 'elder' && !f.restored && this.echoCount === 0 && !this.toldEchoes) {
      this.toldEchoes = true;
      await g.talk([...g.npcLines('elder'), ...g.say(npc.name, '对了，山谷里还立着八块回音石，石圈里挂着青色的石盘。', '用剑轻轻敲一敲。老人们说，八声都响过，山谷会还给你一阵风。')], npc);
      return true;
    }
    return false;
  }
  private toldEchoes = false;
  private quest(name: string) {
    this.g.audio.play('secret');
    this.g.ui.toast('新的委托', name);
    this.g.save();
  }
  collectOre() {
    this.s.ore++;
    this.g.audio.play('coin');
    this.g.ui.toast('星铁矿', this.s.smith === 2 ? `×${this.s.ore}` : `${Math.min(this.s.ore, 99)}/${ORE_NEEDED}`);
    this.g.save();
  }
  /** re-derive passive upgrades from the saved state */
  apply() {
    this.g.pickups.reach = this.s.chick === 2 ? 4.2 : 1.9;
    this.power = this.s.smith === 2 ? 1 : 0;
  }

  // ================================================================ echo stones & wind blade
  swing(sw: Swing) {
    const { g } = this;
    g.world.echoes.forEach((e, i) => {
      const fx = this.echoFx[i];
      if (fx.last === sw.id || !inArc(sw.x, sw.z, sw.fx, sw.fz, sw.reach, sw.cosArc, e.pos.x, e.pos.z, 0.5)) return;
      fx.last = sw.id;
      void this.ring(i);
    });
    if (this.s.wind && sw.cosArc === -1 && this.waveFor !== sw.id) { this.waveFor = sw.id; this.launch(sw); }
  }
  private async ring(i: number) {
    const { g, s } = this, e = g.world.echoes[i], fx = this.echoFx[i];
    fx.sw = 1;
    g.audio.chime(ECHO_NOTES[i], 0.9);
    g.cam.shake(0.08);
    g.fx.burst('glow', e.pos.x, e.pos.y + 0.75, e.pos.z + 0.2, 10, { color: 0x8ff0d8, speed: 1.6, up: 1.3, size: 0.13, life: 1.0 });
    if (s.echoes[i]) return;
    s.echoes[i] = true;
    const n = this.echoCount;
    g.ui.toast('回音石', `${n}/${ECHOES.length}`);
    await g.wait(0.9);
    if (!g.busy && g.enemies.threat(9) === 0) await g.talk(g.say('回音石', ECHOES[i].line));
    if (n === ECHOES.length) { for (let k = 0; k < 40 && g.busy; k++) await g.wait(0.25); await this.chorus(); }
    g.save();
  }
  private async chorus() {
    const { g, s } = this, p = g.player;
    if (s.wind) return;
    g.busy = true;
    p.locked = true;
    g.audio.duck(0.75, 5);
    g.cam.setZoomBias(-4);
    // the opening of the village song, one stone after another
    g.audio.tune([[74, 0], [76, 1], [79, 2], [71, 3], [67, 4], [69, 5], [72, 6], [79, 7], [83, 8]]);
    for (let k = 0; k < 9; k++) {
      const a = k * 0.7;
      g.fx.burst('glow', p.pos.x + Math.cos(a) * 1.3, p.pos.y + 0.3 + k * 0.12, p.pos.z + Math.sin(a) * 1.3, 4, { color: 0x9ff5dc, speed: 0.5, up: 1.5, size: 0.14, life: 1.4 });
      await g.wait(0.42);
    }
    await g.wait(0.5);
    g.busy = false;
    p.locked = false;
    await g.itemGet('风刃', '连斩的第三击会放出一道旋风', () => { s.wind = true; });
  }
  private launch(sw: Swing) {
    const { g } = this;
    const mesh = this.spare.pop() ?? this.makeWave(), mat = mesh.material as THREE.ShaderMaterial;
    mat.uniforms.uK.value = 0;
    mesh.visible = true;
    g.root.add(mesh);
    this.waves.push({ mesh, mat, x: sw.x + sw.fx * 0.9, z: sw.z + sw.fz * 0.9, fx: sw.fx, fz: sw.fz, t: 0, seen: new Set(), id: 1e6 + sw.id });
    g.audio.play('windBlade');
  }
  private makeWave(): THREE.Mesh {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uK;
void main(){ float e = sin(vUv.x * 3.14159); float lines = 0.7 + 0.3 * sin(vUv.y * 21.0 + vUv.x * 9.0 - uK * 26.0);
float a = e * pow(vUv.y, 1.6) * lines + e * smoothstep(0.86, 0.98, vUv.y) * 0.9;
a *= smoothstep(0.0, 0.08, uK) * (1.0 - smoothstep(0.6, 1.0, uK)); gl_FragColor = vec4(vec3(0.62, 1.0, 0.86) * a * 2.6, 1.0); }`,
    });
    const mesh = new THREE.Mesh(this.waveGeo, mat);
    mesh.renderOrder = 10;
    return mesh;
  }
  private updateWaves(dt: number) {
    const { g } = this;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.t += dt;
      const k = w.t / WAVE_LIFE, sp = 12.5 * (1 - k * 0.45);
      w.x += w.fx * sp * dt; w.z += w.fz * sp * dt;
      const y = Math.max(g.physics.groundY(w.x, w.z), WATER) + 0.55;
      w.mesh.position.set(w.x, w.t === dt ? y : lerp(w.mesh.position.y, y, 1 - Math.exp(-14 * dt)), w.z);
      w.mesh.rotation.y = Math.atan2(w.fx, w.fz);
      w.mesh.scale.setScalar(1.0 + k * 0.7);
      w.mat.uniforms.uK.value = k;
      const s: Swing = { x: w.x, z: w.z, fx: w.fx, fz: w.fz, reach: 0.85, cosArc: -1, id: w.id, power: 1 + this.power };
      g.pots.swing(s);
      g.tall.swing(s);
      const r = g.enemies.swing(s, w.seen);
      if (r.hits) { g.audio.play('hitEnemy', { pitch: 1.15 }); g.hitStop(0.04); g.cam.shake(0.14); }
      g.world.echoes.forEach((e, n) => { if (this.echoFx[n].last !== w.id && Math.hypot(e.pos.x - w.x, e.pos.z - w.z) < 1.1) { this.echoFx[n].last = w.id; void this.ring(n); } });
      if (waterDepthAt(w.x, w.z) > 0.1 && Math.random() < 0.4) addRipple(w.x, w.z, 0.5);
      if (Math.random() < dt * 26) g.fx.burst('leaf', w.x, y - 0.3, w.z, 1, { color: 0x9ac868, speed: 1.4, up: 1.4, dirX: w.fx, dirZ: w.fz });
      if (k >= 1) { g.root.remove(w.mesh); this.spare.push(w.mesh); this.waves.splice(i, 1); }
    }
  }

  // ================================================================ fishing
  private buildTackle() {
    const M = mats(), b = new Batch();
    const L = 2.1;
    const pole = tube([new THREE.Vector3(0, 0, -0.25), new THREE.Vector3(0, 0, 0.5), new THREE.Vector3(0, 0.03, 1.3), new THREE.Vector3(0, 0.02, L)], [0.022, 0.019, 0.012, 0.006], { radial: 6 });
    paint(pole, (p, _n, c) => c.set(0xb98f55).multiplyScalar(Math.abs((p.z * 3.2) % 1) < 0.08 ? 0.55 : 1));
    b.add(M.wood, pole);
    const grip = tube([new THREE.Vector3(0, 0, -0.27), new THREE.Vector3(0, 0, 0.1)], [0.03, 0.028], { radial: 7, capEnd: true });
    paint(grip, 0x6a4030);
    b.add(M.wood, grip);
    const reel = new THREE.CylinderGeometry(0.052, 0.052, 0.05, 12);
    reel.rotateZ(Math.PI / 2);
    b.add(M.brass, paint(reel, 0xffffff), M4(0, -0.06, 0.16));
    this.rod.add(...b.build({ name: 'rod' }).children.slice());
    this.tip.position.set(0, 0.02, L);
    this.rod.add(this.tip);
    this.rod.visible = false;
    this.g.root.add(this.rod);
  }
  private buildBobber(): THREE.Group {
    const g = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0xd8452e, roughness: 0.35, emissive: 0x801a0c, emissiveIntensity: 0.35 }), white = new THREE.MeshStandardMaterial({ color: 0xf6f0e2, roughness: 0.4 });
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 8, 0, 6.2832, 0, Math.PI / 2), red), bot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 8, 0, 6.2832, Math.PI / 2, Math.PI / 2), white);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6), white);
    pin.position.y = 0.15;
    g.add(top, bot, pin);
    g.visible = false;
    return g;
  }
  private findFishingSpots() {
    const { world, physics } = this.g;
    const pier = world.spots.fishPier;
    if (physics.walkable(pier.x, pier.z)) this.spots.push(pier.clone().setY(physics.groundY(pier.x, pier.z)));
    // the camp's own bit of shore: walk from the fire toward the middle of the lake until the water starts
    const c = SITES.camp, dx = SPOT.lake.x - c.x, dz = SPOT.lake.y - c.y, l = Math.hypot(dx, dz);
    for (let d = 1.5; d < 16; d += 0.2) {
      const x = c.x + (dx / l) * d, z = c.y + (dz / l) * d;
      if (waterDepthAt(x, z) > 0.12) { this.spots.push(this.free(x - (dx / l) * 0.5, z - (dz / l) * 0.5, 0.3)); break; }
    }
  }
  /** best open water to cast into from a spot */
  private castPoint(p: Vec): Vec {
    let best = new THREE.Vector3(p.x, WATER, p.z - 3), bs = -1;
    for (const r of [3.4, 4.2, 5.0]) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 6.283, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
      let open = 9;
      for (let q = 0; q < 6; q++) open = Math.min(open, waterDepthAt(x + Math.cos(q) * 0.7, z + Math.sin(q) * 0.7));
      if (open <= 0.25 || this.g.physics.deckAt(x, z)) continue;
      const score = Math.min(open, 1.2) + Math.random() * 0.25 - Math.abs(r - 4.2) * 0.1 - Math.max(0, Math.cos(a)) * 0.15;
      if (score > bs) { bs = score; best = new THREE.Vector3(x, WATER, z); }
    }
    return best;
  }
  private startFishing(spot: Vec) {
    const { g } = this, p = g.player;
    const float = this.castPoint(spot);
    g.busy = true;
    p.locked = true;
    p.teleport(spot.x, spot.z, angTo(spot, float));
    p.pose = 'fish';
    p.poseT = 0;
    this.rod.visible = true;
    g.cam.setShot({ target: new THREE.Vector3((spot.x + float.x) / 2, spot.y, (spot.z + float.z) / 2 + 0.9), distance: 17, ease: 1.1 });
    this.fishing = { phase: 'cast', t: 0, dur: 0.95, spot, float, from: new THREE.Vector3(), def: 0, size: 0, zone: 0.4, zv: 0, mark: 0.5, target: 0.5, hop: 0, prog: 0.35, width: 0.3, nibble: 1.2, click: 0 };
    g.ui.fishing('wait', '');
  }
  private stopFishing() {
    const { g } = this, p = g.player;
    this.fishing = null;
    p.pose = null;
    p.locked = false;
    this.rod.visible = this.bobber.visible = this.line.visible = false;
    g.ui.fishing(null);
    g.cam.setShot(null);
    g.busy = false;
  }
  private rollFish(): number {
    const tod = this.s.tod;
    // species still missing from the book are a little more curious
    const w = FISH.map((f, i) => f.odds[tod] * (this.s.fish[i] ? 1 : 1.5));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0 && w[i] > 0) return i;
    return 0;
  }
  private updateFishing(dt: number) {
    const F = this.fishing;
    if (!F) return;
    const { g } = this, p = g.player, I = g.input, ui = g.ui, b = this.bobber;
    const next = (phase: FishPhase, dur = 1) => { F.phase = phase; F.t = 0; F.dur = dur; };
    const tap = I.pressed('attack') || I.pressed('interact') || I.pressed('confirm');
    const quit = I.pressed('roll') || I.pressed('pause');
    F.t += dt;
    const bob = Math.sin(g.time * 2.4) * 0.025;
    b.visible = this.line.visible = F.phase !== 'cast' || F.t > 0.45;
    switch (F.phase) {
      case 'cast': {
        p.poseT = F.t < 0.42 ? 0 : clamp((F.t - 0.42) / 0.16) * 0.5;
        if (F.t < 0.45) { if (F.t + dt >= 0.45) g.audio.play('cast'); this.tip.getWorldPosition(F.from); }
        else {
          const k = clamp((F.t - 0.45) / 0.5);
          b.position.lerpVectors(F.from, F.float, k);
          b.position.y += Math.sin(k * Math.PI) * 1.1;
        }
        if (F.t >= F.dur) { b.position.copy(F.float); this.splash(0.8); g.audio.play('plop'); next('wait', 2.2 + Math.random() * 3.8); F.nibble = 0.9 + Math.random(); }
        break;
      }
      case 'wait': {
        p.poseT += (0.5 - p.poseT) * Math.min(1, dt * 6);
        ui.fishing('wait', F.t > 0.4 ? '等浮漂沉下去……' : '');
        let dip = 0;
        if ((F.nibble -= dt) <= 0) { F.nibble = 0.8 + Math.random() * 1.6; if (F.dur - F.t > 0.6) { addRipple(F.float.x, F.float.z, 0.5); this.dip = 0.05; g.audio.play('plop', { volume: 0.25, pitch: 1.4 }); } }
        dip = this.dip *= Math.exp(-7 * dt);
        b.position.set(F.float.x, WATER + 0.03 + bob - dip, F.float.z);
        if (quit || (tap && F.t > 0.5)) { this.stopFishing(); return; }
        if (F.t >= F.dur) {
          F.def = this.rollFish();
          const d = FISH[F.def];
          F.size = Math.round(lerp(d.size[0], d.size[1], Math.pow(Math.random(), 1.4)));
          next('bite', 0.95);
          g.audio.play('bite');
          this.splash(1);
        }
        break;
      }
      case 'bite':
        ui.fishing('bite', '提竿！');
        b.position.set(F.float.x, WATER - 0.09 + Math.sin(g.time * 34) * 0.03, F.float.z);
        if (tap) {
          next('reel');
          const d = FISH[F.def];
          F.width = 0.36 - d.spirit * 0.1; F.zone = 0.45; F.zv = 0; F.mark = 0.5; F.target = 0.5; F.hop = 0.5; F.prog = 0.36;
          g.audio.play('splash', { volume: 0.7 });
        } else if (F.t >= F.dur) { this.lose('鱼儿吃了饵，悄悄溜走了。'); return; }
        break;
      case 'reel': {
        const d = FISH[F.def], hold = I.held('attack') || I.held('interact') || I.held('confirm');
        F.zv += (hold ? 2.7 : -2.3) * dt;
        F.zv *= Math.exp(-2.2 * dt);
        F.zone += F.zv * dt;
        if (F.zone < 0) { F.zone = 0; F.zv = Math.abs(F.zv) * 0.25; }
        if (F.zone > 1) { F.zone = 1; F.zv = -Math.abs(F.zv) * 0.25; }
        if ((F.hop -= dt) <= 0) { F.hop = lerp(1.5, 0.65, d.spirit) * (0.7 + Math.random() * 0.6); F.target = clamp(F.mark + (Math.random() - 0.5) * lerp(0.6, 1.5, d.spirit), 0.03, 0.97); }
        F.mark += clamp(F.target - F.mark, -1, 1) * Math.min(1, dt * lerp(1.7, 3.1, d.spirit));
        const c0 = F.zone * (1 - F.width), inside = F.mark > c0 - 0.02 && F.mark < c0 + F.width + 0.02;
        F.prog += (inside ? 0.29 : -0.2) * dt;
        ui.fishing('reel', '按住收线 · 松开放线', F.zone, F.width, F.mark, clamp(F.prog));
        p.poseT += ((inside ? 0.92 : 0.7) - p.poseT) * Math.min(1, dt * 7);
        if ((F.click -= dt) <= 0) { F.click = hold ? 0.07 : 0.2; g.audio.play('reelClick', { volume: hold ? 0.8 : 0.4 }); }
        // the float is dragged in as the fish tires
        const k = clamp(F.prog) * 0.62;
        b.position.set(lerp(F.float.x, F.spot.x, k) + Math.sin(g.time * 2.6) * 0.25 * (F.mark - 0.5) * 4 * (1 - k), WATER - 0.05 + Math.sin(g.time * 22) * 0.03, lerp(F.float.z, F.spot.z, k) + Math.cos(g.time * 2.1) * 0.2);
        if (Math.random() < dt * 7) { addRipple(b.position.x, b.position.z, 0.7); g.fx.burst('drop', b.position.x, WATER + 0.05, b.position.z, 3, { color: 0xdff6f2, speed: 1.2, up: 2 }); }
        if (F.prog <= 0) { this.lose('线一松，它一甩尾巴不见了。'); return; }
        if (F.prog >= 1) { void this.land(); return; }
        break;
      }
      case 'end': b.visible = this.line.visible = false; break;
    }
  }
  private dip = 0;
  private splash(n: number) {
    const f = this.bobber.position;
    addRipple(f.x, f.z, 1.1 * n);
    this.g.fx.burst('drop', f.x, WATER + 0.08, f.z, Math.round(8 * n), { color: 0xdff6f2, speed: 1.3, up: 2.6 });
  }
  private lose(why: string) {
    this.g.audio.play('lineSnap');
    this.stopFishing();
    this.g.ui.toast(why);
  }
  private async land() {
    const { g, s } = this, F = this.fishing!, d = FISH[F.def], p = g.player;
    this.splash(1.8);
    g.audio.play('splash');
    const first = !s.fish[F.def], best = F.size > s.fish[F.def];
    s.fish[F.def] = Math.max(s.fish[F.def], F.size);
    this.stopFishing();
    p.facing = 0;
    const note = first ? d.note : best ? '比上次那条更大！' : '个头寻常，不过也是条好鱼。';
    await g.itemGet(d.name, `${F.size} cm　${note}`, () => { p.dew += first ? 4 : 2; }, undefined, fishSvg(F.def));
    if (first && s.fish.every((x) => x > 0)) { g.audio.play('secret'); g.ui.toast('鱼谱齐了，去告诉老蓑吧'); }
    g.save();
  }

  // ================================================================ per frame
  update(dt: number) {
    const { g, s } = this;
    this.updateWaves(dt);
    this.updateFishing(dt);
    g.world.echoes.forEach((e, i) => {
      const f = this.echoFx[i];
      f.lit += ((s.echoes[i] ? 0.55 + 0.12 * Math.sin(g.time * 1.4 + i) : 0) + f.sw * 0.7 - f.lit) * Math.min(1, dt * 6);
      if (f.sw > 0) { f.sw = Math.max(0, f.sw - dt * 0.4); e.swing(Math.sin((1 - f.sw) * 22) * 0.42 * f.sw * f.sw); }
      e.setLit(f.lit);
    });
    const nk = g.nightAmount;
    this.herbs.forEach((h, i) => {
      h.group.visible = !s.herbs[i];
      const b = nk;
      if (Math.abs(b - h.bloom) > 0.001) { h.bloom = b; h.setBloom(b); }
      h.group.rotation.z = Math.sin(g.time * 1.1 + i) * 0.05;
      if (h.group.visible && b > 0.5 && Math.random() < dt * 1.5 && Math.hypot(h.pos.x - g.player.pos.x, h.pos.z - g.player.pos.z) < 22)
        g.fx.burst('glow', h.pos.x, h.pos.y + 0.45, h.pos.z, 1, { color: 0x9cc0ff, speed: 0.3, up: 0.7, size: 0.08, life: 1.8 });
    });
    this.updateChicks(dt);
  }
  /** after physics: the rod follows the hero's hands, the line hangs between tip and float */
  lateUpdate() {
    const F = this.fishing;
    if (!F) return;
    const p = this.g.player, hand = p.hero.handR.getWorldPosition(this.v);
    this.rod.position.copy(hand);
    this.rod.rotation.set(0, p.facing, 0, 'YXZ');
    const t = p.poseT;
    this.rod.rotation.x = t < 0.5 ? lerp(-2.3, -0.42, t * 2) : lerp(-0.42, -0.95, (t - 0.5) * 2) + (F.phase === 'reel' ? Math.sin(this.g.time * 13) * 0.02 : 0);
    this.rod.updateMatrixWorld(true);
    if (!this.line.visible) return;
    const a = this.tip.getWorldPosition(new THREE.Vector3()), b = this.bobber.position;
    const pos = this.line.geometry.attributes.position as THREE.BufferAttribute, n = pos.count - 1;
    const slack = F.phase === 'reel' ? 0.06 : F.phase === 'cast' ? 0.25 : 0.55;
    for (let i = 0; i <= n; i++) { const k = i / n; pos.setXYZ(i, lerp(a.x, b.x, k), lerp(a.y, b.y + 0.2, k) - Math.sin(k * Math.PI) * slack, lerp(a.z, b.z, k)); }
    pos.needsUpdate = true;
  }
  private updateChicks(dt: number) {
    const { g, s } = this, p = g.player;
    let behind = 0;
    this.chicks.forEach((c, i) => {
      const home = s.chicks[i];
      const goal = home ? this.v.set(this.coop.x + Math.cos(c.seed + Math.floor(g.time / 5 + c.seed) * 2.1) * 1.1, 0, this.coop.z + Math.sin(c.seed + Math.floor(g.time / 5 + c.seed) * 1.7) * 0.8) : null;
      let want = 0, tx = c.pos.x, tz = c.pos.z, stop = 0.2;
      if (c.follow && !home) { behind++; tx = p.pos.x; tz = p.pos.z; stop = 0.75 + behind * 0.45; } else if (goal) { tx = goal.x; tz = goal.z; }
      const dx = tx - c.pos.x, dz = tz - c.pos.z, d = Math.hypot(dx, dz);
      if (d > stop) want = home ? 0.7 : clamp((d - stop) * 3, 0.8, 5.4);
      c.speed += (want - c.speed) * Math.min(1, dt * 7);
      if (d > stop) {
        const da = Math.atan2(dx, dz) - c.facing;
        c.facing += Math.atan2(Math.sin(da), Math.cos(da)) * Math.min(1, dt * 9);
        const ox = c.pos.x, oz = c.pos.z;
        g.physics.move(c.pos, 0.12, (dx / d) * c.speed * dt, (dz / d) * c.speed * dt);
        // cut off (fence, water): the little one flutters over to catch up
        if (c.follow && !home && (d > 11 || (d > 4 && Math.hypot(c.pos.x - ox, c.pos.z - oz) < c.speed * dt * 0.2))) {
          const q = this.free(p.pos.x - Math.sin(p.facing) * 1.2, p.pos.z - Math.cos(p.facing) * 1.2, 0.15);
          if (Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < 3) { c.pos.copy(q); g.fx.burst('leaf', q.x, q.y + 0.3, q.z, 4, { color: 0xffe28a, speed: 1, up: 1.5, size: 0.06 }); }
        }
      }
      if (goal && d > 0.8 && Math.hypot(c.pos.x - c.lx, c.pos.z - c.lz) < 0.12 * dt) {
        // the fence of the run is in the way: over it goes
        if ((c.stuck += dt) > 0.4) { c.stuck = 0; c.pos.copy(this.free(goal.x, goal.z, 0.15)); g.fx.burst('leaf', c.pos.x, c.pos.y + 0.3, c.pos.z, 5, { color: 0xffe28a, speed: 1, up: 1.6, size: 0.06 }); }
      } else c.stuck = 0;
      c.lx = c.pos.x; c.lz = c.pos.z;
      c.pos.y = Math.max(g.physics.groundY(c.pos.x, c.pos.z), WATER - 0.02);
      const near = Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z);
      if ((c.peep -= dt) <= 0) { c.peep = home ? 9 + Math.random() * 9 : 2.2 + Math.random() * 2.5; g.sfx('chick', c.pos, home ? 0.4 : 0.8); }
      if (c.follow && !home && s.chick === 1 && Math.hypot(c.pos.x - this.coop.x, c.pos.z - this.coop.z) < 5) {
        s.chicks[i] = true;
        c.follow = false;
        g.audio.play('pickup');
        g.fx.burst('petal', c.pos.x, c.pos.y + 0.4, c.pos.z, 8, { color: 0xffe28a, speed: 1.4, up: 2 });
        g.ui.toast('小鸡回家了', `${this.chickCount}/3`);
        if (this.chickCount === 3) { g.audio.play('secret'); g.ui.toast('去告诉小豆吧'); }
        g.save();
      }
      c.cr.group.position.copy(c.pos);
      c.cr.group.rotation.y = c.facing;
      if (near < 34) c.cr.update({ dt, time: g.time + c.seed, speed: c.speed, state: c.speed > 1.6 ? 'flee' : c.speed > 0.15 ? 'walk' : Math.sin(g.time * 0.7 + c.seed) > 0.2 ? 'peck' : 'idle', stateT: g.time + c.seed });
    });
  }

  // ================================================================ journal & save
  journal(main: string): JournalData {
    const { s } = this, f = this.g.f, q: JournalData['quests'] = [];
    q.push({ title: '心泉的歌声', text: main, done: f.restored });
    if (s.herb) q.push({ title: '苓的药方', text: s.herb === 2 ? '药配好了。' : this.herbCount >= HERBS_NEEDED ? '把月铃草带给药师苓。' : '月铃草只在月夜开花，会发出淡蓝的光。', count: s.herb === 1 ? `${this.herbCount}/${HERBS_NEEDED}` : '', done: s.herb === 2 });
    if (s.chick) q.push({ title: '走失的小鸡', text: s.chick === 2 ? '三只小鸡都回家了。' : this.chickCount === 3 ? '去告诉小豆。' : '湖边、西边林子、桥的另一头。找到以后带回鸡舍。', count: s.chick === 1 ? `${this.chickCount}/3` : '', done: s.chick === 2 });
    if (s.smith) q.push({ title: '星铁之刃', text: s.smith === 2 ? '剑刃映着星光。' : `引岩甲虫撞翻自己，取下星铁矿。另需 ${HONE_COST} 颗露珠。`, count: s.smith === 1 ? `${Math.min(s.ore, ORE_NEEDED)}/${ORE_NEEDED}` : '', done: s.smith === 2 });
    if (s.rod) { const n = s.fish.filter((x) => x > 0).length; q.push({ title: '镜湖鱼谱', text: s.fishDone ? '老蓑说，该轮到你教别人了。' : n === FISH.length ? '去告诉渔翁老蓑。' : '在栈桥或湖边营地垂钓。天色不同，鱼也不同。', count: s.fishDone ? '' : `${n}/${FISH.length}`, done: s.fishDone }); }
    if (this.echoCount) q.push({ title: '八声回音', text: s.wind ? '第三击会放出风刃。' : '用剑敲响山谷里的每一块回音石。', count: s.wind ? '' : `${this.echoCount}/${ECHOES.length}`, done: s.wind });
    q.push(...this.g.rpg.journal());
    return { time: TIME_NAMES[s.tod][0], quests: q, echoes: s.echoes, hints: s.hints, fish: s.fish };
  }
  load(d: Partial<ExtrasSave>) {
    Object.assign(this.s, d);
    this.s.echoes = ECHOES.map((_, i) => !!d.echoes?.[i]);
    this.s.herbs = HERB_SPOTS.map((_, i) => !!d.herbs?.[i]);
    this.s.chicks = CHICK_SPOTS.map((_, i) => !!d.chicks?.[i]);
    this.s.fish = FISH.map((_, i) => +(d.fish?.[i] ?? 0) || 0);
    this.s.tod = (d.tod === 1 || d.tod === 2 ? d.tod : 0) as TimeOfDay;
    this.chicks.forEach((c, i) => { if (this.s.chicks[i]) c.pos.copy(this.free(this.coop.x + i * 0.4, this.coop.z + 0.4, 0.15)); });
    this.apply();
    this.setTime(this.s.tod);
  }
}
