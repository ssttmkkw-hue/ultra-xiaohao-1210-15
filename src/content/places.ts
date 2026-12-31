// Where things stand. Coordinates are [x, z] in metres (north is −z); the engine snaps each one to the nearest free ground.
import type { AlignDef, CollectDef, EliteDef, GatherDef, GlideDef, NpcDef, PassageDef, SceneryDef, SequenceDef, SpawnDef, WaystoneDef } from './types';

export const NPCS: NpcDef[] = [
  {
    key: 'merchant', look: 'merchant', name: '行商 · 阿禾', at: [3.3, 28.4], facing: -0.9,
    lines: [
      { when: { done: ['windletter'] }, say: ['那封信我贴身收着呢。', '我奶奶说得对——灯不用我一个人守。你看，这儿到处都是点灯的人。'] },
      { when: { flag: 'restored' }, say: ['水声一回来，路上的人就多了。', '我打算在这儿多住些日子。总得有人守着这些灯。'] },
      { when: { done: ['lamps'] }, say: ['五盏都亮着。夜里从坡上看下来，像有人给山谷别了一串扣子。', '缺什么尽管来挑，给你算便宜些。'] },
      { when: { flag: 'metElder' }, say: ['车轴还得修两天。不急，这儿的面包很好吃。'] },
      { say: ['你也是刚到？我的车轴断在这儿了，正发愁呢。', '长老在前头的广场上等人，八成就是等你。先去见见他吧。'] },
    ],
  },
  {
    key: 'keeper', look: 'keeper', name: '守沼人 · 苇生', at: [-15.4, 36.2], facing: 0.7,
    lines: [
      { when: { done: ['oldfrog'] }, say: ['瓮瓮昨晚自己爬上来，把瓮里的水添满了，又回去睡了。', '你夜里来坐坐吧。这儿的星星，有一半是会飞的。'] },
      { when: { done: ['lotuslamps'] }, say: ['四盏莲灯都亮着。我好多年没在晚上看清过这片水了。'] },
      { when: { done: ['glowflies'] }, say: ['萤火虫认得灯，也认得人。它们喜欢你。', '莲蓬就长在浅水里，采来给我，小灶上什么都能煮。'] },
      { say: ['小心脚下，这儿的水不深，就是走不快。', '……你是村里来的？艾芜长老要是还记得这儿，替我捎声好。'] },
    ],
  },
  {
    key: 'kitemaker', look: 'kitemaker', name: '制鸢人 · 青筝', at: [33.8, -29.2], facing: 0.5,
    lines: [
      { when: { done: ['windletter'] }, say: ['每只纸鸢上都系着一封信。风往哪儿吹，就先寄哪一封。', '想下山就去崖边那只大鸢底下。抓紧横杆，剩下的交给风。'] },
      { when: { done: ['bellcrow', 'lamps'] }, say: ['风很好。我去翻翻那只旧信匣，好像还有一封没寄出去的。'] },
      { when: { done: ['bellcrow'] }, say: ['信匣最底下压着一封旧信，写着「给阿禾」。', '落款是守灯人。我想等谷里的路石都亮起来，再替她寄出去——这样才像样。'] },
      { when: { done: ['vanes'] }, say: ['风标一归位，我就听得出风从哪儿来了。', '崖绒花就长在这上头，鸦羽嘛……得跟它们讨。拿来给我，小炉子随你用。'] },
      { say: ['咦，有人上来？小心崖边，这儿风大。', '我在等一只纸鸢。放出去好一会儿了，线断了，也不知道落在哪儿。'] },
    ],
  },
];

