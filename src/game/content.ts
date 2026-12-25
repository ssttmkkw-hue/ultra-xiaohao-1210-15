// Written content of the side stories: fish, echo-stone lines, quest notes. Pure data, shared by gameplay and UI.

export type TimeOfDay = 0 | 1 | 2; // day, dusk, night
export const TIME_NAMES: Array<[string, string]> = [['白昼', 'Daylight'], ['黄昏', 'Dusk'], ['月夜', 'Moonlight']];

export interface FishDef {
  name: string;
  note: string;
  /** relative chance by time of day */
  odds: [number, number, number];
  /** cm */
  size: [number, number];
  /** 0..1 how wildly it darts while being reeled in */
  spirit: number;
  body: string;
  belly: string;
  fin: string;
  /** body height / length, decides the silhouette */
  tall: number;
  mark: 'none' | 'bands' | 'spots' | 'stars' | 'whiskers';
}
export const FISH: FishDef[] = [
  { name: '溪石鲦', note: '成群贴着卵石游，像一把撒开的碎银。', odds: [5, 2.5, 1.5], size: [8, 15], spirit: 0.25, body: '#8fa3a0', belly: '#e9eee2', fin: '#b9a878', tall: 0.3, mark: 'none' },
  { name: '红鳍鲤', note: '老蓑说，它是湖里脾气最好的一位。', odds: [3.5, 2, 0.8], size: [28, 46], spirit: 0.42, body: '#c98a4a', belly: '#f3dfb4', fin: '#c94f36', tall: 0.44, mark: 'spots' },
  { name: '柳叶鳊', note: '身子又薄又宽，侧过来就看不见了。', odds: [3, 1.5, 0.6], size: [18, 30], spirit: 0.5, body: '#7f9a5c', belly: '#e4e8c4', fin: '#5f7a46', tall: 0.56, mark: 'bands' },
  { name: '暮金鳟', note: '只在天边烧起来的时候浮上水面。', odds: [0, 4.5, 0], size: [24, 40], spirit: 0.66, body: '#e0a23c', belly: '#fbe7b0', fin: '#a8482e', tall: 0.36, mark: 'bands' },
  { name: '月影鲶', note: '白天睡在湖底的淤泥里，夜里才肯动弹。', odds: [0, 0, 4], size: [40, 72], spirit: 0.55, body: '#5a5f7c', belly: '#c9cbd8', fin: '#434866', tall: 0.34, mark: 'whiskers' },
  { name: '星斑鱼', note: '鳞上有细小的光点。据说每一颗都对得上天上的一颗星。', odds: [0, 0, 2.4], size: [16, 26], spirit: 0.82, body: '#2f5f86', belly: '#a9dce0', fin: '#7fd6c4', tall: 0.42, mark: 'stars' },
];

/** What each chime stone whispers when it is rung, and where the notes say to look for it. */
export const ECHOES: Array<{ line: string; hint: string }> = [
  { line: '「最早来到山谷的人，是循着水声走来的。」', hint: '村口西边的林间空地' },
  { line: '「他们把听见的声音刻进石头，好让后来的人也能听见。」', hint: '东北花甸尽头的石环' },
  { line: '「水声分成三股：一股给林子，一股给湖，一股给石头。」', hint: '瀑布潭西岸，水雾飘得到的地方' },
  { line: '「守卫不是为了拦住谁。它只是答应过，要等到有人回来。」', hint: '镜湖东南岸的草坡' },
  { line: '「后来的人忙着赶路，渐渐忘了听。」', hint: '古树以北，林子最深处' },
  { line: '「石头不会忘。石头只是睡着了。」', hint: '西南蘑菇圈的旁边' },
  { line: '「若你敲响这里，请替我们再听一次溪水。」', hint: '湖南岸，营地往东' },
  { line: '「八声相和，山谷便会记起自己的歌。」', hint: '遗迹庭院东北角的断墙下' },
];
/** each stone's own note (midi); in this order they are the opening of the village song */
export const ECHO_NOTES = [74, 76, 79, 71, 67, 69, 72, 83];

