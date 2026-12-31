// Fully procedural audio: ambience layers, footsteps, sound effects and generative music.
// Everything is synthesised with the Web Audio API – no asset files.
//
// Graph:  voices ─┬─► bus (sfx | ambience | music) ─► pre-master ─► compressor ─► soft clipper ─► master ─► out
//                 └─► reverb sends (lo / mid / hi per bus) ─► procedural convolution reverb ─┘
//
// Every public method is a safe no-op until `resume()` has been called from a user gesture.

export type Surface = 'grass' | 'dirt' | 'stone' | 'wood' | 'water' | 'sand' | 'leaves';
export type MusicMood = 'none' | 'title' | 'village' | 'forest' | 'lake' | 'ruins' | 'battle' | 'restored' | 'night';
export type Sfx =
  | 'swing1' | 'swing2' | 'swing3' | 'hitEnemy' | 'hitStone' | 'hitWood' | 'cutGrass' | 'potBreak'
  | 'roll' | 'hurt' | 'pickup' | 'heart' | 'rune' | 'chestOpen' | 'itemFanfare' | 'doorOpen' | 'gateRumble'
  | 'platePress' | 'blockPush' | 'lanternLight' | 'splash' | 'enemyHop' | 'enemyWindup' | 'enemyDie' | 'spore'
  | 'guardianStomp' | 'guardianSlam' | 'guardianWake' | 'guardianDie' | 'talk' | 'uiMove' | 'uiConfirm' | 'uiOpen'
  | 'secret' | 'restoreSwell' | 'chicken' | 'frog' | 'birdFlap' | 'bushRustle' | 'coin' | 'beetleWindup' | 'beetleCharge' | 'beetleCrash' | 'cast' | 'plop' | 'bite' | 'reelClick' | 'lineSnap' | 'pageTurn' | 'windBlade' | 'chick';

export interface AmbienceState {
  zone: 'village' | 'forest' | 'lake' | 'ruins' | 'meadow' | 'stream' | 'marsh' | 'bluff';
  /** 0..1 proximity to running water (stream) */
  water: number;
  /** 0..1 proximity to the waterfall */
  waterfall: number;
  /** 0..1 proximity to the lake (gentle lapping) */
  lake: number;
  /** 0..1 current gust strength */
  wind: number;
  /** 0..1 world restored (more birds, brighter) */
  restore: number;
  /** 0..1 night: crickets instead of birds */
  night?: number;
  /** -1..1 stereo position of the nearest water relative to the camera */
  waterPan?: number;
}

type NoiseKind = 'white' | 'pink' | 'brown';
type Inst = 'harp' | 'kalimba' | 'bell' | 'flute' | 'pad' | 'bass';

interface NoiseOpts {
  /** start offset in seconds */
  t?: number;
  type?: NoiseKind;
  ft?: BiquadFilterType;
  f?: number;
  f1?: number;
  q?: number;
  /** attack seconds */
  a?: number;
  /** sustain-style envelope (attack / hold / release) instead of percussive decay */
  hold?: boolean;
  rel?: number;
  pan?: number;
  /** reverb send 0..1 */
  rev?: number;
  rate?: number;
}
interface ToneOpts {
  t?: number;
  wave?: OscillatorType;
  f1?: number;
  a?: number;
  hold?: boolean;
  rel?: number;
  /** FM: modulator ratio, index (in multiples of carrier freq), index decay seconds */
  fm?: number;
  fmi?: number;
  fmd?: number;
  /** vibrato rate (Hz) and depth (fraction of f) */
  vib?: number;
  vibDepth?: number;
  /** filter on the voice */
  ft?: BiquadFilterType;
  lp?: number;
  lp1?: number;
  q?: number;
  pan?: number;
  rev?: number;
}

type Motif = Array<[number, number, number]>; // beat, scale degree, duration (beats)
interface MoodDef {
  bpm: number;
  beats: number;
  root: number; // midi note of the tonic
  scale: number[];
  prog: number[]; // chord roots (scale degrees), one per bar
  motifs: Motif[];
  seq: number[]; // motif index per bar, -1 = rest
  lead: Inst;
  leadOct: number;
  leadGain: number;
  restProb: number;
  arp?: { inst: Inst; pattern: number[]; step: number; gain: number; oct: number };
  comp?: { inst: Inst; beats: number[]; gain: number; oct: number };
  bass?: { beats: number[]; gain: number; oct: number };
  pad?: number;
  drum?: boolean;
  counter?: { inst: Inst; gain: number; shift: number; delay: number; oct: number };
  bells?: { gain: number; prob: number; degrees: number[]; oct: number };
  /** sustained root + fifth drone gain */
  drone?: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

const VILLAGE_MOTIFS: Motif[] = [
  [[0, 4, 1], [1, 5, 0.5], [1.5, 4, 0.5], [2, 2, 1]],
  [[0, 0, 1], [1, 1, 1], [2, 2, 1]],
  [[0, 4, 1.5], [1.5, 2, 0.5], [2, 1, 1]],
  [[0, 0, 2], [2, -3, 1]],
  [[0, 7, 1], [1, 5, 1], [2, 4, 1]],
  [[0, 5, 1], [1, 4, 0.5], [1.5, 2, 0.5], [2, 1, 1]],
  [[0, 2, 1], [1, 1, 1], [2, -1, 1]],
  [[0, 0, 3]],
];

const MOODS: Record<Exclude<MusicMood, 'none'>, MoodDef> = {
  title: {
    bpm: 60, beats: 4, root: 62, scale: MAJOR, prog: [0, 5, 3, 4],
    motifs: [
      [[0, 4, 1.5], [1.5, 5, 0.5], [2, 7, 2]],
      [[0, 9, 1], [1, 7, 1], [2, 5, 2]],
      [[0, 4, 1], [1, 2, 1], [2, 1, 1], [3, 2, 1]],
      [[0, 0, 3.5]],
    ],
    seq: [0, 1, 2, 3, 0, 1, 2, -1],
    lead: 'flute', leadOct: 12, leadGain: 0.085, restProb: 0.1,
    arp: { inst: 'harp', pattern: [0, 1, 2, 3, 2, 1, 2, 1], step: 0.5, gain: 0.06, oct: 0 },
    bass: { beats: [0], gain: 0.1, oct: -24 },
    pad: 0.028,
  },
  village: {
    bpm: 96, beats: 3, root: 67, scale: MAJOR, prog: [0, 3, 0, 4, 0, 5, 3, 4],
    motifs: VILLAGE_MOTIFS, seq: [0, 1, 2, 3, 4, 5, 6, 7],
    lead: 'harp', leadOct: 0, leadGain: 0.11, restProb: 0.06,
    comp: { inst: 'kalimba', beats: [1, 2], gain: 0.035, oct: 0 },
    bass: { beats: [0], gain: 0.11, oct: -24 },
  },
  restored: {
    bpm: 100, beats: 3, root: 67, scale: MAJOR, prog: [0, 3, 0, 4, 0, 5, 3, 4],
    motifs: VILLAGE_MOTIFS, seq: [0, 1, 2, 3, 4, 5, 6, 7],
    lead: 'harp', leadOct: 0, leadGain: 0.11, restProb: 0,
    comp: { inst: 'kalimba', beats: [1, 2], gain: 0.03, oct: 0 },
    arp: { inst: 'harp', pattern: [0, 2, 3, 2, 1, 2], step: 0.5, gain: 0.032, oct: 12 },
    bass: { beats: [0], gain: 0.11, oct: -24 },
    pad: 0.03,
    counter: { inst: 'flute', gain: 0.06, shift: 2, delay: 0, oct: 12 },
  },
  forest: {
    bpm: 72, beats: 4, root: 65, scale: LYDIAN, prog: [0, 1, 0, 4],
    motifs: [
      [[0, 4, 0.5], [0.5, 3, 0.5], [1, 2, 1], [2.5, 4, 1.5]],
      [[1, 7, 1], [2, 6, 0.5], [2.5, 4, 1.5]],
      [[0, 2, 1], [1, 3, 1], [2, 4, 2]],
      [[0.5, 9, 0.5], [1, 8, 0.5], [1.5, 7, 2]],
    ],
    seq: [0, -1, 1, -1, 2, -1, 3, -1],
    lead: 'kalimba', leadOct: 0, leadGain: 0.1, restProb: 0.15,
    bass: { beats: [0], gain: 0.07, oct: -24 },
    pad: 0.026,
    counter: { inst: 'flute', gain: 0.05, shift: 4, delay: 4, oct: 0 },
  },
  lake: {
    bpm: 50, beats: 4, root: 57, scale: MAJOR, prog: [0, 3, 0, 4],
    motifs: [[[0, 4, 1], [1, 2, 1], [2, 1, 2]], [[1, 7, 3]]],
    seq: [0, -1, -1, -1, 1, -1, -1, -1],
    lead: 'bell', leadOct: 12, leadGain: 0.09, restProb: 0,
    bells: { gain: 0.045, prob: 0.55, degrees: [0, 1, 2, 4, 5, 7, 8, 9], oct: 12 },
    bass: { beats: [0], gain: 0.05, oct: -24 },
    pad: 0.02,
  },
  ruins: {
    bpm: 56, beats: 4, root: 50, scale: DORIAN, prog: [0, 0, 3, 0],
    motifs: [
      [[0, 0, 1], [1, 2, 1], [2, 4, 2]],
      [[0, 6, 1.5], [1.5, 5, 0.5], [2, 4, 2]],
      [[0, 4, 1], [1, 3, 1], [2, 2, 1], [3, 1, 1]],
      [[0, 7, 2], [2, 4, 2]],
    ],
    seq: [0, -1, 1, -1, 2, -1, 3, -1],
    lead: 'bell', leadOct: 12, leadGain: 0.085, restProb: 0.12,
    drone: 0.035,
    bells: { gain: 0.03, prob: 0.2, degrees: [0, 4, 7, 9], oct: 24 },
  },
  night: {
    bpm: 58, beats: 4, root: 62, scale: MAJOR, prog: [0, 5, 3, 0],
    motifs: [
      [[0, 4, 1], [1, 2, 1], [2, 1, 2]],
      [[0.5, 7, 1.5], [2, 5, 2]],
      [[0, 2, 1.5], [1.5, 1, 0.5], [2, 0, 2]],
      [[1, 9, 1], [2, 7, 2]],
    ],
    seq: [0, -1, 2, -1, 1, -1, 3, -1],
    lead: 'kalimba', leadOct: 0, leadGain: 0.085, restProb: 0.12,
    arp: { inst: 'harp', pattern: [0, 2, 1, 3], step: 1, gain: 0.034, oct: 0 },
    bells: { gain: 0.028, prob: 0.4, degrees: [0, 2, 4, 7, 9], oct: 24 },
    bass: { beats: [0], gain: 0.06, oct: -24 },
    pad: 0.024,
  },
  battle: {
    bpm: 124, beats: 4, root: 50, scale: DORIAN, prog: [0, 0, 3, 4],
    motifs: [
      [[0, 7, 1.5], [1.5, 6, 0.5], [2, 4, 2]],
      [[0, 2, 1], [1, 4, 1], [2, 3, 2]],
      [[0, 4, 0.5], [0.5, 5, 0.5], [1, 6, 1], [2, 7, 2]],
    ],
    seq: [0, -1, 1, -1, 0, -1, 2, -1],
    lead: 'flute', leadOct: 12, leadGain: 0.06, restProb: 0,
    arp: { inst: 'kalimba', pattern: [0, 2, 3, 2, 0, 2, 4, 2], step: 0.5, gain: 0.05, oct: 0 },
    bass: { beats: [0, 2], gain: 0.1, oct: -12 },
    drum: true,
  },
};

const ZONES = ['village', 'forest', 'lake', 'ruins', 'meadow', 'stream', 'marsh', 'bluff'] as const;
type ZoneName = (typeof ZONES)[number];
/** base ambience mix per zone: wind, rustle, birds, insects, drone, village life */
const ZONE_MIX: Record<ZoneName, [number, number, number, number, number, number]> = {
  village: [0.25, 0.25, 0.8, 0.1, 0, 1],
  forest: [0.3, 0.55, 1.0, 0.5, 0, 0],
  lake: [0.3, 0.2, 0.5, 0.25, 0, 0],
  ruins: [0.45, 0.15, 0.15, 0.05, 1, 0],
  meadow: [0.35, 0.35, 0.8, 0.6, 0, 0],
  stream: [0.25, 0.3, 0.7, 0.3, 0, 0],
  marsh: [0.3, 0.4, 0.35, 0.9, 0, 0],
  bluff: [0.85, 0.35, 0.3, 0.1, 0, 0],
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length) % arr.length];

