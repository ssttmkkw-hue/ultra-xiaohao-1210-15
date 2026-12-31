// Headless logic test: drives Game.update() directly (no rendering) to check reachability and the whole quest flow.
// usage: node tools/sim.cjs [baseUrl]
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2] || 'http://127.0.0.1:5174/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack || e).slice(0, 600)));
  await page.goto(base + '?auto=1&q=low' + (process.env.QUICK ? '&quick=1' : ''), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
  const out = await page.evaluate(async () => {
    const g = window.__game;
    g.manual = true;
    const log = [];
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const P = g.player, I = g.input, ph = g.physics;
    const step = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { g.time += dt; g.update(dt); I.pressedNow = new Set(); } };
    const press = (a) => { I.pressedNow = new Set([a]); };
    /** advance sim time while yielding real time so DOM timeouts fire */
    const run = async (sec, each) => { const n = Math.ceil(sec * 30); for (let i = 0; i < n; i++) { if (each) each(i); step(1); if (i % 6 === 5) await sleep(12); } };
    const skipDialog = async (max = 40) => { for (let i = 0; i < max && (g.ui.dialogActive || g.busy); i++) { press('interact'); step(1); await run(0.25); } };
    const tp = (x, z) => { P.teleport(x, z); step(2); };

    // ---------- 1. reachability flood fill from the start
    const flood = () => {
      const R = 0.5, seen = new Set(), key = (i, j) => i * 4096 + j;
      const q = [[Math.round(P.pos.x / R), Math.round(P.pos.z / R)]];
      seen.add(key(q[0][0] + 2000, q[0][1] + 2000));
      while (q.length) {
        const [i, j] = q.pop();
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = i + di, nj = j + dj, k = key(ni + 2000, nj + 2000);
          if (seen.has(k)) continue;
          const x = ni * R, z = nj * R;
          if (!ph.walkable(x, z) || ph.blocked(x, z, 0.3)) continue;
          seen.add(k);
          q.push([ni, nj]);
        }
      }
      return (x, z) => { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (seen.has(key(Math.round(x / R) + a + 2000, Math.round(z / R) + b + 2000))) return true; return false; };
    };
    const W = g.world, S = W.spots;
    const targets = {
      plaza: [0, 16], elder: [S.elder.x, S.elder.z + 1], bakery: [S.bakeryDoor.x, S.bakeryDoor.z + 0.8], workshop: [S.workshopDoor.x, S.workshopDoor.z + 0.8], millDoor: [S.millDoor.x, S.millDoor.z + 0.8],
      elderDoor: [S.elderDoor.x, S.elderDoor.z + 0.8], pierEnd: [S.pierEnd.x - 0.6, S.pierEnd.z - 0.4], bridgeEast: [27, 12.4], meadow: [36, 6], fallsChest: [g.chests[2].front.x, g.chests[2].front.z],
      islandChest: [g.chests[0].front.x, g.chests[0].front.z], groveChest: [g.chests[1].front.x, g.chests[1].front.z], forestPed: [W.pedestals.forest.pos.x, W.pedestals.forest.pos.z + 1.2],
      statue: [W.statue.pos.x, W.statue.pos.z + 2.2], gateFront: [W.gate.pos.x - 0.6, W.gate.pos.z + 2.2], court: [S.court.x, S.court.z + 3], puzzle: [W.puzzle.origin.x + 3.6, W.puzzle.origin.y - 1.2], spring: [W.spring.pos.x, W.spring.pos.z + 4.3],
    };
    let reach = flood();
    const r1 = {};
    for (const k in targets) r1[k] = reach(...targets[k]);
    log.push(['reach(gate closed)', r1]);
    g.f.gateOpen = true; W.gate.door.enabled = false;
    reach = flood();
    const r2 = {};
    for (const k of ['court', 'puzzle', 'spring']) r2[k] = reach(...targets[k]);
    log.push(['reach(gate open)', r2]);
    g.f.gateOpen = false; W.gate.door.enabled = true;
    for (const n of Object.values(g.npcs)) if (ph.blocked(n.pos.x, n.pos.z + 0.9, 0.3) && ph.blocked(n.pos.x + 0.9, n.pos.z, 0.3) && ph.blocked(n.pos.x - 0.9, n.pos.z, 0.3)) log.push(['npc boxed in', n.name]);

    if (location.search.includes('quick')) { g.f.metElder = true; g.f.runes = [true, true, true]; g.f.gateOpen = true; W.gate.door.enabled = false; g.f.guardianAwake = true; g.guardian.wake(); await run(3); g.guardian.hp = 1; g.guardian.state = 'stagger'; g.guardian.hit(5, 0, 0); await run(4); log.push(['quick: guardianDead', g.f.guardianDead]); }
    else {
    // ---------- 2. walk north along the road
    const z0 = P.pos.z;
    await run(4, () => { I.moveX = 0; I.moveY = 1; });
    I.moveY = 0;
    log.push(['walked north', +(z0 - P.pos.z).toFixed(2), 'speed', +P.speed.toFixed(2)]);

    // ---------- 3. elder
    tp(S.elder.x + 0.2, S.elder.z + 1.3);
    let it = g.findInteract();
    log.push(['interact near elder', it && it.label]);
    press('interact'); step(1);
    await skipDialog();
    log.push(['metElder', g.f.metElder, 'objective', g.ui.objectiveEl.textContent]);

    // ---------- 4. combat with the grove guard
    const guard = g.groveGuard;
    for (const foe of guard) {
      let tries = 0;
      while (foe.alive && tries++ < 40) {
        tp(foe.pos.x, foe.pos.z + 1.1);
        P.facing = Math.PI; P.invuln = 5;
        press('attack'); step(1);
        await run(0.5);
      }
    }
    await run(1.5);
    log.push(['guards dead', guard.every((x) => !x.alive), 'forestShown', g.f.forestShown, 'hp', P.health]);
    const fp = W.pedestals.forest.pos;
    tp(fp.x, fp.z + 1.3);
    it = g.findInteract();
    log.push(['at forest pedestal', it && it.label]);
    press('interact'); step(1);
    await run(4.5); await sleep(3200); await run(0.5);
    log.push(['runes', g.f.runes.slice(), 'busy', g.busy]);

    // ---------- 5. island chest (water rune)
    const c0 = g.chests[0];
    tp(c0.front.x, c0.front.z);
    it = g.findInteract();
    log.push(['at island chest', it && it.label]);
    press('interact'); step(1);
    await run(5.5); await sleep(3200); await run(0.5);
    log.push(['runes', g.f.runes.slice(), 'busy', g.busy]);

    // ---------- 6. gate
    tp(W.gate.pos.x - 0.7, W.gate.pos.z + 2.4);
    it = g.findInteract();
    log.push(['at gate', it && it.label]);
    press('interact'); step(1);
    await run(8.5);
    log.push(['gateOpen', g.f.gateOpen, 'busy', g.busy]);
    // walk through
    const gz = P.pos.z;
    await run(3.2, () => { I.moveX = 0.3; I.moveY = 1; });
    I.moveX = I.moveY = 0;
    log.push(['walked through gate', +(gz - P.pos.z).toFixed(2), 'pos', [+P.pos.x.toFixed(1), +P.pos.z.toFixed(1)]]);

    // ---------- 7. puzzle: push block A east then north x2; block B west then south x2
    const pz = W.puzzle, cell = pz.cell, o = pz.origin;
    const pushFrom = async (cx, cz, dx, dz) => {
      tp(o.x + (cx - dx * 0.78) * cell, o.y + (cz - dz * 0.78) * cell);
      await run(1.4, () => { I.moveX = dx; I.moveY = -dz; P.invuln = 1; }); // a thornling roams nearby and the script does not fight back here
      I.moveX = I.moveY = 0;
      await run(0.6);
    };
    await pushFrom(-2, 1, 1, 0);
    await pushFrom(-1, 1, 0, -1);
    await pushFrom(-1, 0, 0, -1);
    await pushFrom(2, -1, -1, 0);
    await pushFrom(1, -1, 0, 1);
    await pushFrom(1, 0, 0, 1);
    await run(4);
    log.push(['blocks', g.blocks.blocks.map((b) => b.cell.join(',')), 'solved', g.blocks.solved, 'busy', g.busy]);
    const spd = W.pedestals.stone.pos;
    tp(spd.x + 1.3, spd.z + 0.4);
    it = g.findInteract();
    log.push(['at stone pedestal', it && it.label]);
    press('interact'); step(1);
    await run(4.5); await sleep(3200); await run(0.5);
    log.push(['runes', g.f.runes.slice(), 'objective', g.ui.objectiveEl.textContent]);

    // ---------- 8. guardian
    log.push(['pre-guardian busy', g.busy, 'hp', P.health, 'dying', g.dying]);
    tp(S.guardian.x, S.guardian.z + 5.5);
    await run(5.5);
    const G = g.guardian;
    log.push(['guardian awake', g.f.guardianAwake, G.state, 'busy', g.busy]);
    let seenStates = new Set(), hurtCount = 0, hp0 = P.health;
    for (let i = 0; i < 1500 && G.state !== 'die'; i++) {
      seenStates.add(G.state);
      if (G.vulnerable) { tp(G.pos.x, G.pos.z + 1.5); P.facing = Math.PI; press('attack'); step(1); await run(0.3); }
      else { if (i % 30 === 0) tp(G.pos.x + 1.2, G.pos.z + 2.0); await run(0.2); }
      if (P.health < hp0) { hurtCount++; hp0 = P.health; }
      if (P.health <= 1) { P.health = P.maxHealth; hp0 = P.health; }
    }
    log.push(['guardian', G.state, 'hp', G.hp, 'states', [...seenStates].join(' '), 'hero hits taken', hurtCount]);
    await run(4);
    log.push(['guardianDead', g.f.guardianDead, 'objective', g.ui.objectiveEl.textContent]);

    }
    // ---------- 9. restore
    tp(W.spring.pos.x + 0.5, W.spring.pos.z + 4.1);
    it = g.findInteract();
    log.push(['at spring', it && it.label]);
    press('interact'); step(1);
    for (let i = 0; i < 60 && !g.f.restored; i++) { await run(1); await sleep(120); if (i % 6 === 0) log.push(['  t', i, 'busy', g.busy, 'pos', [+P.pos.x.toFixed(2), +P.pos.z.toFixed(2)], 'timers', g.timers.length, 'state', P.state, 'walkTo', !!P.walkTo]); }
    log.push(['restored', g.f.restored, 'restore', +g.restore.toFixed(2)]);
    await run(2); await sleep(2800);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
    await run(1.5);
    log.push(['after ending: busy', g.busy, 'locked', P.locked, 'objective', g.ui.objectiveEl.textContent]);
    return log;
  });
  for (const l of out) console.log(JSON.stringify(l));
  if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})().catch((e) => { console.error('SIM FAILED', e); process.exit(1); });
