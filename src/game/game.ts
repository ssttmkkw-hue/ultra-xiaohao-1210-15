// Mossbrook – game orchestration: boot, main loop, interactions, quest flow, cinematics.
import * as THREE from 'three';
import { Stage, QUALITY, QualityName } from '../render/stage';
import { textures } from '../art/textures';
import { mats, G } from '../art/materials';
import { PAL } from '../art/style';
import { SPOT, carveMarsh, heightAt, zoneAt, Zone, pathSamples, streamPath, lakeDistance, marshAt, wearSites, WATER } from '../world/layout';
import { buildTerrain } from '../world/terrain';
import { Grass } from '../world/grass';
import { buildNature } from '../world/nature';
import { buildWater, buildWaterfall, addRipple } from '../world/water';
import { buildWorld, World } from '../world/world';
import { buildMarsh } from '../world/marsh';
import { buildButterflies, buildFallingLeaves, buildMotes, buildPuffs, buildSunShafts, buildFish, PuffSource } from '../world/life';
import { Physics, DynCollider } from './physics';
import { Input } from './input';
import { CameraRig } from './camera';
import { Particles, SwordTrail } from './fx';
import { Player } from './player';
import { Ctx, PickupKind, Swing } from './ctx';
import { Pickups, Pots, TallGrass, Chest, PushBlocks, RuneStone } from './props';
import { Npc, Critters, Enemies, Guardian, Foe } from './actors';
import { UI, DialogLine } from '../ui/ui';
import type { VillagerKind } from './character';
import { AudioSystem, MusicMood, Sfx } from '../audio/audio';
import { clamp, lerp, smoothstep } from '../core/noise';
import { Extras, ExtrasSave } from './extras';
import { TIME_NAMES } from './content';
import { Rpg, RpgSave } from './rpg';
import { NPCS } from '../content/places';
import { ITEMS } from '../content/items';

const RUNE_NAMES = ['林之符', '水之符', '石之符'];
const RUNE_DESC = ['古树守护的翠绿符文，带着新叶的气息。', '沉睡在湖心小岛的湛蓝符文，冰凉如晨露。', '遗迹机关守护的琥珀符文，沉稳而温热。'];
const AREA: Record<Zone, [string, string] | null> = {
  village: ['苔溪村', 'Mossbrook Village'], forest: ['向阳林', 'Sunlit Woods'], lake: ['镜湖', 'Mirror Lake'],
  ruins: ['心泉遗迹', 'Heartspring Ruins'], meadow: ['花甸', 'Blossom Meadow'], stream: null, marsh: ['萤沼', 'Firefly Marsh'],
};
const MUSIC: Record<Zone, MusicMood> = { village: 'village', forest: 'forest', lake: 'lake', ruins: 'ruins', meadow: 'village', stream: 'village', marsh: 'lake' };

const SAVE_KEY = 'mossbrook.save';
interface SaveData {
  v: 1; at: number; f: Game['f']; hp: number; max: number; dew: number; pos: [number, number];
  chests: string[]; lanterns: number[]; cells: Array<[number, number]>; x: ExtrasSave; r?: RpgSave;
}

interface Interact { d: number; label: string; run: () => void | Promise<void> }

export class Game {
  stage!: Stage;
  input = new Input();
  ui = new UI(this.input);
  audio = new AudioSystem();
  physics = new Physics();
  world!: World;
  cam!: CameraRig;
  player!: Player;
  fx = new Particles();
  trail = new SwordTrail();
  root = new THREE.Group();
  ctx!: Ctx;
  pickups!: Pickups;
  pots!: Pots;
  tall!: TallGrass;
  blocks!: PushBlocks;
  enemies!: Enemies;
  critters!: Critters;
  guardian!: Guardian;
  extras!: Extras;
  rpg!: Rpg;
  npcs: Record<string, Npc> = {};
  chests: Chest[] = [];
  runeStones: RuneStone[] = [];
  grass!: Grass;
  water!: THREE.Group;
  motes!: THREE.Mesh;
  shafts!: THREE.Mesh;
  butterflies!: THREE.Mesh;

  mode: 'boot' | 'title' | 'play' = 'boot';
  time = 0;
  restore = 0;
  private stopT = 0;
  private timers: Array<{ t: number; fn: (k: number) => void; dur: number; resolve: () => void }> = [];
  private zone: Zone = 'village';
  private zoneShown: Zone | null = null;
  private zoneT = 0;
  private music: MusicMood = 'none';
  private checkpoint = new THREE.Vector3(SPOT.start.x, 0, SPOT.start.y);
  private checkT = 0;
  private rippleT = 0;
  busy = false; // a cinematic / dialogue owns the hero
  private dying = false;
  private groveGuard: Foe[] = [];
  private bossShown = false;
  private wellT = 0;
  private rampPts: Array<[number, number]> = [];
  private params = new URLSearchParams(location.search);
  private frames = 0;
  private last = 0;
  private qualityName: QualityName = 'high';
  /** test hook: when true the RAF loop idles and a script drives update() directly */
  manual = false;
  private script: Array<[string, number]> = [];

  f = {
    metElder: false, runes: [false, false, false], forestShown: false, gateOpen: false, gateSeen: false, puzzleSolved: false,
    guardianAwake: false, guardianDead: false, restored: false, lanternsAll: false, bread: false, fisherTalk: 0, intro: false,
  };