/** Gatherable plants. They grow back after a rest, or by themselves after a while. */
export const GATHER: GatherDef[] = [
  { item: 'mint', label: '采山薄荷', look: 'mint', at: [[6.4, 31.6], [19.0, 16.6], [13.4, 36.0], [30.4, 7.4], [18.4, -5.0], [-8.4, -13.2]] },
  { item: 'berry', label: '摘红莓', look: 'berry', at: [[-4.6, 33.2], [-13.6, 15.4], [-22.4, 12.0], [6.8, 2.6], [9.4, 40.6], [38.6, 11.4], [-33.6, -7.4]] },
  { item: 'shroom', label: '采林菇', look: 'shroom', at: [[-19.4, 5.6], [-28.4, 9.6], [-30.8, -9.6], [-15.6, -9.0], [-37.4, 36.6], [6.0, -8.6]] },
  { item: 'lotus', label: '采莲蓬', look: 'lotus', wet: true, at: [[-20.6, 35.0], [-22.4, 42.6], [-28.4, 34.2], [-30.6, 40.8], [-19.4, 41.2]] },
  { item: 'edel', label: '采崖绒花', look: 'edel', at: [[30.4, -33.6], [34.6, -41.6], [41.6, -41.2], [45.4, -31.2], [46.0, -38.0], [39.4, -30.6]] },
];
export const REGROW_SEC = 150;

/** Quest objects that only exist while a `collect` step is current. */
export const COLLECT: Record<string, CollectDef> = {
  cargo: { label: '捡起货箱', toast: '货箱', look: 'crate', at: [[-17.6, 16.6], [30.0, 14.6], [12.6, 33.8]] },
  flies: { label: '拢住萤火', toast: '萤火虫', look: 'firefly', at: [[-19.0, 33.4], [-23.2, 43.8], [-31.8, 36.4], [-26.6, 32.4], [-17.6, 41.8]] },
  kite: { label: '拾起残片', toast: '纸鸢残片', look: 'kite', at: [[31.0, 7.0], [43.2, 9.4], [33.4, -10.4]] },
};

export const SEQUENCES: Record<string, SequenceDef> = {
  lotus: {
    label: '莲灯',
    nodes: [
      { id: 'frog', name: '蛙', at: [-25.6, 31.9], tint: 0x4fe04a },
      { id: 'heron', name: '鹭', at: [-19.0, 38.6], tint: 0xc8d4ff },
      { id: 'fish', name: '鱼', at: [-32.4, 38.6], tint: 0x2f94ff },
      { id: 'fly', name: '萤', at: [-25.2, 44.2], tint: 0xffb428 },
    ],
    order: ['fish', 'heron', 'frog', 'fly'],
    wrong: '灯一盏盏暗了下去。小豆是怎么唱的来着——「鱼先醒，鹭来寻，蛙一叫，萤满庭。」',
  },
};
/** Clue for the vanes: the sign in world/bluff.ts and the quest text both spell it out. */
export const ALIGNS: Record<string, AlignDef> = {
  vanes: {
    label: '风标',
    nodes: [
      { id: 'spring', name: '泉', at: [31.6, -36.8], from: 1, want: 3 },
      { id: 'dawn', name: '日', at: [44.6, -35.2], from: 2, want: 1 },
      { id: 'lake', name: '湖', at: [38.2, -40.6], from: 1, want: 2 },
    ],
  },
};
export const SCENERY: SceneryDef[] = [
  { id: 'marshFlies', when: { done: ['glowflies'] } },
  { id: 'chimes', when: { done: ['vanes'] } },
  { id: 'gliderKite', when: { done: ['bellcrow'] } },
  { id: 'letterKites', when: { done: ['windletter'] } },
];
export const PASSAGES: PassageDef[] = [{ zone: 'bluff', outer: [36.0, -13.6], inner: [37.4, -26.8] }];
export const GLIDES: GlideDef[] = [
  {
    label: '乘鸢而下', at: [43.0, -27.6], needs: { done: ['bellcrow'] },
    to: [{ id: 'village', name: '苔溪村广场', at: [1.2, 22.4] }, { id: 'meadow', name: '花甸', at: [35.4, 4.6] }, { id: 'camp', name: '湖畔营地', at: [18.4, 45.4] }, { id: 'marsh', name: '萤沼', at: [-13.8, 38.6] }],
  },
];

