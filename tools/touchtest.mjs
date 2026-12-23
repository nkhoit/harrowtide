import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
/**
 * Plays every class on an emulated phone or tablet with real touch events, several fingers at once, and prints PASS or FAIL.
 * It also measures each screen: nothing cut off, nothing overlapping, buttons big enough for a thumb.
 * node tools/touchtest.mjs [url] [screenshot folder] [WxH[+notch] ...]
 */
const url = process.argv[2] ?? 'http://localhost:5173/', out = (process.argv[3] ?? 'shots') + '/', sizes = process.argv.length > 4 ? process.argv.slice(4) : ['667x320', '844x390+47', '1180x820'];
mkdirSync(out, { recursive: true });
const CLASSES = ['warrior', 'wizard', 'monk', 'hunter', 'thief'];
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = 0;

for (const size of sizes) {
  const [, W, H, notch] = /^(\d+)x(\d+)(?:\+(\d+))?$/.exec(size).map(Number), at = `${W}x${H}`;
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: H > 600 ? 2 : 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1' });
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p), errs = [];
  if (notch) await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: notch, leftMax: notch, right: notch, rightMax: notch, bottom: 21, bottomMax: 21, top: 0, topMax: 0 } });
  p.on('pageerror', (e) => errs.push(e.stack.slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 200)); });
  const ok = (n, v, x = '') => { if (!v) failed++; console.log(v ? 'PASS' : 'FAIL', at, n, x); };
  const G = (f, a) => p.evaluate(f, a), wait = (t) => p.waitForTimeout(t), shot = (n) => p.screenshot({ path: `${out}${at}_${n}.png` });

  // Fingers. A press or a move lists everything on the screen; a release lists only what lifts.
  const on = new Map(), send = (type, ids = [...on.keys()]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ids.map((id) => ({ id, x: on.get(id)[0], y: on.get(id)[1], radiusX: 11, radiusY: 11, force: 1 })) });
  const down = (id, x, y) => { on.set(id, [x, y]); return send('touchStart'); }, up = async (id) => { await send('touchEnd', [id]); on.delete(id); };
  const move = async (id, x, y, steps = 5) => { const [a, c] = on.get(id); for (let i = 1; i <= steps; i++) { on.set(id, [a + ((x - a) * i) / steps, c + ((y - c) * i) / steps]); await send('touchMove'); await wait(12); } };
  const tapAt = async (x, y, id = 5, ms = 45) => { await down(id, x, y); await wait(ms); await up(id); };
  const mid = async (sel) => { const r = await (await p.waitForSelector(sel, { timeout: 5000 })).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const tap = async (sel, id) => tapAt(...(await mid(sel)), id);
  const key = (id) => G((id) => { const e = document.querySelector(`.slot[data-slot="${game.bar.slots.indexOf(id)}"]`).getBoundingClientRect(); return [e.x + e.width / 2, e.y + e.height / 2]; }, id);
  const calm = () => G(() => { game.horde.clear(); game.arms.clear(); game.p.act = game.p.travel = null; game.p.cool = {}; game.p.dodges = 2; while (game.field.drops.length) game.field.remove(game.field.drops[0]); });

  /** Visible pieces of a screen: inside it, clear of each other, and thumb-sized where they are pressed. */
  const measure = async (name, pieces, buttons) => {
    await G(() => document.getAnimations().forEach((a) => a.effect.getComputedTiming().endTime < Infinity && a.finish()));
    const bad = await G(([pieces, buttons, notch]) => {
      const bad = [], box = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility({ opacityProperty: true })).map((e) => ({ s: s + (e.dataset.slot ?? ''), e, r: e.getBoundingClientRect() })), all = pieces.flatMap(box);
      for (const { s, r } of all) if (r.left < notch - 0.5 || r.top < -9 || r.right > innerWidth - notch + 0.5 || r.bottom > innerHeight + 0.5) bad.push(`${s} is cut off (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`);
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const [a, c] = [all[i], all[j]], round = (q) => getComputedStyle(q.e).borderRadius === '50%', gap = 1;
        const hit = round(a) && round(c) ? Math.hypot(a.r.x + a.r.width / 2 - c.r.x - c.r.width / 2, a.r.y + a.r.height / 2 - c.r.y - c.r.height / 2) < (a.r.width + c.r.width) / 2 - gap : a.r.left < c.r.right - gap && c.r.left < a.r.right - gap && a.r.top < c.r.bottom - gap && c.r.top < a.r.bottom - gap;
        if (hit && !a.e.contains(c.e) && !c.e.contains(a.e)) bad.push(`${a.s} overlaps ${c.s}`);
      }
      for (const { s, r } of buttons.flatMap(box)) if (Math.min(r.width, r.height) < 43.5) bad.push(`${s} is only ${Math.round(r.width)}x${Math.round(r.height)}`);
      const small = [...document.querySelectorAll('body *')].filter((e) => e.checkVisibility({ opacityProperty: true }) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) > 0 && parseFloat(getComputedStyle(e).fontSize) < 11);
      if (small.length) bad.push(`tiny text: ${small[0].textContent.slice(0, 20)}`);
      return bad;
    }, [pieces, buttons, notch || 0]);
    ok(`${name}: everything fits`, !bad.length, bad.slice(0, 4).join('; '));
  };

  await p.goto(url); await p.waitForSelector('#select .who', { timeout: 60000 }); await wait(900);
  ok('phones load the light files', await G(() => performance.getEntriesByType('resource').some((r) => r.name.includes('/phone/models/hero_monk')) && !performance.getEntriesByType('resource').some((r) => /[^e]\/models\/hero/.test(r.name))));

  for (const cls of CLASSES) {
    const n = CLASSES.indexOf(cls), say = (t) => `${cls}: ${t}`;
    // Class select
    const [hx, hy] = await mid(`.who:nth-child(${n + 1})`); await tapAt(hx, hy - 60); await wait(250);
    ok(say('a tap on the hero picks the class without starting'), (await p.textContent('.who.on')).toLowerCase() === cls && (await G(() => !document.querySelector('#select').hidden)));
    const icons = await p.$$('#select .kit img'), bad = [];
    for (const ic of icons) {
      const r = await ic.boundingBox(); await tapAt(r.x + r.width / 2, r.y + r.height / 2); await wait(60);
      const t = await p.$('#select .tip'), q = (await t.isVisible()) && (await t.boundingBox());
      if (!q || q.x < 0 || q.y < 0 || q.x + q.width > W || q.y + q.height > r.y || !/Level 7/.test(await t.innerText())) bad.push(await ic.getAttribute('alt'));
    }
    ok(say('a tap on each skill explains it'), !bad.length, bad.join(', ')); if (!n) await shot('skill');
    await tapAt(W / 2, 8); await wait(60); ok(say('a tap elsewhere closes the explanation'), !(await p.isVisible('#select .tip')));
    if (!n) { await shot('select'); await measure('class select', ['#select h1', '#select .info', '.full'], ['#select .btn', '#select .kit img']); }
    await tap('#select .info .btn'); await p.waitForFunction((c) => window.game?.cls === c, cls); await wait(400);
    await G(() => { game.director.update = () => {}; game.horde.clear(); });

    // Moving, and swinging without being asked
    const lx = (notch || 0) + 110, ly = H - 100, pos = () => G(() => [game.p.x, game.p.z]);
    for (const [dir, dx, dy, i, s] of [['right', 45, 0, 0, 1], ['up', 0, -45, 1, -1]]) { const a = await pos(); await down(1, lx, ly); await move(1, lx + dx, ly + dy); await wait(350); await up(1); const c = await pos(); ok(say(`the stick moves ${dir}`), (c[i] - a[i]) * s > 0.9, ((c[i] - a[i]) * s).toFixed(2)); }
    let a = await pos(); await wait(350); let c = await pos(); await wait(200); ok(say('letting go stops'), Math.hypot((await pos())[0] - c[0], (await pos())[1] - c[1]) < 0.05);
    await wait(300); ok(say('the weapon rests with nothing in reach'), await G(() => game.p.act === null));
    await G(() => { window.foe = (x, z, hp = 1e9) => { const e = game.horde.spawn('shambler', game.p.x + x, game.p.z + z); e.max = e.hp = hp; e.speed = 0; e.dmg = 0; return e; }; foe(1.9, 0.4); });
    const d0 = await G(() => game.dealt); await wait(1300); ok(say('the weapon attacks by itself'), (await G(() => game.dealt)) > d0);

    // Skills: tapped, dragged, held, and while the other thumb steers
    await calm(); const first = await G(() => game.bar.slots[0]);
    await G(() => { for (let i = 0; i < 6; i++) foe(-1.8 - (i % 3) * 0.5, (i - 3) * 0.45); foe(2.6, 0); });
    const cast = (id) => G((i) => (game.p.cool[i]?.n ?? 0) > 0 || game.p.act?.id === i || game.p.travel?.id === i, id);
    await G(() => { game.p.act = null; const s = game.p.input.onCast; game.p.input.onCast = (id) => { window.sent = game.p.aim; s(id); }; }); await tapAt(...(await key(first))); await wait(480);
    ok(say(`a tap casts ${first} at the crowd, not at the lone enemy`), await G(() => Math.sin(window.sent) < -0.5), await G(() => window.sent?.toFixed(2)));
    await calm(); await wait(700);
    // The bar as it is by the middle of a run, with an aimed skill among the buttons
    await G(() => { for (const s of harrow.skills(game.cls)) if (!game.bar.full && !game.bar.levels[s.id]) game.bar.take(s.id); game.ui.hotbar(); }); await wait(120);
    const thumbs = await G(() => [...document.querySelectorAll('.slot:not(.lmb):not(.self):not(.empty)')].length), auto = await G(() => document.querySelectorAll('.slot.self').length);
    ok(say('seven skills are shared between thumb and automatic'), thumbs + auto === 7 && thumbs >= 4, `${thumbs} buttons, ${auto} automatic`);
    await measure(say('hud'), ['#globe', '#clock', '#halt', '#map', '#dodge', '.slot:not(.lmb):not(.empty)'], ['#halt', '#dodge', '.slot:not(.lmb):not(.self):not(.empty)']);
    ok(say('no button covers the hero'), await G(() => { const v = game.hero.root.position.clone().setY(1).project(harrow.view.camera), x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight; return [...document.querySelectorAll('.slot:not(.lmb):not(.empty), #dodge')].every((e) => { const r = e.getBoundingClientRect(); return Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y) > r.width / 2 + innerHeight * 0.1; }); }));
    await calm(); let [bx, by] = await key(first); await G((i) => { game.p.act = null; game.p.cool[i] = { t: 0, n: 0 }; }, first);
    await down(2, bx, by); await move(2, bx - 5, by - 70); await wait(160);
    const waiting = !(await cast(first)); if (!n) await shot('aim');
    await up(2); await wait(480);
    ok(say('dragging aims, and the skill goes when the finger lifts'), waiting && (await G(() => Math.cos(window.sent) < -0.8)) && (await cast(first)), await G(() => window.sent.toFixed(2)));
    await calm(); await G(() => { window.n = 0; const s = game.p.input.onCast; game.p.input.onCast = (id) => { window.n++; s(id); }; foe(3, 0); }); await wait(600);
    await G((i) => { const u = game.update.bind(game); game.update = (dt) => { if (game.p.cool[i]) game.p.cool[i].t = Math.min(game.p.cool[i].t, 0.05); u(dt); }; window.n = 0; }, first);
    await down(2, ...(await key(first))); await wait(1900); const many = await G(() => window.n); await up(2); ok(say('holding repeats'), many >= 2, `${many} casts`);
    a = await pos(); await down(1, lx, ly); await move(1, lx, ly + 45); await wait(100); await G(() => { window.n = 0; game.p.dodges = 2; }); await tapAt(...(await key(first)), 2); await wait(500); await tap('#dodge', 3); await wait(420); c = await pos();
    ok(say('steering, casting and dodging at the same time'), c[1] - a[1] > 2.5 && (await G(() => window.n > 0 && game.p.dodges < 2)), `${(c[1] - a[1]).toFixed(1)} m`);

    // A level-up while the left thumb stays down
    await calm(); await G(() => { game.bar.slots.fill(null, 3); for (const k in game.bar.levels) if (!game.bar.slots.includes(k)) delete game.bar.levels[k]; game.ui.hotbar(); game.gainXp(game.xpNext - game.xp); }); await wait(700);
    ok(say('a level-up opens'), await p.isVisible('.cards')); if (!n) await shot('levelup');
    await measure(say('level-up'), ['#levelup h1', '#levelup .sub', '.card', '.row .btn'], ['.card', '.row .btn']);
    ok(say('no card spills its text'), await G(() => [...document.querySelectorAll('.card')].every((c) => { const r = c.getBoundingClientRect(); return [...c.children].every((e) => { const q = e.getBoundingClientRect(); return q.bottom < r.bottom - 8 && q.right < r.right - 8; }); })));
    await tap('[data-a=reroll]', 4); await wait(550); ok(say('reroll'), await G(() => game.rerolls === 2));
    await G(() => { while (!document.querySelector('.card .new')) game.ui.offers(game.makeOffers()); }); await wait(500);
    const kinds = await G(() => [...document.querySelectorAll('.card')].findIndex((q) => q.querySelector('.new'))), name = await p.textContent(`.card:nth-child(${kinds + 1}) h2`);
    await tap('[data-a=banish]', 4); await wait(60); await tap(`.card:nth-child(${kinds + 1})`, 4); await wait(550); ok(say('banish'), await G((q) => game.banishes === 2 && ![...document.querySelectorAll('.card h2')].some((h) => h.textContent === q), name));
    await tap('.card:nth-child(3)', 4); await wait(120); a = await pos(); await wait(400); c = await pos();
    ok(say('the choice is made, and the resting thumb still steers'), (await G(() => game.phase === 'play')) && c[1] - a[1] > 0.8, (c[1] - a[1]).toFixed(2)); await up(1);

    // Loot
    const drop = (slot, rarity, dx, dz) => G(([slot, rarity, dx, dz]) => game.field.item(game.p.x + dx, game.p.z + dz, rarity, slot), [slot, rarity, dx, dz]);
    await calm(); await drop('helmet', 'magic', 0.4, 0); await wait(700); ok(say('an empty slot fills by walking over the item'), await G(() => !!game.gear.helmet));
    await drop('helmet', 'rare', 1, 0.6); await wait(600); const worn = await G(() => game.gear.helmet.uid); if (!n) await shot('loot');
    await measure(say('comparison'), ['#compare', '#globe', '#clock', '#halt', '#map', '#dodge', '.slot:not(.lmb):not(.empty)'], []);
    await tap('#compare'); await wait(150); const now = await G(() => game.gear.helmet.uid); ok(say('a tap on the comparison swaps'), now !== worn);
    await calm(); await drop('helmet', 'rare', 4.2, -1); await wait(500); await tap('.label'); await wait(150); ok(say('a tap on an item\u2019s name swaps'), (await G(() => game.gear.helmet.uid)) !== now);

    // Pause, with a thumb still on the stick
    await G(() => { for (const s of ['body', 'gloves', 'boots', 'amulet', 'ring', 'weapon']) { game.field.item(game.p.x, game.p.z, 'rare', s); game.field.take(game.field.drops.at(-1)); } while (game.field.drops.length) game.field.remove(game.field.drops[0]); for (let i = 0; i < 5; i++) game.field.relicAt(game.p.x, game.p.z); for (const s of harrow.skills(game.cls)) if (!game.bar.full && !game.bar.levels[s.id]) game.bar.take(s.id); game.ui.hotbar(); }); await wait(900);
    await down(1, lx, ly); await tap('#halt', 2); await wait(150); const t0 = await G(() => game.time); await wait(200); ok(say('the pause button pauses'), (await p.isVisible('#pause')) && (await G(() => game.time)) === t0); await up(1);
    const tabs = H < 561 ? ['skills', 'gears', 'totals', 'config'] : [null];
    for (const t of tabs) { if (t) await tap(`.tabs [data-tab=${t}]`); await wait(80); if (!n) await shot('pause' + (t ? '_' + t : '')); await measure(say(`pause${t ? ' ' + t : ''}`), ['.tabs .btn', '#pause .acts .btn', '#pause h1'], ['.tabs .btn', '#pause .btn']); ok(say(`pause${t ? ' ' + t : ''}: nothing runs off the side`), await G(() => [...document.querySelectorAll('.sheet > section, #pause .config')].filter((s) => s.checkVisibility()).every((s) => s.scrollWidth <= s.clientWidth + 1))); }
    if (tabs[0]) await tap('.tabs [data-tab=skills]'); await wait(80);
    const was = await G(() => [...game.bar.slots]), [ax, ay] = await mid('.skill[data-slot="0"] img.ic'), [ex, ey] = await mid('.skill[data-slot="1"]');
    await down(2, ax, ay); await move(2, ex, ey, 8); await up(2); await wait(80); const is = await G(() => [...game.bar.slots]); ok(say('dragging a skill\u2019s picture changes its place'), is[1] === was[0] && is[0] === was[1]);
    const mode = await p.innerText('.skill[data-slot="0"] .auto'), count = await G(() => document.querySelectorAll('#hud .slot.self').length); await tap('.skill[data-slot="0"] .auto'); await wait(80);
    ok(say('a skill switches between a button and automatic'), (await p.innerText('.skill[data-slot="0"] .auto')) !== mode && (await G(() => document.querySelectorAll('#hud .slot.self').length)) !== count, `was ${mode}`); await tap('.skill[data-slot="0"] .auto');
    const y0 = await G(() => document.querySelector('.sheet .skills').scrollTop), [sx, sy] = await mid('.skill[data-slot="1"] p'); await down(2, sx, sy); await move(2, sx, sy - 90, 10); await wait(120); await up(2); await wait(120);
    ok(say('the list scrolls under a finger'), await G((y) => { const s = document.querySelector('.sheet .skills'); return s.scrollHeight <= s.clientHeight + 1 || s.scrollTop > y; }, y0));
    await tap('[data-a=resume]'); await wait(250); ok(say('resume'), !(await p.isVisible('#pause')) && (await G(() => game.time)) > t0);

    // Automatic skills, and a boss fought with the stick alone
    await G(() => { localStorage.setItem('was', localStorage.getItem('harrowtide')); }); await calm();
    await G(() => { window.used = new Set(); const s = game.p.input.onCast; game.p.input.onCast = (id) => { used.add(id); s(id); }; for (let i = 0; i < 14; i++) foe(Math.sin(i) * 2.4, Math.cos(i) * 2.4); game.p.hp = game.p.max * 0.52; }); const selfs = await G(() => [...document.querySelectorAll('#hud .slot.self')].map((e) => game.bar.slots[+e.dataset.slot])); await wait(3600);
    ok(say('automatic skills cast by themselves'), await G((s) => s.every((i) => used.has(i)), selfs), selfs.join(', '));
    await calm(); await G(() => { game.hurtPlayer = () => {}; const e = game.horde.spawn('warden', game.p.x + 5, game.p.z); e.hp = e.max = game.weapon.damage * 30; }); await wait(500); if (!n) await shot('boss');
    await drop('helmet', 'rare', 1, 0.6); await wait(500);
    await measure(say('boss, with loot underfoot'), ['#compare', '#globe', '#clock', '#halt', '#map', '#boss', '#dodge', '.slot:not(.lmb):not(.empty)'], []);
    for (let i = 0; i < 40 && (await G(() => game.horde.bosses.length > 0)); i++) {
      const [dx, dz] = await G(() => { const e = game.horde.bosses[0] ?? game.p, l = Math.hypot(e.x - game.p.x, e.z - game.p.z) || 1; return l > 2.6 ? [(e.x - game.p.x) / l, (e.z - game.p.z) / l] : [0, 0]; });
      if (!on.has(1)) await down(1, lx, ly); await move(1, lx + dx * 50, ly + dz * 50, 2); const s = await G(() => document.querySelector('.slot:not(.lmb):not(.self):not(.empty):not(.off)')?.dataset.slot); if (s) await tapAt(...(await mid(`.slot[data-slot="${s}"]`)), 2); await wait(250);
    }
    await up(1); ok(say('a boss dies to thumbs'), await G(() => !game.horde.bosses.length)); await wait(900);

    // The end, and again
    for (let i = 0; i < 30 && (await G(() => game.phase === 'choose' || game.pending > 0)); i++) { await wait(480); if (await p.isVisible('.card')) await tap('.card:nth-child(1)'); }
    await G(() => { delete game.hurtPlayer; game.relics = {}; game.p.safe = 0; game.p.hp = 1; game.hurtPlayer(9999, 0, 0, 1, null); }); await p.waitForSelector('#end', { timeout: 9000 }); await wait(900); if (!n) await shot('end');
    await measure(say('summary'), ['#end h1', '#end .say', '#end .stats', '#end .build', '#end .btn'], ['#end .btn']);
    await tap('#end [data-a=again]'); await wait(500); ok(say('again starts a fresh run'), await G((c) => game.cls === c && game.time < 2 && game.level === 1, cls));
    await tap('#halt'); await wait(120); if (H < 561) { await tap('.tabs [data-tab=config]'); await wait(80); await tap('.more [data-a=class]'); } else await tap('.top [data-a=class]'); await wait(500); ok(say('back to class select'), await p.isVisible('#select'));
  }

  // The page itself stays put
  await tap('#select .info .btn'); await wait(500);
  await down(1, W * 0.3, H * 0.5); await down(2, W * 0.42, H * 0.5); await move(1, W * 0.1, H * 0.5); await up(1); await up(2); await tapAt(W * 0.4, H * 0.6); await tapAt(W * 0.4, H * 0.6);
  ok('pinching and double taps do not zoom or scroll', await G(() => visualViewport.scale === 1 && scrollX === 0 && scrollY === 0 && !getSelection().toString()));
  await p.setViewportSize({ width: H, height: W }); await wait(500); ok('held upright, it pauses and asks to be turned', (await p.isVisible('#rotate')) && (await p.isVisible('#pause'))); await shot('rotate');
  await p.setViewportSize({ width: W, height: H }); await wait(600); ok('turned back, the picture fits again', await G(() => harrow.view.renderer.domElement.clientWidth === innerWidth && getComputedStyle(document.querySelector('#rotate')).display === 'none'));
  await G(() => harrow.view.renderer.getContext().getExtension('WEBGL_lose_context').loseContext()); await wait(300); ok('losing the graphics context offers a reload', await p.isVisible('#lost .btn')); await shot('lost');
  const lost = errs.filter((e) => !/Context Lost/i.test(e)); ok('no errors', !lost.length, lost.slice(0, 3).join(' | '));

  // Diagnostics after a visit that never said goodbye
  await p.close(); const q = await ctx.newPage();
  await q.addInitScript(() => localStorage.setItem('harrowtide_run', JSON.stringify({ cls: 'monk', time: 272, hidden: false, at: Date.now() - 6e4, build: 'abc1234' }))); await q.goto(url + '?diag'); await q.waitForSelector('#select .who', { timeout: 60000 }); await q.waitForTimeout(2600); const text = await q.innerText('#diag');
  ok('diagnostics tell the whole story', ['iPhone', 'Safari 26.1', 'per second', 'MB on the GPU', 'monk at 4:32, on screen', 'context was lost'].every((s) => text.includes(s)), text.replace(/\n/g, ' ')); await q.screenshot({ path: `${out}${at}_diag.png` });
  await ctx.close();
}
await b.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exitCode = failed ? 1 : 0;
