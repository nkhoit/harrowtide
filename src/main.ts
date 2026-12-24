import { arcadeLaunch } from './arcade';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import './ui/style.css';
import './ui/touch.css';
import * as THREE from 'three';
import { CLASS_WEAPON, LEGENDARIES, TWISTS } from './data/items';
import { classSkills } from './data/skills';
import { Assets, nightSky, reveal } from './engine/assets';
import { Audio } from './engine/audio';
import { BlackBox } from './engine/blackbox';
import type { Crowd } from './engine/crowd';
import { DIAG, HOME, IOS, TOUCH } from './engine/device';
import { COL, Fx, T } from './engine/fx';
import { Input } from './engine/input';
import { View, type Quality } from './engine/view';
import { CLASS_INFO, Game, makeCrowds } from './game/game';
import { Hero } from './game/hero';
import { GameMap } from './game/map';
import { Pilot } from './game/pilot';
import { CLASS_IDS, type ClassId } from './game/types';
import { Diag } from './ui/diag';
import { Hud, big, clock, el, esc, icon, skillCard } from './ui/hud';
import { TouchUi, tapButtons } from './ui/touch';

const BASE = import.meta.env.BASE_URL, ui = document.getElementById('ui')!, canvas = document.getElementById('view') as HTMLCanvasElement;
interface Settings { master: number; music: number; quality: Quality; shake: number; fps: boolean; auto: Record<string, boolean> }
const settings: Settings = { master: 0.8, music: 0.7, quality: 'high', shake: 1, fps: false, auto: {}, ...JSON.parse(localStorage.getItem('harrowtide') ?? '{}') };
const save = () => localStorage.setItem('harrowtide', JSON.stringify(settings));

const buildSha: string | undefined = import.meta.env.VITE_BUILD_SHA, black = new BlackBox(buildSha?.slice(0, 7) ?? 'local');
const view = new View(canvas, TOUCH), assets = new Assets(TOUCH), audio = new Audio(), input = new Input(canvas), hud = new Hud(ui);
hud.show(false);
let fx: Fx, crowds: Record<string, Crowd>, game: Game | null = null, stage: Stage | null = null, paused = false, mode: 'title' | 'select' | 'run' = 'title', lastClass: ClassId = 'warrior';
const touch = TOUCH ? new TouchUi(hud, input, settings.auto, save, () => setPause(true)) : null, pilot = touch && new Pilot(touch.pad, input, (id) => touch.isAuto(id));

function apply() { view.setQuality(settings.quality); view.shakeScale = settings.shake; audio.volume(settings.master, settings.music); if (fx) fx.density = { low: 0.45, medium: 0.75, high: TOUCH ? 0.85 : 1 }[settings.quality]; }

