// Headless playthrough of the data-driven layer: reachability of every content position, the whole quest chain,
// bag / shop / crafting / talents, named foe, waystones, difficulty, save → reload, and loading a save from before this layer.
// usage: node tools/sim-rpg.cjs [baseUrl]
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2] || 'http://127.0.0.1:5174/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) errors.push(m.text().slice(0, 400)); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack || e).slice(0, 600)));
  let failed = 0;
  const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra === '' ? '' : JSON.stringify(extra)}`); };
  const ready = async () => { await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }); await page.waitForTimeout(600); };
  const playing = () => page.waitForFunction(() => window.__game.mode === 'play', null, { timeout: 30000 });

  await page.goto(base + '?q=low', { waitUntil: 'load' });
  await ready();
  await page.mouse.click(160, 90);
  await playing();
  const out = await page.evaluate(async () => {
    const g = window.__game, R = g.rpg, P = g.player, I = g.input, ph = g.physics, log = (window.__log = []);
    const ok = (n, v, x = '') => log.push([n, !!v, x]);
    g.manual = true;
    const st = window.setTimeout.bind(window);
    window.setTimeout = (f, ms = 0, ...a) => st(f, ms / 10, ...a);
    const nap = (ms) => new Promise((r) => st(r, ms));
    const step = (n = 1) => { for (let i = 0; i < n; i++) { g.time += 1 / 30; g.update(1 / 30); I.pressedNow = new Set(); } };
    const press = (a) => { I.pressedNow = new Set([a]); step(1); };
    const run = async (sec) => { for (let i = 0; i < sec * 30; i++) { step(1); if (i % 6 === 5) await nap(1); } };
    const talkOut = async (max = 90) => { for (let i = 0; i < max && (g.busy || g.ui.dialogActive) && !g.ui.menu.isOpen; i++) { if (g.ui.dialogActive) press('interact'); await run(0.2); await nap(3); } };
    const tp = (x, z) => { P.teleport(x, z); P.invuln = 9; step(2); };
    const label = () => (g.findInteract() || {}).label;
    const stand = (x, z, want) => { for (const r of [0.9, 1.2, 0.6]) for (let k = 0; k < 8; k++) { const a = k * 0.785, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (ph.blocked(px, pz, 0.3)) continue; tp(px, pz); if (label() === want) return true; } return false; };
    const use = async (x, z, want) => { if (!stand(x, z, want)) return false; press('interact'); await run(0.8); await talkOut(); return true; };
    const key = async (dir) => { I.moveX = dir === 'r' ? 1 : dir === 'l' ? -1 : 0; I.moveY = dir === 'u' ? 1 : dir === 'd' ? -1 : 0; step(1); I.moveX = I.moveY = 0; step(1); };
    const choose = async (id) => { step(2); for (let i = 0; i < 12 && g.ui.menu.list[g.ui.menu.sel]?.id !== id; i++) await key('d'); if (g.ui.menu.list[g.ui.menu.sel]?.id !== id) return false; press('interact'); await nap(2); step(1); return true; };
    const chat = async (who, topic = 'talk') => { const n = g.npcs[who]; for (let i = 0; i < 5; i++) if (stand(n.pos.x, n.pos.z, '交谈')) break; press('interact'); await nap(5); step(2); if (g.ui.menu.isOpen) { await choose(topic); await nap(5); step(1); } await talkOut(); };
    const q = (id) => R.s.quests[id];

    for (let i = 0; i < 60 && !g.f.intro; i++) { await run(0.2); await nap(20); }
    await run(4); await talkOut();

    // --- every content position can be walked to from the start (fords and the ruin gate aside)
    { const S = 0.5, seen = new Set(), k = (i, j) => (i + 300) * 1000 + j + 300, qd = [[Math.round(P.pos.x / S), Math.round(P.pos.z / S)]]; seen.add(k(...qd[0]));
      while (qd.length) { const [i, j] = qd.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [i + a, j + b]; if (seen.has(k(...n)) || ph.blocked(n[0] * S, n[1] * S, 0.3)) continue; seen.add(k(...n)); qd.push(n); } }
      const near = (p) => { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (seen.has(k(Math.round(p.x / S) + a, Math.round(p.z / S) + b))) return true; return false; };
      const bad = []; for (const n of R.nodes) if (!near(n.pos)) bad.push(['plant', n.item, n.pos.x, n.pos.z]); for (const w of R.stones) if (!near(w.pos)) bad.push(['stone', w.def.id]); for (const l of R.loose) if (!near(l.pos)) bad.push(['loose', l.i]); if (!near(g.npcs.merchant.pos)) bad.push(['merchant']);
      ok('all content reachable', !bad.length, bad); }

    await chat('merchant'); ok('no quest before the elder', !q('cargo'));
    await chat('elder'); ok('met elder', g.f.metElder);
    await chat('merchant'); step(1); ok('cargo taken + followed', q('cargo') && R.s.track === 'cargo' && R.target());
    for (const l of R.loose.filter((x) => x.set === 'cargo')) ok('parcel ' + l.i, await use(l.pos.x, l.pos.z, '捡起货箱'));
    await chat('merchant'); ok('cargo done', q('cargo').st === 2 && R.has('salve') === 2 && R.level === 2, R.s);

    // --- bag: learn a talent with the menu, use an item, quick slot
    { const m = P.maxHealth; void R.openBag(1); step(2); await choose('vigor'); ok('talent learned', P.maxHealth === m + 1 && R.points === 0); press('roll'); await nap(5); ok('menu closes', !g.busy && !g.ui.menu.isOpen); }
    P.health = 1; press('item'); ok('quick salve heals', P.health === 4 && R.has('salve') === 1, P.health);
    P.health = P.maxHealth; press('item'); ok('nothing wasted at full health', R.has('salve') === 1);
    { P.dew = 30; const d = P.dew; await chat('merchant', '0'); await choose('tea'); ok('bought tea', R.has('tea') === 1 && P.dew === d - 8, P.dew); press('roll'); await nap(5); step(1); }

    // --- crafting quest
    await chat('merchant'); ok('salve quest', q('salve'));
    const pick = async (item, n) => { for (const nd of R.nodes) { if (R.has(item) >= n) break; if (nd.item !== item || nd.away > 0) continue; await use(nd.pos.x, nd.pos.z, nd.label); await run(0.6); } return R.has(item) >= n; };
    ok('mint gathered', await pick('mint', 2));
    await chat('herbalist', '0'); ok('craft menu', g.ui.menu.isOpen); await choose('salve'); press('roll'); await nap(5); step(1);
    ok('salve crafted', R.has('salve') === 2 && q('salve').step === 2, q('salve'));
    await chat('merchant'); ok('salve quest done', q('salve').st === 2 && R.has('tea') === 2);

    // --- the baker (hands the berries over)
    await chat('baker'); ok('jam quest', q('jam')); ok('berries', await pick('berry', 5)); await chat('baker'); ok('jam done', q('jam').st === 2 && R.has('jam') === 2 && R.has('berry') === 0, R.s.bag);

    // --- the old thorn: thornlings, the visit, the named foe – and the hero is really hit
    await chat('elder'); await talkOut(); if (!q('oldthorn')) await chat('elder'); ok('oldthorn quest', q('oldthorn'));
    const slay = async (f) => { for (let i = 0; i < 60 && f.alive; i++) { const z = f.pos.z + 0.9; tp(f.pos.x, z); P.facing = Math.PI; press('attack'); await run(0.45); } return !f.alive; };
    for (let i = 0; i < 6 && q('oldthorn').step === 0; i++) { const f = g.enemies.list.find((x) => x.alive && x.kind === 'thornling'); if (!f) break; await slay(f); await run(1.2); }
    ok('three thornlings', q('oldthorn').step >= 1);
    P.dew = Math.max(P.dew, 3);
    tp(-29.5, 13.8); await run(0.5); await talkOut(); await run(1.2);
    const boss = R.elite && R.elite.foe; ok('old thorn appears', boss);
    // stand and take it for a while, relaxed difficulty: how much does it hurt?
    { P.maxHealth = 40; P.health = 40; P.invuln = 0; let seen = new Set(); for (let i = 0; i < 20 * 30; i++) { step(1); seen.add(boss.state); if (i % 20 === 0) await nap(1); } ok('old thorn attacks and tires', seen.has('lunge') && seen.has('rest') && P.health < 40, ['lost', 40 - P.health, 'in 20 s', [...seen].join(' ')]); P.maxHealth = 4; P.health = 4; }
    // a fair fight: only strike while it rests, roll away otherwise
    { let hits = 0, t = 0, used = 0; const b0 = boss.hp; for (; t < 120 * 30 && boss.alive; t++) { const dx = boss.pos.x - P.pos.x, dz = boss.pos.z - P.pos.z, d = Math.hypot(dx, dz), h = P.health; I.moveX = I.moveY = 0;
        const small = g.enemies.list.find((f) => f.alive && f !== boss && Math.hypot(f.pos.x - P.pos.x, f.pos.z - P.pos.z) < 1.6);
        if (small && boss.state !== 'rest') { P.facing = Math.atan2(small.pos.x - P.pos.x, small.pos.z - P.pos.z); if (t % 5 === 0) I.pressedNow = new Set(['attack']); }
        else if (boss.state === 'rest' || boss.state === 'idle') { if (d > 1.6) { I.moveX = dx / d; I.moveY = -dz / d; } else { P.facing = Math.atan2(dx, dz); if (t % 5 === 0) I.pressedNow = new Set(['attack']); } }
        else if (boss.state === 'lunge' && P.state === 'free' && d < 3) { I.moveX = dz / d; I.moveY = dx / d; I.pressedNow = new Set(['roll']); }
        else if (d < 4) { I.moveX = -dx / d; I.moveY = dz / d; }
        step(1); if (P.health < h) hits++; if (P.health <= 1 && R.has('salve')) { press('item'); used++; } if (P.health <= 0 || g.dying) break; if (t % 20 === 0) await nap(1); }
      I.moveX = I.moveY = 0; ok('fair fight won', !boss.alive, { from: b0, sec: Math.round(t / 30), hitsTaken: hits, salves: used, hp: P.health }); }
    await run(2); await talkOut(); if (boss.alive) await slay(boss);
    ok('elite step done', q('oldthorn').step === 3, q('oldthorn'));
    await chat('elder'); ok('charm', q('oldthorn').st === 2 && R.has('charm') === 1, [P.state, P.health, g.busy, g.dying, label()]);
    { P.maxHealth = Math.max(P.maxHealth, 4); P.health = 4; P.invuln = 0; P.state = 'free'; R.guardT = 0; g.damagePlayer(1, P.pos.x + 1, P.pos.z, 1); const a = P.health; P.invuln = 0; g.damagePlayer(1, P.pos.x + 1, P.pos.z, 1); ok('charm takes one blow', a === 4 && P.health === 3, [a, P.health]); await run(1); }

    // --- waystones and travel
    for (let i = 0; i < 4 && !q('lamps'); i++) await chat('merchant'); ok('lamps quest', q('lamps'));
    for (const w of R.stones) ok('stone ' + w.def.id, await use(w.pos.x, w.pos.z, '唤醒路石'));
    { const w = R.stones[4]; await use(w.pos.x, w.pos.z, '路石 · 远行'); ok('travel menu', g.ui.menu.isOpen); await choose('ruins'); await run(1); await nap(80); await run(1.5); const d = R.stones[3].pos; ok('travelled', Math.hypot(P.pos.x - d.x, P.pos.z - d.z) < 3 && !g.busy, [P.pos.x, P.pos.z]); }
    await chat('merchant'); ok('lamps done', q('lamps').st === 2 && R.has('badge') === 1 && R.has('tonic') === 2);
    ok('discount', R.priceOf(10) === 8);

    // --- buffs, difficulty, regrowth, respawn
    { const b = P.speedMul; R.use('tea'); ok('tea speeds up', P.speedMul > b * 1.2); R.speedT = 0.01; step(2); ok('tea ends', Math.abs(P.speedMul - b) < 1e-6); }
    R.setDifficulty('easy'); ok('relaxed pace', g.enemies.pace < 1); tp(0.4, 36); P.health = 1; await run(10); ok('leaves grow back', P.health >= 2, P.health); R.setDifficulty('normal');
    const dead = R.field.filter((f) => f.foe.gone).length; R.rested(); ok('foes and plants return after rest', dead > 0 && R.field.every((f) => !f.foe.gone) && R.nodes.every((n) => n.away <= 0), dead);
    ok('journal lists quests', R.journal().length === 5 && R.journal().every((x) => x.done)); ok('levels', R.level >= 5, [R.level, R.s.xp]);
    tp(0.4, 38); await run(2); g.checkpoint.copy(P.pos); g.save(); window.setTimeout = st;
    return { log, r: R.s, max: P.maxHealth };
  }).catch(async (e) => { console.log((await page.evaluate(() => window.__log.map((l) => JSON.stringify(l)))).join('\n')); throw e; });
  for (const [n, v, x] of out.log) check(n, v, x);

  await page.reload({ waitUntil: 'load' });
  await ready();
  await page.keyboard.press('Enter');
  await playing();
  await page.waitForTimeout(2500);
  const r = await page.evaluate(() => ({ r: window.__game.rpg.s, max: window.__game.player.maxHealth }));
  const flat = (o) => JSON.stringify(o, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
  check('reload keeps everything', flat(r.r) === flat(out.r) && r.max === out.max, flat(r.r) === flat(out.r) ? '' : [r.r, out.r]);

  // a journey saved before this layer existed, and one with junk in it
  for (const [name, change] of [['old save', 'delete d.r'], ['odd save', 'd.r = { bag: { nope: 3, mint: "x", salve: 2 }, quests: { gone: { st: 1 }, cargo: { st: 1, step: 99 } }, talents: { vigor: 50 }, stones: ["void", "camp"] }']]) {
    await page.goto('about:blank');
    await page.goto(base + 'src/content/types.ts');
    await page.evaluate((c) => { const d = JSON.parse(localStorage.getItem('mossbrook.save')); new Function('d', c)(d); localStorage.setItem('mossbrook.save', JSON.stringify(d)); }, change);
    await page.goto(base + '?q=low', { waitUntil: 'load' });
    await ready();
    await page.keyboard.press('Enter');
    await playing();
    await page.waitForTimeout(2500);
    const s = await page.evaluate(() => window.__game.rpg.s);
    check(name + ' loads', name === 'old save' ? !Object.keys(s.quests).length : s.bag.salve === 2 && !s.bag.nope && s.stones.length === 1 && s.talents.vigor === 2 && !s.quests.gone, s);
  }
  if (errors.length) { failed++; console.log('ERRORS:\n' + errors.join('\n')); }
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SIM FAILED', e); process.exit(1); });