export const WAYSTONES: WaystoneDef[] = [
  { id: 'village', name: '苔溪村', at: [-2.2, 31.2], lines: ['「第一盏灯，照着出门的人。」'] },
  { id: 'forest', name: '向阳林口', at: [-16.8, 10.6], lines: ['「第二盏灯，照着树影里的人。别怕，影子也怕光。」'] },
  { id: 'meadow', name: '花甸', at: [33.0, 5.0], lines: ['「第三盏灯，照着赶路的人。走慢些，花不催你。」'] },
  { id: 'ruins', name: '遗迹坡下', at: [-8.0, -15.4], lines: ['「第四盏灯，照着守约的人。」', '字迹旁边刻着一个小小的石头巨人，手里捧着水。'] },
  { id: 'camp', name: '湖畔营地', at: [16.6, 45.4], lines: ['「第五盏灯，照着回家的人。」', '石头背面还有一行更小的字：「阿禾，等你长高了，就换你来点。」'] },
  { id: 'marsh', name: '萤沼', at: [-13.6, 40.6], lines: ['这块路石没有刻数字，也没有字，只画了一只很小的萤火虫。', '大概是哪位守沼人自己搬来的。'] },
  { id: 'bluff', name: '风铃崖', at: [40.6, -27.8], lines: ['石头上刻着一只纸鸢，线一直画到石头的背面。', '「风也是灯。看不见的时候，就听。」'] },
];

export const ELITES: Record<string, EliteDef> = {
  oldthorn: { name: '盘根老棘', style: 'lunger', at: [-33.4, 13.6], scale: 1.75, hp: 16, chain: 2, rest: 1.9, brood: 1, broodSay: '土里又钻出了小荆棘', drop: { dew: 8, heart: 1 } },
  urnfrog: { name: '驮瓮老蛙', style: 'leaper', at: [-26.0, 39.4], scale: 2.1, hp: 26, chain: 3, rest: 2.6, brood: 1, broodSay: '水里又蹦出一只沼蛙', drop: { dew: 10, heart: 2 } },
  bellcrow: { name: '衔铃老鸦', style: 'diver', at: [38.4, -34.8], scale: 1.9, hp: 26, chain: 3, rest: 2.6, brood: 1, broodSay: '铃声又唤来一只崖鸦', drop: { dew: 12, heart: 2 } },
};

/** Ordinary foes of the open field. They come back after a rest, or after a while when nobody is near. */
export const SPAWNS: SpawnDef[] = [
  { foe: 'thornling', at: [-21.6, 5.8] },
  { foe: 'thornling', at: [-17.2, -12.6] }, { foe: 'sporecap', at: [-14.2, -9.8] },
  { foe: 'sporecap', at: [39.0, -2.4] }, { foe: 'sporecap', at: [33.0, -8.6] }, { foe: 'thornling', at: [36.4, -5.2] },
  { foe: 'thornling', at: [41.6, 18.6] }, { foe: 'thornling', at: [43.0, 23.6] }, { foe: 'sporecap', at: [43.2, 27.4] },
  { foe: 'thornling', at: [-30.6, 15.2] }, { foe: 'sporecap', at: [-36.2, 18.2] },
  { foe: 'mirefrog', at: [-28.8, 35.0] }, { foe: 'mirefrog', at: [-21.6, 41.4] }, { foe: 'mirefrog', at: [-31.4, 42.0] },
  { foe: 'crow', at: [33.8, -38.2], when: { taken: ['bellcrow'] } }, { foe: 'crow', at: [42.8, -38.4], when: { taken: ['bellcrow'] } }, { foe: 'crow', at: [44.4, -32.4], when: { taken: ['bellcrow'] } },
  { foe: 'thornling', at: [-15.4, -32.6] }, { foe: 'thornling', at: [9.4, -29.8] }, { foe: 'sporecap', at: [13.2, -35.4] },
];
export const RESPAWN_SEC = 120;
