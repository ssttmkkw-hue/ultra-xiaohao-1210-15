// The main story as data: runes, area names, the current objective and what the villagers say. The staging (gate, boss,
// ending) lives in game.ts; every sentence that depends on progress lives here.
import type { AreaDef, NpcDef, NpcId, ObjectiveDef, RuneDef } from './types';

export const RUNES: RuneDef[] = [
  { name: '林之符', desc: '古树守护的翠绿符文，带着新叶的气息。' },
  { name: '水之符', desc: '沉睡在湖心小岛的湛蓝符文，冰凉如晨露。' },
  { name: '石之符', desc: '遗迹机关守护的琥珀符文，沉稳而温热。' },
];

/** Shown when the hero walks into a zone (ids: `Zone` in world/layout.ts); null = no title. */
export const AREAS: Record<string, AreaDef | null> = {
  village: ['苔溪村', 'Mossbrook Village'], forest: ['向阳林', 'Sunlit Woods'], lake: ['镜湖', 'Mirror Lake'], ruins: ['心泉遗迹', 'Heartspring Ruins'],
  meadow: ['花甸', 'Blossom Meadow'], stream: null, marsh: ['萤沼', 'Firefly Marsh'], bluff: ['风铃崖', 'Windchime Bluff'],
};

/** First match wins; the last one has no condition. `{runes}` = runes in hand. */
export const OBJECTIVES: ObjectiveDef[] = [
  { when: { flag: 'restored' }, text: '山谷苏醒了 —— 随意漫步吧' },
  { when: { not: ['metElder'] }, text: '去村中广场，找长老谈谈' },
  { when: { flag: 'guardianDead' }, text: '将三枚符文嵌入心泉' },
  { when: { flag: 'guardianAwake' }, text: '击败苔缚守卫' },
  { when: { flag: ['rune1', 'rune2', 'rune3'] }, text: '带着三枚符文前往心泉' },
  { when: { flag: 'gateOpen' }, text: '遗迹深处还藏着一枚符文（{runes}/3）' },
  { when: { flag: ['rune1', 'rune2'] }, text: '带着符文前往北方的遗迹古门' },
  { text: '寻回散落的自然符文（{runes}/3）' },
];

/** Small talk of the villagers the engine places itself. Same rules as `lines` in NPCS; `{dew}` = dew in the purse. */
export const VILLAGERS: Record<NpcId, NpcDef['lines']> = {
  elder: [
    { when: { flag: 'restored', done: ['windletter'] }, say: ['水声、灯火、还有风里的铃声……三样都齐了。', '我年轻的时候，苔溪谷就是这个样子。谢谢你，小旅人。'] },
    { when: { flag: 'restored' }, say: ['听见了吗？泉水的声音回来了。', '谢谢你，小旅人。苔溪谷会记住你的名字。'] },
    { when: { not: ['metElder'] }, say: ['远道而来的小旅人，欢迎来到苔溪谷。', '只是你来得不巧——北边遗迹里的心泉沉寂了，溪水一天比一天瘦，林子里还生出了带刺的怪东西。', '传说心泉由三枚自然符文唤醒：林之符在西边的古树下，水之符在东南的镜湖里，石之符……应当还留在遗迹深处。', '遗迹的古门只为携符文者开启。先去找林与水两枚吧——愿风为你引路。'] },
    { when: { flag: ['rune1', 'rune2', 'rune3'] }, say: ['三枚都找齐了！快去心泉吧，沿北边的坡道一直往上。'] },
    { when: { flag: ['rune1', 'rune2'] }, say: ['林与水都在你手里了。古门应该会认得它们——沿着听风石像旁的坡道上去。'] },
    { when: { flag: 'rune1' }, say: ['林之符的气息……真怀念。水之符在镜湖的小岛上，从东岸水浅的地方能走过去。'] },
    { when: { flag: 'rune2' }, say: ['水之符找到了？了不起。林之符在西边向阳林的古树下，小心荆棘精。'] },
    { say: ['林之符在西边古树下，水之符在东南的镜湖。路牌会帮你认方向。'] },
  ],
  baker: [
    { when: { flag: 'dew12', not: ['bread'] }, say: ['刚出炉的蜂蜜面包！十二颗露珠换一只，吃了浑身是劲。', '……成交！趁热吃。'] },
    { when: { not: ['bread'] }, say: ['刚出炉的蜂蜜面包，十二颗露珠换一只。', '你现在有 {dew} 颗……割割草、翻翻陶罐，露珠总会有的。'] },
    { when: { flag: 'restored' }, say: ['泉水回来以后，面团都发得更好了！'] },
    { say: ['面包好吃吧？路上小心。'] },
  ],
  smith: [
    { when: { flag: 'restored' }, say: ['水车转得真欢。回头我给你的剑重新开个刃。'] },
    { say: ['你那把剑保养得不错。记住：连斩三下，第三下最重。', '遇到会吐孢子的蘑菇，就翻滚着靠近它——它转身可慢了。', '遗迹里的石头大个子，硬砍没用，等它一拳砸空再动手。'] },
  ],
  child: [
    { when: { done: ['windletter'] }, say: ['你看天上！一、二、三……好多纸鸢！', '青筝姐姐说，等我再长高一点，就教我扎一只。'] },
    { when: { flag: 'restored' }, say: ['快看快看！萤火虫都出来啦！'] },
    { when: { flag: 'lanternsAll' }, say: ['灯都亮啦！晚上再也不怕黑了。', '对了，小林子里有条看不清的小路，一直通到西南边的秘密花园哦。'] },
    { say: ['村里的路灯好久没人点了……你够得着吗？', '对了，小林子里有条看不清的小路，一直通到西南边的秘密花园哦。'] },
  ],
  fisher: [
    { when: { flag: 'restored' }, say: ['鱼又肥了，湖水也亮了。好啊，好啊。'] },
    { when: { flag: 'rune2' }, say: ['岛上的箱子打开了？我就知道你行。'] },
    { say: ['湖心那座小岛，瞧见没？岛上有只老箱子。', '船是没有的。不过湖东岸有一道沙洲，水只没到小腿——从花甸往南走，就能绕过去。'] },
  ],
  herbalist: [
    { when: { flag: 'restored' }, say: ['花都开了。这才是苔溪谷本来的样子。'] },
    { when: { flag: 'hurt' }, say: ['这些是今早采的草药。可惜泉水一停，林子里的花就开得少了。', '你受伤了？喝口井水吧，村里的井还连着地下的泉脉。'] },
    { say: ['这些是今早采的草药。可惜泉水一停，林子里的花就开得少了。', '西边的林子里有荆棘精，它们蓄力的时候会发抖——那就是该闪开的信号。'] },
  ],
};