  // ================================================================ boot
  async boot() {
    const ui = this.ui, P = this.params;
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    const coarse = matchMedia('(pointer: coarse)').matches;
    const saved = (P.get('q') || localStorage.getItem('mossbrook.q') || (coarse ? 'low' : 'high')) as QualityName;
    this.qualityName = QUALITY[saved] ? saved : 'high';
    this.autoQ = !P.get('q') && !localStorage.getItem('mossbrook.q') && !P.get('frames') && !navigator.webdriver;
    ui.setLoading(0.05);
    await nextFrame();
    textures();
    mats();
    ui.setLoading(0.2);
    await nextFrame();
    const stage = (this.stage = new Stage(canvas, QUALITY[this.qualityName]));
    stage.resize();
    window.addEventListener('resize', () => stage.resize());
    this.world = buildWorld(this.physics);
    stage.scene.add(this.world.group);
    ui.setLoading(0.4);
    await nextFrame();
    const nature = buildNature();
    stage.scene.add(nature.group);
    this.physics.addStatics(nature.colliders);
    carveMarsh();
    wearSites();
    buildMarsh(this.world, this.physics);
    ui.setLoading(0.62);
    await nextFrame();
    stage.scene.add(buildTerrain());
    this.water = buildWater();
    stage.scene.add(this.water);
    stage.scene.add(buildWaterfall(SPOT.waterfall.x, -23.4, -20.6, 2.8));
    this.grass = new Grass();
    this.grass.setDensity(stage.quality.grass);
    stage.scene.add(this.grass.group);
    ui.setLoading(0.8);
    await nextFrame();

    // ambient life
    const W = this.world;
    this.butterflies = buildButterflies(nature.flowerSpots, 70);
    const petals: Array<[number, number, number, number]> = [[-14.6, 4.5, 17.4, 2.6], [12.8, 4.5, 12.2, 2.6], [33.5, 4.8, 2.2, 2.8], [12.2, 4, 31.4, 2.4], [39.5, 4.5, 9.5, 2.6], [-5.8, 4, 34.2, 2.2]];
    const puffs: PuffSource[] = [...W.smoke];
    const fall = new THREE.Vector3(SPOT.waterfall.x, WATER + 0.3, -20.2);
    puffs.push({ pos: fall, kind: 'mist' }, { pos: fall.clone().add(new THREE.Vector3(0.8, 0.2, 0.5)), kind: 'mist' });
    if (W.spots.millWheel) puffs.push({ pos: W.spots.millWheel.clone().setY(WATER + 0.2), kind: 'steam' });
    this.motes = buildMotes(170);
    this.shafts = buildSunShafts([
      [SPOT.ancientTree.x + 2.5, heightAt(SPOT.ancientTree.x, SPOT.ancientTree.y), SPOT.ancientTree.y + 3.5, 2.6], [-21, heightAt(-21, 6), 6, 1.8], [SPOT.statue.x, heightAt(SPOT.statue.x, SPOT.statue.y), SPOT.statue.y + 1, 2.2],
      [SPOT.grove.x, heightAt(SPOT.grove.x, SPOT.grove.y), SPOT.grove.y, 2.4], [-17, heightAt(-17, -14), -14, 1.8], [-30, heightAt(-30, 14), 14, 1.6], [SPOT.heartTree.x + 1.5, 0.2, SPOT.heartTree.y + 2, 1.8],
      [SPOT.spring.x, heightAt(0, -41), SPOT.spring.y + 1, 2.6],
    ]);
    for (const m of [this.butterflies, buildFallingLeaves(nature.canopies, petals), this.motes, buildPuffs(puffs), this.shafts, buildFish(24)]) stage.scene.add(m);

    // gameplay objects
    stage.scene.add(this.root, this.fx.group, this.trail.mesh);
    this.cam = new CameraRig(stage);
    const self = this;
    this.player = new Player(this.physics, {
      swing: (n) => { this.audio.play((['swing1', 'swing2', 'swing3'] as Sfx[])[n]); },
      roll: () => { this.audio.play('roll'); this.puff(this.player.pos, 3); },
      dash: () => { this.audio.play('windBlade', { volume: 0.7, pitch: 1.3 }); },
      footstep: () => this.footstep(),
      touch: (d, dx, dz, dt) => { if (this.blocks.owns(d)) this.blocks.lean(d, dx, dz, dt); },
      bump: (d) => { if (this.pots.bump(d)) this.cam.shake(0.12); },
    });
    this.root.add(this.player.group);
    this.ctx = {
      root: this.root, physics: this.physics, audio: this.audio, fx: this.fx, player: this.player, cam: this.cam, world: W,
      get time() { return self.time; },
      hitStop: (s) => (this.stopT = Math.max(this.stopT, s)),
      sfx: (n, p, v, pitch) => this.sfx(n, p, v, pitch),
      drop: (k, x, y, z, n = 1) => { for (let i = 0; i < n; i++) this.pickups.spawn(k, x, y, z); },
      loot: (x, y, z, chance) => {
        if (Math.random() > chance) return;
        const hurt = this.player.health < this.player.maxHealth;
        if (hurt && Math.random() < 0.3) this.pickups.spawn('heart', x, y, z);
        else for (let i = 0, n = 1 + (Math.random() < 0.3 ? 1 : 0); i < n; i++) this.pickups.spawn('dew', x, y, z);
      },
      damagePlayer: (a, fx, fz, k) => this.damagePlayer(a, fx, fz, k),
    } as Ctx;
    this.pickups = new Pickups(this.ctx);
    this.pickups.onCollect = (k) => this.collect(k);
    this.pots = new Pots(this.ctx, W.potSpots);
    this.tall = new TallGrass(this.ctx);
    this.blocks = new PushBlocks(this.ctx, [[-2, 1], [2, -1]]);
    this.blocks.onSolved = () => void this.puzzleSolved();
    this.enemies = new Enemies(this.ctx);
    this.critters = new Critters(this.ctx);
    this.populate();
    this.extras = new Extras(this);
    this.rpg = new Rpg(this);
    // closed-gate rule: the plateau is unreachable except by the ramp corridor up to the gate
    this.rampPts = pathSamples('deep').filter((s) => s[1] < -18 && s[1] > SPOT.ruinGate.y - 0.4).map((s) => [s[0], s[1]]);
    this.physics.blockers.push((x, z) => {
      if (this.f.gateOpen || z > -19 || heightAt(x, z) < 3.3) return false;
      for (const [rx, rz] of this.rampPts) if (Math.hypot(x - rx, z - rz) < 2.0) return false;
      return true;
    });

    // ui wiring
    ui.onQuality = (q) => this.setQuality(q, true);
    ui.onVolume = (v) => { this.audio.setVolume(v); localStorage.setItem('mossbrook.v', String(v)); };
    ui.onBlip = () => this.audio.talkBlip(0.9 + Math.random() * 0.25);
    ui.onDifficulty = (id) => this.rpg.setDifficulty(id);
    ui.onGuide = (on) => { this.guideOn = on; localStorage.setItem('mossbrook.guide', on ? '1' : '0'); };
    ui.markSetting('d', this.rpg.difficultyId);
    ui.markSetting('g', this.guideOn ? '1' : '0');
    ui.menu.onMove = () => this.audio.play('uiMove');
    ui.onPause = (p) => { this.audio.play('uiOpen'); this.audio.duck(p ? 0.6 : 0, 0.3); if (p) this.save(); };
    ui.onJournal = () => this.toggleJournal();
    ui.onTitle = () => this.titleConfirm();
    window.addEventListener('pagehide', () => this.save());
    ui.markSetting('q', this.qualityName);
    const vol = +(localStorage.getItem('mossbrook.v') ?? '0.7');
    ui.markSetting('v', String(vol));
    this.audio.setVolume(vol);
    const gesture = () => { void this.audio.resume(); };
    window.addEventListener('pointerdown', gesture);
    window.addEventListener('keydown', gesture);
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'play' && !this.busy) ui.setPaused(true); });

    // initial state
    this.player.teleport(SPOT.start.x, SPOT.start.y, Math.PI);
    this.syncHud();
    ui.setLoading(1);
    this.applyMood(0);
    this.debugSetup();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
    await nextFrame();
    await nextFrame();
    ui.hideLoading();
    if (P.get('auto') || P.get('view')) this.startPlay(true);
    else this.showTitle();
    (window as unknown as Record<string, unknown>).__ready = true;
  }

  private populate() {
    const W = this.world, s = W.spots, E = this.enemies, C = this.critters;
    const npc = (key: string, kind: VillagerKind, name: string, pos: THREE.Vector3, facing: number, wander = 0) => (this.npcs[key] = new Npc(this.ctx, kind, name, pos, facing, wander));
    npc('elder', 'elder', '长老 · 艾芜', s.elder, 0.25);
    npc('baker', 'baker', '面包师 · 麦朵', s.bakeryStall.clone().add(new THREE.Vector3(0, 0, 0.5)), 0.1);
    npc('smith', 'smith', '匠人 · 铁柏', s.workshopBench.clone().add(new THREE.Vector3(0, 0, 0.9)), 0.3);
    npc('child', 'child', '小豆', s.child, 1.2, 3.2);
    npc('fisher', 'fisher', '渔翁 · 老蓑', s.fisher, 0.93);
    npc('herbalist', 'herbalist', '药师 · 苓', new THREE.Vector3(-5.0, heightAt(-5.0, 13.1), 13.1), 0.5);
    for (const d of NPCS) npc(d.key, d.look, d.name, new THREE.Vector3(d.at[0], 0, d.at[1]), d.facing);
    for (const n of Object.values(this.npcs)) { n.pos.y = this.physics.groundY(n.pos.x, n.pos.z); n.home.y = n.pos.y; }
    this.npcs.child.avoid = [this.npcs.herbalist.pos, this.npcs.elder.pos, this.npcs.smith.pos];

    // chests
    this.chests.push(new Chest(this.ctx, s.islandChest, -0.5, 'island'), new Chest(this.ctx, s.groveChest, 0.2, 'grove'), new Chest(this.ctx, s.fallsChest, -0.7, 'falls'),
      new Chest(this.ctx, s.campChest, -0.45, 'camp'), new Chest(this.ctx, s.ringChest, 0.1, 'ring'));
    // rune stones: forest (appears once the guards fall), water (in the island chest), stone (puzzle)
    const ped = W.pedestals;
    this.runeStones = [new RuneStone(this.ctx, 0, ped.forest.socket, false), new RuneStone(this.ctx, 1, s.islandChest.clone().setY(s.islandChest.y + 0.5), false), new RuneStone(this.ctx, 2, ped.stone.socket, false)];

    // enemies that belong to the main story; the ordinary ones are listed in content/places.ts
    this.groveGuard = [E.thornling(-25.2, -0.4), E.thornling(-30.2, -1.2), E.thornling(-23.6, -4.6)];
    this.guardian = E.addGuardian(s.guardian);
    this.guardian.onDeath = () => void this.guardianDefeated();
    this.guardian.onSummon = () => {
      for (const a of [2.2, -2.2]) {
        const x = this.guardian.home.x + Math.sin(a) * 6, z = this.guardian.home.z + 1 + Math.cos(a) * 6;
        E.thornling(x, z, true);
        this.fx.burst('dust', x, heightAt(x, z) + 0.2, z, 8, { color: 0x9a8a70, speed: 1.6, up: 1.2, size: 0.5 });
      }
      this.sfx('enemyWindup', this.guardian.pos, 1, 0.7);
    };

    // animals
    C.add('chicken', -2.9, 22.4, 3, 1.3); C.add('chick', -2.6, 23.0, 2, 1.0); C.add('cat', -6.4, 27.4);
    C.add('rabbit', 37.5, 8.6, 3, 2.5); C.add('rabbit', -8.2, 34.2, 2, 2);
    C.add('duck', 23.6, 37.6, 3, 2); C.add('duck', 33.2, 30.4, 2, 2);
    C.add('frog', 20.3, 16.3, 2, 0.8); C.add('frog', 21.0, -13.4, 2, 0.8); C.add('frog', 19.4, 33.6, 1);
    C.add('squirrel', -18.6, 17.4); C.add('squirrel', -23.2, -0.8); C.add('squirrel', -9.2, -12.4);
    C.add('deer', -37.4, 23.8); C.add('deer', -33.2, -12.2);
    C.add('bird', 1.6, 14.3, 2, 1); C.add('bird', 4.6, 22.2); C.add('bird', 26.6, 11.4, 2, 1); C.add('bird', -10.6, -13.0, 2, 1.2); C.add('bird', 0.6, 44.2, 2, 1.2); C.add('bird', 3.2, -33.2, 2, 1.5);
    // a few standing dew drops as breadcrumbs
    for (const [x, z] of [[0.4, 34], [0.8, 28.5], [-24.6, 0.6], [31.5, 10.6], [38.4, 0.4], [-33.2, 17.2], [40.9, 21.4], [-5.2, -22.6], [35.2, 33.4], [33.4, 34.9]]) this.pickups.spawn('dew', x, heightAt(x, z) + 0.34, z, false, 0);
  }

  // ================================================================ helpers
  wait(sec: number): Promise<void> {
    return this.tween(sec, () => {});
  }
  tween(sec: number, fn: (k: number) => void): Promise<void> {
    return new Promise((resolve) => this.timers.push({ t: 0, dur: Math.max(0.001, sec), fn, resolve }));
  }
  sfx(name: Sfx, pos?: THREE.Vector3 | null, volume = 1, pitch = 1) {
    if (!pos) { this.audio.play(name, { volume, pitch }); return; }
    const f = this.cam.focus;
    const dx = pos.x - f.x, d = Math.hypot(dx, pos.z - f.z);
    const v = volume * Math.pow(clamp(1 - d / 26), 1.5);
    if (v > 0.015) this.audio.play(name, { volume: v, pitch, pan: clamp(dx / 14, -1, 1) * 0.7 });
  }
  private puff(p: THREE.Vector3, n: number, color = 0xd9cdb6) {
    this.fx.burst('dust', p.x, p.y + 0.12, p.z, n, { color, speed: 1.1, up: 0.5, size: 0.4 });
  }
  private footstep() {
    const p = this.player, s = this.physics.surfaceAt(p.pos.x, p.pos.z);
    const run = p.speed > 3;
    this.audio.footstep(s, { run, volume: run ? 1 : 0.7 });
    if (s === 'water') {
      addRipple(p.pos.x, p.pos.z, 0.9);
      this.fx.burst('drop', p.pos.x, p.pos.y + p.wade * 0.5 + 0.1, p.pos.z, 4, { color: 0xdff6f2, speed: 1.3, up: 2.2 });
    } else if (run && (s === 'dirt' || s === 'sand')) this.puff(p.pos, 1, s === 'sand' ? 0xe6d8b0 : 0xc9b79c);
    else if (run && s === 'leaves' && Math.random() < 0.4) this.fx.burst('leaf', p.pos.x, p.pos.y + 0.1, p.pos.z, 1, { color: 0xb08a48, speed: 1, up: 1.2 });
  }
  private collect(k: PickupKind) {
    const p = this.player;
    if (k === 'ore') { this.extras.collectOre(); return; }
    if (k === 'dew') { p.dew++; this.audio.play('pickup', { pitch: 0.95 + Math.random() * 0.15 }); }
    else { p.health = Math.min(p.maxHealth, p.health + 1); this.audio.play('heart'); }
    this.syncHud();
  }
  private damagePlayer(amount: number, fromX: number, fromZ: number, knock = 6): boolean {
    const p = this.player;
    if (this.busy && !this.dying) return false;
    if (p.invuln <= 0 && p.state !== 'dead' && !p.locked && this.rpg.absorb()) {
      p.invuln = 0.9;
      this.audio.play('hitStone');
      this.fx.burst('spark', p.pos.x, p.pos.y + 0.8, p.pos.z, 12, { color: 0xffe9a0, speed: 3, up: 2 });
      return true;
    }
    if (!p.hurt(amount, fromX, fromZ, knock)) return false;
    this.audio.play('hurt');
    this.cam.shake(0.5);
    this.stopT = Math.max(this.stopT, 0.09);
    this.fx.burst('spark', p.pos.x, p.pos.y + 0.7, p.pos.z, 8, { color: 0xfff0d0, speed: 3, up: 2 });
    if (p.health <= 0) this.rpg.rescue();
    this.syncHud();
    if (p.health <= 0) void this.death();
    return true;
  }
  syncHud() {
    const p = this.player;
    this.ui.setHealth(p.health, p.maxHealth);
    this.ui.setRunes(this.f.runes);
    this.ui.setDew(p.dew);
    this.rpg?.hud();
  }
  private objective() { this.ui.objective(this.objectiveText()); }
  objectiveText(): string {
    const f = this.f, n = f.runes.filter(Boolean).length;
    let t: string;
    if (f.restored) t = '山谷苏醒了 —— 随意漫步吧';
    else if (!f.metElder) t = '去村中广场，找长老谈谈';
    else if (f.guardianDead) t = '将三枚符文嵌入心泉';
    else if (f.guardianAwake) t = '击败苔缚守卫';
    else if (n === 3) t = '带着三枚符文前往心泉';
    else if (f.gateOpen) t = `遗迹深处还藏着一枚符文（${n}/3）`;
    else if (f.runes[0] && f.runes[1]) t = '带着符文前往北方的遗迹古门';
    else t = `寻回散落的自然符文（${n}/3）`;
    return t;
  }
  /** if nobody chose a quality, step down automatically when the first seconds of play run slowly */
  private autoQuality(realDt: number) {
    if (!this.autoQ || this.mode !== 'play' || this.ui.paused) return;
    this.perfT += realDt;
    this.perfN++;
    if (this.perfT < 4) return;
    const fps = this.perfN / this.perfT;
    this.perfT = 0; this.perfN = 0;
    // high targets 60 fps on desktop; medium/low only step down when play drops under ~30
    if (fps < (this.qualityName === 'high' ? 50 : 30) && this.qualityName !== 'low') {
      const next: QualityName = this.qualityName === 'high' ? 'medium' : 'low';
      this.setQuality(next);
      this.ui.markSetting('q', next);
    } else this.autoQ = fps < 56 && this.qualityName !== 'low' ? this.autoQ : false;
    if (++this.perfRounds >= 3) this.autoQ = false;
  }
  private autoQ = false;
  private perfT = 0;
  private perfN = 0;
  private perfRounds = 0;
  private setQuality(q: QualityName, user = false) {
    this.qualityName = q;
    if (user) { localStorage.setItem('mossbrook.q', q); this.autoQ = false; }
    this.stage.setQuality(QUALITY[q]);
    this.grass.setDensity(QUALITY[q].grass);
  }
  /** grade + light mood from the restore amount */
  nightAmount = 0;
  private dusk = 0;
  setSky(dusk: number, night: number) {
    this.dusk = dusk;
    this.nightAmount = night;
    this.applyMood(this.restore);
  }
  private applyMood(r: number) {
    this.restore = r;
    G.uRestore.value = r;
    this.world.setBloom(r);
    const st = this.stage, post = st.post.params, d = this.dusk, n = this.nightAmount;
    // each value is laid out as day (dormant → restored), dusk, night
    const mix = (day: number, dusk: number, night: number) => lerp(lerp(day, dusk, d), night, n);
    post.warmth = mix(lerp(0.42, 0.82, r), 1.2, -0.6);
    post.saturation = mix(lerp(1.0, 1.12, r), 1.06, 0.86);
    post.bloom = mix(lerp(0.15, 0.24, r), 0.24, 0.34);
    post.haze = mix(lerp(0.24, 0.3, r), 0.34, 0.42);
    post.cloud = mix(0.5, 0.35, 0.25);
    post.vignette = mix(0.3, 0.36, 0.42);
    st.post.hazeColor.setRGB(mix(0.75, 1.0, 0.13), mix(0.82, 0.68, 0.22), mix(0.9, 0.55, 0.42));
    st.sun.color.setRGB(mix(1, 1, 0.55), mix(lerp(0.955, 0.9, r), 0.66, 0.7), mix(lerp(0.88, 0.74, r), 0.4, 1));
    st.sun.intensity = mix(lerp(2.85, 3.15, r), 2.9, 1.7);
    st.hemi.color.set(PAL.skyFill).lerp(_c.setRGB(0.72, 0.56, 0.78), d).lerp(_c.setRGB(0.42, 0.55, 1.0), n);
    st.hemi.intensity = mix(1.5, 1.35, 1.55);
    st.scene.environmentIntensity = mix(0.7, 0.5, 0.27);
    (st.scene.background as THREE.Color).setRGB(mix(0.018, 0.05, 0.004), mix(0.037, 0.03, 0.008), mix(0.027, 0.03, 0.02));
    G.uNight.value = n;
    G.uDayTint.value.setRGB(mix(1, 1.0, 0.24), mix(1, 0.8, 0.32), mix(1, 0.66, 0.5));
    this.world.setNight(Math.max(n, d * 0.35));
    (this.shafts.material as THREE.ShaderMaterial).uniforms.uStrength.value = mix(lerp(1, 1.7, r), 1.9, 0.8);
    this.water.traverse((o) => {
      const u = ((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.u;
      if (u?.uGlow) u.uGlow.value = r * 0.35;
    });
  }

  // ================================================================ title / start
  private showTitle() {
    this.mode = 'title';
    const d = this.readSave();
    this.saved = d;
    const runes = d ? d.f.runes.filter(Boolean).length : 0;
    this.ui.showTitle(true, d ? `${d.f.restored ? '山谷已苏醒' : d.f.gateOpen ? '遗迹古门已开' : `符文 ${runes}/3`} · ${TIME_NAMES[d.x.tod]?.[0] ?? '白昼'}` : null);
    this.ui.setTitleChoice(0);
    this.cam.cut({ target: new THREE.Vector3(1.5, 0.3, 19), distance: 44, ease: 4 });
    void this.ui.fade(0, 1.6);
    this.audio.setMusic('title');
    this.input.anyKey = false;
  }
  private saved: SaveData | null = null;
  private wipeAsked = false;
  private titleStick = 0;
  /** a click / key on the title: continue, or start over (asked twice, because it replaces the old journey) */
  private titleConfirm() {
    if (this.mode !== 'title') return;
    if (this.saved && this.ui.titleChoice === 1) {
      if (!this.wipeAsked) { this.wipeAsked = true; this.ui.setTitleChoice(1); this.ui.titleWarn('再按一次，旧的旅程会被覆盖'); this.audio.play('uiMove'); return; }
      this.saved = null;
      try { localStorage.removeItem(SAVE_KEY); } catch { /* storage unavailable */ }
    }
    void this.startPlay();
  }
  private toggleJournal() {
    const ui = this.ui;
    if (this.mode !== 'play') return;
    if (!ui.journalOpen && this.busy) return;
    if (ui.paused) ui.setPaused(false);
    this.audio.play('pageTurn');
    if (ui.journalOpen) ui.journal(false);
    else { ui.prompt(null); ui.journal(true, this.extras.journal(this.objectiveText())); }
  }

  // ================================================================ save & load
  /** saving is off for debug / screenshot runs so they never touch a real journey */
  private get canSave() { return !(this.params.get('auto') || this.params.get('view')); }
  private readSave(): SaveData | null {
    if (!this.canSave) return null;
    try {
      const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') as SaveData | null;
      return d && d.v === 1 && d.f && Array.isArray(d.f.runes) && Array.isArray(d.pos) && d.x ? d : null;
    } catch { return null; }
  }
  snapshot(): SaveData {
    const p = this.player, c = this.checkpoint;
    return {
      v: 1, at: Date.now(), f: { ...this.f, runes: [...this.f.runes] }, hp: Math.max(1, p.health), max: p.maxHealth, dew: p.dew, pos: [c.x, c.z],
      chests: this.chests.filter((x) => x.opened).map((x) => x.id), lanterns: this.world.lanterns.map((l, i) => (l.lit ? i : -1)).filter((i) => i >= 0),
      cells: this.blocks.blocks.map((b) => [b.cell[0], b.cell[1]]), x: JSON.parse(JSON.stringify(this.extras.s)), r: JSON.parse(JSON.stringify(this.rpg.s)),
    };
  }
  save() {
    if (this.mode !== 'play' || !this.canSave || this.busy || this.dying || !this.f.intro) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.snapshot())); } catch { /* private mode: play on without saving */ }
    this.saveT = 20;
  }
  private saveT = 20;
  /** rebuild the world state a saved journey left behind (called on a freshly booted world) */
  loadSave(d: SaveData) {
    const { f, world: W, player: p, enemies: E } = this;
    Object.assign(f, d.f, { runes: [!!d.f.runes[0], !!d.f.runes[1], !!d.f.runes[2]] });
    p.maxHealth = clamp(Math.round(+d.max) || 3, 3, 12);
    p.health = clamp(Math.round(+d.hp) || 1, 1, p.maxHealth);
    p.dew = Math.max(0, Math.round(+d.dew) || 0);
    for (const c of this.chests) if (d.chests?.includes(c.id)) c.openNow();
    for (const i of d.lanterns ?? []) W.lanterns[i]?.setLit(true);
    this.runeStones.forEach((s, i) => { s.taken = f.runes[i] || f.restored; });
    if (f.forestShown) {
      for (const g of this.groveGuard) E.banish(g);
      W.pedestals.forest.setLit(f.restored ? 1 : f.runes[0] ? 0.25 : 1);
      if (!this.runeStones[0].taken) this.runeStones[0].show();
    }
    if (f.gateOpen) {
      W.gate.setOpen(1);
      W.gate.door.enabled = false;
      W.gate.setRuneLit(0, 1);
      W.gate.setRuneLit(1, 1);
    }
    if (d.cells) this.blocks.restoreCells(d.cells, f.puzzleSolved);
    if (f.puzzleSolved) {
      W.pedestals.stone.setLit(f.restored ? 1 : f.runes[2] ? 0.25 : 1);
      if (!this.runeStones[2].taken) this.runeStones[2].show();
    }
    if (f.guardianDead) { E.banish(this.guardian); W.braziers.forEach((b) => b.setLit(1)); }
    else f.guardianAwake = false; // the fight starts over
    if (f.restored) {
      W.spring.setAwake(1);
      for (const i of [0, 1, 2]) W.spring.setSocketLit(i, 1);
      W.statue.setAwake(1);
      W.gate.setRuneLit(2, 1);
      this.restore = 1;
    }
    this.extras.load(d.x);
    this.rpg.load(d.r);
    let [x, z] = d.pos;
    if (!isFinite(x) || !isFinite(z) || !this.physics.walkable(x, z) || this.physics.blocked(x, z, 0.3)) { x = SPOT.start.x; z = SPOT.start.y; }
    p.teleport(x, z, 0);
    this.checkpoint.copy(p.pos);
    this.syncHud();
  }
  private zoneMusic(z: Zone): MusicMood {
    if (this.nightAmount > 0.5 && z !== 'ruins') return 'night';
    return this.f.restored ? 'restored' : MUSIC[z];
  }
  refreshMusic() { this.setMusic(this.zoneMusic(this.zone)); }
  hitStop(s: number) { this.stopT = Math.max(this.stopT, s); }

  private playT0 = 0;
  private debugShot: Parameters<CameraRig['setShot']>[0] = null;
  private async startPlay(skip = false) {
    if (this.mode === 'play') return;
    this.mode = 'play';
    const ui = this.ui;
    void this.audio.resume();
    this.audio.play('uiConfirm');
    if (!skip) { ui.showTitle(false); await ui.fade(1, 0.9); }
    const resumed = !skip && !!this.saved;
    if (resumed) this.loadSave(this.saved!);
    this.playT0 = this.time;
    if (this.debugShot) this.cam.cut(this.debugShot);
    else { this.cam.setShot(null); this.cam.snap(this.player.pos, zoneAt(this.player.pos.x, this.player.pos.z)); }
    this.zone = zoneAt(this.player.pos.x, this.player.pos.z);
    this.refreshMusic();
    ui.showHud(!this.debugShot);
    this.objective();
    // ?pre=N : fast-forward N seconds of simulation before the first rendered frame (automated screenshots)
    const pre = +(this.params.get('pre') || 0);
    if (skip && pre) {
      this.manual = true;
      for (let t = 0; t < pre; t += 0.05) { this.time += 0.05; this.update(0.05); await null; await null; await null; }
      this.manual = false;
    }
    await ui.fade(0, skip ? 0.3 : 1.4);
    if (!skip && !this.f.intro) {
      this.f.intro = true;
      this.zoneShown = 'village';
      ui.showArea('苔溪谷', 'Mossbrook Vale');
      await this.wait(3.4);
      if (!this.busy) await this.talk(this.say(undefined, '苔溪谷的心泉沉寂已久，溪水一天比一天瘦。', '听说村里的长老在等一位愿意帮忙的旅人——沿着石板路向北，就是苔溪村。'));
    }
  }
  private setMusic(m: MusicMood) {
    if (m === this.music) return;
    this.music = m;
    this.audio.setMusic(m);
  }

  // ================================================================ interactions
  say(who: string | undefined, ...texts: string[]): DialogLine[] {
    return texts.map((text) => ({ who, text }));
  }
  async talk(lines: DialogLine[], npc?: Npc) {
    this.busy = true;
    this.player.locked = true;
    if (npc) { npc.talking = true; this.player.face(npc.pos.x, npc.pos.z); this.audio.play('talk'); }
    this.cam.setZoomBias(-5);
    await this.ui.dialog(lines);
    this.cam.setZoomBias(0);
    if (npc) npc.talking = false;
    this.player.locked = false;
    this.busy = false;
  }

  npcLines(key: string): DialogLine[] {
    const own = this.rpg.lines(key);
    if (own) return this.say(this.npcs[key].name, ...own);
    const f = this.f, n = f.runes.filter(Boolean).length, who = this.npcs[key].name, S = (...t: string[]) => this.say(who, ...t);
    switch (key) {
      case 'elder':
        if (f.restored) return S('听见了吗？泉水的声音回来了。', '谢谢你，小旅人。苔溪谷会记住你的名字。');
        if (!f.metElder) return S('远道而来的小旅人，欢迎来到苔溪谷。', '只是你来得不巧——北边遗迹里的心泉沉寂了，溪水一天比一天瘦，林子里还生出了带刺的怪东西。', '传说心泉由三枚自然符文唤醒：林之符在西边的古树下，水之符在东南的镜湖里，石之符……应当还留在遗迹深处。', '遗迹的古门只为携符文者开启。先去找林与水两枚吧——愿风为你引路。');
        if (n === 3) return S('三枚都找齐了！快去心泉吧，沿北边的坡道一直往上。');
        if (f.runes[0] && f.runes[1]) return S('林与水都在你手里了。古门应该会认得它们——沿着听风石像旁的坡道上去。');
        return S(f.runes[0] ? '林之符的气息……真怀念。水之符在镜湖的小岛上，从东岸水浅的地方能走过去。' : f.runes[1] ? '水之符找到了？了不起。林之符在西边向阳林的古树下，小心荆棘精。' : '林之符在西边古树下，水之符在东南的镜湖。路牌会帮你认方向。');
      case 'baker':
        if (!f.bread) {
          if (this.player.dew >= 12) return [...S('刚出炉的蜂蜜面包！十二颗露珠换一只，吃了浑身是劲。', '……成交！趁热吃。')];
          return S('刚出炉的蜂蜜面包，十二颗露珠换一只。', `你现在有 ${this.player.dew} 颗……割割草、翻翻陶罐，露珠总会有的。`);
        }
        return S(f.restored ? '泉水回来以后，面团都发得更好了！' : '面包好吃吧？路上小心。');
      case 'smith':
        return f.restored ? S('水车转得真欢。回头我给你的剑重新开个刃。') : S('你那把剑保养得不错。记住：连斩三下，第三下最重。', '遇到会吐孢子的蘑菇，就翻滚着靠近它——它转身可慢了。', '遗迹里的石头大个子，硬砍没用，等它一拳砸空再动手。');
      case 'child':
        return f.restored ? S('快看快看！萤火虫都出来啦！') : S(f.lanternsAll ? '灯都亮啦！晚上再也不怕黑了。' : '村里的路灯好久没人点了……你够得着吗？', '对了，小林子里有条看不清的小路，一直通到西南边的秘密花园哦。');
      case 'fisher':
        f.fisherTalk++;
        return f.restored ? S('鱼又肥了，湖水也亮了。好啊，好啊。') : f.runes[1] ? S('岛上的箱子打开了？我就知道你行。') : S('湖心那座小岛，瞧见没？岛上有只老箱子。', '船是没有的。不过湖东岸有一道沙洲，水只没到小腿——从花甸往南走，就能绕过去。');
      default:
        return f.restored ? S('花都开了。这才是苔溪谷本来的样子。') : S('这些是今早采的草药。可惜泉水一停，林子里的花就开得少了。', this.player.health < this.player.maxHealth ? '你受伤了？喝口井水吧，村里的井还连着地下的泉脉。' : '西边的林子里有荆棘精，它们蓄力的时候会发抖——那就是该闪开的信号。');
    }
  }

  private findInteract(): Interact | null {
    const p = this.player.pos, W = this.world, f = this.f;
    let best: Interact | null = null;
    const offer = (pos: THREE.Vector3, range: number, label: string, run: Interact['run']) => {
      const d = Math.hypot(pos.x - p.x, pos.z - p.z);
      if (d < range && (!best || d - range < best.d)) best = { d: d - range, label, run };
    };
    for (const [key, n] of Object.entries(this.npcs)) offer(n.pos, 1.9, '交谈', () => this.talkNpc(key));
    for (const s of W.signs) offer(s.pos, 1.5, '阅读', () => this.talk(this.say(s.title, ...s.lines)));
    for (const l of W.lanterns) if (!l.lit) offer(l.pos, 1.5, '点亮', () => this.lightLantern(l));
    for (const c of this.chests) if (!c.opened) offer(c.front, 1.2, '打开', () => this.openChest(c));
    this.runeStones.forEach((r, i) => { if (r.available && i !== 1) offer(r.base, 1.9, '拾取', () => this.takeRune(i)); });
    if (!f.gateOpen) offer(W.gate.pos, 3.4, '查看古门', () => this.inspectGate());
    offer(W.spring.pos, 4.6, f.guardianDead && !f.restored ? '嵌入符文' : '查看心泉', () => this.inspectSpring());
    offer(W.statue.pos, 2.9, '聆听', () => this.talk(this.say('听风石像', f.restored ? '石像掌中的水盏重新盛满了清水。它似乎在微笑。' : '石像低垂着头，掌中的水盏早已干涸。', ...(f.restored ? [] : ['风从它身后的坡道吹下来，带着一点古老石头的味道。']))));
    this.extras.offers(offer);
    this.rpg.offers(offer);
    offer(W.spots.well, 1.7, '饮水', () => this.drinkWell());
    return best;
  }
  private async talkNpc(key: string) {
    const npc = this.npcs[key], f = this.f;
    this.busy = true;
    if (await this.rpg.deliver(key)) return;
    if (await this.rpg.services(key)) return;
    if (await this.extras.talk(key)) return;
    if (await this.rpg.offerQuest(key)) return;
    const lines = this.npcLines(key);
    await this.talk(lines, npc);
    if (key === 'elder' && !f.metElder) { f.metElder = true; this.audio.play('secret'); this.objective(); }
    if (key === 'baker' && !f.bread && this.player.dew >= 12) {
      this.player.dew -= 12;
      f.bread = true;
      await this.itemGet('蜂蜜面包', '生命上限 +1', () => { this.player.maxHealth++; this.player.health = this.player.maxHealth; });
    }
  }
  async itemGet(title: string, desc: string, apply: () => void, stone?: RuneStone, art = '') {
    const p = this.player;
    this.busy = true;
    p.locked = true;
    p.facing = 0;
    p.act('cheer', 3.1);
    this.audio.duck(0.7, 2.6);
    this.audio.play('itemFanfare');
    this.cam.setZoomBias(-7);
    this.fx.burst('glow', p.pos.x, p.pos.y + 1.6, p.pos.z, 14, { color: 0xffe9a0, speed: 1.6, up: 1.2, size: 0.14, life: 1.4 });
    if (stone) stone.base.set(p.pos.x, p.pos.y + 1.25, p.pos.z);
    apply();
    this.syncHud();
    await this.ui.itemGet(title, desc, 2.9, art);
    this.cam.setZoomBias(0);
    p.locked = false;
    this.busy = false;
    this.objective();
    this.save();
  }
  private async lightLantern(l: World['lanterns'][number]) {
    this.player.face(l.pos.x, l.pos.z);
    this.player.act('interact', 0.5);
    l.setLit(true);
    this.sfx('lanternLight', l.pos);
    this.fx.burst('spark', l.pos.x + 0.4, l.pos.y + 1.9, l.pos.z, 6, { color: 0xffd080, speed: 1.2, up: 1 });
    if (!this.f.lanternsAll && this.world.lanterns.every((x) => x.lit)) {
      this.f.lanternsAll = true;
      await this.wait(0.6);
      this.audio.play('secret');
      await this.talk(this.say(undefined, '村里的路灯全亮了。暖光里，好像有什么东西落在了你脚边……'));
      this.ctx.drop('dew', this.player.pos.x, this.player.pos.y + 1.2, this.player.pos.z, 6);
      this.ctx.drop('heart', this.player.pos.x, this.player.pos.y + 1.2, this.player.pos.z, 1);
    }
  }
  private async drinkWell() {
    const p = this.player;
    p.face(SPOT.well.x, SPOT.well.y);
    p.act('interact', 0.7);
    this.audio.play('splash', { volume: 0.5 });
    if (p.health < p.maxHealth && this.wellT <= 0) {
      this.wellT = 20;
      p.health = p.maxHealth;
      this.audio.play('heart');
      this.fx.burst('glow', p.pos.x, p.pos.y + 0.8, p.pos.z, 8, { color: 0xa8f0e0, speed: 1, up: 1.4 });
      this.syncHud();
      await this.talk(this.say(undefined, '井水清冽甘甜，疲惫一扫而空。'));
    } else await this.talk(this.say(undefined, '井水映着天光。很凉，很深。'));
  }
  private async openChest(c: Chest) {
    const p = this.player;
    this.busy = true;
    p.locked = true;
    p.face(c.pos.x, c.pos.z);
    p.act('interact', 0.8);
    c.open();
    await this.wait(0.9);
    this.busy = false;
    p.locked = false;
    if (c.id === 'island') await this.takeRune(1);
    else if (c.id === 'grove') await this.itemGet('心叶', '生命上限 +1', () => { p.maxHealth++; p.health = p.maxHealth; });
    else {
      this.ctx.drop('dew', c.pos.x, c.pos.y + 0.9, c.pos.z, c.id === 'ring' ? 5 : 9);
      this.audio.play('coin');
      if (c.id === 'ring') {
        await this.wait(0.7);
        await this.talk(this.say('旅人的笔记', '「我一共找到了八处能发出声音的石头，都画在后面几页了。」', '「可惜我的手杖敲不响它们。也许得用更硬的东西。」'));
        this.extras.s.hints = true;
        this.ui.toast('手记里添上了回音石的线索');
      }
      this.save();
    }
  }
  private async takeRune(i: number) {
    const stone = this.runeStones[i];
    stone.taken = true;
    stone.show();
    this.audio.play('rune');
    await this.itemGet(RUNE_NAMES[i], RUNE_DESC[i], () => { this.f.runes[i] = true; }, stone);
    stone.hide();
    if (i === 0) this.world.pedestals.forest.setLit(0.25);
    if (i === 2) this.world.pedestals.stone.setLit(0.25);
  }
  private async inspectGate() {
    const f = this.f, W = this.world;
    if (!(f.runes[0] && f.runes[1])) {
      f.gateSeen = true;
      await this.talk(this.say('古门', '厚重的石门紧闭着。门楣上有三道暗淡的符文凹痕。', f.runes[0] || f.runes[1] ? '你怀里的符文微微发烫——但似乎还不够。' : '也许带着符文再来，它会有所回应。'));
      return;
    }
    // opening cinematic
    const p = this.player;
    this.busy = true;
    p.locked = true;
    p.face(W.gate.pos.x, W.gate.pos.z);
    this.ui.letterbox(true);
    this.cam.setShot({ target: W.gate.pos.clone().add(new THREE.Vector3(0, 1.6, 0)), distance: 21, ease: 1.2 });
    await this.wait(1.2);
    for (const i of [0, 1]) {
      this.audio.play('rune', { pitch: 1 + i * 0.12 });
      await this.tween(0.6, (k) => W.gate.setRuneLit(i, k));
    }
    await this.wait(0.3);
    this.audio.play('gateRumble');
    await this.tween(3.0, (k) => {
      W.gate.setOpen(k * k * (3 - 2 * k));
      this.cam.shake(0.05);
      if (Math.random() < 0.3) this.puff(W.gate.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 0, 0.4)), 1, 0xcfc6b4);
    });
    W.gate.door.enabled = false;
    f.gateOpen = true;
    this.audio.play('secret');
    await this.wait(0.7);
    this.cam.setShot(null);
    this.ui.letterbox(false);
    p.locked = false;
    this.busy = false;
    this.objective();
    this.save();
  }
  private async puzzleSolved() {
    const W = this.world, f = this.f;
    f.puzzleSolved = true;
    this.busy = true;
    this.player.locked = true;
    this.cam.setShot({ target: W.pedestals.stone.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), distance: 19, ease: 0.8 });
    await this.wait(0.7);
    this.audio.play('secret');
    await this.tween(1.0, (k) => W.pedestals.stone.setLit(k));
    this.runeStones[2].show();
    this.fx.burst('glow', W.pedestals.stone.socket.x, W.pedestals.stone.socket.y + 0.3, W.pedestals.stone.socket.z, 14, { color: 0xffe2a0, speed: 1.4, up: 1.6 });
    await this.wait(1.2);
    this.cam.setShot(null);
    this.player.locked = false;
    this.busy = false;
  }
  private async inspectSpring() {
    const f = this.f;
    if (f.restored) { await this.talk(this.say('心泉', '泉水汩汩涌出，带着整座山谷的心跳。')); return; }
    if (f.guardianDead) { await this.restoreSpring(); return; }
    await this.talk(this.say('心泉', '泉池早已干涸，池底的石莲紧紧合拢。', '泉沿有三处符文凹槽。'));
  }
  private async wakeGuardian() {
    const f = this.f, W = this.world, g = this.guardian;
    f.guardianAwake = true;
    this.busy = true;
    this.player.locked = true;
    this.ui.letterbox(true);
    this.setMusic('none');
    this.cam.setShot({ target: g.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), distance: 20, ease: 1.0 });
    await this.wait(0.9);
    g.wake();
    this.cam.shake(0.4);
    W.braziers.forEach((b, i) => void this.tween(0.8 + i * 0.25, (k) => b.setLit(k)).then(() => this.sfx('lanternLight', b.pos)));
    await this.wait(2.5);
    this.setMusic('battle');
    this.ui.boss('苔缚守卫', 1);
    this.bossShown = true;
    this.cam.setShot(null);
    this.ui.letterbox(false);
    this.player.locked = false;
    this.busy = false;
    this.objective();
  }
  private async guardianDefeated() {
    this.f.guardianDead = true;
    this.ui.boss(null, 0);
    this.bossShown = false;
    this.stopT = 0.25;
    this.setMusic('none');
    await this.wait(2.6);
    this.audio.play('secret');
    this.setMusic('ruins');
    this.ctx.drop('heart', this.guardian.pos.x, this.guardian.pos.y + 1, this.guardian.pos.z, 2);
    this.ctx.drop('dew', this.guardian.pos.x, this.guardian.pos.y + 1, this.guardian.pos.z, 8);
    this.objective();
  }
  private async restoreSpring() {
    const W = this.world, p = this.player, f = this.f, ui = this.ui;
    this.busy = true;
    p.locked = true;
    ui.letterbox(true);
    ui.showHud(false);
    this.setMusic('none');
    const front = new THREE.Vector3(W.spring.pos.x, 0, W.spring.pos.z + 4.3);
    await p.walk(front);
    p.face(W.spring.pos.x, W.spring.pos.z);
    this.cam.setShot({ target: W.spring.pos.clone().add(new THREE.Vector3(0, 1, 0.5)), distance: 19, ease: 1.4 });
    await this.wait(1.0);
    p.act('cheer', 4.2);
    // the three runes fly to their sockets
    for (let i = 0; i < 3; i++) {
      const stone = this.runeStones[i];
      const from = new THREE.Vector3(p.pos.x, p.pos.y + 1.5, p.pos.z), to = W.spring.sockets[i].clone();
      stone.base.copy(from);
      stone.taken = true;
      stone.show();
      await this.wait(0.35);
      await this.tween(0.9, (k) => {
        const e = k * k * (3 - 2 * k);
        stone.base.lerpVectors(from, to, e);
        stone.base.y += Math.sin(e * Math.PI) * 1.2 - 0.42 * e;
      });
      this.audio.play('rune', { pitch: 1 + i * 0.12 });
      W.spring.setSocketLit(i, 1);
      this.fx.burst('glow', to.x, to.y, to.z, 10, { color: 0x9ff5dc, speed: 1.5, up: 1.4 });
      f.runes[i] = false;
    }
    await this.wait(0.6);
    this.audio.play('restoreSwell');
    this.cam.shake(0.3);
    this.cam.setShot({ target: W.spring.pos.clone().add(new THREE.Vector3(0, 1, 1)), distance: 27, ease: 3 });
    void this.tween(3.2, (k) => W.spring.setAwake(k));
    // whatever the hour, the spring brings the morning with it
    const d0 = this.dusk, n0 = this.nightAmount;
    this.extras.s.tod = 0;
    void this.tween(7.5, (k) => { const e = smoothstep(0, 1, k); this.dusk = d0 * (1 - e); this.nightAmount = n0 * (1 - e); this.applyMood(e); });
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.28, r = Math.random() * 2.2;
      this.fx.burst('glow', W.spring.pos.x + Math.cos(a) * r, W.spring.pos.y + 0.6, W.spring.pos.z + Math.sin(a) * r, 5, { color: 0x9ff5dc, speed: 1.2, up: 3.2, size: 0.16, life: 1.8 });
      await this.wait(0.2);
    }
    W.statue.setAwake(1);
    W.gate.setRuneLit(2, 1);
    W.pedestals.forest.setLit(1);
    W.pedestals.stone.setLit(1);
    this.setMusic('restored');
    await this.wait(1.2);
    // the valley answers: a slow tour
    const tour: Array<[THREE.Vector3, number, number]> = [
      [new THREE.Vector3(SPOT.waterfall.x - 1, 1.5, -15), 30, 4.2],
      [new THREE.Vector3(1.5, 0.3, 17.5), 36, 4.6],
      [new THREE.Vector3(SPOT.lake.x - 2, 0, SPOT.lake.y), 36, 4.2],
    ];
    for (const [target, distance, hold] of tour) {
      await ui.fade(1, 0.7);
      this.cam.setShot({ target, distance, ease: 0.01 });
      if (target.z > 10) this.world.lanterns.forEach((l) => l.setLit(true));
      await this.wait(0.25);
      void ui.fade(0, 0.9);
      this.cam.setShot({ target: target.clone().add(new THREE.Vector3(2.5, 0, -1.2)), distance: distance - 3, ease: hold * 1.6 });
      await this.wait(hold);
    }
    await ui.fade(1, 0.7);
    this.cam.setShot({ target: W.spring.pos.clone().add(new THREE.Vector3(0, 1, 2)), distance: 24, ease: 0.01 });
    await this.wait(0.25);
    void ui.fade(0, 1.0);
    f.restored = true;
    await this.wait(1.2);
    await ui.showEnding('心泉重新歌唱，溪水奔向每一片叶子。<br/>苔溪谷从长梦中醒来——而你的旅途，才刚刚开始。');
    this.cam.setShot(null);
    ui.letterbox(false);
    ui.showHud(true);
    this.syncHud();
    p.locked = false;
    this.busy = false;
    this.objective();
    this.save();
  }
  private async death() {
    if (this.dying) return;
    this.dying = true;
    this.busy = true;
    const ui = this.ui, p = this.player;
    this.audio.duck(0.8, 2.5);
    await this.wait(1.5);
    await ui.fade(1, 0.8);
    p.revive();
    const c = this.checkpoint;
    p.teleport(c.x, c.z, 0);
    this.cam.snap(p.pos, zoneAt(c.x, c.z));
    if (this.f.guardianAwake && !this.f.guardianDead) this.guardian.reset();
    this.syncHud();
    await this.wait(0.3);
    await ui.fade(0, 0.9);
    this.busy = false;
    this.dying = false;
    this.rpg.heroFell();
  }

  // ================================================================ per-frame
  private frame(now: number) {
    requestAnimationFrame((t) => this.frame(t));
    this.autoQuality((now - this.last) / 1000);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    if (this.manual) return;
    this.input.update();
    const ui = this.ui;
    const I = this.input;
    if (ui.journalOpen) {
      if (I.pressed('journal') || I.pressed('pause') || I.pressed('interact') || I.pressed('roll')) this.toggleJournal();
      this.stage.render(0);
      return;
    }
    if (this.mode === 'play' && I.pressed('journal') && !this.busy) { this.toggleJournal(); return; }
    if (this.mode === 'play' && !this.busy && !ui.paused && this.player.state === 'free' && I.pressed('bag')) { I.consume('bag'); void this.rpg.openBag(); }
    if (this.mode === 'play' && I.pressed('pause') && !this.busy) ui.setPaused(!ui.paused);
    if (ui.paused) { this.stage.render(0); return; }
    if (this.stopT > 0) { this.stopT -= dt; this.stage.render(0); return; }
    this.time += dt;
    this.update(dt);
    this.stage.render(dt);
    if (this.mode === 'play' || !(this.params.get('auto') || this.params.get('view'))) this.frames++;
    const max = +(this.params.get('frames') || 0);
    // frame-limited runs (automated screenshots) freeze on their last frame so action poses can be captured
    if (max && this.frames >= max) { (window as unknown as Record<string, unknown>).__done = true; this.manual = true; }
  }

  private update(dt: number) {
    const { player: p, ui, world: W, f } = this;
    // timers / tweens
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t += dt;
      t.fn(Math.min(1, t.t / t.dur));
      if (t.t >= t.dur) { this.timers.splice(i, 1); t.resolve(); }
    }
    // scripted inputs for automated screenshots: ?act=attack@0.1,roll@0.6 / ?move=x,y
    while (this.mode === 'play' && this.script.length && this.time - this.playT0 >= this.script[0][1]) {
      const [a] = this.script.shift()!;
      this.input.touchPress(a as never, true);
      this.input.touchPress(a as never, false);
      this.input.update();
    }
    ui.update(dt);
    if (this.mode === 'title') {
      if (!this.saved) { if (this.input.anyKey) void this.startPlay(); }
      else {
        const y = Math.abs(this.input.moveY) > 0.5 ? Math.sign(this.input.moveY) : 0;
        if (y && y !== this.titleStick) { this.wipeAsked = false; ui.setTitleChoice(y > 0 ? 0 : 1); this.audio.play('uiMove'); }
        this.titleStick = y;
        if (this.input.pressed('interact') || this.input.pressed('attack')) this.titleConfirm();
      }
      this.cam.setShot({ target: new THREE.Vector3(1.5 + Math.sin(this.time * 0.07) * 4, 0.3, 19 + Math.cos(this.time * 0.05) * 2), distance: 44, ease: 4 });
    }
    this.input.anyKey = false;

    // hero
    if (this.mode === 'play') {
      let it: Interact | null = null;
      if (!this.busy && p.state === 'free') {
        it = this.findInteract();
        if (it && this.input.pressed('interact')) {
          this.input.consume('interact');
          this.audio.play('uiConfirm', { volume: 0.5 });
          void it.run();
          it = null;
        }
      }
      ui.prompt(it && !this.busy ? it.label : null);
    }
    if (this.mode === 'play' && !this.busy && this.input.pressed('item')) this.rpg.quickUse();
    p.update(dt, this.input);
    this.rpg.update(dt);
    this.extras.update(dt);
    this.extras.lateUpdate();
    G.uPlayer.value.copy(p.pos);

    // sword
    if (p.swordActive) {
      const fw = p.forward, spin = p.attackIndex === 2;
      const s: Swing = { x: p.pos.x, z: p.pos.z, fx: fw.x, fz: fw.z, reach: spin ? 1.95 : p.dashing ? 1.8 : 1.6, cosArc: spin ? -1 : p.dashing ? -0.1 : 0.2, id: p.swingId, power: (spin ? 2 + this.rpg.finisher : p.dashing ? 1 + p.dash : 1) + this.extras.power };
      if (p.dashing) this.fx.burst('glow', p.pos.x, p.pos.y + 0.6, p.pos.z, 2, { color: 0xd8ff7a, speed: 0.6, up: 0.6, size: 0.16, life: 0.6 });
      this.extras.swing(s);
      const broke = this.pots.swing(s) + this.tall.swing(s);
      const r = this.enemies.swing(s);
      if (r.hits) {
        this.audio.play('hitEnemy', { pitch: 0.95 + Math.random() * 0.15 });
        this.stopT = Math.max(this.stopT, spin ? 0.09 : 0.06);
        this.cam.shake(spin ? 0.36 : 0.24);
        this.fx.burst('spark', p.pos.x + fw.x * 1.1, p.pos.y + 0.7, p.pos.z + fw.z * 1.1, 6, { color: 0xfff2c8, speed: 3, up: 1.6 });
      } else if (r.clang) { this.cam.shake(0.18); this.stopT = Math.max(this.stopT, 0.04); p.vel.set(-fw.x * 4, 0, -fw.z * 4); }
      else if (broke) this.cam.shake(0.1);
    }
    this.trail.update(dt, p.hero.swordBase.getWorldPosition(_a), p.hero.swordTip.getWorldPosition(_b), p.swordActive, p.pos);
    if (p.wade > 0.05 && p.speed > 0.6 && (this.rippleT -= dt) <= 0) { this.rippleT = 0.22; addRipple(p.pos.x, p.pos.z, 0.6); }

    // world + actors
    this.pickups.update(dt);
    this.tall.update(dt);
    this.blocks.update(dt);
    for (const c of this.chests) c.update(dt);
    for (const r of this.runeStones) r.update(dt, this.time);
    for (const n of Object.values(this.npcs)) n.update(dt);
    this.critters.update(dt);
    this.enemies.update(dt);
    this.fx.update(dt);
    W.update(this.time, dt);
    this.wellT -= dt;

    // quest triggers
    if (this.mode === 'play' && !this.busy) {
      if (!f.forestShown && this.groveGuard.every((g) => !g.alive)) {
        f.forestShown = true;
        this.runeStones[0].show();
        W.pedestals.forest.setLit(1);
        this.audio.play('secret');
        const s = W.pedestals.forest.socket;
        this.fx.burst('glow', s.x, s.y + 0.3, s.z, 14, { color: 0x9ff5a8, speed: 1.4, up: 1.6 });
      }
      if (f.gateOpen && !f.guardianAwake && f.runes.every(Boolean) && Math.hypot(p.pos.x - this.guardian.pos.x, p.pos.z - this.guardian.pos.z) < 6.2) void this.wakeGuardian();
      if (this.bossShown) ui.boss('苔缚守卫', Math.max(0, this.guardian.hp / this.guardian.maxHp));
    }

    // zones, music, checkpoints
    const z = zoneAt(p.pos.x, p.pos.z);
    if (z !== this.zone) { this.zone = z; this.zoneT = 0; }
    this.zoneT += dt;
    if (this.mode === 'play' && !this.busy) {
      const fighting = f.guardianAwake && !f.guardianDead;
      if (!fighting && this.zoneT > 1.2 && AREA[z] && this.zoneShown !== z) { this.zoneShown = z; ui.showArea(...AREA[z]!); }
      if (!fighting && this.zoneT > 1.2 && this.music !== 'none') this.setMusic(this.zoneMusic(z));
      if ((this.checkT -= dt) <= 0) {
        this.checkT = 1.5;
        this.saveT -= 1.5;
        if (p.state === 'free' && p.wade < 0.05 && this.enemies.threat(9) === 0 && !this.physics.deckAt(p.pos.x, p.pos.z)) { this.checkpoint.copy(p.pos); if (this.saveT <= 0) this.save(); }
      }
    }
    this.cam.update(dt, p.pos, p.vel, this.zone);
    this.updateGuide();
    W.updateLights(this.cam.focus, lerp(0.35, 1, this.restore), dt);
    (this.motes.material as THREE.ShaderMaterial).uniforms.uFocus.value.copy(this.cam.focus);

    // audio ambience
    const fo = this.cam.focus;
    let sd = 1e9, sx = 0;
    for (const s of streamPath()) { const d = Math.hypot(s[0] - fo.x, s[1] - fo.z) - s[2]; if (d < sd) { sd = d; sx = s[0]; } }
    const wf = Math.hypot(SPOT.waterfall.x - fo.x, SPOT.waterfall.y - fo.z);
    this.audio.update(dt, {
      zone: this.zone, water: clamp(1 - (sd - 1) / 13), waterfall: clamp(1 - (wf - 4) / 24), lake: Math.max(clamp(1 - (lakeDistance(fo.x, fo.z) - 1) / 13), clamp((1.9 - marshAt(fo.x, fo.z)) / 0.8) * 0.6),
      wind: 0.35 + 0.3 * Math.sin(this.time * 0.37) + 0.15 * Math.sin(this.time * 1.3), restore: this.restore, night: this.nightAmount, waterPan: clamp((sx - fo.x) / 12, -1, 1),
    });
  }

  /** where the main story wants the hero next */
  private mainTarget(): { x: number; z: number } | null {
    const f = this.f, W = this.world, p = this.player.pos;
    const S = (v: THREE.Vector3) => ({ x: v.x, z: v.z });
    if (f.restored) return null;
    if (!f.metElder) return S(this.npcs.elder.pos);
    const north = (v: THREE.Vector3) => (p.z > -17 ? { x: -8.6, z: -18.6 } : S(v)); // the ramp is the only way up
    if (!f.gateOpen) {
      const list: Array<{ x: number; z: number }> = [];
      if (!f.runes[0]) list.push(S(W.pedestals.forest.pos));
      if (!f.runes[1]) { const c = this.chests[0].front; list.push(p.x < 37 && Math.hypot(c.x - p.x, c.z - p.z) > 7.5 ? { x: 39.6, z: 30.6 } : S(c)); } // the ford starts on the east shore
      return list.length ? list.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) <= Math.hypot(b.x - p.x, b.z - p.z) ? a : b)) : north(W.gate.pos);
    }
    if (!f.runes[2]) return north(W.pedestals.stone.pos);
    return north(f.guardianAwake && !f.guardianDead ? this.guardian.pos : W.spring.pos);
  }
  private guideOn = localStorage.getItem('mossbrook.guide') !== '0';
  private updateGuide() {
    const { ui, player: p } = this;
    const t = this.mode === 'play' && !this.busy && this.guideOn && !this.debugShot ? this.rpg.target() ?? this.mainTarget() : null;
    const d = t ? Math.hypot(t.x - p.pos.x, t.z - p.pos.z) : 0;
    if (!t || d < 2.6) { ui.guide(); return; }
    const w = innerWidth, h = innerHeight, cam = this.stage.camera;
    const at = (x: number, y: number, z: number) => { _a.set(x, y, z).project(cam); return [(_a.x * 0.5 + 0.5) * w, (0.5 - _a.y * 0.5) * h]; };
    const [hx, hy] = at(p.pos.x, p.pos.y + 0.8, p.pos.z);
    // far targets may lie behind the camera plane: aim along the ground direction instead
    const k = Math.min(1, 14 / d), [nx, ny] = at(p.pos.x + (t.x - p.pos.x) * k, p.pos.y + 0.8, p.pos.z + (t.z - p.pos.z) * k);
    if (k === 1) {
      const [x, y] = at(t.x, heightAt(t.x, t.z) + 2.7, t.z);
      if (x > 40 && x < w - 40 && y > 110 && y < h - 60) { ui.guide(x, y + Math.sin(this.time * 4) * 4, null, d); return; }
    }
    // a compass needle circling the hero
    const a = Math.atan2(ny - hy, nx - hx), r = Math.min(w, h) * 0.2;
    ui.guide(hx + Math.cos(a) * r, hy + Math.sin(a) * r, (a * 180) / Math.PI + 90, d);
  }

  // ================================================================ debug / test hooks
  private debugSetup() {
    const P = this.params, p = this.player, f = this.f;
    const pos = P.get('pos')?.split(',').map(Number);
    if (pos) { p.teleport(pos[0], pos[1], pos[2] ?? Math.PI); this.checkpoint.copy(p.pos); }
    const give = +(P.get('runes') || 0);
    for (let i = 0; i < give; i++) f.runes[i] = true;
    if (give) f.metElder = true;
    if (P.get('gate') || P.get('restore')) { f.gateOpen = true; this.world.gate.setOpen(1); this.world.gate.door.enabled = false; [0, 1].forEach((i) => this.world.gate.setRuneLit(i, 1)); }
    if (P.get('restore')) { f.guardianAwake = f.guardianDead = f.gateOpen = true; f.runes.fill(true); f.metElder = true; this.guardian.gone = true; this.guardian.cr.group.visible = false; this.applyMood(1); f.restored = true; this.world.spring.setAwake(1); this.world.statue.setAwake(1); this.world.lanterns.forEach((l) => l.setLit(true)); [0, 1, 2].forEach((i) => this.world.spring.setSocketLit(i, 1)); }
    if (P.get('lit')) { this.world.lanterns.forEach((l) => l.setLit(true)); this.world.braziers.forEach((b) => b.setLit(1)); }
    const tod = +(P.get('tod') || 0);
    if (tod) this.extras.setTime(tod as 1 | 2);
    if (P.get('extras')) { Object.assign(this.extras.s, { rod: true, herb: 1, chick: 1, smith: 1, wind: true, hints: true }); f.metElder = true; }
    if (P.get('rpg')) { f.metElder = true; this.rpg.s.xp = 34; for (const k of Object.keys(ITEMS)) this.rpg.s.bag[k] = 3; p.dew = 40; this.rpg.s.stones = ['village', 'forest', 'meadow']; this.rpg.hud(); }
    this.script = (P.get('act') || '').split(',').filter(Boolean).map((x) => [x.split('@')[0], +(x.split('@')[1] || 0)] as [string, number]);
    const mv = P.get('move')?.split(',').map(Number);
    if (mv) this.input.setTouchMove(mv[0], mv[1], true);
    if (P.get('hp')) { p.health = +P.get('hp')!; this.syncHud(); }
    const view = P.get('view')?.split(',').map(Number);
    if (view) {
      const t = new THREE.Vector3(view[0], heightAt(view[0], view[1]), view[1]);
      const pitch = P.get('pitch') ? THREE.MathUtils.degToRad(+P.get('pitch')!) : undefined;
      this.cam.snap(t, zoneAt(view[0], view[1]));
      this.debugShot = { target: t, distance: view[2] || 30, ease: 0.01, pitch };
      this.cam.cut(this.debugShot);
    }
    const w = window as unknown as Record<string, unknown>;
    w.__game = this;
    w.__stats = () => ({ calls: this.stage.renderer.info.render.calls, tris: this.stage.renderer.info.render.triangles, frames: this.frames });
    if (+(P.get('frames') || 0)) w.__done = false;
  }
}
const _c = new THREE.Color();
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
