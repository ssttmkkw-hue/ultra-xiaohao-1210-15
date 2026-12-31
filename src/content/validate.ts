// Cross-reference check for all content tables. Run with `npm run check:content`; returns a list of problems.
import type { Cond, Stack } from './types';
import { ITEMS, SERVICES } from './items';
import { QUESTS } from './quests';
import { COLLECT, ELITES, GATHER, NPCS, SCENERY, SEQUENCES, SPAWNS, WAYSTONES } from './places';
import { DEFAULT_DIFFICULTY, DIFFICULTIES, LEVELS, TALENTS } from './growth';

/** villagers placed by the engine itself (Game.populate) */
export const CORE_NPCS = ['elder', 'baker', 'smith', 'child', 'fisher', 'herbalist'];
const LIMIT = 56;

export function validateContent(): string[] {
  const bad: string[] = [];
  const need = (ok: boolean, msg: string) => { if (!ok) bad.push(msg); };
  const npcs = new Set([...CORE_NPCS, ...NPCS.map((n) => n.key)]);
  const quests = new Map(QUESTS.map((q) => [q.id, q]));
  const item = (id: string, where: string) => need(!!ITEMS[id], `${where}: 没有物品 "${id}"`);
  const stacks = (l: Stack[] | undefined, where: string) => l?.forEach((s) => { item(s.item, where); need(s.n > 0, `${where}: ${s.item} 数量要大于 0`); });
  const cond = (c: Cond | undefined, where: string) => [...(c?.done ?? []), ...(c?.taken ?? [])].forEach((q) => need(quests.has(q), `${where}: 前置任务 "${q}" 不存在`));
  const spot = (p: [number, number], where: string) => need(Math.abs(p[0]) < LIMIT && Math.abs(p[1]) < LIMIT, `${where}: 坐标 ${p} 在地图外`);
  const unique = (ids: string[], where: string) => need(new Set(ids).size === ids.length, `${where}: id 重复`);

  unique(QUESTS.map((q) => q.id), '任务');
  unique([...npcs], '角色');
  unique(NPCS.map((n) => n.key).concat(CORE_NPCS), '角色');
  unique(WAYSTONES.map((w) => w.id), '路石');
  unique(TALENTS.map((t) => t.id), '心得');

  // what can be obtained at all, so no quest asks for something that does not exist in the world
  const source = new Set<string>(GATHER.map((g) => g.item));
  SERVICES.forEach((s) => { s.shop?.forEach((x) => source.add(x.item)); s.craft?.forEach((x) => source.add(x.make)); });
  for (const q of QUESTS) {
    const w = `任务 ${q.id}`;
    need(npcs.has(q.giver), `${w}: 委托人 "${q.giver}" 不存在`);
    if (q.turnIn) need(npcs.has(q.turnIn), `${w}: 交付对象 "${q.turnIn}" 不存在`);
    need(q.steps.length > 0 && q.offer.length > 0 && q.thanks.length > 0 && q.remind.length > 0, `${w}: 缺少步骤或对白`);
    cond(q.needs, w); stacks(q.take, w); stacks(q.reward.items, w);
    q.steps.forEach((s, i) => {
      const at = `${w} 第 ${i + 1} 步`;
      need(!!s.text, `${at}: 缺少 text`);
      s.mark?.forEach((p) => spot(p, at));
      if (s.kind === 'collect') need(!!COLLECT[s.set], `${at}: COLLECT 里没有 "${s.set}"`);
      if (s.kind === 'have') { item(s.item, at); need(source.has(s.item), `${at}: ${s.item} 没有获得途径`); }
      if (s.kind === 'craft') { item(s.item, at); need(SERVICES.some((v) => v.npc === s.npc && v.craft?.some((r) => r.make === s.item)), `${at}: ${s.npc} 不会做 ${s.item}`); }
      if (s.kind === 'elite') need(!!ELITES[s.elite], `${at}: ELITES 里没有 "${s.elite}"`);
      if (s.kind === 'talk') need(npcs.has(s.npc), `${at}: 角色 "${s.npc}" 不存在`);
      if (s.kind === 'visit') spot(s.at, at);
      if (s.kind === 'waystones') {
        s.among?.forEach((id) => need(WAYSTONES.some((v) => v.id === id), `${at}: 没有路石 "${id}"`));
        need(s.count <= (s.among ?? WAYSTONES).length, `${at}: 路石不够`);
      }
      if (s.kind === 'sequence') need(!!SEQUENCES[s.set], `${at}: SEQUENCES 里没有 "${s.set}"`);
      if (s.kind === 'defeat' && s.foe !== 'any') need(SPAWNS.some((v) => v.foe === s.foe) || s.foe === 'beetle', `${at}: "${s.foe}" 没有刷怪点`);
    });
    // prerequisites must not loop
    const seen = new Set<string>();
    const walk = (id: string): boolean => { if (id === q.id && seen.size) return false; if (seen.has(id)) return true; seen.add(id); return (quests.get(id)?.needs?.done ?? []).every(walk); };
    need(walk(q.id), `${w}: 前置任务成环`);
  }
  for (const s of SERVICES) {
    const w = `服务 ${s.npc}/${s.label}`;
    need(npcs.has(s.npc), `${w}: 角色不存在`);
    cond(s.needs, w);
    s.shop?.forEach((x) => { item(x.item, w); need((ITEMS[x.item]?.sell ?? 0) < x.price * 0.8, `${w}: ${x.item} 可以倒卖赚差价`); });
    s.craft?.forEach((r) => { item(r.make, w); stacks(r.from, w); });
  }
  for (const n of NPCS) { spot(n.at, `角色 ${n.key}`); need(n.lines.length > 0 && !n.lines[n.lines.length - 1].when, `角色 ${n.key}: 最后一条对白必须没有条件（兜底）`); n.lines.forEach((l) => cond(l.when, `角色 ${n.key}`)); }
  for (const g of GATHER) { item(g.item, '采集点'); g.at.forEach((p) => spot(p, `采集点 ${g.item}`)); }
  for (const [k, c] of Object.entries(COLLECT)) c.at.forEach((p) => spot(p, `收集物 ${k}`));
  for (const [k, q] of Object.entries(SEQUENCES)) {
    q.nodes.forEach((n) => spot(n.at, `机关 ${k}`));
    unique(q.nodes.map((n) => n.id), `机关 ${k}`);
    need(q.order.length > 1 && q.order.every((id) => q.nodes.some((n) => n.id === id)) && new Set(q.order).size === q.order.length, `机关 ${k}: order 必须由 nodes 里不重复的 id 组成`);
  }
  for (const s of SCENERY) cond(s.when, `景物 ${s.id}`);
  for (const w of WAYSTONES) spot(w.at, `路石 ${w.id}`);
  for (const [k, e] of Object.entries(ELITES)) spot(e.at, `精英 ${k}`);
  for (const s of SPAWNS) spot(s.at, `刷怪点 ${s.foe}`);
  need(LEVELS.every((v, i) => i === 0 || v > LEVELS[i - 1]), '等级经验必须递增');
  need(TALENTS.reduce((a, t) => a + t.max, 0) === LEVELS.length, '心得总级数应等于可升的级数，避免点数剩余或不够');
  need(DIFFICULTIES.some((d) => d.id === DEFAULT_DIFFICULTY), '默认难度不存在');
  for (const [k, i] of Object.entries(ITEMS)) need(i.kind !== 'use' || !!i.use, `物品 ${k}: kind 为 use 却没有 use 效果`);
  for (const [k, i] of Object.entries(ITEMS)) need(i.kind !== 'ward' || !!i.rescue, `物品 ${k}: kind 为 ward 却没有 rescue`);
  return bad;
}
