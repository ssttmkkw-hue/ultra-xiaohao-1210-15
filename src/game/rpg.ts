// Generic RPG layer: quests, bag, crafting, shops, growth, gathering, waystones, named foes and difficulty.
// It only interprets the tables in src/content/ – story and numbers never live here.
import * as THREE from 'three';
import type { Game } from './game';
import type { Elite, Foe } from './actors';
import type { Cond, FoeKind, QuestDef, Stack, StepDef, TalentStat, XZ } from '../content/types';
import { ITEMS, SERVICES } from '../content/items';
import { QUESTS } from '../content/quests';
import { ALIGNS, COLLECT, ELITES, GATHER, GLIDES, NPCS, PASSAGES, REGROW_SEC, RESPAWN_SEC, SCENERY, SEQUENCES, SPAWNS, WAYSTONES } from '../content/places';
import { DEFAULT_DIFFICULTY, DIFFICULTIES, FOE_XP, LEVELS, LOOT, TALENTS } from '../content/growth';
import { VILLAGERS } from '../content/story';
import type { MenuEntry } from '../ui/menu';
import type { JournalData } from '../ui/ui';
import { heightAt, waterDepthAt, zoneAt, WATER } from '../world/layout';
import { buildCrate } from '../world/buildings';
import { buildMenhir } from '../world/ruins';
import { buildLotusLamp } from '../world/marsh';
import { buildKite, buildVane } from '../world/bluff';
import { FOLIAGE, finishFoliage, makeBush, makeFlowers, makeGroundCard, makeMushrooms, mushroomMat } from '../world/flora';
import { Batch, M4 } from '../core/geo';
import { mats } from '../art/materials';
import { textures } from '../art/textures';
import { clamp } from '../core/noise';

const DIRS = ['北', '东', '南', '西'];
/** what a named foe calls for help, by its style */
const BROOD = { lunger: 'thornling', leaper: 'mirefrog', diver: 'crow' } as const;
/** step = steps.length means "report back"; st 2 = finished */
interface QuestState { st: 1 | 2; step: number; n: number; got: number[] }
export interface RpgSave { bag: Record<string, number>; quick: string; xp: number; talents: Record<string, number>; quests: Record<string, QuestState>; stones: string[]; track: string }
type Offer = (pos: THREE.Vector3, range: number, label: string, run: () => void | Promise<void>) => void;
interface Node { item: string; label: string; pos: THREE.Vector3; group: THREE.Group; glow: THREE.Sprite; away: number }
interface Loose { set: string; i: number; pos: THREE.Vector3; group: THREE.Group }
interface Stone { def: (typeof WAYSTONES)[number]; pos: THREE.Vector3; gem: THREE.Mesh; mat: THREE.MeshStandardMaterial; halo: THREE.Sprite; k: number }
interface Lamp { set: string; i: number; id: string; name: string; pos: THREE.Vector3; setLit(k: number): void; k: number }
interface Vane { set: string; i: number; def: (typeof ALIGNS)[string]['nodes'][number]; pos: THREE.Vector3; setDir(q: number): void; setLit(k: number): void; dir: number; shown: number; k: number }
type Look = (typeof GATHER)[number]['look'];
const GOLD = 0xffcf70;

export class Rpg {
  s: RpgSave = { bag: {}, quick: 'salve', xp: 0, talents: {}, quests: {}, stones: [], track: 'main' };
  private nodes: Node[] = [];
  private loose: Loose[] = [];
  private stones: Stone[] = [];
  private lamps: Lamp[] = [];
  private vanes: Vane[] = [];
  private glides: Array<{ def: (typeof GLIDES)[number]; pos: THREE.Vector3 }> = [];
  /** seconds left in which the next strike carries the wind of a narrow escape */
  private gust = 0;
  private evadeCd = 0;
  private gustTold = false;
  /** wrong lamps touched in the current attempt; after two the guide stops being coy */
  private slips = 0;
  private lonelyT = 0;
  private field: Array<{ i: number; foe: Foe | null; gone: number }> = [];
  private elite: { id: string; foe: Elite } | null = null;
  private barOn = false;
  private speedT = 0;
  private speedBuff = 1;
  private shield = 0;
  private guardT = 0;
  private calm = 0;
  private regen = 0;
  private newsT = 0;
  private news: Record<string, THREE.Sprite> = {};
  private difficulty = DIFFICULTIES.find((d) => d.id === (localStorage.getItem('mossbrook.diff') ?? DEFAULT_DIFFICULTY)) ?? DIFFICULTIES[0];
  private hinted = false;

