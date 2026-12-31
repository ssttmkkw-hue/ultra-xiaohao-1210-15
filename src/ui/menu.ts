// One generic list menu (tabs, list, description line). Shops, crafting, the bag, talents and fast travel all use it.
import type { Input } from '../game/input';

export interface MenuEntry { id: string; label: string; note?: string; desc?: string; icon?: string; off?: boolean }
export interface MenuOpts {
  title: string;
  /** re-read after every pick (purse, points left …) */
  sub?: (tab: number) => string;
  tabs?: string[];
  tab?: number;
  entries: (tab: number) => MenuEntry[];
  empty?: string;
  /** return true to close the menu */
  pick: (e: MenuEntry, tab: number) => boolean | void;
}

export const MENU_CSS = /* css */ `
.menu { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity .18s; pointer-events: none; background: rgba(8,12,9,.32); }
.menu.on { opacity: 1; pointer-events: auto; }
.menu .box { position: relative; width: min(540px, 92vw); max-height: 86vh; display: flex; flex-direction: column; padding: 18px 24px 14px; background: linear-gradient(180deg, rgba(24,30,24,.95), rgba(14,18,15,.97)); border-radius: 3px;
  box-shadow: 0 0 0 1px rgba(233,198,107,.55), 0 0 0 5px rgba(14,18,15,.5), 0 0 0 6px rgba(233,198,107,.22), 0 18px 50px rgba(0,0,0,.45); }
.menu .hd { display: flex; align-items: baseline; gap: 14px; padding-right: 40px; }
.menu .hd b { font-weight: 500; font-size: 20px; letter-spacing: .24em; color: #f3d98e; }
.menu .hd span { font-size: 13px; letter-spacing: .08em; opacity: .8; }
.menu .tabs { display: flex; gap: 22px; margin-top: 10px; }
.menu .tabs:empty { display: none; }
.menu .tabs i { font-style: normal; cursor: pointer; font-size: 15px; letter-spacing: .2em; padding: 6px 2px; opacity: .55; border-bottom: 1px solid transparent; }
.menu .tabs i.sel { opacity: 1; border-color: #e9c66b; }
.menu .list { margin: 10px -8px 0; overflow-y: auto; min-height: 0; flex: 1 1 auto; scrollbar-width: thin; scrollbar-color: rgba(233,198,107,.4) transparent; }
.menu .en { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 5px 12px; cursor: pointer; border-left: 2px solid transparent; letter-spacing: .08em; font-size: 16px; }
.menu .en svg { width: 30px; height: 30px; flex: none; }
.menu .en em { margin-left: auto; font-style: normal; font-size: 14px; opacity: .85; text-align: right; }
.menu .en.off { opacity: .45; }
.menu .en.sel { background: rgba(233,198,107,.14); border-color: #e9c66b; }
.menu .none { padding: 18px 12px; opacity: .65; font-size: 14px; line-height: 1.9; letter-spacing: .08em; }
.menu .ds { min-height: 3.2em; margin-top: 8px; padding-top: 9px; border-top: 1px solid rgba(233,198,107,.25); font-size: 14px; line-height: 1.6; letter-spacing: .06em; opacity: .9; }
.menu .cl { position: absolute; right: 6px; top: 6px; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; cursor: pointer; opacity: .8; }
.menu .ft { font-size: 12px; letter-spacing: .08em; opacity: .5; }
@media (max-height: 520px) { .menu .box { padding: 10px 18px 8px; max-height: 94vh; } .menu .tabs { margin-top: 2px; } .menu .list { margin-top: 4px; } .menu .ds { min-height: 1.6em; margin-top: 4px; padding-top: 5px; } .menu .ft { display: none; } }
@media (pointer: coarse) { .menu .ft { display: none; } }
`;

