// Headless logic test for the side content: errands, echo stones, beetles, fishing, rest, save → reload.
// usage: node tools/sim-extras.cjs [baseUrl]
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2] || 'http://127.0.0.1:5174/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack || e).slice(0, 600)));
  const ready = () => page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  let failed = 0;
  const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra === '' ? '' : JSON.stringify(extra)}`); };

  // a real visit (no debug parameters), so saving is active; the title is dismissed by a click
  await page.goto(base + '?q=low', { waitUntil: 'load' });
  await ready();
  await page.waitForTimeout(600);
  check('fresh visit has no saved journey', await page.evaluate(() => !document.querySelector('.title').classList.contains('saved')));
  await page.mouse.click(160, 90);
  await page.waitForFunction(() => window.__game.mode === 'play', null, { timeout: 10000 });
  check('title starts on click', true);

  const out = await page.evaluate(async () => {
    const g = window.__game, X = g.extras, P = g.player, I = g.input, W = g.world;
    const log = [], ok = (n, v, x = '') => log.push([n, !!v, x]);
    g.manual = true;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // DOM waits run at 1/10 of their length so the test spends its time on logic
    const st = window.setTimeout.bind(window);
    window.setTimeout = (f, ms = 0, ...a) => st(f, ms / 10, ...a);
    const nap = (ms) => new Promise((r) => st(r, ms));
    const step = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { g.time += dt; g.update(dt); I.pressedNow = new Set(); } };
    const press = (a) => { I.pressedNow = new Set([a]); step(1); };
    const run = async (sec, each) => { for (let i = 0; i < sec * 30; i++) { if (each) each(i); step(1); if (i % 6 === 5) await nap(1); } };
    const settle = async (max = 90) => { for (let i = 0; i < max && (g.busy || g.ui.dialogActive); i++) { if (g.ui.dialogActive) press('interact'); await run(0.2); await nap(4); } return !g.busy; };
    const tp = (x, z) => { P.teleport(x, z); P.invuln = 9; step(2); };
    const use = async (label) => { step(1); const it = g.findInteract(); if (!it || it.label !== label) return it ? it.label : null; press('interact'); await run(0.2); await settle(); return label; };
    // whom the prompt would address right now (villagers wander)
    const partner = () => { const it = g.findInteract(); if (!it || it.label !== '交谈') return null; const own = g.talkNpc; let who = null; g.talkNpc = async (k) => { who = k; }; it.run(); g.talkNpc = own; return who; };
    const chat = async (key) => { const n = g.npcs[key]; for (const [a, b] of [[0, 1.1], [1.1, 0], [-1.1, 0], [0, -1.1]]) { tp(n.pos.x + a, n.pos.z + b); if (partner() === key) break; } if (partner() !== key) return 'talked to ' + partner(); return use('交谈'); };

    // the opening narration (starts after the title fade)
    for (let i = 0; i < 60 && !g.f.intro; i++) { await run(0.2); await nap(20); }
    await run(4); await settle();
    ok('intro shown', g.f.intro);
    await chat('elder'); ok('met elder', g.f.metElder);

    // --- herbalist: moonbells only open at night, resting moves the clock
    { const l = await chat('herbalist'); ok('herb errand taken', X.s.herb === 1, [l, g.busy, g.ui.dialogActive]); }
    const h0 = X.herbs[0].pos;
    tp(h0.x, h0.z + 0.8); ok('closed by day', (g.findInteract() || {}).label !== '采下月铃草');
    for (const want of [1, 2]) { const r = W.rests[1].pos; tp(r.x, r.z + 0.6); const l = await use('坐下歇息'); ok('rest → ' + want, X.s.tod === want, l); }
    ok('night amount', g.nightAmount === 1);
    for (let i = 0; i < 4; i++) { const h = X.herbs[i].pos; tp(h.x, h.z + 0.8); await use('采下月铃草'); await run(0.7); }
    ok('4 moonbells', X.herbCount === 4, X.s.herbs);
    { const m0 = P.maxHealth; const l = await chat('herbalist'); ok('herb reward', X.s.herb === 2 && P.maxHealth === m0 + 1, [l, P.state, X.s.herb, m0, P.maxHealth, g.busy]); }

    // --- chicks follow the hero home
    await chat('child'); ok('chick errand taken', X.s.chick === 1);
    for (let i = 0; i < 3; i++) { const c = X.chicks[i]; tp(c.pos.x, c.pos.z + 1); await use('招呼小鸡'); ok('chick follows ' + i, c.follow); }
    tp(-2.4, 25.4);
    await run(8);
    ok('chicks home', X.chickCount === 3, X.chicks.map((c) => [+c.pos.x.toFixed(1), +c.pos.z.toFixed(1)]));
    await chat('child'); ok('net reward', X.s.chick === 2 && g.pickups.reach > 3);

    // --- beetles
    await chat('smith'); ok('smith errand taken', X.s.smith === 1);
    const bt = g.enemies.list.filter((f) => 'open' in f);
    ok('six beetles', bt.length === 6);
    const b0 = bt[0]; b0.state = 'idle'; b0.facing = 0; tp(b0.pos.x, b0.pos.z + 1.3); P.facing = Math.PI; const hp0 = b0.hp;
    b0.facing = 0; press('attack'); await run(0.4); ok('frontal blow deflected', b0.hp === hp0, [b0.state, b0.hp]);
    // let one charge for a while and see that it ends up on its back at some point
    let dazed = 0, hurt = 0; const seen = new Set();
    for (let k = 0; k < 900 && !dazed; k++) { P.locked = false; if (k % 60 === 0) tp(b0.home.x + Math.sin(k) * 4, b0.home.z + Math.cos(k) * 4); P.invuln = 0; const h = P.health; step(1); seen.add(b0.state); if (P.health < h) { hurt++; P.health = P.maxHealth; } if (b0.state === 'dazed') dazed++; if (k % 20 === 0) await nap(1); }
    ok('charge → dazed', dazed > 0, [[...seen].join(' '), 'hero hit', hurt]);
    for (const b of bt.slice(0, 4)) for (let k = 0; k < 60 && !b.gone; k++) {
      if (b.alive) { P.locked = false; tp(b.pos.x - Math.sin(b.facing) * 1.2, b.pos.z - Math.cos(b.facing) * 1.2); P.facing = Math.atan2(b.pos.x - P.pos.x, b.pos.z - P.pos.z); press('attack'); }
      await run(0.4); if (b.gone) { tp(b.pos.x, b.pos.z); await run(1.5); }
    }
    ok('ore collected', X.s.ore >= 3, X.s.ore);
    P.dew = Math.max(P.dew, 20); await settle(); await chat('smith'); ok('blade reforged', X.s.smith === 2 && X.power === 1, P.dew);

    // --- echo stones
    for (let i = 0; i < 8; i++) { const e = W.echoes[i].pos; if (i === 7) { g.f.gateOpen = true; W.gate.door.enabled = false; W.gate.setOpen(1); } tp(e.x, e.z + 1.1); P.facing = Math.PI; press('attack'); await run(1.4); await settle(); }
    await run(3); await settle();
    ok('eight echoes', X.echoCount === 8, X.s.echoes);
    ok('wind blade learned', X.s.wind);
    tp(0, 40); P.facing = 0; await settle(); await run(0.5);
    let waves = 0; for (let k = 0; k < 60; k++) { I.pressedNow = new Set(['attack']); step(1); waves = Math.max(waves, X.waves.length); if (k % 10 === 0) await nap(1); }
    ok('third strike launches a wave', waves > 0); await run(1.5);

    // --- fishing: play the reel bar like a (good) person would, at every time of day
    await chat('fisher'); ok('rod received', X.s.rod);
    const spots = X.spots; ok('two fishing spots', spots.length === 2);
    let casts = 0, lost = 0;
    for (const tod of [0, 1, 2]) {
      X.setTime(tod);
      for (let c = 0; c < 45 && X.s.fish.some((v, i) => !v && [[5, 2.5, 1.5], [3.5, 2, 0.8], [3, 1.5, 0.6], [0, 4.5, 0], [0, 0, 4], [0, 0, 2.4]][i][tod] > 1); c++) {
        const s = spots[c % 2]; tp(s.x, s.z); const before = X.s.fish.reduce((a, b) => a + b, 0) + P.dew;
        step(1); const it = g.findInteract(); if (!it || it.label !== '垂钓') { ok('fishing offered', false, it && it.label); break; }
        press('interact'); casts++;
        for (let k = 0; k < 2400 && X.fishing; k++) {
          const F = X.fishing;
          if (F.phase === 'bite') I.pressedNow = new Set(['attack']);
          if (F.phase === 'reel') { const mid = F.zone * (1 - F.width) + F.width / 2; if (F.mark > mid + F.zv * 0.12) I.down.add('attack'); else I.down.delete('attack'); }
          step(1); if (k % 40 === 39) await nap(1);
        }
        I.down.delete('attack'); await run(0.3); await settle(); if (X.s.fish.reduce((a, b) => a + b, 0) + P.dew === before) lost++;
      }
    }
    ok('six species caught', X.s.fish.every((v) => v > 0), { casts, lost, fish: X.s.fish });
    await chat('fisher'); ok('fish soup', X.s.fishDone);

    // --- camp & ring chests, journal
    for (const i of [3, 4]) { const c = g.chests[i]; tp(c.front.x, c.front.z); await use('打开'); await run(2); await settle(); }
    ok('chests', g.chests[3].opened && g.chests[4].opened && X.s.hints);
    g.toggleJournal(); ok('journal opens', g.ui.journalOpen, document.querySelector('.journal').textContent.length); g.toggleJournal(); ok('journal closes', !g.ui.journalOpen);

    // --- main-quest state for the reload test
    g.f.runes = [true, true, true]; g.f.forestShown = true; g.f.puzzleSolved = true; g.world.lanterns.slice(0, 3).forEach((l) => l.setLit(true));
    X.setTime(2); tp(0.5, 24); await run(2);
    g.f.gateOpen = true; g.checkpoint.copy(P.pos); await settle(); g.save();
    window.setTimeout = st; void sleep;
    return { log, snap: g.snapshot(), stored: localStorage.getItem('mossbrook.save') };
  });
  for (const [n, v, x] of out.log) check(n, v, x);
  check('stored', !!out.stored);

  await page.reload({ waitUntil: 'load' });
  await ready();
  await page.waitForTimeout(600);
  check('title offers to continue', await page.evaluate(() => document.querySelector('.title').classList.contains('saved')), await page.evaluate(() => document.querySelector('.title .choice small').textContent));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__game.mode === 'play' && window.__game.f.metElder, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const b = await page.evaluate(() => { const g = window.__game; return { s: g.snapshot(), door: g.world.gate.door.enabled, night: g.nightAmount, power: g.extras.power, reach: g.pickups.reach, guards: g.groveGuard.filter((x) => !x.gone).length, solved: g.blocks.solved }; });
  const a = out.snap, same = (k) => JSON.stringify(a[k]) === JSON.stringify(b.s[k]);
  for (const k of ['f', 'max', 'dew', 'chests', 'lanterns', 'cells', 'x']) check('reload keeps ' + k, same(k), same(k) ? '' : [a[k], b.s[k]]);
  check('reload applies world state', !b.door && b.night === 1 && b.power === 1 && b.reach > 3 && b.guards === 0 && b.solved, b.s.pos);

  // the closed journal must not swallow clicks meant for the pause menu
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__game.ui.paused, null, { timeout: 8000 });
  // (a raw mouse click at the element's centre: page.click waits for frames, which take seconds in software rendering)
  const hit = async (sel, nth = 0) => {
    const at = await page.evaluate(([s, n]) => { const e = document.querySelectorAll(s)[n]; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, top: e.contains(document.elementFromPoint(x, y)) }; }, [sel, nth]);
    await page.mouse.click(at.x, at.y);
    return at.top;
  };
  check('pause menu: volume clickable', await hit('.pause .opt:last-child', 1));
  check('pause menu: journal opens by click', (await hit('.pause .book')) && await page.evaluate(() => window.__game.ui.journalOpen && !window.__game.ui.paused));
  check('journal closes by click', (await hit('.journal .x')) && await page.evaluate(() => !window.__game.ui.journalOpen));

  // starting over asks twice
  await page.reload({ waitUntil: 'load' });
  await ready();
  await page.waitForTimeout(600);
  // software rendering can take a second per frame: hold / wait until the game has really seen each key
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction(() => window.__game.ui.titleChoice === 1, null, { timeout: 15000 });
  await page.keyboard.up('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__game.wipeAsked || window.__game.mode === 'play', null, { timeout: 15000 });
  check('new game asks first', await page.evaluate(() => window.__game.mode === 'title' && !!localStorage.getItem('mossbrook.save')), await page.evaluate(() => document.querySelectorAll('.title .choice')[1].textContent));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__game.mode === 'play', null, { timeout: 15000 }).catch(() => {});
  check('new game starts clean', await page.evaluate(() => window.__game.mode === 'play' && !window.__game.f.metElder && !localStorage.getItem('mossbrook.save')));

  if (errors.length) { failed++; console.log('ERRORS:\n' + errors.join('\n')); }
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SIM FAILED', e); process.exit(1); });
