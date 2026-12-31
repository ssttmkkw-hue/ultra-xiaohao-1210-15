// Items, recipes, shops. Add an item here and it works in the bag, in rewards, in shops and in recipes.
import type { ItemDef, ServiceDef } from './types';

const leaf = (c: string, d: string) => `<path d="M16 28C15 20 15 14 16 6" stroke="${d}" stroke-width="1.6" fill="none"/><path d="M16 13C9 13 6 9 5 5c6 0 10 2 11 8zM16 19c7 0 10-4 11-8-6 0-10 2-11 8zM16 24c-6 0-9-3-10-7 5 0 9 2 10 7z" fill="${c}" stroke="${d}" stroke-width="1"/>`;
const jar = (c: string, lid: string) => `<path d="M9 12h14l1.500 3v10c0 2-1.500 3-3.500 3H11c-2 0-3.500-1-3.500-3V15z" fill="${c}" stroke="#3a2c1c" stroke-width="1.200"/><path d="M9.500 6.500h13V12h-13z" fill="${lid}" stroke="#3a2c1c" stroke-width="1.200"/><path d="M11 17v7" stroke="#fff" stroke-opacity=".55" stroke-width="1.800" stroke-linecap="round"/>`;

export const ITEMS: Record<string, ItemDef> = {
  // materials
  mint: { name: '山薄荷', desc: '揉碎了有清凉的气味。调药的底子。', kind: 'material', sell: 1, icon: leaf('#86c98a', '#3f7a52') },
  shroom: { name: '林菇', desc: '长在树根旁的褐色菌子，煮过才能入口。', kind: 'material', sell: 1, icon: '<path d="M13 17h6l1 10c-2 1.500-6 1.500-8 0z" fill="#f0e4c8" stroke="#5a4028" stroke-width="1.200"/><path d="M4 17C5 9 10 5 16 5s11 4 12 12c-7 2-17 2-24 0z" fill="#a8703f" stroke="#5a4028" stroke-width="1.200"/>' },
  lotus: { name: '莲子', desc: '萤沼浅水里的莲蓬，剥开是清甜的莲子。', kind: 'material', sell: 1, icon: '<path d="M15 18c-1 4-1 7-3 11" stroke="#4f7a4c" stroke-width="2" fill="none"/><path d="M5 12c1 6 5 9 11 9s10-3 11-9z" fill="#7fae6a" stroke="#35553a" stroke-width="1.200"/><ellipse cx="16" cy="12" rx="11" ry="5" fill="#a9cf86" stroke="#35553a" stroke-width="1.200"/><g fill="#4f7a4c"><circle cx="11" cy="12" r="1.500"/><circle cx="16" cy="10" r="1.500"/><circle cx="21" cy="12" r="1.500"/><circle cx="16" cy="14.500" r="1.500"/></g>' },
  edel: { name: '崖绒花', desc: '长在风口的白色小花，花瓣摸起来像绒布。', kind: 'material', sell: 1, icon: '<path d="M16 17c0 5-1 8-2 12" stroke="#5f8a5a" stroke-width="2" fill="none"/><path d="M16 4l2.600 6.400L25 7.500l-2.500 6.300L29 16l-6.500 2.300L25 24.500l-6.400-2.900L16 28l-2.600-6.400L7 24.500l2.500-6.200L3 16l6.500-2.200L7 7.500l6.400 2.900z" fill="#f6f3e6" stroke="#6a7a6a" stroke-width="1.100"/><circle cx="16" cy="16" r="3.600" fill="#e9c66b" stroke="#6a5a2a" stroke-width="1"/>' },
  feather: { name: '鸦羽', desc: '崖鸦落下的长羽，黑里透着一点蓝。', kind: 'material', sell: 1, icon: '<path d="M7 28L23 7" stroke="#9aa4b8" stroke-width="1.600"/><path d="M26 3c1 8-3 16-15 20 0-9 6-17 15-20z" fill="#2f3a56" stroke="#141a28" stroke-width="1.200"/><path d="M11 23L24 6M14 16l5 .5M17 12l5 .3" stroke="#7f8cb0" stroke-width="1" fill="none"/>' },
  // consumables
  berry: { name: '红莓', desc: '酸甜的野莓。吃下去恢复 1 片叶子。', kind: 'use', use: { heal: 1 }, sell: 1, icon: '<path d="M16 5c-1 4-5 6-6 9M16 5c2 4 5 5 6 10" stroke="#4f7a3c" stroke-width="1.600" fill="none"/><circle cx="10" cy="19" r="5.500" fill="#d8483a" stroke="#6a1c18"/><circle cx="21.500" cy="20" r="6" fill="#e2553f" stroke="#6a1c18"/><circle cx="19.500" cy="18" r="1.500" fill="#ffd9c8"/>' },
  salve: { name: '薄荷药膏', desc: '恢复 3 片叶子。战斗里也来得及用。', kind: 'use', use: { heal: 3 }, sell: 2, icon: jar('#9fd8a0', '#d9b25a') },
  tea: { name: '疾风茶', desc: '脚步轻快 25%，持续 45 秒。', kind: 'use', use: { speed: { mul: 1.25, sec: 45 } }, sell: 3, icon: '<path d="M6 13h17v7c0 5-3 7-8.500 7S6 25 6 20z" fill="#e9dcc0" stroke="#5a4028" stroke-width="1.200"/><path d="M23 15c5-1 5 7 0 7" fill="none" stroke="#5a4028" stroke-width="1.600"/><path d="M11 10c-2-3 2-3 0-6M17 10c-2-3 2-3 0-6" stroke="#bfe8dc" stroke-width="1.500" fill="none" stroke-linecap="round"/>' },
  tonic: { name: '石肤汤', desc: '替你挡下接下来的 2 次伤害。', kind: 'use', use: { shield: 2 }, sell: 3, icon: jar('#b9b2a2', '#7a8088') },
  jam: { name: '林莓果酱', desc: '麦朵的手艺。叶子全部恢复。', kind: 'use', use: { heal: 99 }, sell: 5, icon: jar('#c8402f', '#f0e6d2') },
  porridge: { name: '莲子羹', desc: '恢复 2 片叶子，并替你挡下 1 次伤害。', kind: 'use', use: { heal: 2, shield: 1 }, sell: 2, icon: '<path d="M4 15h24c0 8-5 12-12 12S4 23 4 15z" fill="#7fa6a0" stroke="#2f4a48" stroke-width="1.200"/><ellipse cx="16" cy="15" rx="12" ry="4" fill="#f4ecd4" stroke="#2f4a48" stroke-width="1.200"/><circle cx="12" cy="15" r="1.600" fill="#cfe0a0"/><circle cx="18" cy="14" r="1.600" fill="#cfe0a0"/><circle cx="20" cy="16.500" r="1.400" fill="#d8483a"/>' },
  edeltea: { name: '崖花茶', desc: '恢复 2 片叶子，脚步轻快 20%，持续 30 秒。', kind: 'use', use: { heal: 2, speed: { mul: 1.2, sec: 30 } }, sell: 2, icon: '<path d="M6 14h17v6c0 5-3 7-8.500 7S6 25 6 20z" fill="#cfe0e6" stroke="#2f4452" stroke-width="1.200"/><path d="M23 16c5-1 6 6-1 7" stroke="#2f4452" stroke-width="1.600" fill="none"/><path d="M14.500 9l1.200 2.600 2.800-.8-1.300 2.600h-5.400l-1.300-2.600 2.800.8z" fill="#f6f3e6" stroke="#6a7a6a" stroke-width=".9"/><path d="M9 7c-1-2 1-3 0-5M20 7c-1-2 1-3 0-5" stroke="#e8f2f4" stroke-width="1.300" fill="none"/>' },
  bell: { name: '惊风铃', desc: '摇响它，震开身边 3 米多的敌人，各受 2 点伤害。被围住时用。', kind: 'use', use: { burst: { dmg: 2, r: 3.4 } }, sell: 3, icon: '<path d="M16 4v4" stroke="#8a6a3c" stroke-width="2"/><path d="M8 22c1-3 1-14 8-14s7 11 8 14z" fill="#d9b25a" stroke="#5a4028" stroke-width="1.300"/><circle cx="16" cy="25" r="2.600" fill="#8a6a3c" stroke="#3a2c1c" stroke-width="1"/><path d="M4 12c-1.500 3-1.500 6 0 9M28 12c1.500 3 1.500 6 0 9" stroke="#bfe6f2" stroke-width="1.600" fill="none"/>' },
  // wards: nothing to press, they step in by themselves
  ember: { name: '续光萤露', desc: '带在身上就好。倒下的时候它会亮起来，还你 3 片叶子。', kind: 'ward', rescue: 3, sell: 3, icon: '<path d="M12 5h8v4l3 4v11c0 2-2 4-4 4h-6c-2 0-4-2-4-4V13l3-4z" fill="#38584e" stroke="#1c2c28" stroke-width="1.200"/><path d="M12 3h8v3h-8z" fill="#b98f55"/><circle cx="16" cy="19" r="5" fill="#d8ff7a"/><circle cx="16" cy="19" r="2.400" fill="#fdffe0"/>' },
  // keepsakes
  charm: { name: '荆环护符', desc: '老荆棘褪下的一圈硬刺。每隔 25 秒替你挡下一次伤害。', kind: 'key', passive: { guardEvery: 25 }, icon: '<circle cx="16" cy="17" r="8.500" fill="none" stroke="#8a6a3c" stroke-width="3.600"/><path d="M16 8V3M24 13l4-3M24 22l4 3M16 26v4M8 22l-4 3M8 13l-4-3" stroke="#8a6a3c" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="17" r="3" fill="#8ff0d8"/>' },
  tassel: { name: '流萤剑穗', desc: '翻滚时按下挥剑，化作一道萤光突刺，威力 +1。', kind: 'key', passive: { dash: 1 }, icon: '<path d="M8 4c6 0 8 4 8 9" stroke="#b98f55" stroke-width="2.200" fill="none"/><circle cx="16" cy="14" r="3.400" fill="#d8ff7a" stroke="#4a6a2a"/><path d="M13 17h6l2 11h-2l-1-5-1 6h-2l-1-6-1 5h-2z" fill="#5fae7a" stroke="#27523a" stroke-width="1"/>' },
  cloak: { name: '乘风披肩', desc: '翻滚躲开攻击的一瞬间，风会替你蓄势：3 秒内下一剑威力 +2。', kind: 'key', passive: { evade: 2 }, icon: '<path d="M10 6c4 2 8 2 12 0 4 7 5 14 6 21-4-2-6 1-9-1-3 2-5-1-8 1-2-1-4 0-7-1 2-7 3-13 6-20z" fill="#5f9fb8" stroke="#1f3a4a" stroke-width="1.300"/><path d="M13 10c-1 5-2 9-3 14M19 10c1 5 2 9 3 14" stroke="#cfeaf2" stroke-width="1.200" fill="none"/><circle cx="16" cy="7.500" r="2.200" fill="#e9c66b" stroke="#5a4028" stroke-width="1"/>' },
  badge: { name: '守灯人的徽记', desc: '阿禾家传的铜徽。买东西便宜两成。', kind: 'key', passive: { discount: 0.2 }, icon: '<circle cx="16" cy="16" r="11" fill="#d9b25a" stroke="#5a4028" stroke-width="1.400"/><path d="M16 7l3 6h-6zM12.500 14h7l1.500 9h-10z" fill="#5a4028"/><circle cx="16" cy="18.500" r="2" fill="#ffe9a0"/>' },
};

