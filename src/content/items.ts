// Items, recipes, shops. Add an item here and it works in the bag, in rewards, in shops and in recipes.
import type { ItemDef, ServiceDef } from './types';

const leaf = (c: string, d: string) => `<path d="M16 28C15 20 15 14 16 6" stroke="${d}" stroke-width="1.6" fill="none"/><path d="M16 13C9 13 6 9 5 5c6 0 10 2 11 8zM16 19c7 0 10-4 11-8-6 0-10 2-11 8zM16 24c-6 0-9-3-10-7 5 0 9 2 10 7z" fill="${c}" stroke="${d}" stroke-width="1"/>`;
const jar = (c: string, lid: string) => `<path d="M9 12h14l1.500 3v10c0 2-1.500 3-3.500 3H11c-2 0-3.500-1-3.500-3V15z" fill="${c}" stroke="#3a2c1c" stroke-width="1.200"/><path d="M9.500 6.500h13V12h-13z" fill="${lid}" stroke="#3a2c1c" stroke-width="1.200"/><path d="M11 17v7" stroke="#fff" stroke-opacity=".55" stroke-width="1.800" stroke-linecap="round"/>`;

export const ITEMS: Record<string, ItemDef> = {
  // materials
  mint: { name: '山薄荷', desc: '揉碎了有清凉的气味。调药的底子。', kind: 'material', sell: 1, icon: leaf('#86c98a', '#3f7a52') },
  shroom: { name: '林菇', desc: '长在树根旁的褐色菌子，煮过才能入口。', kind: 'material', sell: 1, icon: '<path d="M13 17h6l1 10c-2 1.500-6 1.500-8 0z" fill="#f0e4c8" stroke="#5a4028" stroke-width="1.200"/><path d="M4 17C5 9 10 5 16 5s11 4 12 12c-7 2-17 2-24 0z" fill="#a8703f" stroke="#5a4028" stroke-width="1.200"/>' },
  // consumables
  berry: { name: '红莓', desc: '酸甜的野莓。吃下去恢复 1 片叶子。', kind: 'use', use: { heal: 1 }, sell: 1, icon: '<path d="M16 5c-1 4-5 6-6 9M16 5c2 4 5 5 6 10" stroke="#4f7a3c" stroke-width="1.600" fill="none"/><circle cx="10" cy="19" r="5.500" fill="#d8483a" stroke="#6a1c18"/><circle cx="21.500" cy="20" r="6" fill="#e2553f" stroke="#6a1c18"/><circle cx="19.500" cy="18" r="1.500" fill="#ffd9c8"/>' },
  salve: { name: '薄荷药膏', desc: '恢复 3 片叶子。战斗里也来得及用。', kind: 'use', use: { heal: 3 }, sell: 2, icon: jar('#9fd8a0', '#d9b25a') },
  tea: { name: '疾风茶', desc: '脚步轻快 25%，持续 45 秒。', kind: 'use', use: { speed: { mul: 1.25, sec: 45 } }, sell: 3, icon: '<path d="M6 13h17v7c0 5-3 7-8.500 7S6 25 6 20z" fill="#e9dcc0" stroke="#5a4028" stroke-width="1.200"/><path d="M23 15c5-1 5 7 0 7" fill="none" stroke="#5a4028" stroke-width="1.600"/><path d="M11 10c-2-3 2-3 0-6M17 10c-2-3 2-3 0-6" stroke="#bfe8dc" stroke-width="1.500" fill="none" stroke-linecap="round"/>' },
  tonic: { name: '石肤汤', desc: '替你挡下接下来的 2 次伤害。', kind: 'use', use: { shield: 2 }, sell: 3, icon: jar('#b9b2a2', '#7a8088') },
  jam: { name: '林莓果酱', desc: '麦朵的手艺。叶子全部恢复。', kind: 'use', use: { heal: 99 }, sell: 5, icon: jar('#c8402f', '#f0e6d2') },
  // keepsakes
  charm: { name: '荆环护符', desc: '老荆棘褪下的一圈硬刺。每隔 25 秒替你挡下一次伤害。', kind: 'key', passive: { guardEvery: 25 }, icon: '<circle cx="16" cy="17" r="8.500" fill="none" stroke="#8a6a3c" stroke-width="3.600"/><path d="M16 8V3M24 13l4-3M24 22l4 3M16 26v4M8 22l-4 3M8 13l-4-3" stroke="#8a6a3c" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="17" r="3" fill="#8ff0d8"/>' },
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
];