export const HERBS_NEEDED = 4;
export const ORE_NEEDED = 3;
export const HONE_COST = 15;

/** Small ink-and-wash fish drawing for the catch card and the journal. */
export function fishSvg(i: number, known = true): string {
  const f = FISH[i], h = f.tall * 34, ink = known ? 'rgba(60,44,30,.75)' : 'none';
  const body = `M8 30 C 20 ${30 - h}, 54 ${30 - h * 1.05}, 78 29 C 54 ${30 + h * 0.95}, 22 ${30 + h * 0.9}, 8 30 Z`;
  const tail = `M76 29 C 84 24, 90 17, 97 ${22 - h * 0.35} C 93 27, 93 32, 97 ${37 + h * 0.35} C 90 41, 84 35, 76 29 Z`;
  const dorsal = `M32 ${30 - h * 0.74} C 38 ${17 - h * 0.55}, 52 ${18 - h * 0.5}, 60 ${30 - h * 0.62} Z`;
  const anal = `M44 ${30 + h * 0.66} C 48 ${40 + h * 0.4}, 58 ${38 + h * 0.38}, 60 ${30 + h * 0.48} Z`;
  if (!known) return `<svg viewBox="0 0 104 60"><g fill="rgba(74,56,38,.22)"><path d="${tail}"/><path d="${dorsal}"/><path d="${anal}"/><path d="${body}"/></g></svg>`;
  let mark = '';
  if (f.mark === 'bands') mark = [30, 42, 54, 64].map((x) => `<path d="M${x} ${30 - h * 0.6} q 4 ${h * 0.5} 0 ${h * 0.95}" stroke="${f.fin}" stroke-width="2.600" opacity=".5" fill="none"/>`).join('');
  if (f.mark === 'spots') mark = [[30, 24], [40, 21], [50, 24], [44, 29], [58, 25], [36, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.200" fill="${f.fin}" opacity=".55"/>`).join('');
  if (f.mark === 'stars') mark = [[28, 27], [36, 22], [45, 27], [53, 23], [61, 28], [40, 33], [51, 33]].map(([x, y], k) => `<path d="M${x} ${y - 2.6} l0.8 1.8 l1.8 0.8 l-1.8 0.8 l-0.8 1.8 l-0.8 -1.8 l-1.8 -0.8 l1.8 -0.8 z" fill="#eafff4" opacity="${k % 2 ? 0.95 : 0.75}"/>`).join('');
  if (f.mark === 'whiskers') mark = `<path d="M11 32 q -6 5 -9 12 M13 33 q -3 7 -2 13" stroke="${f.fin}" stroke-width="1.400" fill="none" stroke-linecap="round"/>`;
  const id = `fg${i}`;
  return `<svg viewBox="0 0 104 60"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset=".2" stop-color="${f.body}"/><stop offset=".62" stop-color="${f.body}" stop-opacity=".9"/><stop offset="1" stop-color="${f.belly}"/></linearGradient></defs>
<g stroke="${ink}" stroke-width="1.100" stroke-linejoin="round"><path d="${tail}" fill="${f.fin}"/><path d="${dorsal}" fill="${f.fin}"/><path d="${anal}" fill="${f.fin}"/><path d="${body}" fill="${f.belly}"/><path d="${body}" fill="url(#${id})"/></g>${mark}
<path d="M25 ${30 - h * 0.42} q 5 ${h * 0.42} 0 ${h * 0.8}" stroke="${ink}" stroke-width="1" fill="none" opacity=".7"/><path d="M30 32 q 8 1 9 7 q -7 0 -9 -7z" fill="${f.fin}" stroke="${ink}" stroke-width=".8"/>
<circle cx="17" cy="${30 - h * 0.14}" r="2.500" fill="#fdf8e8" stroke="${ink}" stroke-width=".7"/><circle cx="16.600" cy="${30 - h * 0.14}" r="1.200" fill="#241a14"/></svg>`;
}
