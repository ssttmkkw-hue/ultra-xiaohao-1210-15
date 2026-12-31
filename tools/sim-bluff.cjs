// Headless play-through of Windchime Bluff: the torn kite, the way up by the guide alone, the vanes, crows and the bell crow
// fought fairly, the narrow-escape cloak, bells, gliding down, the letter, data-driven small talk, save and reload.
// usage: node tools/sim-bluff.cjs [baseUrl]
require('./simkit.cjs').play({
  name: 'sim-bluff',
  scenario: async () => {
    const { g, R, P, I, ph, ok, step, press, run, nap, talkOut, tp, use, choose, chat, q, done, walk, foes, slay, flood, stand, intro, finish } = window.__kit;
    await intro();
    ok('objective text comes from the table', g.objectiveText().includes('长老'), g.objectiveText());
    await chat('elder'); ok('elder greets and the objective moves on', g.f.metElder && g.objectiveText().includes('0/3'), g.objectiveText());
    P.dew = 7; ok('dew is filled into the baker line', g.npcLines('baker').some((l) => l.text.includes('7 颗'))); P.dew = 0;
    ok('the ruins stay closed', !ph.walkable(0, -36) && !ph.walkable(20, -34)); ok('the bluff is open', ph.walkable(38, -34));

    // --- the child gives the quest even while the chicks are missing
    done('cargo', 'salve'); g.extras.s.chick = 1;
    await chat('child'); ok('kitefall taken', q('kitefall') && R.s.track === 'kitefall');
    for (let i = 0; i < 3; i++) { step(2); const t = R.target(); ok('kite piece ' + i, await use(t.x, t.z, '拾起残片')); }
    ok('pieces complete', q('kitefall').step === 1);

    // --- up the ramp following only the guide; invulnerable to foes on the way, not to walls
    tp(35.6, 5); P.maxHealth = P.health = 60; P.invuln = 0;
    const sec = await walk(() => R.route(R.target()), () => q('kitefall').step === 2, 45);
    ok('walked up by the guide alone', q('kitefall').step === 2, { sec: Math.round(sec), at: [P.pos.x, P.pos.z] });
    await talkOut(); P.maxHealth = P.health = 5; step(40); ok('zone is the bluff', g.zone === 'bluff', g.zone);
    { const near = flood(38, -28, 13, 20), bad = [...R.vanes.map((v) => ['vane', v.def.id, v.pos]), ...R.nodes.filter((n) => n.item === 'edel').map((n) => ['edel', '', n.pos]), ...R.glides.map((x) => ['glide', '', x.pos]), ['keeper', '', g.npcs.kitemaker.pos], ['stone', '', R.stones.find((s) => s.def.id === 'bluff').pos], ['meadow', '', { x: 36, z: -10 }]].filter((x) => !near(x[2], 4));
      ok('everything up here is reachable, and so is the way back', !bad.length, bad); ok('no way around into the ruins', !near({ x: 22, z: -34 }, 2)); }
    await chat('kitemaker'); ok('kitefall done', q('kitefall').st === 2 && R.has('bell') === 2);
    { R.s.track = 'main'; const t = R.route({ x: 0, z: 16 }); ok('the guide leads out over the ramp', Math.hypot(t.x - 37.4, t.z + 26.8) < 1 || Math.hypot(t.x - 36, t.z + 13.6) < 1, t); }

    // --- vanes
    await chat('kitemaker'); ok('vanes taken', q('vanes'));
    ok('no crows while the clue is being read', !foes('crow').length);
    let turns = 0;
    for (let i = 0; i < 12 && q('vanes').step === 0; i++) { step(2); const t = R.target(), v = R.vanes.find((x) => x.pos.x === t.x), r = await use(t.x, t.z, `转动风标 · ${v.def.name}`); if (!r) break; turns++; }
    ok('vanes aligned', q('vanes').step === 1, { turns }); await run(2); ok('arrows point the right way', R.vanes.every((v) => Math.abs(((v.shown % 4) + 4) % 4 - v.def.want) < 0.05 && v.k > 0.9), R.vanes.map((v) => [v.shown, v.def.want]));
    ok('a locked vane offers nothing', !stand(R.vanes[0].pos.x, R.vanes[0].pos.z, '转动风标 · 泉'));
    await chat('kitemaker'); ok('vanes done', q('vanes').st === 2 && R.has('edeltea') === 2 && R.has('edel') === 2);

    // --- crafting and the bell
    R.give([{ item: 'feather', n: 2 }]); await chat('kitemaker', '0'); ok('stove opens', g.ui.menu.isOpen); await choose('bell'); press('roll'); await nap(5); step(2); ok('bell made', R.has('bell') === 3 && R.has('feather') === 0);
    { tp(34, -29); for (const f of foes('crow')) f.pos.set(f.home.x, f.pos.y, f.home.z); const n = R.has('bell'); ok('a bell is not wasted', !R.use('bell') && R.has('bell') === n); }

    // --- crows: standing still hurts, a side-step does not
    await chat('kitemaker'); ok('bellcrow taken', q('bellcrow') && q('bellcrow').step === 0); step(3); ok('three crows arrive with the quest', foes('crow').length === 3);
    { tp(33.8, -38.2 + 5.5); await run(3); const safe = []; for (const [n, x, z] of [['launch', 43, -26.9], ['camp', 34.4, -28.2]]) { tp(x, z); P.health = P.maxHealth; await run(3); P.invuln = 0; const h = P.health; await run(7); safe.push([n, h - P.health, g.enemies.threat(6.5)]); } ok('camp and launch point stay safe', safe.every((s) => !s[1] && !s[2]), safe); }
    { const f = foes('crow')[0]; tp(f.home.x + 1, f.home.z + 3); P.maxHealth = P.health = 30; P.invuln = 0; await run(14); ok('standing still gets hit', P.health < 30, 30 - P.health); }
    { const f = foes('crow')[0]; tp(f.home.x + 1, f.home.z + 3); P.health = 30; P.invuln = 0; let dives = 0, last = '';
      for (let t = 0; t < 30 * 20; t++) { I.moveX = I.moveY = 0; const c = foes('crow').find((x) => x.lane.visible && x.covers(P.pos.x, P.pos.z, 0.5) && (x.state === 'dive' || x.t > 0.4)); if (f.state === 'dive' && last !== 'dive') dives++; last = f.state;
        if (c) { const side = (P.pos.x - c.from.x) * c.dir.y - (P.pos.z - c.from.z) * c.dir.x > 0 ? 1 : -1; I.moveX = c.dir.y * side; I.moveY = c.dir.x * side; }
        step(1); if (t % 20 === 0) await nap(1); }
      I.moveX = I.moveY = 0; ok('a side-step on foot is safe', dives >= 2 && P.health >= 29, { dives, lost: 30 - P.health }); }
    { const f = foes('crow')[0]; tp(f.pos.x + 1.6, f.pos.z); const h = f.hp, b = R.has('bell'); ok('the bell strikes around', R.use('bell') && f.hp === h - 2 && R.has('bell') === b - 1, [h, f.hp]); }
    P.maxHealth = P.health = 5;
    for (let i = 0; i < 3; i++) { const f = foes('crow')[0]; if (f) await slay(f); await run(1.2); }
    ok('three crows driven off', q('bellcrow').step === 1, q('bellcrow'));

    // --- the bell crow, fought the way the quest text says
    await run(1); const boss = R.elite && R.elite.foe; ok('bell crow appears', boss && boss.kind === 'elite');
    tp(38, -30.5); { let hits = 0, t = 0, used = 0, rests = 0, last = ''; const seen = new Set(), from = boss.hp; P.health = P.maxHealth; P.invuln = 0; P.state = 'free';
      for (; t < 150 * 30 && boss.alive; t++) { I.moveX = I.moveY = 0; seen.add(boss.state); if (boss.state === 'rest' && last !== 'rest') rests++; last = boss.state;
        const h = P.health, c = [boss, ...foes('crow')].find((x) => x.lane.visible && x.covers(P.pos.x, P.pos.z, 0.5) && (x.state === 'dive' || x.t > 0.42)), low = foes('crow').find((x) => x.state === 'rest' && Math.hypot(x.pos.x - P.pos.x, x.pos.z - P.pos.z) < 4), aim = boss.state === 'rest' ? boss : low;
        if (c) { const side = (P.pos.x - c.from.x) * c.dir.y - (P.pos.z - c.from.z) * c.dir.x > 0 ? 1 : -1; I.moveX = c.dir.y * side; I.moveY = c.dir.x * side; }
        else if (aim) { const dx = aim.pos.x - P.pos.x, dz = aim.pos.z - P.pos.z, d = Math.hypot(dx, dz); if (d > aim.radius + 1.1) { I.moveX = dx / d; I.moveY = -dz / d; } else { P.facing = Math.atan2(dx, dz); if (t % 5 === 0) I.pressedNow = new Set(['attack']); } }
        else { const dx = 38 - P.pos.x, dz = -34 - P.pos.z, d = Math.hypot(dx, dz); if (d > 4) { I.moveX = dx / d; I.moveY = -dz / d; } }
        step(1); if (P.health < h) hits++; if (P.health <= 2 && R.has('edeltea')) { R.use('edeltea'); used++; } if (P.health <= 0) break; if (t % 20 === 0) await nap(1); }
      I.moveX = I.moveY = 0; ok('fair fight won', !boss.alive, { from, sec: Math.round(t / 30), hitsTaken: hits, tea: used, openings: rests, hp: P.health, states: [...seen].join(' ') }); ok('the fight takes several openings', rests >= 3, rests); }
    await run(2); await talkOut(); if (boss.alive) await slay(boss); await run(1.5); for (const f of foes('crow')) await slay(f);
    ok('no glider before the report', !stand(43, -27.6, '乘鸢而下'));
    await chat('kitemaker'); ok('cloak', q('bellcrow').st === 2 && R.has('cloak') === 1, q('bellcrow'));

    // --- a roll through a blow charges the next strike, once
    { tp(38, -34); await run(1); P.state = 'free'; P.invuln = 0; press('roll'); step(3); const h = P.health; g.damagePlayer(1, P.pos.x + 1, P.pos.z, 1); ok('narrow escape', P.health === h && R.gustPower === 2, R.gustPower); await run(3.4); ok('it fades', R.gustPower === 0); await run(0.6);
      P.invuln = 0; P.state = 'free'; g.damagePlayer(1, P.pos.x + 1, P.pos.z, 1); ok('a plain hit is no escape', P.health < h && R.gustPower === 0, [h, P.health]); P.health = P.maxHealth; await run(1); }

    // --- waystone and glide
    { const w = R.stones.find((x) => x.def.id === 'bluff'); ok('bluff waystone', await use(w.pos.x, w.pos.z, '唤醒路石')); }
    for (const [id, x, z] of R.glides[0].def.to.map((t) => [t.id, ...t.at])) {
      ok('launch point ' + id, stand(43, -27.6, '乘鸢而下')); press('interact'); await nap(5); step(2); await choose(id); await nap(5);
      let top = 0; for (let i = 0; i < 400 && (P.aloft || g.busy); i++) { step(1); await nap(1); top = Math.max(top, P.pos.y); if (i === 5) g.save(); }
      await run(0.3); ok('landed at ' + id, !P.aloft && !g.busy && Math.hypot(P.pos.x - x, P.pos.z - z) < 3 && !ph.blocked(P.pos.x, P.pos.z, 0.25) && top > 6, [P.pos.x, P.pos.z, top]);
    }

    // --- the letter waits for the five lamps
    await chat('kitemaker'); ok('no letter before the lamps', !q('windletter')); done('oldthorn', 'lamps');
    await chat('kitemaker'); ok('letter taken', q('windletter')); await chat('merchant'); ok('Ahe reads it', q('windletter').step === 1 || q('windletter').step === 2);
    for (let i = 0; i < 4 && R.has('edel') < 3; i++) { step(2); const t = R.target(); await use(t.x, t.z, '采崖绒花'); } ok('flowers', R.has('edel') >= 3 && q('windletter').step === 2);
    await chat('kitemaker'); ok('letter done', q('windletter').st === 2 && R.has('edel') < 3);
    ok('people talk about it', g.npcLines('child')[0].text.includes('纸鸢') && g.npcLines('merchant')[0].text.includes('信'));
    ok('levels and talents match', R.level >= 1); R.s.xp = 350; ok('top level', R.level === 13); R.s.talents.reach = 2; ok('longer reach', Math.abs(R.reach - 1.2) < 1e-6);
    tp(37.4, -30); await run(1);
    return finish();
  },
  reloaded: () => {
    const g = window.__game;
    return [
      ['woke up on the bluff', g.zone === 'bluff', g.zone],
      ['vanes stay right', g.rpg.vanes.every((v) => v.dir % 4 === v.def.want), g.rpg.vanes.map((v) => v.dir)],
      ['cloak still works', g.rpg.passive('evade') === 2],
    ];
  },
});
