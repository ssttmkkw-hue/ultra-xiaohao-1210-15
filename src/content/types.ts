// Content schema. Everything under src/content/ is plain data: no DOM, no three.js, no imports from the engine,
// so the same tables can be validated from Node, edited by non-programmers and moved to another game.

export type ItemId = string;
export type NpcId = string;
export type QuestId = string;
export type XZ = [number, number];

/** Story flags the engine exposes to content (a subset of Game.f). */
export type FlagId = 'metElder' | 'bread' | 'gateOpen' | 'guardianDead' | 'restored';
/** Every listed requirement has to hold. */
export interface Cond { flag?: FlagId; done?: QuestId[]; taken?: QuestId[] }

export interface ItemDef {
  name: string;
  /** one line for the bag */
  desc: string;
  /** material: crafting only · use: can be consumed · key: story item / keepsake, never sold */
  kind: 'material' | 'use' | 'key';
  /** inner markup of a 32×32 SVG */
  icon: string;
  use?: { heal?: number; speed?: { mul: number; sec: number }; shield?: number };
  /** works while carried */
  passive?: { guardEvery?: number; discount?: number };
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
  | { kind: 'waystones'; count: number }
);

export interface QuestDef {
  id: QuestId;
  title: string;
  giver: NpcId;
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

export type FoeKind = 'thornling' | 'sporecap' | 'beetle' | 'guardian' | 'elite';
export interface EliteDef {
  name: string;
  at: XZ;
  scale: number;
  hp: number;
  /** lunges in a row before it has to catch its breath */
  chain: number;
  /** seconds of exhaustion: the opening */
  rest: number;
  /** small ones called at 2/3 and 1/3 health */
  brood: number;
  drop: { dew: number; heart: number };
}

export interface NpcDef {
  key: NpcId;
  look: 'elder' | 'baker' | 'smith' | 'child' | 'fisher' | 'herbalist' | 'merchant';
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
export type TalentStat = 'maxHealth' | 'finisher' | 'speed' | 'rollCd' | 'forage' | 'heal' | 'dewDrop';

export interface GatherDef { item: ItemId; label: string; look: 'mint' | 'berry' | 'shroom'; at: XZ[] }
export interface CollectDef { label: string; toast: string; at: XZ[] }
export interface WaystoneDef { id: string; name: string; at: XZ; lines: string[] }
export interface SpawnDef { foe: 'thornling' | 'sporecap'; at: XZ }

export interface DifficultyDef { id: string; name: string; note: string; foePace: number; hurtInvuln: number; regenEvery: number }
