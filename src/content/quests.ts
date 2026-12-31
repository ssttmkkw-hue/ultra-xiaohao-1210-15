// Side quests run by the generic quest engine (src/game/rpg.ts). A new quest is a new entry in this list, nothing else.
import type { QuestDef } from './types';

export const QUESTS: QuestDef[] = [
  {
    id: 'cargo', title: '散落的货箱', giver: 'merchant', needs: { flag: 'metElder' },
    offer: [
      '哎，小旅人！我叫阿禾，走货的。进谷的时候车轴断了，三只货箱一路滚得没了影。',
      '一只掉在西边林子口，一只掉在木桥那头，还有一只……大概滚到湖边去了。',
      '帮我找回来，好不好？跟着地上的金色指引走就行。找齐了，我这车货随你挑。',
    ],
    remind: ['箱子上绑着黄布条，会反光的。', '林子口、木桥东头、磨坊南边的湖岸，各有一只。'],
    steps: [{ kind: 'collect', set: 'cargo', text: '找回阿禾的三只货箱' }],
    back: '把货箱带回给阿禾',
    thanks: ['一、二、三！连绳结都没松。', '这几罐药膏你收着，路上受了伤就抹一点。', '以后想买什么，直接来找我。你采来的草药我也收。'],
    reward: { xp: 6, dew: 6, items: [{ item: 'salve', n: 2 }] },
    epilogue: '阿禾的货摊开张了。',
  },
  {
    id: 'salve', title: '第一罐药膏', giver: 'merchant', needs: { done: ['cargo'] },
    offer: [
      '光靠买药可不划算。你们村的苓手很巧，自己采了草去找她，不收钱。',
      '最简单的是薄荷药膏：两株山薄荷就够。水边、路旁，有淡绿色光点的就是。',
      '你去试一回，做好了拿来给我闻闻。',
    ],
    remind: ['山薄荷长在水边和路旁。采两株，再去找苓「调药」。'],
    steps: [
      { kind: 'have', item: 'mint', count: 2, text: '采 2 株山薄荷' },
      { kind: 'craft', item: 'salve', count: 1, npc: 'herbalist', text: '找药师苓「调药」，做一罐薄荷药膏' },
    ],
    back: '告诉阿禾药膏做好了',
    thanks: ['嗯——就是这个味道！我奶奶的围裙上也总是这个味道。', '这罐你自己留着。再送你一杯疾风茶，跑起来像踩着风。'],
    reward: { xp: 8, items: [{ item: 'tea', n: 1 }, { item: 'mint', n: 2 }] },
    epilogue: '采来的草药可以请苓调成药。',
  },
  {
    id: 'jam', title: '麦朵的果酱锅', giver: 'baker', needs: { done: ['cargo'] },
    offer: ['你来得巧！锅都热好了，才想起来林莓用完了。', '帮我摘五颗红莓回来吧，矮灌木上一眼就能看见。第一罐归你。'],
    remind: ['要五颗红莓。路上馋了吃掉几颗也没关系，再摘就是。'],
    steps: [{ kind: 'have', item: 'berry', count: 5, text: '摘 5 颗红莓' }],
    back: '把红莓带给面包师麦朵',
    take: [{ item: 'berry', n: 5 }],
    thanks: ['又红又饱满！你等着，咕嘟咕嘟——好了。', '小心烫。受了重伤的时候吃一口，什么都好了。'],
    reward: { xp: 8, items: [{ item: 'jam', n: 2 }] },
    epilogue: '面包房门口又飘起了果酱味。',
  },
  {
    id: 'oldthorn', title: '林中的老刺', giver: 'elder', needs: { done: ['salve'] },
    offer: [
      '阿禾要往林子里去，我劝住了。小径上的荆棘精近来越聚越多，像是有谁在唤它们。',
      '你先清掉三只，看看它们从哪里来。',
      '要是遇见大的，记住：它连扑两回就要喘气。喘气的时候，才是你出剑的时候。',
    ],
    remind: ['小径上的荆棘精还没散。带上药膏再去，不要逞强。'],
    steps: [
      { kind: 'defeat', foe: 'thornling', count: 3, text: '击退 3 只荆棘精' },
      { kind: 'visit', at: [-29.5, 13.8], r: 5, text: '沿林中小径向西南，查看荆棘的源头', lines: ['地上的刺根全朝着一个方向。', '前面的土鼓了起来——有什么东西醒了。'] },
      { kind: 'elite', elite: 'oldthorn', text: '击败盘根老棘（等它连扑之后喘气）' },
    ],
    back: '回广场告诉长老',
    thanks: ['原来是它……这棵老刺，年轻时还替村子挡过野猪。', '泉水断了，它的根喝不到水，才变得见谁都扎。怪不得它。', '它褪下的这圈刺，你戴着吧。它会记得护着人的。'],
    reward: { xp: 14, dew: 10, items: [{ item: 'charm', n: 1 }] },
    epilogue: '林中小径重新安静下来。',
  },
  {
    id: 'lamps', title: '归途的五盏灯', giver: 'merchant', needs: { done: ['oldthorn'] },
    offer: [
      '跟你说实话吧。我不是碰巧路过的。',
      '我奶奶是这山谷最后一个守灯人。谷里有五块路石，从前夜夜亮着，走夜路的人摸着石头就能回家。',
      '她走以后，灯就灭了。我想把它们再点起来——可这车轴……你愿意替我走一圈吗？',
    ],
    remind: ['五块路石：村口、林子口、花甸、遗迹坡下、湖畔营地。', '点亮两块以上，就能摸着石头从一处走到另一处。'],
    steps: [{ kind: 'waystones', count: 5, text: '唤醒山谷里的五块路石' }],
    back: '告诉阿禾，灯都亮了',
    thanks: ['我在这儿就看见了。一盏，又一盏……', '石头背面那行小字，你看见了？……她都没跟我提过。', '这枚徽记是她的。守灯人该有的东西，就该给点灯的人。'],
    reward: { xp: 20, dew: 12, items: [{ item: 'badge', n: 1 }, { item: 'tonic', n: 2 }] },
    epilogue: '五块路石夜夜亮着，走夜路的人都能回家。',
  },
];
