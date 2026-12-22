/**
 * Films one hero or enemy at the real camera, stepping the game at exactly 60 frames a second, so motion can be
 * judged frame by frame and at true speed. Needs `npm run dev` (or any served build) and ffmpeg.
 *
 *   node tools/animtest.mjs --class warrior --out shots/warrior                     stand and attack
 *   node tools/animtest.mjs --class warrior --move 1,0 --aim 1,0.6                  attack while running
 *   node tools/animtest.mjs --class warrior --use quake --foes 12                   cast a skill into a crowd
 *   node tools/animtest.mjs --class thief --use none --move 1,0                     just run
 *   node tools/animtest.mjs --enemy knight --use walk|attack|hit|death              one enemy; bosses also have slam, sweep, cast, hex, roar
 *   --seconds 1.6  --every 3 (frames between strip cells)  --zoom 0.45 (closer than the game)  --size 420x360 (strip cell)
 *   --video (also writes an mp4 at full speed)  --slow 4 (slows that video)  --level 7  --warm 0.5 (seconds before filming)  --columns 8
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]; };
const pair = (s, c = ',') => String(s).split(c).map(Number);
const o = {
  cls: arg('class', 'warrior'), enemy: arg('enemy', ''), use: arg('use', ''), move: pair(arg('move', '0,0')), aim: pair(arg('aim', '0.6,1')), foes: +arg('foes', 0), foe: arg('foe', 'shambler'),
  level: +arg('level', 1), zoom: +arg('zoom', 1), warm: +arg('warm', 0.5), press: +arg('press', 0), hp: +arg('hp', 0),
};
const url = arg('url', 'http://localhost:5173/'), seconds = +arg('seconds', 1.6), every = +arg('every', 3), out = resolve(String(arg('out', 'shots/anim'))), [cw, ch] = pair(arg('size', '420x360'), 'x'), cols = +arg('columns', 8);
const [W, H] = arg('video', false) ? [1280, 720] : [cw, ch];
mkdirSync(dirname(out), { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack ?? e.message).slice(0, 500)));
await page.goto(url);
await page.waitForSelector('#select .who', { timeout: 90000 });

await page.evaluate((o) => {
  window.harrow.start(o.enemy ? 'warrior' : o.cls, 11);
  const g = window.game, view = window.harrow.view, L = Math.hypot(...o.aim) || 1, ax = o.aim[0] / L, az = o.aim[1] / L;
  document.querySelector('#hud').style.display = 'none';
  g.step = g.update.bind(g); g.update = () => {}; g.director.update = () => {}; view.zoom = o.zoom;
  g.map.resolve = () => false; g.field.update = () => {}; view.shakeScale = o.enemy ? 0 : 0.6;
  g.view.scene.traverse((m) => { if (m.isMesh && m.geometry && !m.isSkinnedMesh && m.parent === g.map.group && m.isInstancedMesh) m.visible = m.count > 400; });
  const SLOTS = ['RMB', 'MMB', 'Q', 'E', 'R', 'T', 'F'], idle = o.enemy || o.use === 'none' || o.use === 'dodge', skill = !idle && o.use ? o.use : null;
  if (skill) { if (!g.bar.slots.includes(skill)) g.bar.take(skill); g.bar.levels[skill] = o.level; }
  const slot = skill ? SLOTS[g.bar.slots.indexOf(skill)] : 'LMB';
  let on = false, roll = o.use === 'dodge';
  g.p.input = {
    moveX: o.enemy ? 0 : o.move[0], moveZ: o.enemy ? 0 : o.move[1], overUi: false,
    aimOn: () => ({ x: g.p.x + ax * 5, z: g.p.z + az * 5 }),
    held: (k) => on && !idle && k === slot, order: () => (on && skill ? [slot] : []),
    take: (k) => k === 'dodge' && roll && on && !(roll = false),
  };
  if (o.enemy) {
    g.p.hero.root.visible = false; g.p.pool?.removeFromParent(); g.p.x = g.p.z = 0;
    const e = (window.foe = g.horde.spawn(o.enemy, 0, 0)); e.max = e.hp = 1e9; e.yaw = Math.atan2(ax, az); e.st = 'move'; e.play('walk'); e.blend = 0;
    g.horde.think = (q, dt) => { q.blend = Math.max(0, q.blend - dt * 9); q.flash = Math.max(0, q.flash - dt * 8.5); q.hurtT += dt; q.squash -= q.squash * Math.min(1, dt * 14); q.pitch -= q.pitch * Math.min(1, dt * 9); q.roll -= q.roll * Math.min(1, dt * 9); q.ct += dt * q.crate; if (o.use === 'walk') { const v = q.clip.speed * q.scale * q.crate; q.x += Math.sin(q.yaw) * v * dt; q.z += Math.cos(q.yaw) * v * dt; g.p.x = q.x; g.p.z = q.z; } if (q.st === 'attack' && q.ct >= q.clip.dur) { q.st = 'move'; q.play('walk'); q.crate = 0.35; } };
  }
  for (let i = 0; i < o.foes; i++) { const a = Math.atan2(ax, az) + (i / Math.max(1, o.foes - 1) - 0.5) * 2.4, d = 1.9 + (i % 3) * 0.7, M = Math.hypot(...o.move), k = 3 + i * 0.55, s = ((i * 7) % 5 - 2) * 0.45, e = M ? g.horde.spawn(o.foe, (o.move[0] * k - o.move[1] * s) / M, (o.move[1] * k + o.move[0] * s) / M) : g.horde.spawn(o.foe, Math.sin(a) * d, Math.cos(a) * d); if (e && o.hp) e.max = e.hp = o.hp; }
  g.p.hp = g.p.max = 1e6; g.hurtPlayer = () => {};
  const cv = (window.cv = document.createElement('canvas')), cx = cv.getContext('2d');
  window.film = (w, h, press) => {
    on = press; g.step(1 / 60);
    if (o.enemy) { g.p.x = window.foe.x; g.p.z = window.foe.z; g.view.focus.set(g.p.x, 0, g.p.z); g.view.update(0, g.p.x, g.p.z); g.p.hero.root.position.set(g.p.x, 0, g.p.z); }
    if (g.phase === 'choose') { g.phase = 'play'; g.pending = 0; document.querySelectorAll('.offers, #offers').forEach((q) => q.remove()); }
    view.render();
    const src = document.getElementById('view'), k = src.width / 1920, v = g.p.hero.root.position.clone(); v.y += 0.9; v.project(view.camera);
    const px = (v.x * 0.5 + 0.5) * 1920, py = (-v.y * 0.5 + 0.5) * 1080, x = w === 1280 ? 320 : px - w / 2, y = w === 1280 ? 180 : py - h / 2 - 10;
    cv.width = w; cv.height = h; cx.drawImage(src, x * k, y * k, w * k, h * k, 0, 0, w, h);
    return cv.toDataURL('image/jpeg', 0.93).slice(23);
  };
  for (let i = 0; i < o.warm * 60; i++) { on = false; g.step(1 / 60); }
  if (o.enemy && !['walk', 'hit', 'death'].includes(o.use)) { foe.st = 'attack'; foe.struck = true; foe.play(o.use); }
  if (o.enemy && o.use === 'death') { g.kill(foe, -ax, -az, 0.3, 'phys'); }
  if (o.enemy && o.use === 'hit') window.hitAt = 6;
}, o);

const tmp = `${out}_frames`;
rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
const n = Math.round(seconds * 60);
for (let i = 0; i < n; i++) {
  const press = !o.press || i < o.press * 60;
  if (o.enemy && o.use === 'hit' && i % 40 === 6) await page.evaluate(() => window.game.strike(window.foe, { mult: 0.01, elem: 'phys', tags: [] }, { dx: -0.6, dz: -1, knock: 0, weight: 0.5 }));
  const d = await page.evaluate(([w, h, p]) => window.film(w, h, p), [W, H, press]);
  writeFileSync(`${tmp}/${String(i).padStart(4, '0')}.jpg`, Buffer.from(d, 'base64'));
}
await browser.close();

const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
const rows = Math.ceil(Math.ceil(n / every) / cols);
const crop = W === 1280 ? `crop=${cw}:${ch},` : '';
ff('-framerate', '60', '-i', `${tmp}/%04d.jpg`, '-vf', `select='not(mod(n\\,${every}))',${crop}drawtext=text='%{n}':x=6:y=4:fontsize=18:fontcolor=yellow:fontfile='C\\:/Windows/Fonts/arial.ttf',tile=${cols}x${rows}:padding=2`, '-frames:v', '1', '-fps_mode', 'passthrough', '-q:v', '3', `${out}.jpg`);
if (arg('video', false)) ff('-framerate', String(60 / +arg('slow', 1)), '-i', `${tmp}/%04d.jpg`, '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${out}.mp4`);
rmSync(tmp, { recursive: true, force: true });
console.log(`${out}.jpg`, errors.length ? 'CONSOLE:\n' + [...new Set(errors)].slice(0, 8).join('\n') : 'console clean');
