// Growth: experience, talents and the two difficulty settings.
import type { DifficultyDef, FoeKind, LootDef, TalentDef } from './types';

export const FOE_XP: Record<FoeKind, number> = { thornling: 2, sporecap: 2, mirefrog: 3, crow: 3, beetle: 4, elite: 14, guardian: 20 };
/** total experience needed to reach level 2, 3, 4 … One talent point per level. */
export const LEVELS = [6, 16, 30, 48, 70, 96, 126, 160, 200, 245, 295, 350];

/** Ranks add up to exactly LEVELS.length, so nobody can end up with a "wrong" build. */
export const TALENTS: TalentDef[] = [
  { id: 'vigor', name: '坚韧', desc: '生命上限 +1', max: 2, per: { maxHealth: 1 } },
  { id: 'edge', name: '重斩', desc: '连斩第三击的威力 +1', max: 1, per: { finisher: 1 } },
  { id: 'swift', name: '轻足', desc: '移动加快 6%，翻滚更快接上', max: 2, per: { speed: 0.06, rollCd: 0.06 } },
  { id: 'forage', name: '识草', desc: '每次采集多得一份', max: 1, per: { forage: 1 } },
  { id: 'warmth', name: '余温', desc: '药食多恢复 1 片叶子', max: 1, per: { heal: 1 } },
  { id: 'brew', name: '药理', desc: '疾风茶多持续 15 秒，挡伤害的药食多挡 1 次', max: 2, per: { brew: 1 } },
  { id: 'fortune', name: '拾露', desc: '打倒的敌人多掉一颗露珠', max: 1, per: { dewDrop: 1 } },
  { id: 'reach', name: '长锋', desc: '挥剑够得更远 10%', max: 2, per: { reach: 0.1 } },
];

export const DIFFICULTIES: DifficultyDef[] = [
  { id: 'easy', name: '悠闲', note: '敌人更慢，离开战斗后叶子会慢慢长回来', foePace: 0.8, hurtInvuln: 2, regenEvery: 5 },
  { id: 'normal', name: '标准', note: '', foePace: 1, hurtInvuln: 1.2, regenEvery: 0 },
];
export const DEFAULT_DIFFICULTY = 'normal';

export const LOOT: LootDef[] = [{ foe: 'crow', item: 'feather', chance: 0.75 }];
