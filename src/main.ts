import { Game } from './game/game';

const game = new Game();
game.boot().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;inset:0;margin:0;padding:24px;color:#f4ecd8;background:#0b100c;font:14px/1.6 monospace;white-space:pre-wrap;z-index:99';
  el.textContent = '苔溪谷未能启动：\n' + (e?.stack || e);
  document.body.appendChild(el);
});
