// Headless play-through of the firefly marsh: visit, hand-over to another villager, fireflies, the lamp riddle (with
// mistakes), mire frogs, the urn-bearing elder frog fought fairly, the dash thrust, wards, crafting, save and reload.
// usage: node tools/sim-marsh.cjs [baseUrl]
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
    const choose = async (id) => { step(2); const m = g.ui.menu; for (let i = 0; i < 12 && m.list[m.sel]?.id !== id; i++) { I.moveY = -1; step(1); I.moveY = 0; step(1); } if (m.list[m.sel]?.id !== id) return false; press('interact'); await nap(2); step(1); return true; };
    const chat = async (who, topic = 'talk') => { const n = g.npcs[who]; for (let i = 0; i < 5; i++) if (stand(n.pos.x, n.pos.z, '交谈')) break; press('interact'); await nap(5); step(2); if (g.ui.menu.isOpen) { await choose(topic); await nap(5); step(1); } await talkOut(); };
    const q = (id) => R.s.quests[id];
    for (let i = 0; i < 60 && !g.f.intro; i++) { await run(0.2); await nap(20); }
    await run(4); await talkOut();

    // --- a journey that has met the elder and found the merchant's crates
    g.f.metElder = true; R.s.quests.cargo = { st: 2, step: 1, n: 0, got: [] }; g.extras.s.chick = 2;

    // --- walk in on foot: from the village entrance along the trodden way, steering only toward the guide
    await chat('elder'); await talkOut(); if (!q('marshlight')) await chat('elder');
    ok('elder sends the hero to the marsh', q('marshlight') && R.s.track === 'marshlight' && R.target());
    { tp(-0.5, 38.4); P.invuln = 0; let t = 0; for (; t < 30 * 30 && q('marshlight').step === 0; t++) { const a = R.target(), dx = a.x - P.pos.x, dz = a.z - P.pos.z, d = Math.hypot(dx, dz) || 1; I.moveX = dx / d; I.moveY = -dz / d; step(1); if (t % 20 === 0) await nap(1); } I.moveX = I.moveY = 0; ok('walked in by the guide alone', q('marshlight').step === 1, { sec: Math.round(t / 30), at: [P.pos.x, P.pos.z] }); }
    await talkOut(); step(30);
    { const t = R.target(), k = g.npcs.keeper.pos; ok('guide points at the keeper, not the giver', Math.hypot(t.x - k.x, t.z - k.z) < 0.1); }
    await chat('keeper'); ok('handed in to the keeper', q('marshlight').st === 2 && R.has('ember') === 1);

    // --- everything can be reached on foot from the bank
    { const S = 0.4, seen = new Set(), k = (i, j) => (i + 300) * 1000 + j + 300, qd = [[Math.round(P.pos.x / S), Math.round(P.pos.z / S)]]; seen.add(k(...qd[0]));
      while (qd.length) { const [i, j] = qd.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [i + a, j + b]; if (Math.abs(n[0] * S + 24) > 16 || Math.abs(n[1] * S - 38) > 12 || seen.has(k(...n)) || ph.blocked(n[0] * S, n[1] * S, 0.3)) continue; seen.add(k(...n)); qd.push(n); } }
      const near = (p) => { for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (seen.has(k(Math.round(p.x / S) + a, Math.round(p.z / S) + b))) return true; return false; };
      const bad = [...R.lamps.map((l) => ['lamp', l.id, l.pos]), ...R.nodes.filter((n) => n.item === 'lotus').map((n) => ['lotus', '', n.pos]), ...R.loose.filter((l) => l.set === 'flies').map((l) => ['fly', l.i, l.pos])].filter((x) => !near(x[2]));
      ok('all marsh content reachable', !bad.length, bad); }

    // --- fireflies
    await chat('keeper'); ok('glowflies taken', q('glowflies'));
    for (let i = 0; i < 5; i++) { step(2); const t = R.target(); ok('firefly ' + i, await use(t.x, t.z, '拢住萤火')); }
    await chat('keeper'); ok('glowflies done', q('glowflies').st === 2 && R.has('porridge') === 2 && R.has('lotus') === 2);
    await run(3); ok('fireflies over the water', g.world.group.children.some((c) => c.isPoints && c.visible));

    // --- cooking
    R.give([{ item: 'mint', n: 1 }]); await chat('keeper', '0'); ok('kitchen opens', g.ui.menu.isOpen); await choose('ember'); press('roll'); await nap(5); step(2);
    ok('ember brewed', R.has('ember') === 2 && R.has('lotus') === 0);
    { const n = R.nodes.find((x) => x.item === 'lotus'); ok('lotus gathered', await use(n.pos.x, n.pos.z, '采莲蓬') && R.has('lotus') === 1); }

    // --- the riddle
    await chat('keeper'); ok('lamps quest', q('lotuslamps')); await chat('child'); ok('the child sings', q('lotuslamps').step === 1);
    const lamp = (id) => R.lamps.find((l) => l.id === id), touch = async (id) => { const l = lamp(id); const r = await use(l.pos.x, l.pos.z, `点亮莲灯 · ${l.name}`); await talkOut(); return r; };
    ok('first lamp', await touch('fish') && q('lotuslamps').got.length === 1);
    ok('wrong lamp resets', await touch('fly') && q('lotuslamps').got.length === 0 && q('lotuslamps').step === 1);
    ok('second slip', await touch('frog') && R.slips === 2);
    { const t = R.target(); ok('guide helps after two slips', t.x === lamp('fish').pos.x); }
    for (const id of ['fish', 'heron', 'frog', 'fly']) ok('lamp ' + id, await touch(id));
    ok('riddle solved', q('lotuslamps').step === 2); await run(2); ok('lamps stay lit', R.lamps.every((l) => l.k > 0.9), R.lamps.map((l) => l.k));
    await chat('keeper'); ok('lamps quest done', q('lotuslamps').st === 2 && R.has('ember') === 4);

    // --- frogs: standing still hurts, stepping out of the ring does not
    await chat('keeper'); ok('oldfrog taken', q('oldfrog'));
    const frogs = () => g.enemies.list.filter((f) => f.alive && f.kind === 'mirefrog');
    ok('three frogs live here', frogs().length === 3);
    { const f = frogs()[0]; tp(f.pos.x + 2.5, f.pos.z); P.maxHealth = P.health = 30; P.invuln = 0; await run(12); ok('standing still gets hit', P.health < 30, 30 - P.health); }
    { const f = frogs()[0]; tp(f.home.x + 2.5, f.home.z); P.health = 30; P.invuln = 0; let jumps = 0, last = ''; for (let t = 0; t < 30 * 15; t++) { I.moveX = I.moveY = 0;
        const danger = frogs().find((x) => x.ring.visible && Math.hypot(x.to.x - P.pos.x, x.to.z - P.pos.z) < 1.5); if (f.state === 'leap' && last !== 'leap') jumps++; last = f.state;
        if (danger && (danger.state === 'leap' || danger.t > 0.35)) { let dx = P.pos.x - danger.to.x, dz = P.pos.z - danger.to.z, d = Math.hypot(dx, dz); if (d < 0.05) { dx = 1; dz = 0; d = 1; } I.moveX = dx / d; I.moveY = -dz / d; }
        step(1); if (t % 20 === 0) await nap(1); } I.moveX = I.moveY = 0; ok('walking out of the ring is safe', jumps >= 2 && P.health >= 29, { jumps, lost: 30 - P.health }); }
    P.maxHealth = P.health = 5;
    const slay = async (f) => { for (let i = 0; i < 60 && f.alive; i++) { tp(f.pos.x, f.pos.z + 0.9); P.facing = Math.PI; press('attack'); await run(0.45); } return !f.alive; };
    for (let i = 0; i < 3; i++) { const f = frogs()[0]; if (f) await slay(f); await run(1.3); }
    ok('three frogs calmed', q('oldfrog').step === 1, q('oldfrog'));

    // --- the elder frog
    await run(1); const boss = R.elite && R.elite.foe; ok('urn frog rises', boss && boss.kind === 'elite');
    tp(-26, 41.5); { const lvl = { dmg: 1 }; let hits = 0, t = 0, used = 0; const b0 = boss.hp, seen = new Set(); P.health = P.maxHealth; P.invuln = 0; P.state = 'free';
      for (; t < 150 * 30 && boss.alive; t++) { I.moveX = I.moveY = 0; seen.add(boss.state); const h = P.health, all = [boss, ...frogs()], dg = all.find((x) => x.ring.visible && Math.hypot(x.to.x - P.pos.x, x.to.z - P.pos.z) < x.blast + 0.4), dx = boss.pos.x - P.pos.x, dz = boss.pos.z - P.pos.z, d = Math.hypot(dx, dz);
        const small = frogs().find((f) => Math.hypot(f.pos.x - P.pos.x, f.pos.z - P.pos.z) < 1.5);
        if (dg && (dg.state === 'leap' || dg.t > 0.4)) { const ex = P.pos.x - dg.to.x, ez = P.pos.z - dg.to.z, e = Math.hypot(ex, ez) || 1; I.moveX = ex / e || 1; I.moveY = -ez / e; if (dg.state === 'leap' && P.state === 'free') I.pressedNow = new Set(['roll']); }
        else if (small && boss.state !== 'rest') { P.facing = Math.atan2(small.pos.x - P.pos.x, small.pos.z - P.pos.z); if (t % 5 === 0) I.pressedNow = new Set(['attack']); }
        else if (boss.state === 'rest') { if (d > 1.9) { I.moveX = dx / d; I.moveY = -dz / d; } else { P.facing = Math.atan2(dx, dz); if (t % 5 === 0) I.pressedNow = new Set(['attack']); } }
        else if (d < 3) { I.moveX = -dx / d; I.moveY = dz / d; } else if (d > 6) { I.moveX = dx / d; I.moveY = -dz / d; }
        step(1); if (P.health < h) hits++; if (P.health <= 2 && R.has('porridge')) { R.use('porridge'); used++; } if (P.health <= 0 || g.dying) break; if (t % 20 === 0) await nap(1); }
      I.moveX = I.moveY = 0; void lvl; ok('fair fight won', !boss.alive, { from: b0, sec: Math.round(t / 30), hitsTaken: hits, porridge: used, hp: P.health, embersLeft: R.has('ember'), states: [...seen].join(' ') }); }
    await run(2); await talkOut(); if (boss.alive) await slay(boss); await run(1.5);
    await chat('keeper'); ok('tassel', q('oldfrog').st === 2 && R.has('tassel') === 1 && P.dash === 1, q('oldfrog'));

    // --- dash thrust, wards
    { tp(-26, 40); P.state = 'free'; P.facing = 0; await run(0.6); const z = P.pos.z; I.moveY = -1; press('roll'); for (let i = 0; i < 6; i++) step(1); press('attack'); let dash = false; for (let i = 0; i < 24; i++) { step(1); dash = dash || P.dashing; } I.moveY = 0; ok('dash thrust out of a roll', dash && P.pos.z - z > 3, P.pos.z - z); await run(1); press('attack'); ok('a plain swing is not a dash', !P.dashing); await run(1); }
    { const n = R.has('ember'); P.health = 1; P.invuln = 0; P.state = 'free'; R.guardT = 9; R.shield = 0; g.damagePlayer(1, P.pos.x + 1, P.pos.z, 1); ok('ember catches the fall', P.health === 3 && !g.dying && R.has('ember') === n - 1, [P.health, n]); await run(1); }

    // --- the sixth stone and the hunt that never runs dry
    { const w = R.stones.find((x) => x.def.id === 'marsh'); ok('marsh waystone', await use(w.pos.x, w.pos.z, '唤醒路石')); R.s.quests.lamps = { st: 1, step: 0, n: 0, got: [] }; ok('it does not count for the five lamps', R.amount(R.def('lamps'), R.def('lamps').steps[0]) === 0); delete R.s.quests.lamps; }
    { R.s.quests.oldfrog = { st: 1, step: 0, n: 0, got: [] }; for (const f of frogs()) { await slay(f); } await run(2); R.s.quests.oldfrog.n = 0; tp(-14, 38); await run(6); ok('hunted foes return early', frogs().length > 0, frogs().length); R.s.quests.oldfrog = { st: 2, step: 2, n: 0, got: [] }; }
    g.syncHud(); tp(-14.2, 38); await run(2); g.checkpoint.copy(P.pos); g.save(); window.setTimeout = st;
    return { log, r: R.s };
  }).catch(async (e) => { console.log((await page.evaluate(() => window.__log.map((l) => JSON.stringify(l)))).join('\n')); throw e; });
  for (const [n, v, x] of out.log) check(n, v, x);

  await page.reload({ waitUntil: 'load' });
  await ready();
  await page.keyboard.press('Enter');
  await playing();
  await page.waitForFunction(() => window.__game.rpg.lamps.every((l) => l.k > 0.3), null, { timeout: 40000 }).catch(() => {});
  const r = await page.evaluate(() => ({ r: window.__game.rpg.s, dash: window.__game.player.dash, lit: window.__game.rpg.lamps.every((l) => l.k > 0.3), z: window.__game.zone, pos: window.__game.player.pos.toArray() }));
  const flat = (o) => JSON.stringify(o, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
  check('reload keeps everything', flat(r.r) === flat(out.r) && r.dash === 1 && r.lit && r.z === 'marsh', flat(r.r) === flat(out.r) ? [r.dash, r.lit, r.z, r.pos] : [r.r, out.r]);
  if (errors.length) { failed++; console.log('ERRORS:\n' + errors.join('\n')); }
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SIM FAILED', e); process.exit(1); });
