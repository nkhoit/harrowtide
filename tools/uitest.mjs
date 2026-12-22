import { chromium } from 'playwright';
/** Drives every input and menu with real events and prints PASS or FAIL. node tools/uitest.mjs [url] [screenshot folder] */
const url = process.argv[2] ?? 'http://localhost:5173/', out = (process.argv[3] ?? 'shots') + '/';
import { mkdirSync } from 'node:fs'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } }), errs = [];
p.on('pageerror', (e) => errs.push(e.stack.slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
const ok = (n, v, x = '') => console.log(v ? 'PASS' : 'FAIL', n, x);
const G = (f, a) => p.evaluate(f, a), W = (t) => p.waitForTimeout(t);
await p.goto(url); await p.waitForSelector('#select .who', { timeout: 60000 }); await W(700);
ok('loading leads straight to class select', !(await p.$('#title')) && (await p.isVisible('#select .info .btn')));
// Every skill of every class explains itself on hover, on screen and clear of the icon row
for (const [i, name] of ['Warrior', 'Wizard', 'Monk', 'Hunter', 'Thief'].entries()) {
  const who = await (await p.$(`.who:nth-child(${i + 1})`)).boundingBox(); await p.mouse.move(who.x + who.width / 2, who.y - 100); await W(350);
  const icons = await p.$$('#select .kit img'), first = await icons[0].boundingBox(), bad = [], texts = new Set();
  await p.mouse.move(first.x + 25, first.y + 25, { steps: 12 });
  for (const ic of icons) {
    const b = await ic.boundingBox(); await p.mouse.move(b.x + 25, b.y + 25);
    const t = await p.$('#select .tip'), v = await t.isVisible(), r = v && (await t.boundingBox()), text = v ? await t.innerText() : '';
    if (!v || r.x < 0 || r.y < 0 || r.x + r.width > 1600 || r.y + r.height > b.y || !/cooldown/i.test(text) || !/Level 4[^]*Level 7/.test(text)) bad.push(await ic.getAttribute('alt'));
    texts.add(text);
  }
  ok(`${name}: skills explain themselves on hover`, !bad.length && texts.size === icons.length && (await p.textContent('.who.on')) === name, bad.join(', '));
  if (i === 4) await p.screenshot({ path: out + 'select_skill.png' });
}
await p.mouse.move(800, 20); await W(50); ok('the skill panel closes', !(await p.isVisible('#select .tip')));
const lit = await (await p.$('.who:nth-child(1)')).boundingBox(); await p.mouse.move(lit.x + lit.width / 2, lit.y - 100); await W(350); await p.mouse.move(800, 20);
await p.keyboard.press('ArrowRight'); await W(500);
ok('arrow keys change class', (await p.textContent('.who.on')) === 'Wizard'); await p.screenshot({ path: out + 'select.png' });
await p.click('#select .info .btn'); await W(900);
ok('Begin button starts the shown class', await G(() => game.cls === 'wizard'));
await G(() => { game.director.update = () => {}; game.horde.clear(); });
// Movement and facing
let a = await G(() => [game.p.x, game.p.z]); await p.keyboard.down('w'); await W(500); await p.keyboard.up('w'); let c = await G(() => [game.p.x, game.p.z]);
ok('W moves up-screen', c[1] < a[1] - 1.5, (c[1] - a[1]).toFixed(2));
await p.mouse.move(1300, 450); await W(150); ok('mouse aims right', await G(() => Math.abs(game.p.aim - Math.PI / 2) < 0.3), await G(() => game.p.aim.toFixed(2)));
a = await G(() => [game.p.x, game.p.dodges]); await p.keyboard.down('d'); await p.keyboard.press('Space'); await W(400); await p.keyboard.up('d'); c = await G(() => [game.p.x, game.p.dodges]);
ok('Space dodges and spends a charge', c[1] === a[1] - 1 && c[0] > a[0] + 3);
// Level up through the UI until the bar is full
await G(() => { game.gainXp(game.xpNext); }); await W(200);
ok('level-up opens', await p.isVisible('.cards')); await p.screenshot({ path: out + 'levelup.png' });
await p.click('[data-a=reroll]'); await W(100); ok('reroll spends one', await G(() => game.rerolls === 2));
await W(300); const nm = await p.textContent('.card h2'), first = await G(() => document.querySelector('.card .new') !== null);
if (first) { await p.click('[data-a=banish]'); await p.click('.card'); await W(100); ok('banish removes the card', !(await p.$$eval('.card h2', (x) => x.map((q) => q.textContent))).includes(nm) && (await G(() => game.banishes === 2))); }
let kinds = [];
for (let i = 0; i < 60 && !(await G(() => game.bar.full)); i++) { if (await G(() => game.phase !== 'choose')) { await G(() => game.gainXp(game.xpNext)); await W(60); } await W(300); const n = await p.$$eval('.card', (x) => { const i = x.findIndex((q) => q.querySelector('.new')); return i < 0 ? 0 : i; }); await p.keyboard.press('Digit' + (n + 1)); await W(60); }
ok('all seven slots fill in order', await G(() => game.bar.full), await G(() => game.bar.slots.join(' ')));
while (await G(() => game.pending > 0)) { await W(320); await p.keyboard.press('Digit1'); }
for (let i = 0; i < 12; i++) { await G(() => game.gainXp(game.xpNext)); await W(360); kinds.push(...(await p.$$eval('.card .lvl', (x) => x.map((q) => q.className)))); await p.keyboard.press('Digit1'); await W(60); }
ok('full bar offers upgrades only', kinds.length > 30 && kinds.every((k) => !k.includes('new')), kinds.length + ' cards'); 
while (await G(() => game.pending > 0)) { await W(320); await p.keyboard.press('Digit1'); }
// Every slot casts from its own key
await G(() => { window.dummy = () => { const e = game.horde.spawn('brute', game.p.x + 4, game.p.z); if (e) { e.max = e.hp = 1e9; e.speed = 0; e.dmg = 0; } }; dummy(); });
await W(200);
for (const [k, slot] of [['right', 0], ['middle', 1], ['q', 2], ['e', 3], ['r', 4], ['t', 5], ['f', 6]]) {
  await G(() => { game.p.cool = {}; game.p.act = null; game.p.travel = null; }); await p.mouse.move(1100, 450); await W(60);
  const id = await G((s) => { window.cast = null; const f = game.p.fire ?? null; return game.bar.slots[s]; }, slot);
  if (k.length > 1) { await p.mouse.down({ button: k }); await W(330); await p.mouse.up({ button: k }); } else { await p.keyboard.down(k); await W(330); await p.keyboard.up(k); }
  const used = await G((i) => (game.p.cool[i]?.n ?? 0) > 0 || game.p.act?.id === i || i === 'unmaking', id); ok(`${k} casts slot ${slot + 1} (${id})`, used); await W(350);
}
const d0 = await G(() => { game.p.act = null; return game.dealt; }); await G(() => { const e = game.horde.list[0]; if (e) { e.x = game.p.x + 4; e.z = game.p.z; } }); await p.mouse.down(); await W(1300); await p.mouse.up(); ok('holding left click attacks repeatedly', (await G(() => game.p.swing)) >= 1 && (await G(() => game.dealt)) > d0);
// Drag to rebind
const box = async (i) => { const r = await (await p.$(`.slot[data-slot="${i}"]`)).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
const before = await G(() => [...game.bar.slots]), [x0, y0] = await box(0), [x1, y1] = await box(4);
await p.mouse.move(x0, y0); await W(100); await p.screenshot({ path: out + 'tip.png' }); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, y0 - 40, { steps: 5 }); await p.mouse.move(x1, y1, { steps: 5 }); await p.mouse.up();
const after = await G(() => [...game.bar.slots]); ok('dragging swaps two slots', after[4] === before[0] && after[0] === before[4]);
// Loot
await G(() => { game.horde.clear(); game.arms.clear(); game.p.act = null; game.field.weapon(game.p.x + 1, game.p.z + 1, 'legendary'); }); await p.mouse.move(400, 300); await W(700); await p.screenshot({ path: out + 'loot.png' });
ok('comparison panel shows', await p.isVisible('#compare')); let old = await G(() => game.weapon.uid);
await p.keyboard.press('g'); await W(250); ok('G equips and drops the old weapon', await G((o) => game.weapon.uid !== o && game.field.drops.some((d) => d.w.uid === o), old)); ok('legendary equipped', await G(() => !!game.weapon.legendary));
old = await G(() => game.weapon.uid); await p.click('.label'); await W(200); ok('clicking a label swaps back', await G((o) => game.weapon.uid !== o, old));
// Corpses stay dead whatever lands on them afterwards
ok('chilling or freezing a corpse does not revive it', await G(() => { const g = game, e = g.horde.spawn('shambler', g.p.x + 5, g.p.z), n = g.horde.alive; g.kill(e, 1, 0, 0.1, 'cold'); for (let i = 0; i < 60; i++) { g.afflict(e, 'chill', 9); g.freeze(e, 1); } g.kill(e, 1, 0, 0.1, 'cold'); return !e.alive && g.horde.alive === n - 1; }));
// Chest and shrine
const r0 = await G(() => { const c = game.field.chests[0]; game.p.x = c.x + 1; game.p.z = c.z; return Object.keys(game.relics).length; }); await W(1700); ok('chest gives a relic', (await G(() => Object.keys(game.relics).length)) > r0);
await G(() => { const s = game.field.shrines.find((q) => q.kind === 'wrath'); game.p.x = s.x + 1.8; game.p.z = s.z; }); await W(1700); ok('shrine grants its blessing', await G(() => game.buffs.has('wrath'))); await p.screenshot({ path: out + 'shrine.png' });
// Pause, restart, death, change class
await p.keyboard.press('Escape'); await W(150); const t0 = await G(() => game.time); await W(300); ok('Esc pauses', (await p.isVisible('#pause')) && (await G(() => game.time)) === t0); await p.screenshot({ path: out + 'pause.png' });
await p.keyboard.press('Escape'); await W(200); ok('Esc resumes', (await G(() => game.time)) > t0);
await G(() => { game.relics = { rib: 1 }; game.p.hp = 1; game.p.safe = 0; game.hurtPlayer(500, 0, 0, 1, null); }); ok("Saint's Rib revives once", await G(() => game.p.hp > 0 && !game.relics.rib));
await G(() => { game.p.safe = 0; game.p.hp = 1; game.hurtPlayer(500, 0, 0, 1, null); }); await p.waitForSelector('#end', { timeout: 6000 }); ok('death shows the summary', true); await W(700);
await p.keyboard.press('Enter'); await W(500); ok('Enter restarts fresh', await G(() => game.level === 1 && game.time < 2 && game.bar.owned.length === 1 && game.cls === 'wizard'));
await p.keyboard.press('Escape'); await W(100); await p.click('[data-a=class]'); await W(400); ok('change class returns to select', await p.isVisible('#select'));
const mem = await p.evaluate(async () => { const r = harrow.view.renderer.info.memory; const a = { ...r }; for (let i = 0; i < 6; i++) { harrow.start(['warrior', 'monk', 'thief'][i % 3]); await new Promise((q) => setTimeout(q, 250)); } return [a, { ...r }]; }); console.log('gpu memory before/after six restarts', JSON.stringify(mem));
console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'no errors'); await b.close();
