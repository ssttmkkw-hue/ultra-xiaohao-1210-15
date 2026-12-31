// Content schema. Everything under src/content/ is plain data: no DOM, no three.js, no imports from the engine,
// so the same tables can be validated from Node, edited by non-programmers and moved to another game.

export type ItemId = string;
export type NpcId = string;
export type QuestId = string;
export type XZ = [number, number];

/** Story flags the engine exposes to content (see Game.flag). rune1-3 = wood, water, stone in hand; hurt / dew12 describe the hero right now. */
export type FlagId = 'metElder' | 'bread' | 'gateOpen' | 'guardianAwake' | 'guardianDead' | 'restored' | 'lanternsAll' | 'rune1' | 'rune2' | 'rune3' | 'hurt' | 'dew12';
/** Every listed requirement has to hold; `not` lists flags that must be off. */
export interface Cond { flag?: FlagId | FlagId[]; not?: FlagId[]; done?: QuestId[]; taken?: QuestId[] }

export interface RuneDef { name: string; desc: string }
export type AreaDef = [name: string, latin: string];
export interface ObjectiveDef { when?: Cond; text: string }

export interface ItemDef {
  name: string;
  /** one line for the bag */
  desc: string;
  /** material: crafting only · use: can be consumed · ward: works by itself when needed · key: story item / keepsake, never sold */
  kind: 'material' | 'use' | 'ward' | 'key';
  /** inner markup of a 32×32 SVG */
  icon: string;
  use?: { heal?: number; speed?: { mul: number; sec: number }; shield?: number; /** strikes every foe within r metres */ burst?: { dmg: number; r: number } };
  /** works while carried */
  passive?: { guardEvery?: number; discount?: number; dash?: number; /** rolling through a blow adds this to the next strike */ evade?: number };
  /** ward: used up when the hero would fall, leaving them with this many leaves */
  rescue?: number;
  /** what the merchant pays in dew; absent = not for sale */
  sell?: number;
}

export interface Stack { item: ItemId; n: number }
export interface Reward { xp?: number; dew?: number; items?: Stack[] }

/** One stage of a quest. `text` is what the HUD and the journal show while it is current. */
export type StepDef = { text: string; mark?: XZ[] } & (
  | { kind: 'collect'; set: string } // pick up every object of a COLLECT set
  | { kind: 'have'; item: ItemId; count: number } // carry this many
  | { kind: 'defeat'; foe: FoeKind | 'any'; count: number }
  | { kind: 'elite'; elite: string } // a named foe that appears for this step
  | { kind: 'visit'; at: XZ; r: number; lines?: string[] }
  | { kind: 'talk'; npc: NpcId; lines: string[] }
  | { kind: 'craft'; item: ItemId; count: number; npc: NpcId }
  | { kind: 'waystones'; count: number; among?: string[] } // `among` limits which stones count
  | { kind: 'sequence'; set: string } // light the lamps of a SEQUENCES set in the right order
  | { kind: 'align'; set: string } // turn every vane of an ALIGNS set to its direction
);

export interface QuestDef {
  id: QuestId;
  title: string;
  giver: NpcId;
  /** who takes the report at the end; default: the giver */
  turnIn?: NpcId;
  needs?: Cond;
  offer: string[];
  /** said by the giver while the quest is under way */
  remind: string[];
  steps: StepDef[];
  /** shown once every step is done: usually "go back to …" */
  back: string;
  /** handed over with the last conversation */
  take?: Stack[];
  thanks: string[];
  reward: Reward;
  /** journal line afterwards */
  epilogue: string;
}

export type FoeKind = 'thornling' | 'sporecap' | 'mirefrog' | 'crow' | 'beetle' | 'guardian' | 'elite';
export interface EliteDef {
  name: string;
  /** lunger: rushes in a line (Thornling) · leaper: jumps onto a marked spot (MireFrog) · diver: swoops along a marked lane (Crow) */
  style: 'lunger' | 'leaper' | 'diver';
  at: XZ;
  scale: number;
  hp: number;
  /** lunges / leaps in a row before it has to catch its breath */
  chain: number;
  /** seconds of exhaustion: the opening */
  rest: number;
  /** small ones called at 2/3 and 1/3 health */
  brood: number;
  broodSay: string;
  drop: { dew: number; heart: number };
}

export interface NpcDef {
  key: NpcId;
  look: 'elder' | 'baker' | 'smith' | 'child' | 'fisher' | 'herbalist' | 'merchant' | 'keeper' | 'kitemaker';
  name: string;
  at: XZ;
  facing: number;
  /** first matching entry is used */
  lines: Array<{ when?: Cond; say: string[] }>;
}

export interface RecipeDef { make: ItemId; from: Stack[] }
/** An extra topic in an NPC's conversation. */
export interface ServiceDef {
  npc: NpcId;
  label: string;
  needs?: Cond;
  shop?: Array<{ item: ItemId; price: number }>;
  craft?: RecipeDef[];
}

export interface TalentDef {
  id: string;
  name: string;
  desc: string;
  max: number;
  /** effect per rank; the engine sums these up (see Rpg.apply) */
  per: Partial<Record<TalentStat, number>>;
}
export type TalentStat = 'maxHealth' | 'finisher' | 'speed' | 'rollCd' | 'forage' | 'heal' | 'dewDrop' | 'brew' | 'reach';

export interface GatherDef { item: ItemId; label: string; look: 'mint' | 'berry' | 'shroom' | 'lotus' | 'edel'; at: XZ[]; /** may stand in wadeable water */ wet?: boolean }
export interface CollectDef { label: string; toast: string; look: 'crate' | 'firefly' | 'kite'; at: XZ[] }
/** Lamps that have to be lit in order. A wrong one puts them all out; after two slips the guide points at the right one. */
export interface SequenceDef {
  label: string;
  /** `tint` colours the flame */
  nodes: Array<{ id: string; name: string; at: XZ; tint: number }>;
  order: string[];
  /** said when a wrong lamp is touched: repeat the clue here */
  wrong: string;
}
/** Wind vanes. Each touch turns one a quarter to the right; one that points the right way locks, so this can never go wrong. */
export interface AlignDef {
  label: string;
  /** `from` / `want`: 0 north, 1 east, 2 south, 3 west */
  nodes: Array<{ id: string; name: string; at: XZ; from: number; want: number }>;
}
/** An area with a single way in. While hero and goal are on different sides the guide leads to `outer` first (or to `inner`, on the way out). */
export interface PassageDef { zone: string; outer: XZ; inner: XZ }
/** A launch point for the kite: a scenic one-way trip down to one of the landings. */
export interface GlideDef { label: string; at: XZ; needs?: Cond; to: Array<{ id: string; name: string; at: XZ }> }
/** Things in the world that change for good once a condition holds; the engine knows how to draw each id. */
export interface SceneryDef { id: 'marshFlies' | 'gliderKite' | 'letterKites' | 'chimes'; when: Cond }
export interface WaystoneDef { id: string; name: string; at: XZ; lines: string[] }
export interface SpawnDef { foe: 'thornling' | 'sporecap' | 'mirefrog' | 'crow'; at: XZ; /** stays away until this holds: keeps a place calm while it is being introduced */ when?: Cond }

export interface DifficultyDef { id: string; name: string; note: string; foePace: number; hurtInvuln: number; regenEvery: number }

/** Items a defeated foe may leave behind (goes straight into the bag). */
export interface LootDef { foe: FoeKind; item: ItemId; chance: number }