/** Class select: the five heroes around a fire on the flats. */
class Stage {
  group = new THREE.Group();
  heroes: { h: Hero; cls: ClassId; x: number; z: number; t: number }[] = [];
  map: GameMap;
  over: ClassId = lastClass;
  lift = 0; // pixels the picture moves up, to clear the panel on a short screen
  private t = 0;
  constructor() {
    this.map = new GameMap(assets, 7);
    view.scene.add(this.map.group, this.group);
    fx.clear();
    CLASS_IDS.forEach((cls, i) => {
      const k = i - 2, h = new Hero(assets, cls), x = k * 1.75, z = -Math.abs(k) * 0.35 + 0.4;
      h.equip(CLASS_WEAPON[cls], 'magic'); h.yaw = -k * 0.13; h.root.position.set(x, 0, z);
      this.group.add(h.root); this.heroes.push({ h, cls, x, z, t: Math.random() * 3 });
    });
  }
  update(dt: number) {
    this.t += dt;
    const show: Record<ClassId, string> = { warrior: 'heavy_a', wizard: 'cast_b', monk: 'kick', hunter: 'shoot', thief: 'slash_a' };
    for (const o of this.heroes) {
      const on = o.cls === this.over;
      o.t -= dt;
      if (on && o.t < 0) { o.h.play(show[o.cls], 0.95); o.t = 3.2; }
      if (!on) o.t = Math.min(o.t, 0.25);
      const zz = o.z + (on ? 1.0 : 0); o.h.root.position.z += (zz - o.h.root.position.z) * Math.min(1, dt * 6);
      o.h.update(dt, 0, 0, -(o.x / 1.75) * 0.13);
      if (on) fx.sprite(o.h.root.position.x, 0.1, o.h.root.position.z, 3, T.SOFT, [1.6, 0.8, 0.2], 0.35);
    }
    for (const x of [-5.6, 5.6]) {
      fx.sprite(x, 0.9, 1.2, 2.6, T.SOFT, [1.1, 0.36, 0.08], 0.3);
      if (Math.random() < dt * 40) fx.burst(x, 0.3, 1.2, { n: 1, tile: [T.FLAME0, T.FLAME1, T.FLAME3], col: [1.5, 0.5, 0.1], a: 0.7, up: [1.4, 3.4], size: [0.6, 1.2], life: [0.4, 0.8], grow: 0.3, spread: 0.35 });
    }
    if (Math.random() < dt * 12) fx.burst((Math.random() - 0.5) * 12, 0.2, -1 + Math.random() * 3, { n: 1, tile: T.SOFT, col: COL.fire, up: [0.6, 1.8], speed: [0.1, 0.6], size: [0.03, 0.08], life: [1.5, 3], drag: 0.1 });
    if (Math.random() < dt * 5) fx.burst((Math.random() - 0.5) * 16, 0.3, -5 - Math.random() * 6, { n: 1, tile: [T.SMOKE0, T.SMOKE1], col: [0.05, 0.08, 0.09], a: 0.6, speed: [0.2, 0.7], size: [3, 5], life: [3, 5], grow: 1.5, add: false });
    fx.update(dt);
    const cam = view.camera;
    view.update(dt, 0, 1);
    const wide = Math.max(1, 1.6 / cam.aspect);
    cam.position.set(Math.sin(this.t * 0.22) * 0.35, 2.15, 10.6 * wide); cam.lookAt(0, 1.05, 0); cam.updateMatrixWorld(); reveal.value.w = 0;
    if (TOUCH) cam.setViewOffset(innerWidth, innerHeight, 0, this.lift, innerWidth, innerHeight);
    view.lantern.position.set(0, 3.4, 4.4); view.lantern.intensity = 95 + Math.sin(this.t * 11) * 4;
  }
  screen(o: { x: number }, y: number) { const v = new THREE.Vector3(o.x, y, 0.8).project(view.camera); return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight }; }
  dispose() { for (const o of this.heroes) o.h.dispose(); this.map.dispose(); this.group.removeFromParent(); fx.clear(); view.camera.clearViewOffset(); }
}

// ------------------------------------------------------------------ screens
const title = el('div', { id: 'title', className: 'screen' }, `<img src="${BASE}ui/ui_logo.webp" alt="Harrowtide"><div class="bar"><i></i></div>`);
ui.append(title);
let selectUi: HTMLElement | null = null;

