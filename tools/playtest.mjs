/**
 * Plays the game in a real browser with real keyboard and mouse events, for smoke tests and balance.
 *
 *   node tools/playtest.mjs --class warrior --seconds 60 --shots 10,30,60 --out shots
 *   --url http://localhost:5173/   --speed 4 (steps the simulation faster)   --at 480 (jump to a time, with a plausible build)
 *   --headed   --video   --god   --size 1920x1080
 *   --trace run.json (level, experience and boss health through the run, and when each level-up screen opened)
 *   --touch (an emulated phone played with two thumbs; the size defaults to 844x390)
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]; };
const cls = arg('class', 'warrior'), seconds = +arg('seconds', 60), out = arg('out', 'shots'), url = arg('url', 'http://localhost:5173/'), speed = +arg('speed', 1), at = +arg('at', 0);
const touch = arg('touch', false), [W, H] = arg('size', touch ? '844x390' : '1920x1080').split('x').map(Number);
const shots = String(arg('shots', '')).split(',').filter(Boolean).map(Number);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: !arg('headed', false), args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, ...(touch ? { deviceScaleFactor: 3, isMobile: true, hasTouch: true } : {}) });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text().slice(0, 400)}`); });
page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack ?? e.message).slice(0, 700)));

const t0 = Date.now();
await page.goto(url);
await page.waitForSelector('#select .who', { timeout: 90000 });
console.log('loaded in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await page.waitForTimeout(900);
const spot = await page.evaluate((c) => { const n = [...document.querySelectorAll('#select .who')].find((e) => e.textContent.toLowerCase() === c); const b = n.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y - 120 }; }, cls);
// Two thumbs: one stays on the stick, the other taps.
const cdp = touch ? await page.context().newCDPSession(page) : null, fingers = new Map();
const finger = async (type, id, x, y) => { if (type !== 'touchEnd') fingers.set(id, { id, x, y }); await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [fingers.get(id)] : [...fingers.values()] }); if (type === 'touchEnd') fingers.delete(id); };
const tap = async (sel) => { const r = await page.evaluate((s) => { const e = [...document.querySelectorAll(s)].filter((q) => q.checkVisibility()), b = e[Math.floor(Math.random() * e.length)]?.getBoundingClientRect(); return b && [b.x + b.width / 2, b.y + b.height / 2]; }, sel); if (!r) return; await finger('touchStart', 2, ...r); await page.waitForTimeout(40); await finger('touchEnd', 2); };
if (touch) { await page.touchscreen.tap(spot.x, spot.y + 50); await page.waitForTimeout(300); await tap('#select .info .btn'); }
else await page.mouse.move(spot.x, spot.y);
await page.waitForTimeout(700);
if (arg('title', false)) await page.screenshot({ path: `${out}/select_${cls}.png` });
if (!touch) await page.mouse.click(spot.x, spot.y);
await page.waitForFunction(() => window.game);

if (at) await page.evaluate((t) => {
  // Fast-forward: hand out the levels, gear and relics a normal run would have by now.
  const g = window.game;
  g.time = t; g.director.surge = 99;
  while (g.director.bossIndex < 3 && [240, 480, 720][g.director.bossIndex] < t) g.director.bossIndex++;
  const levels = Math.round((t / 60) * 3.1);
  for (let i = 0; i < levels; i++) { g.level++; g.pending++; const o = g.makeOffers(); g.choose(o[Math.floor(Math.random() * o.length)]); }
  for (let i = 0; i < t / 60; i++) g.field.relicAt(0, 3);
  for (const slot of ['weapon', 'helmet', 'body', 'gloves', 'boots', 'amulet', 'ring']) { g.field.item(0, 2, t > 200 ? 'rare' : 'magic', slot); g.field.take(g.field.drops.at(-1)); }
  for (let i = 0; i < Math.floor(t / 240); i++) { g.field.item(0, 2, 'legendary'); g.field.take(g.field.drops.at(-1)); }
  while (g.field.drops.length) g.field.remove(g.field.drops[0]);
}, at);
if (arg('god', false)) await page.evaluate(() => { window.god = true; });
if (speed > 1) await page.evaluate((k) => { const g = window.game, u = g.update.bind(g); g.update = (dt) => { for (let i = 0; i < k && g.phase !== 'choose'; i++) u(Math.min(dt, 1 / 40)); }; }, speed);
if (arg('video', false)) await page.evaluate(() => {
  const s = document.getElementById('view').captureStream(60), d = window.harrow.stream();
  if (d) for (const t of d.getAudioTracks()) s.addTrack(t);
  const r = (window.rec = new MediaRecorder(s, { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 14e6 }));
  window.chunks = []; r.ondataavailable = (e) => window.chunks.push(e.data); r.start(500);
});

const held = new Set();
const key = async (k, on) => { if (on === held.has(k)) return; on ? held.add(k) : held.delete(k); await (on ? page.keyboard.down(k) : page.keyboard.up(k)); };
const btn = async (b, on) => { if (on === held.has(b)) return; on ? held.add(b) : held.delete(b); await (on ? page.mouse.down({ button: b }) : page.mouse.up({ button: b })); };
const log = [], fps = [];
const trace = { cls, speed, touch: !!touch, points: [], picks: [], full: null };
let next = 0, lastLog = 0, ended = null, picks = 0;
const start = Date.now();

for (;;) {
  const s = await page.evaluate(() => {
    const g = window.game, p = g.p;
    if (window.god) p.hp = p.max;
    const near = g.horde.near(p.x, p.z, 11, []).filter((e) => e.alive), R = (g.cls === 'wizard' || g.cls === 'hunter' ? 6 : 1.9) + (p.hp < p.max * 0.5 ? 3 : 0);
    let fx = 0, fz = 0, best = null, bd = 1e9;
    for (const e of near) { const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz) || 1; if (d < R + 3) { const w = (R + 3 - d) / d; fx += dx * w; fz += dz * w; } const v = d - (e.elite || e.boss ? 3 : 0); if (v < bd) { bd = v; best = e; } }
    for (const f of g.arms.foes) { const dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz); if (d < 3) { fx += (-f.vz / 7) * 2; fz += (f.vx / 7) * 2; } }
    // Wander toward something worth having.
    const wants = (d) => { const c = d.cmp; return !g.gear[d.i.slot] || (!c.loses && (c.gains || c.verdict === 'upgrade' || (c.verdict === 'trade' && c.damage + c.survival > 0))); };
    const goals = [...g.field.drops.filter((d) => !d.tried && wants(d)).map((d) => ({ x: d.x, z: d.z, w: 0.2 })), ...g.field.chests.map((c) => ({ ...c, w: 1 })), ...g.field.shrines.filter((q) => !q.used).map((c) => ({ x: c.x, z: c.z, w: 1.1 })), ...g.field.gems.filter((q) => q.kind !== 'life' || p.hp < p.max * 0.7).map((c) => ({ x: c.x, z: c.z, w: 0.35 }))];
    let goal = null, gd = 1e9;
    for (const q of goals) { const d = Math.hypot(q.x - p.x, q.z - p.z) * q.w; if (d < gd) { gd = d; goal = q; } }
    if (goal) { const d = Math.hypot(goal.x - p.x, goal.z - p.z) || 1, w = d < 2 ? 0.25 : 1.15; fx += ((goal.x - p.x) / d) * w; fz += ((goal.z - p.z) / d) * w; }
    const c = Math.hypot(p.x, p.z); if (c > 66) { fx -= (p.x / c) * 3; fz -= (p.z / c) * 3; }
    let sx = innerWidth / 2 + 200, sy = innerHeight / 2;
    if (best) { const v = p.hero.tip.clone().set(best.x, 0.6, best.z).project(g.view.camera); sx = (v.x * 0.5 + 0.5) * innerWidth; sy = (-v.y * 0.5 + 0.5) * innerHeight; }
    const d = g.field.near; let take = false;
    if (d && !d.tried) { take = wants(d); d.tried = true; if (take) window.swaps = (window.swaps ?? 0) + 1; }
    return { phase: g.phase, t: g.time, hp: p.hp, max: p.max, lvl: g.level, xp: g.xp, kills: g.kills, alive: g.horde.alive, fx, fz, sx, sy, near: near.length, take, bossHp: g.horde.bosses.filter((b) => b.alive).map((b) => b.hp / b.max), offers: g.phase === 'choose' ? document.querySelectorAll('.card').length : 0, close: near.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 2).length, dps: g.dealt, won: g.won, gear: ['weapon', 'helmet', 'body', 'gloves', 'boots', 'amulet', 'ring'].map((s) => g.gear[s]?.legendary?.name ?? g.gear[s]?.rarity[0] ?? '-').join(' '), armour: Math.round(g.s.armour), swaps: window.swaps ?? 0, ground: g.field.drops.length, relics: Object.values(g.relics).reduce((a, b) => a + b, 0), bar: g.bar.slots.map((i) => (i ? i + g.bar.levels[i] : '-')).join(' ') };
  });
  const el = (Date.now() - start) / 1000, last = trace.points.at(-1);
  if (!last || s.t - last.t >= 1 || s.lvl !== last.lvl || s.bossHp.length !== last.boss.length) trace.points.push({ t: s.t, lvl: s.lvl, xp: s.xp, kills: s.kills, hp: s.hp / s.max, boss: s.bossHp });
  if (trace.full === null && !s.bar.includes('-')) trace.full = s.t;
  if (s.phase === 'over') { ended = s; break; }
  if (s.phase === 'choose') {
    for (const k of [...held]) if (['left', 'right', 'middle'].includes(k)) await btn(k, false); else await key(k, false);
    if (s.offers) { trace.picks.push(s.t); await page.waitForTimeout(320); if (picks++ === 1 || picks === 12) await page.screenshot({ path: `${out}/${cls}_level${picks}.png` }); await (touch ? tap('.card') : page.keyboard.press('Digit' + (1 + Math.floor(Math.random() * 3)))); await page.waitForTimeout(40); }
    continue;
  }
  if (touch) {
    const l = Math.hypot(s.fx, s.fz), sx = W * 0.2, sy = H * 0.68;
    if (l > 0.35) { if (!fingers.has(1)) await finger('touchStart', 1, sx, sy); await finger('touchMove', 1, sx + (s.fx / l) * 50, sy + (s.fz / l) * 41); } else if (fingers.has(1)) await finger('touchEnd', 1);
    if (s.take) await tap('#compare');
    else if (((s.close > 4 && s.hp < s.max * 0.7) || s.hp < s.max * 0.35) && Math.random() < 0.3) await tap('#dodge');
    else if (s.near > 1 && Math.random() < 0.5) await tap('.slot:not(.lmb):not(.self):not(.empty):not(.off)');
  } else {
  await page.mouse.move(Math.max(5, Math.min(W - 5, s.sx)), Math.max(5, Math.min(H - 150, s.sy)));
  await key('KeyD', s.fx > 0.35); await key('KeyA', s.fx < -0.35); await key('KeyS', s.fz > 0.35); await key('KeyW', s.fz < -0.35);
  await btn('left', s.near > 0); await btn('right', s.near > 0); await btn('middle', s.near > 1);
  for (const k of ['KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyF']) await key(k, s.near > 1);
  if (s.take) await page.keyboard.press('KeyG');
  if (((s.close > 4 && s.hp < s.max * 0.7) || s.hp < s.max * 0.35) && Math.random() < 0.3) await page.keyboard.press('Space');
  }
  if (el - lastLog > 5) {
    lastLog = el;
    const f = await page.evaluate(() => new Promise((r) => { let n = 0, worst = 0, a = performance.now(), l = a; const k = () => { const t = performance.now(); worst = Math.max(worst, t - l); l = t; if (++n < 40) requestAnimationFrame(k); else r({ fps: 40000 / (t - a), worst }); }; requestAnimationFrame(k); }));
    fps.push({ ...f, alive: s.alive });
    log.push(s);
    console.log(`${el.toFixed(0)}s game ${(s.t / 60).toFixed(2)}m L${s.lvl} hp ${s.hp.toFixed(0)}/${s.max.toFixed(0)} kills ${s.kills} alive ${s.alive} near ${s.near} relics ${s.relics} armour ${s.armour} drops ${s.ground} | ${s.gear} | ${s.bar} | ${f.fps.toFixed(0)}fps worst ${f.worst.toFixed(0)}ms${s.bossHp.length ? ' BOSS ' + s.bossHp.map((b) => (b * 100).toFixed(0) + '%') : ''}`);
  }
  if (next < shots.length && el >= shots[next]) { await page.screenshot({ path: `${out}/${cls}_${shots[next]}s.png` }); next++; }
  if (el > seconds) break;
  await page.waitForTimeout(35);
}
if (ended) { await page.waitForTimeout(1200); await page.screenshot({ path: `${out}/${cls}_end.png` }); console.log('ENDED', ended.won ? 'VICTORY' : 'DEATH', 'at', (ended.t / 60).toFixed(2), 'min, level', ended.lvl, 'kills', ended.kills, '|', ended.bar, '|', ended.gear, '| armour', ended.armour, 'swaps', ended.swaps, 'relics', ended.relics, '| hurt by', await page.evaluate(() => Object.entries(window.game.hurtBy).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => k + ' ' + Math.round(v)).join(', '))); if (arg('restart', false)) { await (touch ? tap('#end [data-a=again]') : page.keyboard.press('Enter')); await page.waitForTimeout(1500); console.log('restarted, time', await page.evaluate(() => window.game.time.toFixed(2))); } }
if (arg('video', false)) { const b64 = await page.evaluate(() => new Promise((r) => { window.rec.onstop = async () => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(new Blob(window.chunks)); }; window.rec.stop(); })); writeFileSync(`${out}/${cls}.webm`, Buffer.from(b64, 'base64')); }
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, levels = [1, 2, 4, 8, 12].flatMap((m) => { const p = trace.points.find((q) => q.t >= m * 60); return p ? `${m}m ${p.lvl}` : []; });
console.log('LEVELS', levels.join(', '), '| hotbar full', trace.full === null ? 'never' : clock(trace.full), '| maxed', ((ended ?? log.at(-1))?.bar.match(/7(?= |$)/g) ?? []).length);
if (arg('trace', false)) writeFileSync(arg('trace'), JSON.stringify({ ...trace, won: ended?.won ?? null, end: ended?.t ?? null, bar: (ended ?? log.at(-1))?.bar }));
console.log('fps min', Math.min(...fps.map((f) => f.fps)).toFixed(0), 'avg', (fps.reduce((a, f) => a + f.fps, 0) / fps.length).toFixed(0), 'peak alive', Math.max(...fps.map((f) => f.alive)));
console.log(errors.length ? 'CONSOLE:\n' + [...new Set(errors)].slice(0, 15).join('\n') : 'console clean');
await browser.close();