  constructor(private g: Game) {
    const { root, physics } = g;
    // waystones first: they are solid, everything else looks for free ground around them
    WAYSTONES.forEach((def, i) => {
      const p = this.free(def.at, 0.8), b = buildMenhir(60 + i, 1.45);
      b.group.position.copy(p);
      b.group.rotation.y = 0.2 - i * 0.1;
      b.group.updateMatrixWorld(true);
      physics.addStatics(b.colliders, b.group.matrixWorld);
      const mat = new THREE.MeshStandardMaterial({ color: 0x8a7348, emissive: 0xff9a2a, emissiveIntensity: 0, roughness: 0.3, flatShading: true });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), mat);
      gem.position.set(p.x, p.y + 1.85, p.z);
      gem.castShadow = true;
      const halo = this.glow(GOLD, 2.2);
      halo.position.copy(gem.position);
      root.add(b.group, gem, halo);
      this.stones.push({ def, pos: p, gem, mat, halo, k: 0 });
    });
    for (const [set, c] of Object.entries(COLLECT)) c.at.forEach((at, i) => {
      const fly = c.look === 'firefly', p = this.free(at, 0.5, fly), group = new THREE.Group(), halo = this.glow(fly ? 0xd8ff7a : GOLD, 2.4);
      const body = fly ? new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0x2a3010, emissive: 0xd8ff7a, emissiveIntensity: 3 })) : c.look === 'kite' ? buildKite([0xe8a23a, 0x3f8fa8, 0xd8573e][i % 3], 0xf0e2c0, 0.95).group : buildCrate(40 + i).group;
      if (fly) body.position.y = 0.8; else if (c.look === 'kite') { body.position.y = 0.55; body.rotation.x = -0.9; } else body.scale.setScalar(0.72);
      body.rotation.y = i * 1.1;
      halo.position.y = fly ? 0.8 : 0.6;
      group.add(body, halo);
      group.position.copy(p);
      group.visible = false;
      root.add(group);
      this.loose.push({ set, i, pos: p, group });
    });
    for (const [set, q] of Object.entries(SEQUENCES)) q.nodes.forEach((n, i) => {
      const p = this.free(n.at, 0.5, true), l = buildLotusLamp(i + 1, n.tint);
      l.group.position.copy(p);
      l.setLit(0);
      root.add(l.group);
      physics.addStatic({ kind: 'circle', x: p.x, z: p.z, r: 0.42 });
      this.lamps.push({ set, i, id: n.id, name: n.name, pos: p, setLit: l.setLit, k: 0 });
    });
    for (const [set, a] of Object.entries(ALIGNS)) a.nodes.forEach((n, i) => {
      const p = this.free(n.at, 0.5), v = buildVane(i + 3);
      v.group.position.copy(p);
      v.setDir(n.from);
      root.add(v.group);
      physics.addStatic({ kind: 'circle', x: p.x, z: p.z, r: 0.42 });
      this.vanes.push({ set, i, def: n, pos: p, setDir: v.setDir, setLit: v.setLit, dir: n.from, shown: n.from, k: 0 });
    });
    for (const def of GLIDES) this.glides.push({ def, pos: this.free(def.at, 0.3) });
    GATHER.forEach((def, d) => def.at.forEach((at, i) => {
      const p = this.free(at, 0.45, def.wet), group = this.plant(def.look, d * 20 + i), glow = this.glow({ mint: 0x9ff5c0, berry: 0xff9a80, shroom: 0xffd9a0, lotus: 0xffd0e4, edel: 0xdff0ff }[def.look], 0.9);
      glow.position.y = 0.55;
      group.add(glow);
      group.position.copy(p);
      root.add(group);
      this.nodes.push({ item: def.item, label: def.label, pos: p, group, glow, away: 0 });
    }));
    SPAWNS.forEach((_, i) => this.field.push({ i, foe: SPAWNS[i].when ? null : this.spawn(i), gone: 0 }));
    g.enemies.onDefeat = (f) => this.defeated(f);
    this.apply();
  }

  // ================================================================ helpers
  private glow(color: number, size: number): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures().particle, color, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.setScalar(size);
    return s;
  }
  private plant(look: Look, seed: number): THREE.Group {
    const M = mats();
    if (look === 'lotus') { const b = new Batch(); for (const [x, z, s] of [[0, 0, 0.95], [0.5, 0.25, 0.6], [-0.35, 0.4, 0.7]]) b.add(M.plant, makeGroundCard('lilypad', s, seed + x), M4(x, 0.03, z)); b.add(M.plant, makeFlowers(1400 + seed, 'lily', 3, 0.22), M4(0, -0.12, 0, seed, 1.7)); return finishFoliage(b.build({ name: 'lotus' })); }
    if (look === 'shroom') { const b = new Batch(); b.add(mushroomMat(), makeMushrooms(1300 + seed, 1, 1.7), M4(0, 0, 0)); return b.build({ name: 'shroom' }); }
    if (look === 'mint') { const b = new Batch(); b.addBatch(makeBush(1340 + seed, 0.36, FOLIAGE.birch), M4(0, 0, 0)); b.add(M.plant, makeFlowers(1360 + seed, 'bluebell', 4, 0.3), M4(0, 0, 0)); return finishFoliage(b.build({ name: 'mint' })); }
    if (look === 'edel') { const b = new Batch(); b.add(M.plant, makeFlowers(1420 + seed, 'daisy', 9, 0.32), M4(0, 0, 0, seed, 1.35)); b.add(M.plant, makeGroundCard('clover', 0.8, seed), M4(0, 0.03, 0)); return finishFoliage(b.build({ name: 'edel' })); }
    const g = finishFoliage(makeBush(1380 + seed, 0.62, FOLIAGE.bush).build({ name: 'berry' }));
    const mat = new THREE.MeshStandardMaterial({ color: 0xd83a2c, roughness: 0.3, emissive: 0x7a1208, emissiveIntensity: 0.5 }), geo = new THREE.SphereGeometry(0.065, 8, 6);
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4, e = 0.35 + (i % 4) * 0.3, m = new THREE.Mesh(geo, mat);
      m.position.set(Math.cos(a) * Math.sin(e) * 0.47, 0.3 + Math.cos(e) * 0.36, Math.sin(a) * Math.sin(e) * 0.47);
      g.add(m);
    }
    return g;
  }
  /** nearest open ground; `wet` also accepts wadeable water (and then floats on it) */
  private free([x, z]: XZ, r = 0.4, wet = false): THREE.Vector3 {
    const ph = this.g.physics;
    for (let d = 0; d < 6; d += 0.4) for (let k = 0, n = Math.max(1, Math.round(d * 6)); k < n; k++) {
      const a = (k / n) * 6.283, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (ph.walkable(px, pz) && (wet || waterDepthAt(px, pz) <= 0) && !ph.blocked(px, pz, r)) return new THREE.Vector3(px, wet && waterDepthAt(px, pz) > 0 ? WATER : heightAt(px, pz), pz);
    }
    return new THREE.Vector3(x, heightAt(x, z), z);
  }
  private spawn(i: number): Foe { const { foe, at } = SPAWNS[i]; return this.g.enemies[foe](at[0], at[1]); }
  private dist(x: number, z: number) { const p = this.g.player.pos; return Math.hypot(x - p.x, z - p.z); }
  meets(c?: Cond): boolean {
    return !c || ((c.flag === undefined || [c.flag].flat().every((f) => this.g.flag(f))) && !(c.not ?? []).some((f) => this.g.flag(f)) && (c.done ?? []).every((q) => this.s.quests[q]?.st === 2) && (c.taken ?? []).every((q) => !!this.s.quests[q]));
  }
  has(id: string) { return this.s.bag[id] ?? 0; }
  give(l: Stack[]) { for (const { item, n } of l) this.s.bag[item] = this.has(item) + n; this.apply(); this.hud(); this.progress(); }
  private take(l: Stack[]) { for (const { item, n } of l) { const left = this.has(item) - n; if (left > 0) this.s.bag[item] = left; else delete this.s.bag[item]; } this.hud(); }
  private enough(l: Stack[] = []) { return l.every(({ item, n }) => this.has(item) >= n); }
  private say(npc: string, lines: string[]) { const n = this.g.npcs[npc]; return this.g.talk(this.g.say(n.name, ...lines), n); }

  // ================================================================ growth
  get level() { return 1 + LEVELS.filter((x) => this.s.xp >= x).length; }
  get points() { return Math.max(0, this.level - 1 - Object.values(this.s.talents).reduce((a, b) => a + b, 0)); }
  private stat(k: TalentStat) { return TALENTS.reduce((a, t) => a + (t.per[k] ?? 0) * (this.s.talents[t.id] ?? 0), 0); }
  /** extra damage of the third strike */
  get finisher() { return this.stat('finisher'); }
  gain(xp: number) {
    const { g } = this, before = this.level;
    this.s.xp = Math.min(this.s.xp + xp, LEVELS[LEVELS.length - 1]);
    if (this.level > before) {
      const p = g.player;
      p.health = p.maxHealth;
      g.syncHud();
      g.audio.play('secret');
      g.fx.burst('glow', p.pos.x, p.pos.y + 0.8, p.pos.z, 18, { color: 0xffe9a0, speed: 1.8, up: 2.2, size: 0.14, life: 1.3 });
      g.ui.toast(`成长到第 ${this.level} 级，叶子全部恢复`);
      g.ui.toast('有新的心得可以领悟', g.ui.key('bag'));
    }
    this.hud();
  }
  /** push everything derived from the save into the player */
  apply() {
    const p = this.g.player;
    p.speedMul = (1 + this.stat('speed')) * (this.speedT > 0 ? this.speedBuff : 1);
    p.rollCdCut = this.stat('rollCd');
    p.hurtInvuln = this.difficulty.hurtInvuln;
    p.dash = this.passive('dash');
    this.g.enemies.pace = this.difficulty.foePace;
  }
  /** strongest effect of this kind among carried keepsakes */
  private passive(k: keyof NonNullable<(typeof ITEMS)[string]['passive']>) { return Object.keys(ITEMS).reduce((a, i) => (this.has(i) ? Math.max(a, ITEMS[i].passive?.[k] ?? 0) : a), 0); }
  /** the hero is about to fall: a ward in the bag may catch them */
  rescue() {
    const id = Object.keys(ITEMS).find((k) => ITEMS[k].rescue && this.has(k)), { g } = this, p = g.player;
    if (!id) return;
    this.take([{ item: id, n: 1 }]);
    p.rescue(ITEMS[id].rescue!);
    g.audio.play('secret');
    g.fx.burst('glow', p.pos.x, p.pos.y + 0.8, p.pos.z, 26, { color: 0xd8ff7a, speed: 2.4, up: 2.4, size: 0.16, life: 1.4 });
    g.ui.toast(`${ITEMS[id].name}亮了起来`, this.has(id) ? `还剩 ${this.has(id)}` : '用完了');
  }
  setDifficulty(id: string) {
    this.difficulty = DIFFICULTIES.find((d) => d.id === id) ?? this.difficulty;
    localStorage.setItem('mossbrook.diff', this.difficulty.id);
    this.apply();
    if (this.difficulty.note) this.g.ui.toast(this.difficulty.note);
  }
  get difficultyId() { return this.difficulty.id; }
  heroFell() {
    this.shield = 0;
    this.speedT = 0;
    this.apply();
    if (!this.hinted && this.difficulty.id === 'normal') { this.hinted = true; this.g.ui.toast('觉得吃力？在「小憩」里可以换成悠闲难度'); }
  }

  // ================================================================ items
  /** the blow went through a roll: the wind gathers behind the next strike (keepsake passive `evade`) */
  evaded() {
    const { g } = this, p = g.player;
    if (!this.passive('evade') || this.evadeCd > 0) return;
    this.evadeCd = 0.6;
    this.gust = 3;
    g.hitStop(0.1);
    g.audio.play('windBlade', { volume: 0.5, pitch: 1.6 });
    g.fx.burst('glow', p.pos.x, p.pos.y + 0.7, p.pos.z, 14, { color: 0xbfe6f2, speed: 2, up: 1.4, size: 0.15, life: 0.8 });
    if (!this.gustTold) { this.gustTold = true; g.ui.toast('擦身而过', '3 秒内下一剑更重'); }
  }
  /** extra damage of a strike made right after such an escape */
  get gustPower() { return this.gust > 0 ? this.passive('evade') : 0; }
  spendGust() { this.gust = 0; }
  get reach() { return 1 + this.stat('reach'); }
  private useful(id: string) {
    const u = ITEMS[id].use, p = this.g.player;
    if (u?.burst) return this.g.enemies.threat(u.burst.r) > 0;
    return !!u && ((!!u.heal && p.health < p.maxHealth) || !!u.speed || (!!u.shield && this.shield < u.shield));
  }
  use(id: string): boolean {
    const { g } = this, p = g.player, d = ITEMS[id], u = d?.use;
    if (!u || !this.has(id) || p.state === 'dead') return false;
    if (!this.useful(id)) { g.audio.play('uiMove'); g.ui.toast(u.burst ? '附近没有敌人，先留着吧' : u.heal ? '叶子是满的，先留着吧' : '药效还在'); return false; }
    this.take([{ item: id, n: 1 }]);
    this.s.quick = id;
    if (u.heal) p.health = Math.min(p.maxHealth, p.health + u.heal + this.stat('heal'));
    if (u.speed) { this.speedBuff = u.speed.mul; this.speedT = u.speed.sec + this.stat('brew') * 15; this.apply(); }
    if (u.shield) this.shield = Math.max(this.shield, u.shield + this.stat('brew'));
    if (u.burst) {
      g.enemies.swing({ x: p.pos.x, z: p.pos.z, fx: 0, fz: 1, reach: u.burst.r, cosArc: -1, id: -1, power: u.burst.dmg }, new Set());
      g.audio.play('rune', { pitch: 1.5 });
      g.cam.shake(0.3);
      for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; g.fx.burst('glow', p.pos.x + Math.cos(a) * u.burst.r * 0.6, p.pos.y + 0.6, p.pos.z + Math.sin(a) * u.burst.r * 0.6, 2, { color: 0xffe9a0, speed: 2.4, up: 0.8, size: 0.16, life: 0.6, dirX: Math.cos(a), dirZ: Math.sin(a) }); }
    } else g.audio.play('heart');
    g.fx.burst('glow', p.pos.x, p.pos.y + 0.8, p.pos.z, 10, { color: u.heal ? 0xb8f080 : u.speed ? 0x9ff5dc : 0xe0d8c0, speed: 1.1, up: 1.5 });
    g.ui.toast(d.name, u.speed ? `${Math.round(this.speedT)} 秒` : u.shield ? `挡 ${this.shield} 次` : '');
    g.syncHud();
    this.hud();
    return true;
  }
  /** the chosen quick item, or the next best thing in the bag */
  private get quick(): string {
    if (this.has(this.s.quick)) return this.s.quick;
    return Object.keys(ITEMS).find((k) => ITEMS[k].use?.heal && this.has(k)) ?? this.s.quick;
  }
  quickUse() { const q = this.quick; if (this.has(q)) this.use(q); else this.g.ui.toast('手边没有能用的东西', '草药可以在野外采'); }
  /** called when a blow is about to land: true = something else took it */
  absorb(): boolean {
    const every = this.passive('guardEvery');
    if (this.shield > 0) { this.shield--; this.g.ui.toast('药力挡下了一击', this.shield ? `还剩 ${this.shield} 次` : '药效散了'); }
    else if (every && this.guardT <= 0) { this.guardT = every; this.g.ui.toast('护符挡下了一击'); }
    else return false;
    return true;
  }
  private priceOf(base: number) {
    return Math.max(1, Math.round(base * (1 - this.passive('discount'))));
  }
  hud() {
    const q = this.quick, lv = this.level, lo = lv > 1 ? LEVELS[lv - 2] : 0, hi = LEVELS[lv - 1];
    this.g.ui.setQuick(ITEMS[q].icon, ITEMS[q].name, this.has(q));
    this.g.ui.setLevel(lv, hi === undefined ? 1 : (this.s.xp - lo) / (hi - lo), this.points);
    const t = this.tracked();
    this.g.ui.setTrack(t ? `${t.title}　${this.stepText(t)}` : null);
  }

  // ================================================================ menus
  /** run a menu while the hero stands still and nothing can hurt them */
  private async menu(o: Parameters<Game['ui']['menu']['open']>[0]) {
    const { g } = this;
    g.busy = g.player.locked = true;
    g.ui.prompt(null);
    g.audio.play('uiOpen');
    await g.ui.openMenu(o);
    g.busy = g.player.locked = false;
    g.save();
  }
  async openBag(tab = this.points > 0 ? 1 : 0) {
    const { g } = this;
    await this.menu({
      title: '行囊', tabs: ['物品', this.points ? `心得 ◆${this.points}` : '心得', '指引'], tab,
      sub: (t) => (t === 0 ? `露珠 ${g.player.dew}` : t === 1 ? `第 ${this.level} 级 · 可领悟 ${this.points}` : '选择要跟随的目标'),
      empty: '还没有东西。野外发光的草木可以采，打倒敌人能获得成长。',
      entries: (t) => {
        if (t === 0) return Object.keys(ITEMS).filter((k) => this.has(k)).map((k) => ({ id: k, label: ITEMS[k].name, note: `×${this.has(k)}${ITEMS[k].use && k === this.quick ? ' · 快捷' : ''}`, desc: ITEMS[k].desc + (ITEMS[k].use ? '（确定：使用，并设为快捷）' : ''), icon: ITEMS[k].icon }));
        if (t === 1) return TALENTS.map((x) => { const r = this.s.talents[x.id] ?? 0; return { id: x.id, label: x.name, note: '◆'.repeat(r) + '◇'.repeat(x.max - r), desc: r >= x.max ? `${x.desc}（已圆满）` : this.points ? x.desc : `${x.desc}（下次升级时可领悟）`, off: r >= x.max || !this.points }; });
        const act = QUESTS.filter((q) => this.s.quests[q.id]?.st === 1);
        return [{ id: 'main', title: '主线', text: g.objectiveText() }, ...act.map((q) => ({ id: q.id, title: q.title, text: this.stepText(q) }))].map((q) => ({ id: q.id, label: q.title, note: this.s.track === q.id ? '跟随中' : '', desc: q.text }));
      },
      pick: (e, t) => {
        if (t === 0) { if (ITEMS[e.id].use) this.use(e.id); }
        else if (t === 1) {
          this.s.talents[e.id] = (this.s.talents[e.id] ?? 0) + 1;
          const up = TALENTS.find((x) => x.id === e.id)!.per.maxHealth;
          if (up) { g.player.maxHealth += up; g.player.health += up; g.syncHud(); }
          g.audio.play('itemFanfare', { volume: 0.5 });
          this.apply();
        } else { this.s.track = e.id; g.audio.play('uiConfirm'); }
        this.hud();
      },
    });
  }
  private async service(v: (typeof SERVICES)[number]) {
    const { g } = this, p = g.player;
    const line = (l: Stack[]) => l.map((x) => `${ITEMS[x.item].name} ${this.has(x.item)}/${x.n}`).join('　');
    await this.menu({
      title: v.label, tabs: v.shop ? ['买', '卖'] : undefined, sub: () => (v.shop ? `露珠 ${p.dew}` : ''),
      empty: '没有可以卖的东西。',
      entries: (t): MenuEntry[] => {
        if (v.craft) return v.craft.map((r) => ({ id: r.make, label: ITEMS[r.make].name, note: line(r.from), desc: `${ITEMS[r.make].desc}（已有 ${this.has(r.make)}）`, icon: ITEMS[r.make].icon, off: !this.enough(r.from) }));
        if (t === 1) return Object.keys(ITEMS).filter((k) => ITEMS[k].sell && this.has(k)).map((k) => ({ id: k, label: ITEMS[k].name, note: `×${this.has(k)}　+${ITEMS[k].sell} 露珠`, desc: ITEMS[k].desc, icon: ITEMS[k].icon }));
        return v.shop!.map((x) => ({ id: x.item, label: ITEMS[x.item].name, note: `${this.priceOf(x.price)} 露珠`, desc: `${ITEMS[x.item].desc}（已有 ${this.has(x.item)}）`, icon: ITEMS[x.item].icon, off: p.dew < this.priceOf(x.price) }));
      },
      pick: (e, t) => {
        if (v.craft) {
          this.take(v.craft.find((r) => r.make === e.id)!.from);
          this.give([{ item: e.id, n: 1 }]);
          this.count((s) => s.kind === 'craft' && s.item === e.id);
          g.audio.play('bite');
        } else if (t === 1) { this.take([{ item: e.id, n: 1 }]); p.dew += ITEMS[e.id].sell!; g.audio.play('coin'); }
        else { p.dew -= this.priceOf(v.shop!.find((x) => x.item === e.id)!.price); this.give([{ item: e.id, n: 1 }]); g.audio.play('coin'); }
        g.syncHud();
      },
    });
  }

  // ================================================================ quests
  private def(id: string) { return QUESTS.find((q) => q.id === id); }
  private step(q: QuestDef): StepDef | null { const st = this.s.quests[q.id]; return st?.st === 1 ? q.steps[st.step] ?? null : null; }
  private goal(s: StepDef): number { return s.kind === 'collect' ? COLLECT[s.set].at.length : s.kind === 'sequence' ? SEQUENCES[s.set].order.length : s.kind === 'align' ? ALIGNS[s.set].nodes.length : 'count' in s ? s.count : 1; }
  private amount(q: QuestDef, s: StepDef): number {
    const st = this.s.quests[q.id];
    return s.kind === 'have' ? this.has(s.item) : s.kind === 'waystones' ? this.s.stones.filter((id) => !s.among || s.among.includes(id)).length : s.kind === 'collect' || s.kind === 'sequence' || s.kind === 'align' ? st.got.length : st.n;
  }
  private ready(q: QuestDef) { const st = this.s.quests[q.id]; return st?.st === 1 && st.step >= q.steps.length && this.enough(q.take); }
  private stepText(q: QuestDef): string {
    const s = this.step(q);
    if (!s) return this.enough(q.take) ? q.back : `再备齐：${q.take!.map((x) => `${ITEMS[x.item].name} ${Math.min(this.has(x.item), x.n)}/${x.n}`).join('、')}`;
    const n = this.goal(s);
    return n > 1 ? `${s.text}（${Math.min(this.amount(q, s), n)}/${n}）` : s.text;
  }
  private tracked() { const q = this.def(this.s.track); return q && this.s.quests[q.id]?.st === 1 ? q : null; }
  /** bump every current step the predicate accepts */
  private count(match: (s: StepDef) => boolean) {
    for (const q of QUESTS) { const s = this.step(q); if (s && match(s)) this.s.quests[q.id].n++; }
    this.progress();
  }
  /** advance finished steps */
  private progress() {
    const { g } = this;
    for (const q of QUESTS) for (let s = this.step(q); s && this.amount(q, s) >= this.goal(s); s = this.step(q)) {
      const st = this.s.quests[q.id];
      st.step++;
      st.n = 0;
      st.got = [];
      g.audio.play('secret');
      g.ui.toast(st.step < q.steps.length ? q.steps[st.step].text : q.back);
    }
    this.hud();
  }
  available(npc: string) { return QUESTS.find((q) => q.giver === npc && !this.s.quests[q.id] && this.meets(q.needs)); }

  /** first claim on a conversation: hand in a finished quest or play a `talk` step */
  async deliver(key: string): Promise<boolean> {
    const { g } = this;
    for (const q of QUESTS) {
      const s = this.step(q);
      if (s?.kind === 'talk' && s.npc === key) { await this.say(key, s.lines); this.s.quests[q.id].n++; this.progress(); g.save(); return true; }
      if (taker(q) !== key || !this.ready(q)) continue;
      await this.say(key, q.thanks);
      this.s.quests[q.id].st = 2;
      if (this.s.track === q.id) this.s.track = 'main';
      if (q.take) this.take(q.take);
      const r = q.reward, first = r.items?.[0];
      const text = [...(r.items ?? []).map((x) => `${ITEMS[x.item].name} ×${x.n}`), r.dew ? `露珠 ×${r.dew}` : ''].filter(Boolean).join('　');
      const grant = () => { this.give(r.items ?? []); g.player.dew += r.dew ?? 0; };
      if (first) await g.itemGet(ITEMS[first.item].name, `${text}<br/>${ITEMS[first.item].desc}`, grant, undefined, `<svg viewBox="0 0 32 32">${ITEMS[first.item].icon}</svg>`);
      else { grant(); g.syncHud(); }
      if (r.xp) this.gain(r.xp);
      g.save();
      return true;
    }
    return false;
  }
  /** topics beside plain talk; true = the player chose one (or left) */
  async services(key: string): Promise<boolean> {
    const list = SERVICES.filter((v) => v.npc === key && this.meets(v.needs));
    if (!list.length) return false;
    let choice = '';
    await this.menu({
      title: this.g.npcs[key].name,
      entries: () => [{ id: 'talk', label: '交谈', note: this.available(key) ? '有新的委托' : '' }, ...list.map((v, i) => ({ id: String(i), label: v.label })), { id: 'bye', label: '告辞' }],
      pick: (e) => { choice = e.id; return true; },
    });
    if (choice === 'talk') { this.g.busy = true; return false; }
    if (list[+choice] && choice !== '') await this.service(list[+choice]);
    return true;
  }
  /** last claim: a new quest, or every other time a reminder */
  async offerQuest(key: string): Promise<boolean> {
    const { g } = this, q = this.available(key);
    if (q) {
      await this.say(key, q.offer);
      this.s.quests[q.id] = { st: 1, step: 0, n: 0, got: [] };
      this.s.track = q.id;
      g.audio.play('secret');
      g.ui.toast('新的委托', q.title);
      this.progress();
      g.save();
      return true;
    }
    const cur = QUESTS.find((x) => x.giver === key && this.s.quests[x.id]?.st === 1 && !(x.turnIn && this.ready(x)));
    if (cur && (this.turn = !this.turn)) { await this.say(key, cur.remind); return true; }
    return false;
  }
  private turn = false;
  /** idle lines of NPCs defined in content */
  lines(key: string): string[] { return (NPCS.find((n) => n.key === key)?.lines ?? VILLAGERS[key] ?? []).find((l) => this.meets(l.when))?.say ?? ['……']; }

  private defeated(f: Foe) {
    this.gain(FOE_XP[f.kind as FoeKind]);
    for (let i = 0; i < this.stat('dewDrop'); i++) this.g.ctx.drop('dew', f.pos.x, f.pos.y + 0.5, f.pos.z);
    for (const l of LOOT) if (l.foe === f.kind && Math.random() < l.chance) { this.give([{ item: l.item, n: 1 }]); this.g.ui.toast(ITEMS[l.item].name, `+1（共 ${this.has(l.item)}）`); }
    this.count((s) => (s.kind === 'defeat' && (s.foe === 'any' || s.foe === f.kind)) || (s.kind === 'elite' && this.elite?.foe === f && this.elite.id === s.elite));
    if (this.elite?.foe === f) { this.elite = null; this.g.hitStop(0.2); this.g.save(); }
  }

  /** areas with a single way in: aim for the entrance while hero and goal are on different sides of it */
  route(t: { x: number; z: number } | null): { x: number; z: number } | null {
    if (!t) return t;
    const p = this.g.player.pos;
    for (const { zone, outer, inner } of PASSAGES) {
      const here = zoneAt(p.x, p.z) === zone, there = zoneAt(t.x, t.z) === zone;
      if (here === there) continue;
      const [x, z] = here ? inner : outer, [ex, ez] = here ? outer : inner;
      // close to the near end (or already on the way): head for the far end
      return this.dist(x, z) < 3 || this.dist(ex, ez) < Math.hypot(ex - x, ez - z) ? { x: ex, z: ez } : { x, z };
    }
    return t;
  }
  /** where the golden guide should point for the followed quest */
  target(): { x: number; z: number } | null {
    const q = this.tracked();
    if (!q) return null;
    const near = (l: Array<{ x: number; z: number }>) => l.reduce<{ x: number; z: number } | null>((a, b) => (!a || this.dist(b.x, b.z) < this.dist(a.x, a.z) ? b : a), null);
    const plant = (item: string) => near(this.nodes.filter((n) => n.item === item && n.away <= 0).map((n) => n.pos));
    const s = this.step(q);
    if (!s) { const miss = q.take?.find((x) => this.has(x.item) < x.n); return miss ? plant(miss.item) : this.g.npcs[taker(q)].pos; }
    if (s.mark) return near(s.mark.map(([x, z]) => ({ x, z })));
    switch (s.kind) {
      case 'collect': return near(this.loose.filter((l) => l.group.visible).map((l) => l.pos));
      case 'have': return plant(s.item);
      case 'craft': {
        const r = SERVICES.flatMap((v) => v.craft ?? []).find((x) => x.make === s.item), miss = r?.from.find((x) => this.has(x.item) < x.n);
        return miss ? plant(miss.item) : this.g.npcs[s.npc].pos;
      }
      case 'defeat': return near(this.g.enemies.list.filter((f) => f.alive && (s.foe === 'any' || f.kind === s.foe)).map((f) => f.pos));
      case 'elite': return this.elite?.foe.pos ?? null;
      case 'visit': return { x: s.at[0], z: s.at[1] };
      case 'talk': return this.g.npcs[s.npc].pos;
      case 'waystones': return near(this.stones.filter((w) => !this.s.stones.includes(w.def.id) && (!s.among || s.among.includes(w.def.id))).map((w) => w.pos));
      case 'align': { const got = this.s.quests[q.id].got; return near(this.vanes.filter((v) => v.set === s.set && !got.includes(v.i)).map((v) => v.pos)); }
      case 'sequence': {
        const l = this.lamps.filter((x) => x.set === s.set), next = SEQUENCES[s.set].order[this.s.quests[q.id].got.length];
        // the riddle is the player's: show the place first, the answer only after two slips (or on the relaxed setting)
        if (this.slips >= 2 || this.difficulty.id === 'easy') return l.find((x) => x.id === next)?.pos ?? null;
        const mid = { x: l.reduce((a, x) => a + x.pos.x, 0) / l.length, z: l.reduce((a, x) => a + x.pos.z, 0) / l.length };
        return this.dist(mid.x, mid.z) > 10 ? mid : { x: this.g.player.pos.x, z: this.g.player.pos.z };
      }
    }
  }

  // ================================================================ interactions
  offers(offer: Offer) {
    for (const l of this.loose) if (l.group.visible) offer(l.pos, 1.6, COLLECT[l.set].label, () => this.pickLoose(l));
    for (const l of this.lamps) { const c = this.riddle(l.set); if (c && !c.got.includes(l.i)) offer(l.pos, 1.6, `点亮莲灯 · ${l.name}`, () => this.touchLamp(l)); }
    for (const v of this.vanes) { const c = this.riddle(v.set, 'align'); if (c && !c.got.includes(v.i)) offer(v.pos, 1.7, `转动${ALIGNS[v.set].label} · ${v.def.name}`, () => this.turnVane(v, c)); }
    for (const d of this.glides) if (this.meets(d.def.needs)) offer(d.pos, 1.9, d.def.label, () => this.glide(d.def));
    for (const n of this.nodes) if (n.away <= 0) offer(n.pos, 1.3, n.label, () => this.gather(n));
    for (const w of this.stones) offer(w.pos, 1.9, this.s.stones.includes(w.def.id) ? '路石 · 远行' : '唤醒路石', () => this.touchStone(w));
  }
  private pickLoose(l: Loose) {
    const { g } = this;
    g.player.face(l.pos.x, l.pos.z);
    g.player.act('pickup', 0.6);
    g.audio.play('pickup', { pitch: 0.8 });
    g.fx.burst('glow', l.pos.x, l.pos.y + 0.5, l.pos.z, 12, { color: GOLD, speed: 1.3, up: 1.6 });
    for (const q of QUESTS) {
      const s = this.step(q), st = this.s.quests[q.id];
      if (s?.kind === 'collect' && s.set === l.set && !st.got.includes(l.i)) { st.got.push(l.i); g.ui.toast(COLLECT[l.set].toast, `${st.got.length}/${this.goal(s)}`); }
    }
    this.refresh();
    this.progress();
    g.save();
  }
  /** progress of the quest that is asking for this set of lamps or vanes right now */
  private riddle(set: string, kind: 'sequence' | 'align' = 'sequence'): QuestState | null {
    for (const q of QUESTS) { const s = this.step(q); if (s?.kind === kind && s.set === set) return this.s.quests[q.id]; }
    return null;
  }
  private lampLit(l: { set: string; i: number }, kind: 'sequence' | 'align' = 'sequence'): boolean {
    const c = this.riddle(l.set, kind);
    if (c) return c.got.includes(l.i);
    return QUESTS.some((q) => { const st = this.s.quests[q.id], i = q.steps.findIndex((s) => s.kind === kind && s.set === l.set); return i >= 0 && !!st && (st.st === 2 || st.step > i); });
  }
  private touchLamp(l: Lamp) {
    const { g } = this, c = this.riddle(l.set)!, q = SEQUENCES[l.set];
    g.player.face(l.pos.x, l.pos.z);
    g.player.act('interact', 0.5);
    if (q.order[c.got.length] !== l.id) {
      c.got = [];
      this.slips++;
      g.audio.play('uiMove', { pitch: 0.6 });
      g.fx.burst('dust', l.pos.x, l.pos.y + 0.8, l.pos.z, 6, { color: 0x9aa89a, speed: 0.8, up: 0.8, size: 0.3 });
      this.hud();
      void g.talk(g.say(q.label, q.wrong)).then(() => { if (this.slips === 2) g.ui.toast('金色指引会带你去下一盏灯'); });
      return;
    }
    c.got.push(l.i);
    g.audio.play('rune', { pitch: 0.9 + c.got.length * 0.1 });
    g.fx.burst('glow', l.pos.x, l.pos.y + 0.9, l.pos.z, 14, { color: q.nodes.find((n) => n.id === l.id)!.tint, speed: 1.4, up: 1.7, life: 1.3 });
    g.ui.toast(`${q.label} · ${l.name}`, `${c.got.length}/${q.order.length}`);
    if (c.got.length === q.order.length) this.slips = 0;
    this.progress();
    g.save();
  }
  private turnVane(v: Vane, c: QuestState) {
    const { g } = this;
    g.player.face(v.pos.x, v.pos.z);
    g.player.act('interact', 0.4);
    v.dir++;
    g.audio.play('blockPush', { volume: 0.5, pitch: 1.5 });
    if (v.dir % 4 !== v.def.want) { g.ui.toast(`${v.def.name}标`, `现在望${DIRS[v.dir % 4]}`); return; }
    c.got.push(v.i);
    g.audio.play('rune', { pitch: 1.1 + c.got.length * 0.1 });
    g.fx.burst('glow', v.pos.x, v.pos.y + 2.1, v.pos.z, 14, { color: GOLD, speed: 1.4, up: 1.2, life: 1.2 });
    g.ui.toast(`${v.def.name}标望${DIRS[v.def.want]}，锁住了`, `${c.got.length}/${ALIGNS[v.set].nodes.length}`);
    this.progress();
    g.save();
  }
  /** hang on to the kite and sail down; the interact or roll key hurries the trip */
  private async glide(def: (typeof GLIDES)[number]) {
    const { g } = this, p = g.player;
    if (g.enemies.threat(6.5) > 0) { await g.talk(g.say(undefined, '附近还有危险，先别急着起飞。')); return; }
    let to = '';
    await this.menu({ title: def.label, sub: () => '风往哪儿吹？', entries: () => def.to.map((t) => ({ id: t.id, label: t.name })), pick: (e) => { to = e.id; return true; } });
    const dest = def.to.find((t) => t.id === to);
    if (!dest) return;
    const a = p.pos.clone(), b = this.free(dest.at, 0.4), d = Math.hypot(b.x - a.x, b.z - a.z), dur = 2 + d / 12, kite = buildKite(0xe8a23a, 0x3f8fa8, 1.5);
    g.busy = p.locked = p.aloft = true;
    g.ui.prompt(null);
    p.state = 'free';
    p.facing = Math.atan2(b.x - a.x, b.z - a.z);
    kite.group.rotation.set(-0.95, p.facing + Math.PI, 0, 'YXZ');
    g.root.add(kite.group);
    g.audio.play('windBlade', { pitch: 0.7 });
    g.cam.setZoomBias(7);
    g.ui.toast('乘风而下', `${g.ui.key('interact')}：飞快些`);
    for (let k = 0, last = g.time, fast = false; k < 1;) {
      await g.wait(0.001);
      fast ||= k > 0.05 && (g.input.pressed('interact') || g.input.pressed('roll'));
      k = Math.min(1, k + ((g.time - last) / dur) * (fast ? 3 : 1));
      last = g.time;
      const e = k * k * (3 - 2 * k), y = a.y + (b.y - a.y) * e + Math.sin(Math.PI * Math.min(1, k * 1.02)) * 5.5;
      p.pos.set(a.x + (b.x - a.x) * e, Math.max(y, k < 0.9 ? heightAt(a.x + (b.x - a.x) * e, a.z + (b.z - a.z) * e) + 1.5 * Math.min(1, k * 8, (1 - k) * 8) : y), a.z + (b.z - a.z) * e);
      kite.group.position.set(p.pos.x, p.pos.y + 1.75, p.pos.z);
      kite.group.rotation.z = Math.sin(g.time * 2) * 0.08;
      kite.flap(g.time);
    }
    g.root.remove(kite.group);
    p.aloft = false;
    p.teleport(b.x, b.z);
    g.fx.burst('dust', b.x, b.y + 0.1, b.z, 8, { color: 0xd9cdb6, speed: 1.6, up: 0.6, size: 0.45 });
    g.audio.play('roll');
    g.cam.setZoomBias(0);
    g.busy = p.locked = false;
    g.save();
  }
  private gather(n: Node) {
    const { g } = this, k = 1 + this.stat('forage');
    g.player.face(n.pos.x, n.pos.z);
    g.player.act('pickup', 0.5);
    n.away = REGROW_SEC;
    g.audio.play('cutGrass', { volume: 0.6, pitch: 1.2 });
    g.fx.burst('leaf', n.pos.x, n.pos.y + 0.4, n.pos.z, 7, { color: 0x9ac868, speed: 1.4, up: 1.8 });
    this.give([{ item: n.item, n: k }]);
    g.ui.toast(ITEMS[n.item].name, `+${k}（共 ${this.has(n.item)}）`);
  }
  private async touchStone(w: Stone) {
    const { g, s } = this, p = g.player;
    p.face(w.pos.x, w.pos.z);
    if (!s.stones.includes(w.def.id)) {
      p.act('interact', 0.7);
      s.stones.push(w.def.id);
      g.audio.play('rune');
      g.fx.burst('glow', w.gem.position.x, w.gem.position.y, w.gem.position.z, 18, { color: GOLD, speed: 1.6, up: 1.6, life: 1.4 });
      p.health = p.maxHealth;
      g.syncHud();
      await g.talk(g.say(`路石 · ${w.def.name}`, ...w.def.lines));
      g.ui.toast('路石亮了', `已亮 ${s.stones.length} 块`);
      if (s.stones.length === 2) g.ui.toast('现在可以在亮着的路石之间远行');
      this.progress();
      g.save();
      return;
    }
    if (g.enemies.threat(6.5) > 0) { await g.talk(g.say(undefined, '附近还有危险，静不下心来。')); return; }
    let to = '';
    await this.menu({
      title: '远行', sub: () => '摸着石头，想着要去的地方', empty: '还没有别的路石亮着。再唤醒一块，就能往来其间。',
      entries: () => this.stones.filter((x) => x !== w && s.stones.includes(x.def.id)).map((x) => ({ id: x.def.id, label: x.def.name })),
      pick: (e) => { to = e.id; return true; },
    });
    const dest = this.stones.find((x) => x.def.id === to);
    if (!dest) return;
    g.busy = p.locked = true;
    g.audio.play('rune', { pitch: 1.2 });
    await g.ui.fade(1, 0.6);
    const at = this.free([dest.pos.x, dest.pos.z + 1.5], 0.35);
    p.teleport(at.x, at.z, 0);
    g.cam.snap(p.pos, zoneAt(at.x, at.z));
    await g.wait(0.2);
    void g.ui.fade(0, 0.8);
    g.busy = p.locked = false;
    g.save();
  }

  // ================================================================ world state
  /** loose quest objects and named foes exist only while their step is current */
  private refresh() {
    const steps = QUESTS.map((q) => ({ q, s: this.step(q) }));
    for (const l of this.loose) l.group.visible = steps.some(({ q, s }) => s?.kind === 'collect' && s.set === l.set && !this.s.quests[q.id].got.includes(l.i));
    const e = steps.find(({ s }) => s?.kind === 'elite')?.s;
    if (e?.kind === 'elite' && !this.elite && !this.g.busy) {
      const d = ELITES[e.elite], at = this.free(d.at, 0.9, true), foe = this.g.enemies.elite(at.x, at.z, d);
      foe.onBrood = () => { for (let i = 0; i < d.brood; i++) { const p = this.free([foe.pos.x + 2.4 * (i % 2 ? 1 : -1), foe.pos.z + 1.6], 0.4, true); this.g.enemies[BROOD[d.style]](p.x, p.z, true); } this.g.ui.toast(d.broodSay); };
      this.elite = { id: e.elite, foe };
      this.g.sfx('enemyWindup', at, 1, 0.5);
      this.g.fx.burst('dust', at.x, at.y + 0.2, at.z, 16, { color: 0x9a8a70, speed: 2.4, up: 1.4, size: 0.6 });
    }
  }
  /** after a rest: plants are back, and so are the ordinary foes the hero is not standing next to */
  rested() {
    for (const n of this.nodes) n.away = 0;
    for (const f of this.field) if (f.foe?.gone && this.dist(...SPAWNS[f.i].at) > 12) { f.foe = this.spawn(f.i); f.gone = 0; }
  }
  update(dt: number) {
    const { g } = this, p = g.player, t = g.time;
    this.guardT -= dt;
    this.evadeCd -= dt;
    if (this.gust > 0 && (this.gust -= dt) > 0 && Math.random() < dt * 14) g.fx.burst('glow', p.pos.x, p.pos.y + 0.5, p.pos.z, 1, { color: 0xbfe6f2, speed: 0.8, up: 0.9, size: 0.12, life: 0.5 });
    if (this.speedT > 0 && (this.speedT -= dt) <= 0) { this.apply(); g.ui.toast('疾风散了'); }
    this.refresh();
    // "visit" steps
    if (!g.busy && g.mode === 'play' && p.state !== 'dead') for (const q of QUESTS) {
      const s = this.step(q);
      if (s?.kind !== 'visit' || this.dist(...s.at) > s.r) continue;
      this.s.quests[q.id].n = 1;
      this.progress();
      if (s.lines) void g.talk(g.say(undefined, ...s.lines)).then(() => g.save());
      break;
    }
    for (const n of this.nodes) {
      if (n.away > 0) n.away -= dt;
      n.group.visible = n.away <= 0;
      n.glow.material.opacity = 0.16 + 0.1 * Math.sin(t * 2 + n.pos.x);
    }
    for (const w of this.stones) {
      w.k += ((this.s.stones.includes(w.def.id) ? 1 : 0) - w.k) * Math.min(1, dt * 2);
      w.gem.position.y = w.pos.y + 1.85 + Math.sin(t * 1.5 + w.pos.x) * 0.05;
      w.gem.rotation.y = t * 0.6;
      w.mat.emissiveIntensity = 0.1 + w.k * 1.1;
      w.halo.material.opacity = w.k * (0.34 + 0.06 * Math.sin(t * 2.2 + w.pos.z));
    }
    for (const l of this.lamps) { const k = this.lampLit(l) ? 1 : 0; if (Math.abs(k - l.k) > 0.002) l.setLit((l.k += (k - l.k) * Math.min(1, dt * 3))); }
    for (const v of this.vanes) {
      const lit = this.lampLit(v, 'align');
      if (lit && v.dir % 4 !== v.def.want) v.dir = v.shown = v.def.want; // a loaded journey
      if (Math.abs(v.dir - v.shown) > 0.001) v.setDir((v.shown += (v.dir - v.shown) * Math.min(1, dt * 7)));
      if (Math.abs((lit ? 1 : 0) - v.k) > 0.002) v.setLit((v.k += ((lit ? 1 : 0) - v.k) * Math.min(1, dt * 3)));
    }
    for (const s of SCENERY) g.world.scenery[s.id]?.(this.meets(s.when));
    // a hunt must never run dry: when nobody of the wanted kind is left, their spots fill again without the usual wait
    const hunted = QUESTS.map((q) => this.step(q)).find((s) => s?.kind === 'defeat' && !g.enemies.list.some((f) => f.alive && (s.foe === 'any' || f.kind === s.foe)));
    this.lonelyT = hunted ? this.lonelyT + dt : 0;
    if (hunted?.kind === 'defeat' && this.lonelyT > 4) for (const f of this.field) if (f.foe?.gone && (hunted.foe === 'any' || SPAWNS[f.i].foe === hunted.foe) && this.dist(...SPAWNS[f.i].at) > 5) { f.foe = this.spawn(f.i); f.gone = 0; }
    for (const l of this.loose) if (l.group.visible) (l.group.children[1] as THREE.Sprite).material.opacity = 0.6 + 0.2 * Math.sin(t * 3);
    for (const f of this.field) if (!f.foe) { if (this.meets(SPAWNS[f.i].when)) f.foe = this.spawn(f.i); } else if (f.foe.gone && (f.gone += dt) > RESPAWN_SEC && this.dist(...SPAWNS[f.i].at) > 26) { f.foe = this.spawn(f.i); f.gone = 0; }
    // relaxed difficulty: leaves grow back out of combat
    this.calm = g.enemies.threat(9) > 0 || p.state === 'hurt' ? 0 : this.calm + dt;
    if (this.difficulty.regenEvery && this.calm > 3 && p.health > 0 && p.health < p.maxHealth) { if ((this.regen += dt) >= this.difficulty.regenEvery) { this.regen = 0; p.health++; g.syncHud(); } } else this.regen = 0;
    // health bar of a named foe
    const e = this.elite?.foe, on = !!e && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 13;
    if (on) g.ui.boss(ELITES[this.elite!.id].name, Math.max(0, e!.hp / e!.maxHp)); else if (this.barOn) g.ui.boss(null, 0);
    this.barOn = on;
    this.updateNews(dt, t);
  }
  /** a small mark over villagers who have something new to say */
  private updateNews(dt: number, t: number) {
    const { g } = this;
    if ((this.newsT -= dt) <= 0) {
      this.newsT = 0.5;
      for (const key of Object.keys(g.npcs)) {
        const done = QUESTS.some((q) => (taker(q) === key && this.ready(q)) || (() => { const s = this.step(q); return s?.kind === 'talk' && s.npc === key; })());
        const fresh = !!this.available(key) || g.extras.hasNews(key) || (key === 'elder' && !g.f.metElder);
        const sp = (this.news[key] ??= this.newsSprite());
        sp.visible = done || fresh;
        sp.material.map = newsTex(done ? '?' : '!');
      }
    }
    for (const [key, sp] of Object.entries(this.news)) {
      const n = g.npcs[key], h = key === 'child' ? 1.55 : 2.05;
      sp.position.set(n.pos.x, n.pos.y + h + Math.sin(t * 2.4 + n.pos.x) * 0.06, n.pos.z);
    }
  }
  private newsSprite() {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: newsTex('!'), transparent: true, depthWrite: false }));
    s.scale.setScalar(0.75);
    this.g.root.add(s);
    return s;
  }

  // ================================================================ journal & save
  journal(): JournalData['quests'] {
    return QUESTS.filter((q) => this.s.quests[q.id]).map((q) => { const done = this.s.quests[q.id].st === 2; return { title: q.title, text: done ? q.epilogue : this.stepText(q), done }; });
  }
  load(d: Partial<RpgSave> | undefined) {
    const s = this.s, num = (o: Record<string, number> | undefined, keys: string[], max = 999) => Object.fromEntries(keys.map((k) => [k, clamp(Math.floor(+(o?.[k] ?? 0)) || 0, 0, max)]).filter(([, v]) => v));
    if (d) {
      // unknown ids are dropped, so removing or renaming content never breaks an old save
      s.bag = num(d.bag, Object.keys(ITEMS));
      s.xp = clamp(Math.floor(+(d.xp ?? 0)) || 0, 0, LEVELS[LEVELS.length - 1]);
      s.talents = {};
      for (const t of TALENTS) { const r = clamp(Math.floor(+(d.talents?.[t.id] ?? 0)) || 0, 0, t.max); if (r) s.talents[t.id] = r; }
      s.quick = ITEMS[d.quick ?? '']?.use ? d.quick! : 'salve';
      s.stones = WAYSTONES.map((w) => w.id).filter((id) => d.stones?.includes(id));
      s.quests = {};
      for (const q of QUESTS) { const o = d.quests?.[q.id]; if (o) s.quests[q.id] = { st: o.st === 2 ? 2 : 1, step: clamp(+o.step || 0, 0, q.steps.length), n: +o.n || 0, got: Array.isArray(o.got) ? o.got : [] }; }
      s.track = this.def(d.track ?? '') ? d.track! : 'main';
    }
    this.apply();
    this.refresh();
    this.progress();
  }
}

/** who hears the report of a finished quest */
const taker = (q: QuestDef) => q.turnIn ?? q.giver;

const cache: Record<string, THREE.CanvasTexture> = {};
function newsTex(ch: string): THREE.CanvasTexture {
  if (cache[ch]) return cache[ch];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  // gold lozenge with a dark glyph: readable over grass, thatch and night alike
  x.translate(32, 32);
  x.rotate(Math.PI / 4);
  x.fillStyle = '#ffc94a';
  x.strokeStyle = 'rgba(48,30,10,.95)';
  x.lineWidth = 4;
  x.fillRect(-19, -19, 38, 38);
  x.strokeRect(-19, -19, 38, 38);
  x.rotate(-Math.PI / 4);
  x.fillStyle = '#3a2408';
  x.font = '700 34px Arial, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(ch, 0, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (cache[ch] = t);
}
