// Shared harness for the headless play-throughs: boots the game, installs a small driver inside the page (window.__kit),
// runs a scenario, prints its checks and compares the save after a reload. New scenarios only describe what the player does:
//
//   require('./simkit.cjs').play({ name, scenario: async () => { const { ok, chat, use } = window.__kit; … }, reloaded: () => [...] });
//
// `scenario` and `reloaded` run in the browser, so they cannot see variables of the test file.
const { chromium } = require('playwright');

/** runs in the page */
function install() {
  const g = window.__game, R = g.rpg, P = g.player, I = g.input, ph = g.physics, log = (window.__log = []);
  g.manual = true;
  const st = window.setTimeout.bind(window);
  window.setTimeout = (f, ms = 0, ...a) => st(f, ms / 10, ...a);
  const nap = (ms) => new Promise((r) => st(r, ms));
  const ok = (n, v, x = '') => log.push([n, !!v, x]);
  const step = (n = 1) => { for (let i = 0; i < n; i++) { g.time += 1 / 30; g.update(1 / 30); I.pressedNow = new Set(); } };
  const press = (a) => { I.pressedNow = new Set([a]); step(1); };
  const run = async (sec) => { for (let i = 0; i < sec * 30; i++) { step(1); if (i % 6 === 5) await nap(1); } };
  const talkOut = async (max = 90) => { for (let i = 0; i < max && (g.busy || g.ui.dialogActive) && !g.ui.menu.isOpen; i++) { if (g.ui.dialogActive) press('interact'); await run(0.2); await nap(3); } };
  const tp = (x, z) => { P.teleport(x, z); P.invuln = 9; step(2); };
  const label = () => (g.findInteract() || {}).label;
  /** stand somewhere around a point where the prompt reads `want` */
  const stand = (x, z, want) => { for (const r of [0.9, 1.2, 0.6]) for (let k = 0; k < 8; k++) { const a = k * 0.785, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (ph.blocked(px, pz, 0.3)) continue; tp(px, pz); if (label() === want) return true; } return false; };
  const use = async (x, z, want) => { if (!stand(x, z, want)) return false; press('interact'); await run(0.8); await talkOut(); return true; };
  const choose = async (id) => { step(2); const m = g.ui.menu; for (let i = 0; i < 12 && m.list[m.sel]?.id !== id; i++) { I.moveY = -1; step(1); I.moveY = 0; step(1); } if (m.list[m.sel]?.id !== id) return false; press('interact'); await nap(2); step(1); return true; };
  const chat = async (who, topic = 'talk') => { const n = g.npcs[who]; for (let i = 0; i < 40 && (g.busy || P.state !== 'free'); i++) await run(0.1); for (let i = 0; i < 5; i++) if (stand(n.pos.x, n.pos.z, '交谈')) break; press('interact'); await nap(5); step(2); if (g.ui.menu.isOpen) { await choose(topic); await nap(5); step(1); } await talkOut(); };
  const q = (id) => R.s.quests[id];
  const done = (...ids) => ids.forEach((id) => { R.s.quests[id] = { st: 2, step: 0, n: 0, got: [] }; });
  /** hold the stick toward a point given by `at()` until `stop()` or `sec` runs out; returns the seconds used */
  const walk = async (at, stop, sec = 40) => { let t = 0; for (; t < sec * 30 && !stop(); t++) { const a = at(), dx = a.x - P.pos.x, dz = a.z - P.pos.z, d = Math.hypot(dx, dz) || 1; I.moveX = dx / d; I.moveY = -dz / d; step(1); if (t % 20 === 0) await nap(1); } I.moveX = I.moveY = 0; return t / 30; };
  const foes = (kind) => g.enemies.list.filter((f) => f.alive && f.kind === kind);
  const slay = async (f) => { for (let i = 0; i < 60 && f.alive; i++) { tp(f.pos.x, f.pos.z + 0.9); P.facing = Math.PI; press('attack'); await run(0.45); } return !f.alive; };
  /** flood fill on foot from the hero inside a window; returns a tester */
  const flood = (cx, cz, rx, rz) => {
    const S = 0.4, k = (i, j) => (i + 300) * 1000 + j + 300, seen = new Set(), qd = [[Math.round(P.pos.x / S), Math.round(P.pos.z / S)]];
    seen.add(k(...qd[0]));
    while (qd.length) { const [i, j] = qd.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [i + a, j + b]; if (Math.abs(n[0] * S - cx) > rx || Math.abs(n[1] * S - cz) > rz || seen.has(k(...n)) || ph.blocked(n[0] * S, n[1] * S, 0.3)) continue; seen.add(k(...n)); qd.push(n); } }
    return (p, r = 3) => { for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (seen.has(k(Math.round(p.x / S) + a, Math.round(p.z / S) + b))) return true; return false; };
  };
  const intro = async () => { for (let i = 0; i < 60 && !g.f.intro; i++) { await run(0.2); await nap(20); } await run(4); await talkOut(); };
  const finish = () => { g.syncHud(); g.checkpoint.copy(P.pos); g.save(); window.setTimeout = st; return { log, r: R.s }; };
  window.__kit = { g, R, P, I, ph, ok, nap, step, press, run, talkOut, tp, label, stand, use, choose, chat, q, done, walk, foes, slay, flood, intro, finish };
}

exports.play = async ({ name, scenario, reloaded, base = process.argv[2] || 'http://127.0.0.1:5174/' }) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  let failed = 0;
  const check = (n, v, x = '') => { if (!v) failed++; console.log(`${v ? 'ok  ' : 'FAIL'} ${n} ${x === '' ? '' : JSON.stringify(x)}`); };
  try {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) errors.push(m.text().slice(0, 400)); });
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack || e).slice(0, 600)));
    const start = async (enter) => {
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
      await page.waitForTimeout(600);
      if (enter) await page.keyboard.press('Enter'); else await page.mouse.click(160, 90);
      await page.waitForFunction(() => window.__game.mode === 'play', null, { timeout: 30000 });
    };
    await page.goto(base + '?q=low', { waitUntil: 'load' });
    await start(false);
    await page.evaluate(install);
    const out = await page.evaluate(scenario).catch(async (e) => { console.log((await page.evaluate(() => (window.__log || []).map((l) => JSON.stringify(l)))).join('\n')); throw e; });
    for (const l of out.log) check(...l);
    await page.reload({ waitUntil: 'load' });
    await start(true);
    // software rendering is slow: wait for game time after the save has been applied, not for the wall clock
    await page.waitForFunction(() => window.__game.f.intro && window.__game.time - window.__game.playT0 > 0.5, null, { timeout: 60000 });
    const flat = (o) => JSON.stringify(o, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
    const r = await page.evaluate(() => window.__game.rpg.s);
    check('reload keeps the rpg save', flat(r) === flat(out.r), flat(r) === flat(out.r) ? '' : [r, out.r]);
    if (reloaded) for (const l of await page.evaluate(reloaded)) check(...l);
  } catch (e) { failed++; console.error(`${name} crashed`, e); }
  if (errors.length) { failed++; console.log('ERRORS:\n' + errors.join('\n')); }
  console.log(failed ? `${name}: ${failed} FAILED` : `${name}: ALL OK`);
  await browser.close();
  process.exit(failed ? 1 : 0);
};
