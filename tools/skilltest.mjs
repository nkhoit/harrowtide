/** Casts every skill at level 1 and 7, with each legendary that alters it, and with all of the class's legendaries at once, against dummies. Also swings every weapon twist. node tools/skilltest.mjs [url] */
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }), errs = [];
p.on('pageerror', (e) => errs.push(e.stack.slice(0, 300)));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto(process.argv[2] ?? 'http://localhost:5173/');
await p.waitForSelector('#select .who', { timeout: 60000 });
await p.mouse.move(900, 340);
let bad = 0;
for (const cls of ['warrior', 'wizard', 'monk', 'hunter', 'thief']) {
  const rows = await p.evaluate(async (cls) => {
    harrow.start(cls, 5);
    const g = game, step = g.update.bind(g), out = [];
    g.update = () => {}; g.director.update = () => {}; g.field.dropFrom = () => {}; g.gainXp = () => {};
    step(0.016);
    const wear = (powers, twist) => {
      g.gear = { weapon: { ...g.gear.weapon, damage: 100, affixes: [], legendary: undefined, twist } }; g.equip(g.gear.weapon);
      for (const l of powers) g.equip(l.slot === 'weapon' ? { ...g.gear.weapon, legendary: l } : { uid: 0, slot: l.slot, material: 'plate', rarity: 'legendary', ilvl: 1, name: l.name, affixes: [], base: { stat: 'luck', value: 1, text: '' }, legendary: l });
    };
    const run = (id, level, powers = [], twist) => {
      g.horde.clear(); g.arms.clear(); g.buffs.clear(); g.bells = [];
      const P = g.p; P.x = P.z = 0; P.act = P.travel = null; P.cool = {}; P.hp = P.max; P.safe = 0; P.veil = 0; P.sure = 0;
      wear(powers, twist); g.relics = {}; g.dealt = 0;
      g.bar.slots.fill(null); g.bar.slots[2] = id; g.bar.levels = id ? { [id]: level } : {};
      for (let i = 0; i < 14; i++) { const e = g.horde.spawn('shambler', 2.4 + (i % 5) * 1.1, (Math.floor(i / 5) - 1) * 1.2); e.max = e.hp = 5000; e.speed = 0; e.dmg = 0; }
      const k0 = g.kills;
      P.input.overUi = false; // class select was under the pointer
      P.input.down.set('Q', 1); P.input.down.set('LMB', 0);
      // Movement skills would otherwise carry the player away from the stationary dummies.
      for (let i = 0; i < 420; i++) { if (i % 60 === 0 && !P.travel) P.x = P.z = 0; step(1 / 60); }
      P.input.release();
      for (let i = 0; i < 60; i++) step(1 / 60);
      const nums = [P.x, P.z, P.hp, g.dealt, ...g.horde.list.flatMap((e) => [e.x, e.z, e.hp])];
      return { dealt: Math.round(g.dealt), kills: g.kills - k0, used: !!P.cool[id] || ['ironstorm', 'unmaking'].includes(id), finite: nums.every(Number.isFinite) };
    };
    const base = run(null, 1);
    for (const s of harrow.skills(cls)) {
      const a = run(s.id, 1), z = run(s.id, 7), leg = harrow.legendaries(cls).filter((l) => l.skill === s.id).map((l) => ({ name: l.name, ...run(s.id, 7, [l]) }));
      leg.push({ name: 'all four', ...run(s.id, 7, harrow.legendaries(cls)) });
      out.push({ id: s.id, a, z, leg });
    }
    const twists = harrow.twists.filter((t) => t.type === g.weapon.type).map((t) => ({ name: t.name, ...run(null, 1, [], t) }));
    return { base, out, twists };
  }, cls);
  console.log(`== ${cls}, weapon only: ${rows.base.dealt}`);
  for (const t of rows.twists) { const ok = t.finite && t.dealt > rows.base.dealt * 0.4 && t.dealt < rows.base.dealt * 5; if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', t.name.padEnd(13), t.dealt); }
  for (const r of rows.out) {
    const all = [r.a, r.z, ...r.leg], ok = all.every((x) => x.used && x.finite && x.dealt > 0) && r.z.dealt > r.a.dealt * 0.9;
    if (!ok) bad++;
    console.log(ok ? 'PASS' : 'FAIL', r.id.padEnd(11), 'L1', String(r.a.dealt).padStart(7), ' L7', String(r.z.dealt).padStart(7), r.leg.map((l) => `| ${l.name} ${l.dealt}`).join(' '));
  }
}
console.log(errs.length ? 'ERRORS\n' + [...new Set(errs)].join('\n') : 'no errors', '|', bad, 'failed');
await b.close();