export class Menu {
  private el: HTMLElement;
  private o: MenuOpts | null = null;
  private done: (() => void) | null = null;
  private list: MenuEntry[] = [];
  private sel = 0;
  private tab = 0;
  private stick = '';
  private repeat = 0;
  onMove: () => void = () => {};
  constructor(root: HTMLElement, private input: Input) {
    this.el = document.createElement('div');
    this.el.className = 'menu';
    this.el.innerHTML = '<div class="box"><div class="cl">✕</div><div class="hd"><b></b><span></span></div><div class="tabs"></div><div class="list"></div><div class="ds"></div><div class="ft">↑↓ 选择 · E 确定 · Shift / Esc 返回</div></div>';
    root.insertBefore(this.el, root.querySelector('.fade'));
    this.el.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      if (!this.o) return;
      if (t === this.el || t.closest('.cl')) { this.close(); return; }
      const tab = t.closest<HTMLElement>('.tabs i');
      if (tab) { this.setTab(+tab.dataset.i!); return; }
      const en = t.closest<HTMLElement>('.en');
      if (!en) return;
      // a tap on something with a description first shows it, a second tap confirms (no accidental purchases on touch)
      const i = +en.dataset.i!, known = i === this.sel || !this.list[i].desc;
      this.sel = i;
      if (known) this.pick(); else { this.onMove(); this.render(); }
    });
    this.el.addEventListener('pointermove', (ev) => {
      const en = (ev.target as HTMLElement).closest<HTMLElement>('.en');
      if (ev.pointerType === 'mouse' && this.o && en && +en.dataset.i! !== this.sel) { this.sel = +en.dataset.i!; this.render(); }
    });
  }
  get isOpen() { return !!this.o; }
  open(o: MenuOpts): Promise<void> {
    this.o = o;
    this.tab = o.tab ?? 0;
    this.sel = 0;
    // a direction still held from walking must not move the cursor
    this.stick = 'held';
    this.el.classList.add('on');
    this.render();
    return new Promise((r) => (this.done = r));
  }
  close() {
    if (!this.o) return;
    this.o = null;
    this.el.classList.remove('on');
    const d = this.done;
    this.done = null;
    d?.();
  }
  private setTab(i: number) { this.tab = i; this.sel = 0; this.onMove(); this.render(); }
  private pick() {
    const e = this.list[this.sel], o = this.o;
    if (!e || !o) return;
    if (!e.off && o.pick(e, this.tab)) { this.close(); return; }
    if (this.o === o) this.render();
  }
  private render() {
    const o = this.o!, q = (s: string) => this.el.querySelector(s) as HTMLElement;
    this.list = o.entries(this.tab);
    this.sel = Math.max(0, Math.min(this.sel, this.list.length - 1));
    q('.hd b').textContent = o.title;
    q('.hd span').textContent = o.sub?.(this.tab) ?? '';
    q('.tabs').innerHTML = (o.tabs ?? []).map((t, i) => `<i data-i="${i}" class="${i === this.tab ? 'sel' : ''}">${t}</i>`).join('');
    q('.list').innerHTML = this.list.map((e, i) => `<div data-i="${i}" class="en${i === this.sel ? ' sel' : ''}${e.off ? ' off' : ''}">${e.icon ? `<svg viewBox="0 0 32 32">${e.icon}</svg>` : ''}<span>${e.label}</span>${e.note ? `<em>${e.note}</em>` : ''}</div>`).join('') || `<div class="none">${o.empty ?? '空空如也。'}</div>`;
    q('.ds').textContent = this.list[this.sel]?.desc ?? '';
    q('.en.sel')?.scrollIntoView({ block: 'nearest' });
  }
  update(dt: number) {
    if (!this.o) return;
    const I = this.input;
    const dir = I.moveY > 0.5 ? 'u' : I.moveY < -0.5 ? 'd' : I.moveX > 0.5 ? 'r' : I.moveX < -0.5 ? 'l' : '';
    if (!dir) this.stick = '';
    else if (this.stick !== 'held' && (dir !== this.stick || (this.repeat -= dt) <= 0)) {
      this.repeat = dir === this.stick ? 0.12 : 0.36;
      this.stick = dir;
      const n = this.list.length, tn = this.o.tabs?.length ?? 0;
      if ((dir === 'u' || dir === 'd') && n) { this.sel = (this.sel + (dir === 'd' ? 1 : n - 1)) % n; this.onMove(); this.render(); }
      else if ((dir === 'l' || dir === 'r') && tn > 1) this.setTab((this.tab + (dir === 'r' ? 1 : tn - 1)) % tn);
    }
    const ok = I.pressed('interact') || I.pressed('attack'), back = I.pressed('roll') || I.pressed('pause') || I.pressed('bag') || I.pressed('journal');
    for (const a of ['interact', 'attack', 'roll', 'pause', 'bag', 'journal', 'item'] as const) I.consume(a);
    if (back) this.close(); else if (ok) this.pick();
  }
}