const MAX_SFX_VOICES = 110;
const MAX_VOICES = 170;

interface Sequencer {
  mood: Exclude<MusicMood, 'none'>;
  def: MoodDef;
  gain: GainNode;
  bar: number;
  nextBarTime: number;
}

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private failed = false;
  private masterGain!: GainNode;
  private buses!: GainNode[]; // 0 sfx, 1 ambience, 2 music
  private wets!: GainNode[];
  private sends!: GainNode[][]; // [bus][level]
  private duckGain!: GainNode;
  private noise!: Record<NoiseKind, AudioBuffer>;
  private _output: AudioNode | null = null;

  private vol = { master: 0.9, music: 0.55, sfx: 0.9, amb: 0.8 };
  private muted = false;

  // per-call voice context
  private cDest!: AudioNode;
  private cBus = 0;
  private cVol = 1;
  private cPitch = 1;
  private cPan = 0;
  private voices = 0;

  // ambience
  private amb: {
    wind: GainNode; windLp: BiquadFilterNode; rustle: GainNode; stream: GainNode; streamPan: StereoPannerNode | null;
    fall: GainNode; lake: GainNode; insects: GainNode; drone: GainNode;
  } | null = null;
  private zoneW: Record<ZoneName, number> = { village: 1, forest: 0, lake: 0, ruins: 0, meadow: 0, stream: 0, marsh: 0, bluff: 0 };
  private ambTimer = 0;
  private birdTimer = 1.5;
  private lifeTimer = 8;
  private chimeTimer = 12;
  private frogTimer = 10;
  private lastAmb: AmbienceState | null = null;

  // music
  private wantedMood: MusicMood = 'none';
  private seq: Sequencer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private noteCount = 0;

  constructor() {
    /* lazy: the AudioContext is created in resume() (needs a user gesture) */
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }
  /** final node of the graph (already connected to the destination) – for analysers / tests */
  get output(): AudioNode | null {
    return this._output;
  }
  /** small diagnostics snapshot */
  debug() {
    return { state: this.ctx?.state ?? 'none', voices: this.voices, mood: this.seq?.mood ?? 'none', notes: this.noteCount, bar: this.seq?.bar ?? 0 };
  }

  async resume(): Promise<void> {
    if (this.failed) return;
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!AC) {
          this.failed = true;
          return;
        }
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.buildGraph();
        this.buildAmbience();
        this.timer = setInterval(() => this.tickMusic(), 70);
        if (this.wantedMood !== 'none') this.startMood(this.wantedMood, 1.5);
      }
      if (this.ctx.state !== 'running') await this.ctx.resume();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[audio] unavailable', e);
      if (!this.ctx) this.failed = true;
    }
  }

  setVolume(master: number, music?: number, sfx?: number, ambience?: number): void {
    this.vol.master = clamp01(master);
    if (music !== undefined) this.vol.music = clamp01(music);
    if (sfx !== undefined) this.vol.sfx = clamp01(sfx);
    if (ambience !== undefined) this.vol.amb = clamp01(ambience);
    this.applyVolumes();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolumes();
  }

  private applyVolumes() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = [this.vol.sfx, this.vol.amb, this.vol.music];
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.vol.master, t, 0.05);
    for (let i = 0; i < 3; i++) {
      this.buses[i].gain.setTargetAtTime(v[i], t, 0.05);
      this.wets[i].gain.setTargetAtTime(v[i], t, 0.05);
    }
  }

  // ------------------------------------------------------------------ graph

  private buildGraph() {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    // noise buffers (4 s, loopable)
    const mk = (kind: NoiseKind): AudioBuffer => {
      const len = Math.floor(sr * 4);
      const buf = ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'white') d[i] = w * 0.6;
        else if (kind === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        } else {
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.2;
        }
      }
      // cross-fade the loop point so loops never click
      const xf = Math.floor(sr * 0.05);
      for (let i = 0; i < xf; i++) {
        const k = i / xf;
        d[len - xf + i] = d[len - xf + i] * (1 - k) + d[i] * k;
      }
      return buf;
    };
    this.noise = { white: mk('white'), pink: mk('pink'), brown: mk('brown') };

    const pre = ctx.createGain();
    pre.gain.value = 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    // soft clipper: guarantees |out| < 0.92 whatever happens upstream
    const shaper = ctx.createWaveShaper();
    const N = 2049, curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1)) * 2 - 1;
      curve[i] = (0.92 * Math.tanh(1.25 * x)) / Math.tanh(1.25);
    }
    shaper.curve = curve;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.vol.master;
    pre.connect(comp);
    comp.connect(shaper);
    shaper.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);
    this._output = this.masterGain;

    // reverb
    const conv = ctx.createConvolver();
    conv.buffer = this.makeImpulse(2.9);
    const ret = ctx.createGain();
    ret.gain.value = 0.75;
    conv.connect(ret);
    ret.connect(pre);

    this.duckGain = ctx.createGain();
    this.duckGain.connect(pre);
    const vols = [this.vol.sfx, this.vol.amb, this.vol.music];
    const levels = [0.14, 0.38, 0.8];
    this.buses = [];
    this.wets = [];
    this.sends = [];
    for (let b = 0; b < 3; b++) {
      const bus = ctx.createGain();
      bus.gain.value = vols[b];
      bus.connect(b === 2 ? this.duckGain : pre);
      const wet = ctx.createGain();
      wet.gain.value = vols[b];
      wet.connect(conv);
      const s: GainNode[] = [];
      for (const l of levels) {
        const g = ctx.createGain();
        g.gain.value = l;
        g.connect(wet);
        s.push(g);
      }
      this.buses.push(bus);
      this.wets.push(wet);
      this.sends.push(s);
    }
    this.cDest = this.buses[0];
  }

  /** Procedural impulse response: a few early reflections + darkening diffuse tail. */
  private makeImpulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate, len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.exp(-t * 2.4) * (1 - Math.exp(-t * 90));
        const w = Math.random() * 2 - 1;
        // one-pole low-pass whose cutoff falls over time → warm, soft tail
        const k = 0.55 * Math.exp(-t * 1.3) + 0.06;
        lp += (w - lp) * k;
        d[i] = lp * env;
      }
      for (let r = 0; r < 7; r++) {
        const idx = Math.floor(sr * (0.011 + r * 0.013 + Math.random() * 0.009 + ch * 0.003));
        if (idx < len) d[idx] += (Math.random() > 0.5 ? 1 : -1) * 0.5 * Math.pow(0.72, r);
      }
    }
    return buf;
  }

  // ------------------------------------------------------------------ voices

  private canVoice(): boolean {
    return this.voices < (this.cBus === 0 ? MAX_SFX_VOICES : MAX_VOICES);
  }

  /** Connect a voice's output to the current destination (+ optional pan + reverb send). */
  private route(node: AudioNode, pan: number, rev: number): AudioNode[] {
    const ctx = this.ctx!;
    const made: AudioNode[] = [];
    let out = node;
    const p = Math.max(-1, Math.min(1, pan + this.cPan));
    if (Math.abs(p) > 0.02 && typeof ctx.createStereoPanner === 'function') {
      const sp = ctx.createStereoPanner();
      sp.pan.value = p;
      node.connect(sp);
      out = sp;
      made.push(sp);
    }
    out.connect(this.cDest);
    if (rev > 0.02) out.connect(this.sends[this.cBus][rev < 0.25 ? 0 : rev < 0.6 ? 1 : 2]);
    return made;
  }

  private envelope(g: GainNode, t: number, dur: number, peak: number, a: number, hold: boolean, rel: number) {
    const p = g.gain;
    a = Math.max(0.005, Math.min(a, dur * 0.8));
    peak = Math.max(peak, 0.0002);
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + a);
    if (hold) {
      const r = Math.max(0.01, Math.min(rel, dur - a));
      p.setValueAtTime(peak, Math.max(t + a, t + dur - r));
      p.linearRampToValueAtTime(0, t + dur);
    } else {
      p.exponentialRampToValueAtTime(0.0001, t + dur);
      p.linearRampToValueAtTime(0, t + dur + 0.015);
    }
  }

  /** Filtered noise burst. */
  private n(dur: number, gain: number, o: NoiseOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.canVoice()) return;
    const t = ctx.currentTime + 0.004 + (o.t ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise[o.type ?? 'white'];
    src.loop = true;
    src.playbackRate.value = (o.rate ?? 1) * (0.9 + Math.random() * 0.2);
    const filt = ctx.createBiquadFilter();
    filt.type = o.ft ?? 'bandpass';
    const f0 = Math.min(18000, (o.f ?? 1500) * this.cPitch);
    filt.frequency.setValueAtTime(f0, t);
    if (o.f1) filt.frequency.exponentialRampToValueAtTime(Math.min(18000, Math.max(20, o.f1 * this.cPitch)), t + dur * 0.9);
    filt.Q.value = o.q ?? 1;
    const env = ctx.createGain();
    this.envelope(env, t, dur, gain * this.cVol, o.a ?? 0.005, !!o.hold, o.rel ?? 0.1);
    src.connect(filt);
    filt.connect(env);
    const extra = this.route(env, o.pan ?? 0, o.rev ?? 0);
    this.voices++;
    src.onended = () => {
      this.voices--;
      env.disconnect();
      for (const e of extra) e.disconnect();
    };
    src.start(t, Math.random() * 3.5);
    src.stop(t + dur + 0.04);
  }

  /** Oscillator voice with optional FM, vibrato, glide and filter. */
  private o(freq: number, dur: number, gain: number, o: ToneOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.canVoice()) return;
    const t = ctx.currentTime + 0.004 + (o.t ?? 0);
    const f = Math.max(16, Math.min(16000, freq * this.cPitch));
    const osc = ctx.createOscillator();
    osc.type = o.wave ?? 'sine';
    osc.frequency.setValueAtTime(f, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(16, Math.min(16000, o.f1 * this.cPitch)), t + dur * 0.9);
    const aux: OscillatorNode[] = [];
    if (o.fm) {
      const mod = ctx.createOscillator();
      mod.frequency.value = f * o.fm;
      const mg = ctx.createGain();
      const idx = f * (o.fmi ?? 1);
      mg.gain.setValueAtTime(idx, t);
      mg.gain.exponentialRampToValueAtTime(Math.max(0.01, idx * 0.02), t + Math.min(dur, o.fmd ?? dur * 0.5));
      mod.connect(mg);
      mg.connect(osc.frequency);
      aux.push(mod);
    }
    if (o.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vib;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(f * (o.vibDepth ?? 0.005), t + Math.min(dur * 0.6, 0.35));
      lfo.connect(lg);
      lg.connect(osc.frequency);
      aux.push(lfo);
    }
    const env = ctx.createGain();
    this.envelope(env, t, dur, gain * this.cVol, o.a ?? 0.005, !!o.hold, o.rel ?? 0.1);
    if (o.lp) {
      const filt = ctx.createBiquadFilter();
      filt.type = o.ft ?? 'lowpass';
      filt.frequency.setValueAtTime(Math.min(18000, o.lp), t);
      if (o.lp1) filt.frequency.exponentialRampToValueAtTime(Math.max(30, o.lp1), t + dur * 0.8);
      filt.Q.value = o.q ?? 0.7;
      osc.connect(filt);
      filt.connect(env);
    } else osc.connect(env);
    const extra = this.route(env, o.pan ?? 0, o.rev ?? 0);
    this.voices++;
    osc.onended = () => {
      this.voices--;
      env.disconnect();
      for (const e of extra) e.disconnect();
    };
    osc.start(t);
    osc.stop(t + dur + 0.04);
    for (const a of aux) {
      a.start(t);
      a.stop(t + dur + 0.04);
    }
  }

  /** Musical instrument note (used by music + melodic sound effects). `t` = offset seconds from now. */
  private note(inst: Inst, f: number, t: number, gain: number, dur = 1, pan = 0, rev = 0.4): void {
    switch (inst) {
      case 'harp':
        this.o(f, 1.7, gain, { t, wave: 'triangle', lp: Math.min(9000, f * 7), lp1: f * 1.6, pan, rev });
        this.o(f * 2, 0.9, gain * 0.22, { t, pan, rev });
        break;
      case 'kalimba':
        this.o(f, 0.75, gain, { t, fm: 5.41, fmi: 0.9, fmd: 0.06, pan, rev });
        this.n(0.014, gain * 0.35, { t, f: 3200, q: 1.5, pan });
        break;
      case 'bell':
        this.o(f, 2.6, gain, { t, fm: 3.5, fmi: 1.4, fmd: 0.6, pan, rev: Math.max(rev, 0.5) });
        this.o(f * 2.76, 1.1, gain * 0.14, { t, pan, rev });
        break;
      case 'flute':
        this.o(f, dur, gain, { t, hold: true, a: 0.09, rel: 0.2, vib: 4.8, vibDepth: 0.004, pan, rev });
        this.o(f * 2, dur, gain * 0.1, { t, hold: true, a: 0.12, rel: 0.2, pan, rev });
        this.n(dur, gain * 0.2, { t, type: 'pink', f: f * 2, q: 2.5, hold: true, a: 0.06, rel: 0.2, pan, rev });
        break;
      case 'pad':
        this.o(f * 0.997, dur, gain, { t, wave: 'triangle', lp: 900, hold: true, a: dur * 0.35, rel: dur * 0.4, pan: pan - 0.3, rev });
        this.o(f * 1.004, dur, gain, { t, wave: 'triangle', lp: 900, hold: true, a: dur * 0.35, rel: dur * 0.4, pan: pan + 0.3, rev });
        break;
      case 'bass':
        this.o(f, 1.2, gain, { t, a: 0.012, rev: 0.1 });
        this.o(f * 2, 0.6, gain * 0.2, { t, wave: 'triangle', lp: 600, rev: 0.1 });
        break;
    }
  }

  private withCtx(bus: number, dest: AudioNode, vol: number, pitch: number, pan: number, fn: () => void) {
    const pd = this.cDest, pb = this.cBus, pv = this.cVol, pp = this.cPitch, ppan = this.cPan;
    this.cDest = dest; this.cBus = bus; this.cVol = vol; this.cPitch = pitch; this.cPan = pan;
    try {
      fn();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[audio] voice error', e);
    }
    this.cDest = pd; this.cBus = pb; this.cVol = pv; this.cPitch = pp; this.cPan = ppan;
  }

  // ------------------------------------------------------------------ sfx

  play(name: Sfx, opts: { volume?: number; pitch?: number; pan?: number } = {}): void {
    if (!this.ready) return;
    const pitch = (opts.pitch ?? 1) * rnd(0.97, 1.03);
    this.withCtx(0, this.buses[0], opts.volume ?? 1, pitch, opts.pan ?? 0, () => this.sfx(name));
  }

  /** an echo stone's own bell note, plus a soft fifth */
  chime(midi: number, volume = 1): void {
    if (!this.ready) return;
    this.withCtx(0, this.buses[0], volume, 1, 0, () => {
      this.note('bell', mtof(midi), 0, 0.2, 1, 0, 0.9);
      this.note('bell', mtof(midi - 12), 0.01, 0.12, 1, 0, 0.9);
      this.note('harp', mtof(midi + 7), 0.06, 0.03, 1, 0.2, 0.9);
    });
  }
  /** play a small tune: [midi, beat] pairs */
  tune(notes: Array<[number, number]>, spb = 0.42, volume = 1): void {
    if (!this.ready) return;
    this.withCtx(0, this.buses[0], volume, 1, 0, () => {
      for (const [m, b] of notes) { this.note('bell', mtof(m), b * spb, 0.15, 1, (m - 74) * 0.04, 0.9); this.note('harp', mtof(m - 12), b * spb, 0.07, 1, 0, 0.7); }
    });
  }

  private sfx(name: Sfx): void {
    const n = this.n.bind(this), o = this.o.bind(this);
    switch (name) {
      case 'swing1':
        n(0.2, 0.5, { f: 900, f1: 2800, q: 1.3, a: 0.05, rev: 0.1 });
        n(0.12, 0.13, { ft: 'highpass', f: 5000, a: 0.04, t: 0.03 });
        break;
      case 'swing2':
        n(0.18, 0.5, { f: 1200, f1: 3400, q: 1.4, a: 0.04, rev: 0.1 });
        n(0.12, 0.14, { ft: 'highpass', f: 5500, a: 0.03, t: 0.02 });
        break;
      case 'swing3':
        n(0.32, 0.6, { f: 600, f1: 2400, q: 1.1, a: 0.09, rev: 0.15 });
        n(0.26, 0.26, { type: 'pink', f: 300, f1: 900, q: 0.8, a: 0.08 });
        n(0.14, 0.1, { ft: 'highpass', f: 5000, a: 0.05, t: 0.08 });
        break;
      case 'hitEnemy':
        o(170, 0.13, 0.5, { f1: 70 });
        n(0.08, 0.4, { ft: 'lowpass', f: 1900 });
        n(0.2, 0.12, { type: 'pink', f: 4000, q: 0.8, a: 0.01, rev: 0.1 });
        break;
      case 'hitStone':
        n(0.05, 0.5, { f: 3200, q: 2 });
        o(1900, 0.08, 0.1, { wave: 'triangle', rev: 0.2 });
        o(240, 0.09, 0.3, { f1: 170 });
        break;
      case 'hitWood':
        o(215, 0.11, 0.45, { wave: 'triangle', f1: 150, lp: 1400 });
        n(0.04, 0.3, { f: 1200, q: 1.2 });
        break;
      case 'cutGrass':
        n(0.13, 0.3, { f: 5200, f1: 2600, q: 1.5, a: 0.012 });
        n(0.06, 0.2, { ft: 'highpass', f: 6000, t: 0.05 });
        n(0.18, 0.08, { type: 'pink', f: 3000, q: 0.7, a: 0.03, t: 0.06 });
        break;
      case 'potBreak':
        n(0.08, 0.6, { f: 2400, q: 0.8 });
        o(320, 0.07, 0.3, { f1: 190, wave: 'triangle' });
        n(0.32, 0.16, { ft: 'highpass', f: 3000, t: 0.04, rev: 0.2 });
        for (let i = 0; i < 7; i++) o(rnd(2200, 5600), rnd(0.07, 0.2), 0.07, { wave: i % 2 ? 'triangle' : 'sine', t: 0.02 + Math.random() * 0.28, pan: rnd(-0.4, 0.4), rev: 0.2 });
        break;
      case 'roll':
        n(0.3, 0.42, { type: 'brown', ft: 'lowpass', f: 520, f1: 260, a: 0.03 });
        n(0.26, 0.17, { type: 'pink', f: 2500, q: 0.8, a: 0.06 });
        break;
      case 'hurt':
        o(330, 0.22, 0.3, { wave: 'triangle', f1: 180, lp: 1200 });
        n(0.08, 0.3, { ft: 'lowpass', f: 900 });
        break;
      case 'pickup':
        o(880, 0.12, 0.2, { rev: 0.2 });
        o(1320, 0.2, 0.18, { t: 0.07, rev: 0.3 });
        break;
      case 'heart':
        o(784, 0.3, 0.2, { fm: 2, fmi: 0.6, fmd: 0.1, rev: 0.4 });
        o(1175, 0.5, 0.2, { t: 0.12, fm: 2, fmi: 0.6, fmd: 0.1, rev: 0.5 });
        break;
      case 'rune':
        o(1046.5, 1.6, 0.2, { fm: 3.5, fmi: 2.2, fmd: 0.5, rev: 0.8 });
        o(1568, 1.8, 0.13, { t: 0.08, fm: 3.5, fmi: 1.5, fmd: 0.5, rev: 0.8 });
        o(2093, 2.0, 0.09, { t: 0.17, rev: 0.8 });
        n(1.3, 0.05, { f: 7000, q: 6, a: 0.25, rev: 0.8 });
        break;
      case 'chestOpen':
        o(110, 0.5, 0.14, { wave: 'sawtooth', f1: 175, lp: 1500, a: 0.06, vib: 23, vibDepth: 0.05 });
        n(0.45, 0.06, { f: 1300, q: 4, a: 0.1 });
        n(0.035, 0.4, { f: 2000, q: 1.5, t: 0.5 });
        o(300, 0.09, 0.3, { wave: 'triangle', t: 0.5, f1: 220 });
        break;
      case 'itemFanfare': {
        const notes = [74, 78, 81, 86, 90];
        notes.forEach((m, i) => this.note('harp', mtof(m), i * 0.115, 0.2, 1, (i - 2) * 0.12, 0.6));
        this.note('bell', mtof(86), 0.6, 0.12, 1, 0, 0.8);
        this.note('bell', mtof(93), 0.66, 0.08, 1, 0.2, 0.8);
        this.note('pad', mtof(62), 0.45, 0.05, 2.2, 0, 0.6);
        break;
      }
      case 'doorOpen':
        o(140, 0.6, 0.13, { wave: 'sawtooth', f1: 205, lp: 1300, a: 0.08, vib: 19, vibDepth: 0.06 });
        n(0.5, 0.05, { f: 1000, q: 3, a: 0.1 });
        o(120, 0.14, 0.4, { t: 0.62, f1: 80, wave: 'triangle' });
        n(0.05, 0.25, { f: 900, t: 0.62 });
        break;
      case 'gateRumble':
        n(2.6, 0.5, { type: 'brown', ft: 'lowpass', f: 190, f1: 120, a: 0.3, hold: true, rel: 0.5, rev: 0.4 });
        n(2.4, 0.16, { type: 'pink', f: 520, q: 2, a: 0.4, hold: true, rel: 0.5, rev: 0.4 });
        for (let i = 0; i < 9; i++) n(0.09, 0.14, { f: rnd(700, 1500), q: 2.5, t: 0.2 + i * 0.25 + Math.random() * 0.1, rev: 0.4 });
        o(72, 0.55, 0.55, { f1: 38, t: 2.45, rev: 0.4 });
        n(0.4, 0.3, { type: 'brown', ft: 'lowpass', f: 350, t: 2.45, rev: 0.4 });
        break;
      case 'platePress':
        o(140, 0.16, 0.4, { f1: 88 });
        n(0.05, 0.25, { f: 1500, q: 1.5 });
        o(660, 0.5, 0.06, { t: 0.08, fm: 3.5, fmi: 0.8, rev: 0.6 });
        break;
      case 'blockPush':
        n(0.5, 0.3, { type: 'brown', ft: 'lowpass', f: 420, a: 0.08, hold: true, rel: 0.15 });
        n(0.45, 0.1, { type: 'pink', f: 900, q: 1.5, a: 0.1, hold: true, rel: 0.15 });
        break;
      case 'lanternLight':
        n(0.38, 0.3, { type: 'pink', f: 1900, f1: 600, q: 0.8, a: 0.02 });
        o(660, 0.6, 0.1, { fm: 2, fmi: 0.5, fmd: 0.2, t: 0.03, rev: 0.5 });
        break;
      case 'splash':
        n(0.36, 0.4, { f: 1300, f1: 500, q: 0.7, a: 0.01, rev: 0.2 });
        n(0.5, 0.14, { ft: 'highpass', f: 4000, a: 0.05, rev: 0.2 });
        o(420, 0.1, 0.24, { f1: 160 });
        break;
      case 'enemyHop':
        o(220, 0.1, 0.18, { wave: 'triangle', f1: 390 });
        n(0.06, 0.12, { f: 2500, q: 1 });
        break;
      case 'enemyWindup':
        o(200, 0.42, 0.15, { wave: 'sawtooth', f1: 520, lp: 1500, a: 0.2 });
        n(0.42, 0.1, { f: 3500, q: 2, a: 0.22 });
        break;
      case 'enemyDie':
        o(500, 0.36, 0.25, { wave: 'triangle', f1: 90 });
        n(0.42, 0.3, { f: 3000, f1: 800, q: 0.8, a: 0.01, rev: 0.3 });
        n(0.5, 0.1, { type: 'pink', ft: 'highpass', f: 2500, a: 0.1, t: 0.1, rev: 0.3 });
        break;
      case 'spore':
        n(0.26, 0.15, { f: 2200, q: 3, a: 0.05, rev: 0.2 });
        o(900, 0.2, 0.08, { f1: 500 });
        break;
      case 'guardianStomp':
        o(82, 0.42, 0.8, { f1: 38, rev: 0.3 });
        n(0.3, 0.5, { type: 'brown', ft: 'lowpass', f: 320, rev: 0.3 });
        n(0.4, 0.12, { f: 2200, q: 0.9, t: 0.08, a: 0.02, rev: 0.3 });
        break;
      case 'guardianSlam':
        o(66, 0.75, 0.9, { f1: 30, rev: 0.4 });
        n(0.6, 0.6, { type: 'brown', ft: 'lowpass', f: 420, rev: 0.4 });
        n(0.8, 0.2, { type: 'pink', f: 1500, q: 0.7, t: 0.1, a: 0.03, rev: 0.4 });
        for (let i = 0; i < 6; i++) n(0.06, 0.14, { f: rnd(900, 2600), q: 3, t: 0.15 + Math.random() * 0.6, pan: rnd(-0.6, 0.6), rev: 0.3 });
        break;
      case 'guardianWake':
        n(2.2, 0.4, { type: 'brown', ft: 'lowpass', f: 160, f1: 260, a: 0.8, hold: true, rel: 0.6, rev: 0.5 });
        o(50, 1.9, 0.35, { wave: 'sawtooth', f1: 108, lp: 320, a: 1.0, hold: true, rel: 0.5, rev: 0.5 });
        for (let i = 0; i < 6; i++) n(0.1, 0.12, { f: rnd(600, 1400), q: 3, t: 0.3 + i * 0.3, rev: 0.4 });
        o(293.7, 2.4, 0.1, { t: 1.7, fm: 3.5, fmi: 2, fmd: 0.8, rev: 0.8 });
        break;
      case 'guardianDie':
        o(120, 2.2, 0.5, { f1: 28, a: 0.02, rev: 0.5 });
        n(2.4, 0.4, { type: 'brown', ft: 'lowpass', f: 500, f1: 120, a: 0.05, rev: 0.5 });
        for (let i = 0; i < 12; i++) n(rnd(0.08, 0.2), 0.2, { f: rnd(500, 2400), q: 2, t: 0.1 + i * 0.16 + Math.random() * 0.1, pan: rnd(-0.6, 0.6), rev: 0.4 });
        o(146.8, 3.2, 0.14, { t: 1.6, fm: 3.5, fmi: 1.6, fmd: 1.2, rev: 0.8 });
        break;
      case 'talk':
        this.blip(1);
        break;
      case 'uiMove':
        o(520, 0.045, 0.08, { wave: 'triangle', lp: 1500 });
        n(0.02, 0.08, { f: 3000, q: 1.2 });
        break;
      case 'uiConfirm':
        o(660, 0.08, 0.1, { wave: 'triangle', lp: 2400 });
        o(880, 0.14, 0.1, { wave: 'triangle', lp: 2400, t: 0.06, rev: 0.2 });
        break;
      case 'uiOpen':
        n(0.16, 0.1, { type: 'pink', f: 2500, f1: 4500, q: 0.8, a: 0.03 });
        o(440, 0.1, 0.06, { wave: 'triangle', lp: 1800 });
        break;
      case 'secret': {
        const m = [69, 72, 76, 80, 83, 88];
        m.forEach((x, i) => this.note('bell', mtof(x), i * 0.13, 0.1, 1, (i - 2.5) * 0.15, 0.8));
        break;
      }
      case 'restoreSwell': {
        const chord = [50, 57, 62, 66, 69, 74, 76, 81];
        chord.forEach((m, i) => {
          o(mtof(m) * 0.998, 7.5, 0.035, { wave: 'triangle', lp: 500, lp1: 2600, hold: true, a: 3.6, rel: 3.0, pan: -0.4 + (i % 3) * 0.4, rev: 0.8, t: i * 0.12 });
          o(mtof(m) * 1.003, 7.5, 0.03, { wave: 'sawtooth', lp: 400, lp1: 1500, hold: true, a: 4.0, rel: 3.0, pan: 0.4 - (i % 3) * 0.4, rev: 0.8, t: i * 0.12 });
        });
        // airy "choir" formants + rising shimmer
        n(7.2, 0.07, { type: 'pink', f: 700, f1: 1100, q: 6, hold: true, a: 3.0, rel: 3.0, rev: 0.8 });
        n(7.2, 0.05, { type: 'pink', f: 1100, f1: 2400, q: 7, hold: true, a: 3.4, rel: 3.0, rev: 0.8 });
        n(6.5, 0.035, { ft: 'highpass', f: 2500, f1: 7000, hold: true, a: 4.0, rel: 2.2, rev: 0.8 });
        const penta = [74, 76, 78, 81, 83, 86, 88, 90, 93];
        for (let i = 0; i < 26; i++) this.note('bell', mtof(pick(penta) + (Math.random() < 0.3 ? 12 : 0)), 1.6 + (i / 26) * 5.2 + Math.random() * 0.2, 0.035 + (i / 26) * 0.03, 1, rnd(-0.8, 0.8), 0.8);
        this.note('bell', mtof(74), 4.6, 0.14, 1, 0, 0.8);
        this.note('harp', mtof(62), 4.6, 0.16, 1, 0, 0.8);
        this.note('harp', mtof(69), 4.72, 0.14, 1, 0.2, 0.8);
        this.note('harp', mtof(78), 4.84, 0.12, 1, -0.2, 0.8);
        break;
      }
      case 'chicken':
        for (let i = 0; i < 3; i++) o(rnd(480, 560), 0.07, 0.16, { wave: 'sawtooth', f1: rnd(330, 400), ft: 'bandpass', lp: 1500, q: 2.5, t: i * rnd(0.1, 0.16), rev: 0.2 });
        o(600, 0.16, 0.14, { wave: 'sawtooth', f1: 760, ft: 'bandpass', lp: 1700, q: 2.5, t: 0.45, rev: 0.2 });
        break;
      case 'frog':
        for (let i = 0; i < 6; i++) o(165, 0.035, 0.22, { wave: 'sawtooth', lp: 800, q: 3, t: i * 0.038 });
        for (let i = 0; i < 5; i++) o(150, 0.035, 0.18, { wave: 'sawtooth', lp: 700, q: 3, t: 0.34 + i * 0.04 });
        break;
      case 'birdFlap':
        for (let i = 0; i < 5; i++) n(0.055, 0.16 - i * 0.02, { type: 'pink', ft: 'lowpass', f: 1000, a: 0.012, t: i * 0.075, pan: i * 0.1 });
        break;
      case 'bushRustle':
        n(0.3, 0.24, { type: 'pink', f: 3500, q: 0.8, a: 0.03 });
        n(0.2, 0.14, { ft: 'highpass', f: 5000, t: 0.05, a: 0.02 });
        break;
      case 'beetleWindup':
        for (let i = 0; i < 9; i++) n(0.05, 0.12 + i * 0.012, { f: 1500 + i * 90, q: 3, t: i * 0.085 });
        o(84, 0.8, 0.2, { wave: 'sawtooth', f1: 150, lp: 520, a: 0.25, vib: 24, vibDepth: 0.06 });
        break;
      case 'beetleCharge':
        for (let i = 0; i < 9; i++) { o(92, 0.06, 0.24, { f1: 58, t: i * 0.075 }); n(0.05, 0.1, { type: 'pink', f: 900, q: 1, t: i * 0.075 }); }
        break;
      case 'beetleCrash':
        o(110, 0.3, 0.42, { f1: 46 });
        n(0.28, 0.4, { type: 'pink', f: 700, f1: 260, q: 0.7, rev: 0.3 });
        for (let i = 0; i < 5; i++) n(0.05, 0.16, { f: rnd(1600, 3600), q: 4, t: 0.05 + i * 0.055, rev: 0.2 });
        break;
      case 'cast':
        n(0.3, 0.26, { f: 900, f1: 3600, q: 1.6, a: 0.1 });
        for (let i = 0; i < 8; i++) n(0.012, 0.1, { f: 4200, q: 5, t: 0.16 + i * 0.045 });
        break;
      case 'plop':
        o(520, 0.09, 0.22, { f1: 190 });
        n(0.12, 0.12, { f: 1500, q: 1, t: 0.02, rev: 0.2 });
        break;
      case 'bite':
        n(0.24, 0.32, { f: 1500, f1: 600, q: 0.8 });
        o(988, 0.1, 0.2, { wave: 'triangle' });
        o(1319, 0.22, 0.2, { t: 0.08, wave: 'triangle', rev: 0.3 });
        break;
      case 'reelClick':
        n(0.014, 0.1, { f: 3800, q: 5 });
        break;
      case 'lineSnap':
        o(1500, 0.16, 0.18, { wave: 'triangle', f1: 240 });
        n(0.3, 0.24, { f: 1200, f1: 500, q: 0.7, t: 0.08, rev: 0.2 });
        break;
      case 'pageTurn':
        n(0.26, 0.2, { type: 'pink', f: 2200, f1: 5200, q: 0.8, a: 0.09 });
        n(0.1, 0.12, { ft: 'highpass', f: 5200, t: 0.2 });
        break;
      case 'windBlade':
        n(0.55, 0.42, { f: 1600, f1: 5200, q: 2.4, a: 0.05, rev: 0.4 });
        o(1318, 0.5, 0.06, { f1: 1975, a: 0.05, rev: 0.6 });
        break;
      case 'chick':
        for (let i = 0; i < 3; i++) o(rnd(2700, 3300), 0.075, 0.07, { f1: 2300, t: i * 0.13 });
        break;
      case 'coin':
        o(1568, 0.08, 0.14, { wave: 'triangle' });
        o(2093, 0.34, 0.14, { t: 0.06, fm: 2, fmi: 0.4, fmd: 0.1, rev: 0.4 });
        break;
    }
  }

  footstep(surface: Surface, opts: { volume?: number; pan?: number; run?: boolean } = {}): void {
    if (!this.ready) return;
    const run = !!opts.run;
    const vol = (opts.volume ?? 1) * rnd(0.75, 1.05) * (run ? 0.62 : 0.48);
    const pitch = rnd(0.88, 1.12) * (run ? 1.08 : 1);
    this.withCtx(0, this.buses[0], vol, pitch, opts.pan ?? 0, () => {
      const n = this.n.bind(this), o = this.o.bind(this);
      switch (surface) {
        case 'grass':
          n(0.11, 0.16, { type: 'pink', f: 2800, q: 0.7, a: 0.012 });
          o(95, 0.07, 0.13, { f1: 70 });
          break;
        case 'dirt':
          o(112, 0.08, 0.22, { f1: 74 });
          n(0.06, 0.12, { f: 1100, q: 1 });
          n(0.04, 0.05, { ft: 'highpass', f: 3500, t: 0.02 });
          break;
        case 'stone':
          n(0.028, 0.22, { f: 2600, q: 2 });
          o(190, 0.05, 0.16, { wave: 'triangle', f1: 150, rev: 0.15 });
          break;
        case 'wood':
          o(165, 0.09, 0.28, { wave: 'triangle', f1: 128, lp: 1200 });
          o(330, 0.05, 0.07);
          n(0.03, 0.12, { f: 900, q: 1.5 });
          break;
        case 'water':
          n(0.22, 0.22, { f: 1400, f1: 700, q: 0.8, a: 0.01, rev: 0.15 });
          o(380, 0.08, 0.14, { f1: 190 });
          n(0.25, 0.07, { ft: 'highpass', f: 4500, a: 0.04 });
          break;
        case 'sand':
          n(0.13, 0.2, { f: 1700, q: 0.6, a: 0.015 });
          n(0.07, 0.06, { ft: 'highpass', f: 5000, t: 0.03, a: 0.01 });
          break;
        case 'leaves':
          n(0.1, 0.1, { type: 'pink', f: 2500, q: 0.8, a: 0.01 });
          for (let i = 0; i < 3; i++) n(0.03, 0.13, { ft: 'highpass', f: rnd(3400, 5200), t: Math.random() * 0.08 });
          break;
      }
    });
  }

  talkBlip(pitch = 1): void {
    if (!this.ready) return;
    this.withCtx(0, this.buses[0], 1, 1, 0, () => this.blip(pitch));
  }

  private blip(pitch: number) {
    // soft vowel-ish syllable: triangle through a formant band, pitch picked from a small pentatonic set
    const f = 262 * pitch * Math.pow(2, pick([0, 2, 4, 7, 9]) / 12) * rnd(0.98, 1.02);
    const formant = pick([700, 900, 1150, 1400]);
    this.o(f, 0.075, 0.2, { wave: 'triangle', f1: f * rnd(0.94, 1.06), ft: 'bandpass', lp: formant, q: 1.2, a: 0.012 });
    this.o(f * 2, 0.05, 0.03, { a: 0.01 });
  }

  // ------------------------------------------------------------------ ambience

  private buildAmbience() {
    const ctx = this.ctx!;
    const bus = this.buses[1];
    const loop = (kind: NoiseKind, rate = 1): AudioBufferSourceNode => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise[kind];
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * 3);
      return s;
    };
    const filt = (type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const gain = (v: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const lfo = (rate: number, depth: number, target: AudioParam) => {
      const o = ctx.createOscillator();
      o.frequency.value = rate;
      const g = gain(depth);
      o.connect(g);
      g.connect(target);
      o.start();
    };

    // wind: brown noise through a moving low-pass + a faint whistle band
    const wind = gain(0);
    const windLp = filt('lowpass', 380, 0.5);
    loop('brown', 0.9).connect(windLp);
    windLp.connect(wind);
    const whistle = filt('bandpass', 760, 3);
    const whistleG = gain(0.12);
    loop('pink', 0.7).connect(whistle);
    whistle.connect(whistleG);
    whistleG.connect(wind);
    lfo(0.07, 180, whistle.frequency);
    wind.connect(bus);
    wind.connect(this.sends[1][0]);

    // leaf rustle
    const rustle = gain(0);
    const rBp = filt('bandpass', 4200, 0.6);
    const rMod = gain(0.65);
    loop('pink', 1.3).connect(rBp);
    rBp.connect(rMod);
    rMod.connect(rustle);
    lfo(0.23, 0.25, rMod.gain);
    lfo(0.61, 0.12, rMod.gain);
    rustle.connect(bus);

    // stream: broadband water + gurgling band
    const stream = gain(0);
    const sBp = filt('bandpass', 1300, 0.5);
    const sHp = filt('highpass', 500, 0.5);
    const sMod = gain(0.7);
    loop('white', 1).connect(sBp);
    sBp.connect(sHp);
    sHp.connect(sMod);
    lfo(0.9, 0.16, sMod.gain);
    lfo(2.7, 0.1, sMod.gain);
    const gBp = filt('bandpass', 2200, 5);
    const gG = gain(0.5);
    loop('white', 1.2).connect(gBp);
    gBp.connect(gG);
    lfo(0.37, 650, gBp.frequency);
    lfo(1.9, 300, gBp.frequency);
    lfo(3.3, 0.2, gG.gain);
    let streamPan: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      streamPan = ctx.createStereoPanner();
      sMod.connect(streamPan);
      gG.connect(streamPan);
      streamPan.connect(stream);
    } else {
      sMod.connect(stream);
      gG.connect(stream);
    }
    stream.connect(bus);

    // waterfall: deep roar + hiss
    const fall = gain(0);
    const fLp = filt('lowpass', 900, 0.5);
    loop('brown', 1.1).connect(fLp);
    fLp.connect(fall);
    const fHi = filt('highpass', 2500, 0.5);
    const fHiG = gain(0.22);
    loop('white', 0.9).connect(fHi);
    fHi.connect(fHiG);
    fHiG.connect(fall);
    fall.connect(bus);
    fall.connect(this.sends[1][0]);

    // lake: slow swells
    const lake = gain(0);
    const lLp = filt('lowpass', 520, 0.5);
    const lMod = gain(0.5);
    loop('pink', 0.6).connect(lLp);
    lLp.connect(lMod);
    lMod.connect(lake);
    lfo(0.14, 0.38, lMod.gain);
    lfo(0.31, 0.1, lMod.gain);
    lake.connect(bus);

    // insects: high shimmer with cricket-like pulsing
    const insects = gain(0);
    const iBp = filt('bandpass', 5600, 18);
    const iBp2 = filt('bandpass', 4300, 22);
    const iMod = gain(0.5);
    const iSrc = loop('white', 1);
    iSrc.connect(iBp);
    iSrc.connect(iBp2);
    iBp.connect(iMod);
    iBp2.connect(iMod);
    iMod.connect(insects);
    lfo(17, 0.45, iMod.gain);
    lfo(0.19, 0.25, iMod.gain);
    insects.connect(bus);

    // ruins drone: low airy resonance
    const drone = gain(0);
    const d1 = ctx.createOscillator(), d2 = ctx.createOscillator();
    d1.frequency.value = 55;
    d2.frequency.value = 82.6;
    const dG = gain(0.5);
    d1.connect(dG);
    d2.connect(dG);
    d1.start();
    d2.start();
    dG.connect(drone);
    const dBp = filt('bandpass', 220, 9);
    const dBpG = gain(0.9);
    loop('pink', 0.5).connect(dBp);
    dBp.connect(dBpG);
    dBpG.connect(drone);
    lfo(0.05, 40, dBp.frequency);
    lfo(0.09, 0.2, dG.gain);
    drone.connect(bus);
    drone.connect(this.sends[1][1]);

    this.amb = { wind, windLp, rustle, stream, streamPan, fall, lake, insects, drone };
  }

  update(dt: number, amb: AmbienceState): void {
    const ctx = this.ctx;
    if (!ctx || !this.amb || ctx.state !== 'running') return;
    dt = Math.min(0.25, Math.max(0, dt));
    this.lastAmb = amb;
    // smooth zone weights (≈1.5 s crossfade)
    const k = 1 - Math.exp(-dt / 0.6);
    let sum = 0;
    for (const z of ZONES) {
      this.zoneW[z] += ((z === amb.zone ? 1 : 0) - this.zoneW[z]) * k;
      sum += this.zoneW[z];
    }
    const mix = [0, 0, 0, 0, 0, 0];
    for (const z of ZONES) for (let i = 0; i < 6; i++) mix[i] += (ZONE_MIX[z][i] * this.zoneW[z]) / (sum || 1);
    const wind = clamp01(amb.wind), restore = clamp01(amb.restore), night = clamp01(amb.night ?? 0);

    this.ambTimer -= dt;
    if (this.ambTimer <= 0) {
      this.ambTimer = 0.12;
      const t = ctx.currentTime, a = this.amb, tc = 0.35;
      a.wind.gain.setTargetAtTime(mix[0] * (0.09 + wind * 0.32), t, tc);
      a.windLp.frequency.setTargetAtTime(260 + wind * 700, t, tc);
      a.rustle.gain.setTargetAtTime(mix[1] * (0.03 + wind * 0.2), t, tc);
      a.stream.gain.setTargetAtTime(clamp01(amb.water) ** 1.5 * 0.2, t, tc);
      if (a.streamPan) a.streamPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, amb.waterPan ?? 0)) * 0.7, t, tc);
      a.fall.gain.setTargetAtTime(clamp01(amb.waterfall) ** 1.5 * 0.2, t, tc);
      a.lake.gain.setTargetAtTime(clamp01(amb.lake) * 0.16, t, tc);
      a.insects.gain.setTargetAtTime((mix[3] * (1 + restore * 0.3) + night * 1.3) * 0.028, t, tc);
      a.drone.gain.setTargetAtTime(mix[4] * 0.032 * (1 - restore * 0.6), t, tc);
    }

    // birds
    const birdRate = mix[2] * (0.75 + restore * 0.9) * (1 - night * 0.97);
    this.birdTimer -= dt * Math.max(0.05, birdRate);
    if (this.birdTimer <= 0) {
      this.birdTimer = rnd(0.5, 3.2);
      this.bird(amb.zone, restore);
    }
    // village life (distant hen, wind chime)
    this.lifeTimer -= dt * mix[5] * (1 - night * 0.8);
    if (this.lifeTimer <= 0) {
      this.lifeTimer = rnd(9, 20);
      this.withCtx(1, this.buses[1], 1, rnd(0.9, 1.1), rnd(-0.7, 0.7), () => {
        if (Math.random() < 0.45) {
          this.cVol = 0.22;
          this.sfx('chicken');
        } else {
          const set = [84, 86, 88, 91, 93];
          const cnt = 2 + Math.floor(Math.random() * 3);
          for (let i = 0; i < cnt; i++) this.o(mtof(pick(set)), 1.8, 0.016, { t: i * rnd(0.12, 0.3), fm: 3.5, fmi: 0.8, fmd: 0.4, rev: 0.8 });
        }
      });
    }
    // ruins: rare distant chime
    this.chimeTimer -= dt * mix[4];
    if (this.chimeTimer <= 0) {
      this.chimeTimer = rnd(10, 22);
      this.withCtx(1, this.buses[1], 1, 1, rnd(-0.6, 0.6), () => {
        const m = pick([62, 65, 69, 72]);
        this.o(mtof(m), 3.5, 0.022, { fm: 3.5, fmi: 1.2, fmd: 1.0, rev: 0.8 });
        if (Math.random() < 0.4) this.o(mtof(m + 7), 3.0, 0.014, { t: 0.5, fm: 3.5, fmi: 1.0, fmd: 1.0, rev: 0.8 });
      });
    }
    // lake: an occasional frog
    this.frogTimer -= dt * (amb.lake > 0.45 ? 1 : 0);
    if (this.frogTimer <= 0) {
      this.frogTimer = rnd(8, 18);
      this.withCtx(1, this.buses[1], 0.3, rnd(0.85, 1.2), rnd(-0.8, 0.8), () => this.sfx('frog'));
    }
  }

  /** One phrase of a randomly chosen bird "species". */
  private bird(zone: ZoneName, restore: number) {
    const pan = rnd(-0.9, 0.9);
    const vol = rnd(0.55, 1) * (zone === 'ruins' ? 0.6 : 1);
    this.withCtx(1, this.buses[1], vol, rnd(0.92, 1.1), pan, () => {
      const o = this.o.bind(this);
      const species = Math.random();
      const rev = 0.5;
      if (species < 0.28) {
        // tit: short descending chirps
        const cnt = 2 + Math.floor(Math.random() * 3), f = rnd(4200, 5600);
        for (let i = 0; i < cnt; i++) o(f * (1 - i * 0.04), 0.07, 0.03, { f1: f * 0.78, t: i * 0.13, a: 0.008, rev });
      } else if (species < 0.5) {
        // warbler: fast two-pitch trill
        const cnt = 6 + Math.floor(Math.random() * 6), f = rnd(3000, 4200), sp = rnd(0.055, 0.08);
        for (let i = 0; i < cnt; i++) o(i % 2 ? f * 1.19 : f, 0.045, 0.024, { f1: (i % 2 ? f * 1.19 : f) * 1.05, t: i * sp, a: 0.008, rev });
      } else if (species < 0.74) {
        // blackbird-like fluting whistle
        const cnt = 2 + Math.floor(Math.random() * 2);
        let tt = 0;
        for (let i = 0; i < cnt; i++) {
          const f = rnd(1800, 2900), d = rnd(0.14, 0.26);
          o(f, d, 0.034, { f1: f * rnd(0.82, 1.25), t: tt, a: 0.03, hold: true, rel: 0.06, vib: 28, vibDepth: 0.012, rev });
          tt += d + rnd(0.03, 0.1);
        }
      } else if (species < 0.86 && (zone === 'forest' || zone === 'meadow' || restore > 0.5)) {
        // dove: two soft low coos
        const f = rnd(560, 700);
        o(f, 0.32, 0.03, { f1: f * 0.94, a: 0.08, hold: true, rel: 0.12, rev });
        o(f * 0.84, 0.42, 0.03, { f1: f * 0.8, t: 0.42, a: 0.08, hold: true, rel: 0.16, rev });
      } else {
        // finch: rising sweeps
        const cnt = 3 + Math.floor(Math.random() * 3), f = rnd(2600, 3400);
        for (let i = 0; i < cnt; i++) o(f * (1 + i * 0.06), 0.09, 0.028, { f1: f * (1.3 + i * 0.06), t: i * 0.12, a: 0.012, rev });
      }
    });
  }

  // ------------------------------------------------------------------ music

  setMusic(mood: MusicMood, fadeSeconds = 2.5): void {
    if (mood === this.wantedMood && (mood === 'none' || this.seq?.mood === mood || !this.ctx)) return;
    this.wantedMood = mood;
    if (!this.ctx) return;
    this.startMood(mood, fadeSeconds);
  }

  private startMood(mood: MusicMood, fade: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    fade = Math.max(0.05, fade);
    const old = this.seq;
    if (old) {
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(old.gain.gain.value, t);
      old.gain.gain.linearRampToValueAtTime(0, t + fade);
      const g = old.gain;
      setTimeout(() => g.disconnect(), (fade + 6) * 1000);
      this.seq = null;
    }
    if (mood === 'none') return;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1, t + Math.max(0.3, fade * 0.8));
    gain.connect(this.buses[2]);
    this.seq = { mood, def: MOODS[mood], gain, bar: 0, nextBarTime: t + (old ? Math.min(1.2, fade * 0.35) : 0.12) };
  }

  duck(amount: number, seconds: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, p = this.duckGain.gain;
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    p.linearRampToValueAtTime(1 - clamp01(amount), t + 0.15);
    p.setValueAtTime(1 - clamp01(amount), t + 0.15 + Math.max(0, seconds));
    p.linearRampToValueAtTime(1, t + 0.15 + Math.max(0, seconds) + 0.9);
  }

  private tickMusic() {
    const ctx = this.ctx, s = this.seq;
    if (!ctx || !s || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (s.nextBarTime < now - 0.25) s.nextBarTime = now + 0.1; // tab was asleep: resynchronise
    let guard = 0;
    while (s.nextBarTime < now + 0.3 && guard++ < 4) {
      const t0 = s.nextBarTime - now;
      this.withCtx(2, s.gain, 1, 1, 0, () => this.scheduleBar(s, s.bar, t0));
      s.bar++;
      s.nextBarTime += (s.def.beats * 60) / s.def.bpm;
    }
  }

  private scheduleBar(s: Sequencer, bar: number, t0: number) {
    const d = s.def;
    const spb = 60 / d.bpm;
    const barDur = d.beats * spb;
    const n = d.scale.length;
    const deg = (dg: number, oct = 0) => {
      const o = Math.floor(dg / n);
      return mtof(d.root + d.scale[dg - o * n] + 12 * o + oct);
    };
    const hum = () => (Math.random() - 0.5) * 0.016;
    const vel = () => rnd(0.8, 1);
    const root = d.prog[bar % d.prog.length];
    const cycle = Math.floor(bar / d.seq.length);
    const chord = [root, root + 2, root + 4, root + 7, root + 9];
    const play = (inst: Inst, f: number, t: number, g: number, dur = 1, pan = 0, rev = 0.4) => {
      this.note(inst, f, Math.max(0, t0 + t + hum()), g * vel(), dur, pan, rev);
      this.noteCount++;
    };

    if (d.bass) for (const b of d.bass.beats) play('bass', deg(root, d.bass.oct), b * spb, d.bass.gain);
    if (d.pad) {
      play('pad', deg(root, -12), 0, d.pad, barDur * 1.25, 0, 0.5);
      play('pad', deg(root + 4, -12), 0, d.pad * 0.8, barDur * 1.25, 0, 0.5);
      play('pad', deg(root + 2, 0), 0, d.pad * 0.7, barDur * 1.25, 0, 0.5);
    }
    if (d.drone && bar % 2 === 0) {
      play('pad', deg(0, -12), 0, d.drone, barDur * 2.3, 0, 0.6);
      play('pad', deg(4, -12), 0, d.drone * 0.7, barDur * 2.3, 0, 0.6);
    }
    if (d.comp) {
      for (const b of d.comp.beats) {
        play(d.comp.inst, deg(root + 2, d.comp.oct), b * spb, d.comp.gain, 1, -0.25);
        play(d.comp.inst, deg(root + 4, d.comp.oct), b * spb + 0.012, d.comp.gain, 1, 0.25);
      }
    }
    if (d.arp) {
      const steps = Math.round(d.beats / d.arp.step);
      for (let i = 0; i < steps; i++) {
        if (i > 0 && Math.random() < 0.08) continue;
        const tone = chord[d.arp.pattern[i % d.arp.pattern.length] % chord.length];
        play(d.arp.inst, deg(tone, d.arp.oct), i * d.arp.step * spb, d.arp.gain * (i === 0 ? 1.15 : 0.85), 1, ((i % 4) - 1.5) * 0.18);
      }
    }
    if (d.drum) {
      const thump = (b: number, g: number) => {
        this.o(118, 0.2, g, { t: Math.max(0, t0 + b * spb), f1: 58, rev: 0.15 });
        this.n(0.07, g * 0.5, { t: Math.max(0, t0 + b * spb), type: 'brown', ft: 'lowpass', f: 500 });
      };
      const tap = (b: number, g: number) => this.n(0.05, g, { t: Math.max(0, t0 + b * spb + hum()), type: 'pink', f: 1500, q: 1.5, pan: 0.2, rev: 0.15 });
      thump(0, 0.2);
      thump(2.5, 0.15);
      for (const b of [1, 1.5, 3, 3.5]) tap(b, 0.05 * vel());
      if (bar % 4 === 3) for (const b of [3.25, 3.75]) tap(b, 0.04);
    }
    if (d.bells && Math.random() < d.bells.prob) {
      const cnt = 1 + (Math.random() < 0.35 ? 1 : 0);
      for (let i = 0; i < cnt; i++) play('bell', deg(pick(d.bells.degrees), d.bells.oct), rnd(0, d.beats - 1) * spb, d.bells.gain, 1, rnd(-0.6, 0.6), 0.8);
    }

    // melody (motif tables → recognisable themes; later cycles add small variations)
    const mi = d.seq[bar % d.seq.length];
    if (mi >= 0 && !(cycle > 0 && Math.random() < d.restProb)) {
      const motif = d.motifs[mi % d.motifs.length];
      const octUp = cycle % 4 === 3 ? 12 : 0;
      motif.forEach(([beat, dg, len], i) => {
        if (cycle > 0 && i > 0 && Math.random() < 0.1) return;
        let dd = dg;
        if (cycle > 0 && i === motif.length - 1 && Math.random() < 0.15) dd += 2; // gentle ornament
        const dur = d.lead === 'flute' ? len * spb * 0.95 : 1;
        play(d.lead, deg(dd, d.leadOct + octUp), beat * spb, d.leadGain * (i === 0 ? 1.1 : 0.95), dur, 0.05, 0.5);
        // counter-melody: always for in-bar harmonies, every other cycle for delayed echoes
        if (d.counter && (d.counter.delay === 0 || cycle % 2 === 1)) {
          const cdur = d.counter.inst === 'flute' ? len * spb * 0.95 : 1;
          play(d.counter.inst, deg(dg + d.counter.shift, d.counter.oct), (beat + d.counter.delay) * spb, d.counter.gain, cdur, -0.3, 0.6);
        }
      });
    }
  }
}