function openSelect() {
  game?.dispose(); game = null; hud.show(false); hideEnd(); black.close();
  stage = new Stage(); mode = 'select'; paused = false; view.low = view.hurt = 0; audio.intensity(0, true);
  const s = (selectUi = el('div', { id: 'select', className: 'screen' }, '<h1>Who walks the flats tonight?</h1><div class="names"></div><div class="panel info"></div><div class="panel tip hidden"></div>'));
  if (TOUCH && IOS && !HOME) s.append(el('small', { className: 'full', textContent: 'Full screen: Share,\nthen Add to Home Screen' }));
  if (buildSha) s.append(el('small', { className: 'build', textContent: `Build ${buildSha.slice(0, 7)}` }));
  const info = s.querySelector('.info')!, tip = s.querySelector<HTMLElement>('.tip')!, names = s.querySelector('.names')!, tags: Record<string, HTMLElement> = {};
  const choose = (c: ClassId) => {
    if (stage!.over !== c) audio.play('hover', 0.4);
    stage!.over = c;
    const I = CLASS_INFO[c];
    for (const k in tags) tags[k].classList.toggle('on', k === c);
    info.innerHTML = `<div><h2>${I.name}</h2><p>${I.blurb}</p><div class="trait">${I.trait}</div><div class="kit">${classSkills(c).map((k) => `<img src="${icon('sk_' + k.id)}" data-skill="${k.id}" alt="${esc(k.name)}">`).join('')}</div></div><button class="btn">Begin</button>`;
    info.querySelector('button')!.addEventListener('click', (e) => { e.stopPropagation(); fullScreen(); startRun(c); });
    tip.classList.add('hidden');
    info.querySelectorAll<HTMLElement>('[data-skill]').forEach((i) => {
      i.addEventListener(TOUCH ? 'click' : 'mouseenter', () => {
        tip.innerHTML = skillCard(i.dataset.skill!); tip.classList.remove('hidden');
        info.querySelectorAll('[data-skill]').forEach((o) => o.classList.toggle('on', TOUCH && o === i));
        const b = i.getBoundingClientRect();
        tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, b.left + b.width / 2 - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(6, b.top - tip.offsetHeight - 12) + 'px';
      });
      if (!TOUCH) i.addEventListener('mouseleave', () => tip.classList.add('hidden'));
    });
  };
  for (const c of CLASS_IDS) names.append((tags[c] = el('div', { className: 'who' }, CLASS_INFO[c].name)));
  const pick = (e: MouseEvent) => { let b: ClassId | null = null, bd = innerWidth * 0.07; for (const o of stage!.heroes) { const q = stage!.screen(o, 1); const d = Math.abs(q.x - e.clientX); if (d < bd && Math.abs(q.y - e.clientY) < innerHeight * 0.3) { bd = d; b = o.cls; } } return b; };
  // A hero must be rested on, so crossing one on the way down to the skills does not change class.
  let resting: ClassId | null = null, rest = 0;
  if (!TOUCH) s.addEventListener('mousemove', (e) => {
    const b = (e.target as HTMLElement).closest('.info') ? null : pick(e);
    s.style.cursor = b ? 'pointer' : '';
    if (b === resting) return;
    resting = b; clearTimeout(rest);
    if (b && b !== stage!.over) rest = window.setTimeout(() => { if (selectUi === s) choose(b); }, 130);
  });
  s.addEventListener('click', (e) => {
    const on = e.target as HTMLElement;
    if (TOUCH && !on.closest('[data-skill]')) { tip.classList.add('hidden'); info.querySelector('.kit .on')?.classList.remove('on'); }
    if (on.closest('.info')) return;
    const b = pick(e);
    if (b && !TOUCH) startRun(b); else if (b && b !== stage!.over) choose(b);
  });
  ui.append(s);
  (s as HTMLElement & { place?: () => void }).place = () => {
    let low = 0;
    for (const o of stage!.heroes) { const q = stage!.screen(o, -0.12); tags[o.cls].style.left = q.x + 'px'; tags[o.cls].style.top = q.y + 'px'; low = Math.max(low, q.y); }
    if (TOUCH) stage!.lift = Math.max(0, stage!.lift + low + 26 - info.getBoundingClientRect().top);
  };
  choose(lastClass);
}

function startRun(cls: ClassId, seed?: number) {
  lastClass = cls;
  stage?.dispose(); stage = null; selectUi?.remove(); selectUi = null; hideEnd();
  game?.dispose();
  game = new Game(view, assets, audio, { fx, crowds }, cls, hud, seed);
  game.p.input = input; input.release();
  touch?.reset(); pilot?.reset();
  hud.bind(game); hud.ended = openEnd; hud.onChoose = () => input.release();
  mode = 'run'; paused = false; view.low = 0; view.hurt = 0; audio.duck(false); audio.intensity(0, true); audio.play('surge', 0.5);
  hud.banner('Survive the night', 'Twelve minutes until the Harrow King rises');
  Object.assign(window, { game });
  arcadeLaunch();
}

