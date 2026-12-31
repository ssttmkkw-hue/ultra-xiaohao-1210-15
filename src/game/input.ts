// Unified input: keyboard, gamepad and on-screen touch controls → one small action interface.
export type Action = 'attack' | 'roll' | 'interact' | 'pause' | 'confirm' | 'journal' | 'item' | 'bag';

const KEYMAP: Record<string, Action> = {
  Space: 'attack', KeyJ: 'attack', KeyZ: 'attack',
  ShiftLeft: 'roll', ShiftRight: 'roll', KeyK: 'roll', KeyX: 'roll',
  KeyE: 'interact', KeyF: 'interact', Enter: 'interact', KeyL: 'interact', KeyC: 'interact',
  Escape: 'pause', KeyP: 'pause',
  Tab: 'journal', KeyM: 'journal',
  KeyQ: 'item', KeyB: 'bag', KeyI: 'bag',
};

export class Input {
  /** movement in screen space: x → right, y → up (north) */
  moveX = 0;
  moveY = 0;
  /** true while any analog source is providing partial tilt (walk instead of run) */
  private keys = new Set<string>();
  private down = new Set<Action>();
  private pressedNow = new Set<Action>();
  private queued = new Set<Action>();
  private touchMove = { x: 0, y: 0, active: false };
  private padPrev: boolean[] = [];
  anyKey = false;
  usingTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  usingPad = false;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.anyKey = true;
      const a = KEYMAP[e.code];
      if (a) { this.queued.add(a); this.down.add(a); if (a !== 'pause') e.preventDefault(); }
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      const a = KEYMAP[e.code];
      if (a) this.down.delete(a);
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.down.clear(); });
  }

  /** Called by the touch UI. */
  setTouchMove(x: number, y: number, active: boolean) {
    this.touchMove.x = x; this.touchMove.y = y; this.touchMove.active = active;
    this.usingTouch = true;
  }
  touchPress(a: Action, isDown: boolean) {
    this.usingTouch = true;
    if (isDown) { this.queued.add(a); this.down.add(a); this.anyKey = true; } else this.down.delete(a);
  }

  update() {
    this.pressedNow = new Set(this.queued);
    this.queued.clear();
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    if (this.touchMove.active) { x = this.touchMove.x; y = this.touchMove.y; }
    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
      const m = Math.hypot(ax, ay);
      if (m > 0.22) { const s = Math.min(1, (m - 0.22) / 0.7) / m; x = ax * s; y = -ay * s; this.usingPad = true; }
      const dpx = (p.buttons[15]?.pressed ? 1 : 0) - (p.buttons[14]?.pressed ? 1 : 0), dpy = (p.buttons[12]?.pressed ? 1 : 0) - (p.buttons[13]?.pressed ? 1 : 0);
      if (dpx || dpy) { const dl = Math.hypot(dpx, dpy); x = dpx / dl; y = dpy / dl; }
      const map: Array<[number, Action]> = [[0, 'attack'], [2, 'attack'], [1, 'roll'], [5, 'roll'], [3, 'interact'], [9, 'pause'], [8, 'journal'], [4, 'item'], [6, 'bag']];
      for (const [bi, a] of map) {
        const now = !!p.buttons[bi]?.pressed;
        const key = bi + p.index * 20;
        if (now && !this.padPrev[key]) { this.pressedNow.add(a); this.anyKey = true; this.usingPad = true; }
        if (now) this.down.add(a); else if (this.padPrev[key]) this.down.delete(a);
        this.padPrev[key] = now;
      }
      break;
    }
    this.moveX = x;
    this.moveY = y;
  }
  pressed(a: Action): boolean { return this.pressedNow.has(a); }
  held(a: Action): boolean { return this.down.has(a); }
  consume(a: Action) { this.pressedNow.delete(a); }
}