export const SERVICES: ServiceDef[] = [
  {
    npc: 'merchant', label: '买卖', needs: { done: ['cargo'] },
    shop: [{ item: 'salve', price: 6 }, { item: 'tea', price: 8 }, { item: 'tonic', price: 10 }, { item: 'jam', price: 15 }],
  },
  {
    npc: 'herbalist', label: '调药', needs: { taken: ['salve'] },
    craft: [
      { make: 'salve', from: [{ item: 'mint', n: 2 }] },
      { make: 'tea', from: [{ item: 'mint', n: 1 }, { item: 'shroom', n: 1 }] },
      { make: 'tonic', from: [{ item: 'shroom', n: 2 }, { item: 'berry', n: 1 }] },
    ],
  },
  {
    npc: 'keeper', label: '沼边小灶', needs: { done: ['glowflies'] },
    craft: [
      { make: 'porridge', from: [{ item: 'lotus', n: 1 }, { item: 'berry', n: 1 }] },
      { make: 'ember', from: [{ item: 'lotus', n: 2 }, { item: 'mint', n: 1 }] },
    ],
  },
  {
    npc: 'kitemaker', label: '崖边小炉', needs: { done: ['vanes'] },
    craft: [
      { make: 'edeltea', from: [{ item: 'edel', n: 1 }, { item: 'mint', n: 1 }] },
      { make: 'bell', from: [{ item: 'feather', n: 2 }, { item: 'edel', n: 1 }] },
    ],
  },
];