const TOUCH_HELP = `<ul class="help"><li><b>Left thumb</b> anywhere on the left half to move</li><li><b>Tap a skill</b> to cast it at a good target, drag from it to aim, hold it to repeat</li><li><b>Your weapon</b> attacks by itself when something is in reach</li><li><b>Tap an item's name</b> or its card to swap</li><li><b>Skills set to Auto</b> cast themselves. Switch each one under Skills</li></ul>`;
let lastTab = 'skills';
const pauseUi = el('div', { id: 'pause', className: 'screen hidden' });
ui.append(pauseUi);
function setPause(on: boolean) {
  if (mode !== 'run' || !game || game.phase === 'over') return;
  paused = on; pauseUi.classList.toggle('hidden', !on); input.release(); audio.duck(on);
  if (!on) return;
  pauseUi.innerHTML = `<div class="top"><h1>Paused</h1><span>${CLASS_INFO[game.cls].name}, level ${game.level} &middot; ${clock(game.time)} &middot; ${game.kills.toLocaleString()} slain</span>
      <div class="acts"><button class="btn" data-a="resume">Resume${TOUCH ? '' : '<small>[Esc]</small>'}</button><button class="btn" data-a="config">Settings</button><button class="btn" data-a="again">Restart</button><button class="btn" data-a="class">Change class</button></div></div>
    ${TOUCH ? `<div class="tabs">${[['skills', 'Skills'], ['gears', 'Gear'], ['totals', 'Totals'], ['config', 'Options']].map(([k, n]) => `<button class="btn" data-tab="${k}">${n}</button>`).join('')}</div>` : ''}
    <section class="config hidden"><h2>Settings</h2><div class="opts">
      <label>Volume</label><input type="range" min="0" max="1" step=".05" data-s="master"><label>Music</label><input type="range" min="0" max="1" step=".05" data-s="music"><label>Screen shake</label><input type="range" min="0" max="1.5" step=".1" data-s="shake">
      <label>Graphics</label><select data-s="quality"><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></div>
      ${TOUCH ? `<label class="check"><input type="checkbox" data-a="diag"${diag.on ? ' checked' : ''}> Show diagnostics</label>` : ''}<h2>Controls</h2>${TOUCH ? TOUCH_HELP : ''}${TOUCH ? '<div class="acts more"><button class="btn" data-a="again">Restart</button><button class="btn" data-a="class">Change class</button></div>' : ''}<div class="keys"><span><b>WASD</b> move</span><span><b>Mouse</b> aim</span><span><b>Left click</b> weapon attack</span><span><b>Right, middle, Q E R T F</b> skills</span><span><b>Space</b> dodge</span><span><b>G</b> swap with the item at your feet</span></div></section>`;
  pauseUi.insertBefore(hud.sheet(), pauseUi.lastElementChild);
  // Small screens show one part of the sheet at a time.
  const tab = (k: string) => { pauseUi.dataset.tab = lastTab = k; pauseUi.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === k)); };
  tab(lastTab);
  pauseUi.querySelectorAll<HTMLElement>('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab!)));
  pauseUi.querySelector<HTMLInputElement>('[data-a=diag]')?.addEventListener('change', (e) => diag.show((e.target as HTMLInputElement).checked));
  pauseUi.querySelector('[data-a=config]')!.addEventListener('click', () => pauseUi.querySelector('.config')!.classList.toggle('hidden'));
  pauseUi.querySelectorAll<HTMLInputElement>('[data-s]').forEach((i) => { const k = i.dataset.s as 'master'; i.value = String(settings[k]); i.addEventListener('input', () => { (settings as unknown as Record<string, unknown>)[k] = i.type === 'range' ? +i.value : i.value; save(); apply(); }); });
  pauseUi.querySelector('[data-a=resume]')!.addEventListener('click', () => setPause(false));
  pauseUi.querySelectorAll('[data-a=again]').forEach((b) => b.addEventListener('click', () => { pauseUi.classList.add('hidden'); startRun(lastClass); }));
  pauseUi.querySelectorAll('[data-a=class]').forEach((b) => b.addEventListener('click', () => { pauseUi.classList.add('hidden'); audio.duck(false); openSelect(); }));
}

let endUi: HTMLElement | null = null;
function hideEnd() { endUi?.remove(); endUi = null; }
function openEnd(won: boolean) {
  const g = game!, key = 'harrowtide_best', best = JSON.parse(localStorage.getItem(key) ?? '{}'), prev = best[g.cls]?.time ?? 0;
  if (won ? !best[g.cls]?.won || g.time < prev : !best[g.cls]?.won && g.time > prev) { best[g.cls] = { time: g.time, won }; localStorage.setItem(key, JSON.stringify(best)); }
  black.close();
  hud.show(false); audio.intensity(0, true); audio.play(won ? 'victory' : 'defeat', 0.9);
  endUi = el('div', { id: 'end', className: `screen ${won ? 'won' : 'lost'}` }, `<div class="panel"><h1>${won ? 'The tide goes out' : 'The tide takes you'}</h1>
    <div class="say">${won ? `The Harrow King is dead. The ${CLASS_INFO[g.cls].name} walks home at dawn.` : `The ${CLASS_INFO[g.cls].name} held for ${clock(g.time)}, and fell to ${/^(The|Mother|a) /.test(g.killer) ? g.killer : (/^[AEIOU]/.test(g.killer) ? 'an ' : 'a ') + g.killer}.`}</div>
    <div class="stats"><div><b>${clock(g.time)}</b><span>survived</span></div><div><b>${g.level}</b><span>level</span></div><div><b>${g.kills.toLocaleString()}</b><span>slain</span></div><div><b>${big(g.dealt)}</b><span>damage dealt</span></div><div><b>${big(g.topHit)}</b><span>biggest hit</span></div><div><b class="${g.weapon.rarity}" style="font-size:18px">${esc(g.weapon.name)}</b><span>in hand</span></div></div>
    ${hud.build()}<div class="acts"><button class="btn" data-a="again">Again${TOUCH ? '' : '<small>[Enter]</small>'}</button><button class="btn" data-a="class">Change class</button></div></div>`);
  ui.append(endUi);
  endUi.querySelector('[data-a=again]')!.addEventListener('click', () => startRun(g.cls));
  endUi.querySelector('[data-a=class]')!.addEventListener('click', openSelect);
}

input.onKey = (code) => {
  audio.unlock();
  if (code === 'Backquote') { settings.fps = !settings.fps; save(); }
  if (mode === 'select' && stage) { const i = CLASS_IDS.indexOf(stage.over); if (code === 'Enter') startRun(stage.over); else if (code === 'ArrowLeft' || code === 'ArrowRight') { lastClass = CLASS_IDS[(i + (code === 'ArrowLeft' ? 4 : 1)) % 5]; stage.dispose(); selectUi?.remove(); openSelect(); } }
  else if (mode === 'run' && game) {
    if (endUi) { if (code === 'Enter') startRun(game.cls); return; }
    if (code === 'Escape') setPause(!paused);
    else if (code === 'KeyG' && game.field.near && game.phase === 'play') { game.field.take(game.field.near); if (paused) hud.fillSheet(); }
    else if (!paused) hud.key(code);
  }
};
// A finger only counts as a gesture once it lifts.
for (const n of TOUCH ? ['pointerdown', 'pointerup', 'touchend', 'click'] : ['pointerdown']) addEventListener(n, () => audio.unlock());
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'run' && game?.phase === 'play' && !paused) setPause(true); });

// ------------------------------------------------------------------ phones and mishaps
const upright = () => TOUCH && innerHeight > innerWidth;
/** Android can hide its bars and hold the page sideways. On iPhones only the home screen does that. */
function fullScreen() {
  if (!TOUCH || IOS || HOME) return;
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => (screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> }).lock?.('landscape')).catch(() => {});
}
if (TOUCH) {
  document.documentElement.classList.add('touch');
  tapButtons();
  ui.append(el('div', { id: 'rotate' }, '<i></i><h1>Turn your phone sideways</h1><p>If the picture does not turn with it, switch off the rotation lock in Control Centre.</p>'));
  for (const n of ['gesturestart', 'dblclick']) document.addEventListener(n, (e) => e.preventDefault());
  // Safari reports the old size for a moment after a turn.
  const settle = () => { if (upright()) setPause(true); for (const t of [120, 400, 900]) setTimeout(() => dispatchEvent(new Event('resize')), t); };
  matchMedia('(orientation: portrait)').addEventListener('change', settle);
  // Letting go of the sound while away, and taking it back, also cures iOS returning from a call in silence.
  document.addEventListener('visibilitychange', () => { (document.hidden ? audio.ctx.suspend() : audio.ctx.resume()).catch(() => {}); });
}
const diag = new Diag(ui, { view, assets, audio, black, build: buildSha?.slice(0, 7) ?? 'local', state: () => (game ? `${game.cls} at ${clock(game.time)}, ${game.horde.alive} alive, ${view.renderer.info.render.calls} calls, ${(view.renderer.info.render.triangles / 1e6).toFixed(1)}M triangles` : 'class select') });
diag.show(DIAG);

let lostUi: HTMLElement | null = null;
canvas.addEventListener('webglcontextlost', () => {
  black.blame('The graphics context was lost');
  setPause(true);
  lostUi = el('div', { id: 'lost', className: 'screen' }, `<div class="panel"><h1>The picture was lost</h1><p>${TOUCH ? 'The phone took back the graphics memory.' : 'The browser reset the graphics.'} Loading again brings it back, but not the run.</p><button class="btn">Load again</button></div>`);
  lostUi.querySelector('button')!.addEventListener('click', () => location.reload());
  ui.append(lostUi);
});
// Phones do not keep the pixels needed to fill a new context.
canvas.addEventListener('webglcontextrestored', () => { if (!TOUCH) { lostUi?.remove(); lostUi = null; } });

// ------------------------------------------------------------------ boot
let last = performance.now(), fps = 60;

function frame(now: number) {
  requestAnimationFrame(frame);
  const now0 = performance.now(), gap = now - last, dt = Math.min(0.05, gap / 1000);
  last = now;
  if (dt > 0) fps += (1 / dt - fps) * 0.05;
  if (mode === 'select' && stage) { stage.update(dt); (selectUi as HTMLElement & { place?: () => void })?.place?.(); view.render(); }
  else if (mode === 'run' && game) {
    if (!paused && game.phase !== 'choose') { pilot?.update(game, dt); game.update(dt); }
    view.render();
    if (!endUi) { hud.update(view.camera, settings.fps ? fps : null); touch?.update(); black.running(game.cls, game.time, now); }
  }
  diag.frame(gap, performance.now() - now0);
}

async function boot() {
  const bar = title.querySelector('i')!;
  await Promise.all([document.fonts.load('700 78px Cinzel', '0123456789'), assets.load((f) => (bar.style.width = f * 92 + '%')), audio.load().catch((e) => { audio.failed = true; console.warn('audio unavailable', e); })]);
  assets.env = nightSky(view.renderer);
  crowds = makeCrowds(assets);
  for (const k in crowds) view.scene.add(crowds[k].group);
  fx = new Fx(view, assets.tex.vfx, assets.tex.decals);
  apply();
  // Compile every shader now, behind the title, instead of hitching on the first kill.
  const warm = new Game(view, assets, audio, { fx, crowds }, 'warrior', { offers() {}, toast() {}, banner() {}, relic() {}, loot() {}, ended() {}, hotbar() {} }, 1);
  warm.p.input = input;
  for (const k of ['shambler', 'skeleton', 'ghoul', 'cultist', 'brute', 'bloater', 'knight', 'wraith', 'hound', 'crawler', 'warden', 'brine', 'king']) warm.horde.spawn(k, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
  fx.explosion(0, 0, 2, COL.fire); fx.slash(0, 1, 0, 0, 1, 3, COL.fire, 1); fx.zone(0, 0, 2, 1, COL.fire); fx.telegraph(0, 0, 2, 1); fx.beam(1, COL.violet); fx.pillar(0, 0, 3, 1, COL.gold, 1); fx.bolt(0, 1, 0, 3, 1, 3); fx.gib(0, 1, 0, 0, 1, 6, 'flesh'); fx.gib(0, 1, 0, 0, 1, 6, 'plate'); fx.number(0, 1, 0, 88, true, [1, 1, 1]);
  warm.update(0.016); view.render();
  warm.dispose();
  bar.style.width = '100%';
  // A click while loading, or a browser that trusts the site, already allows sound. Otherwise the first click or key starts it.
  if (audio.ctx.state === 'running') audio.unlock();
  title.style.opacity = '0'; title.style.pointerEvents = 'none'; setTimeout(() => title.remove(), 600);
  openSelect();
}
boot().catch((e) => { console.error(e); title.append(el('div', { style: 'font-size:18px;color:#e06252;background:#000c;padding:12px 20px' }, `Could not start: ${esc(String(e?.message ?? e))}`)); });
requestAnimationFrame(frame);
Object.assign(window, { harrow: { view, get game() { return game; }, start: startRun, settings, audio, stream: () => audio.stream(), skills: classSkills, twists: TWISTS, legendaries: (c: ClassId) => LEGENDARIES.filter((l) => l.cls === c) } });
