import * as THREE from 'three';
import { RELIC, WEAPONS, type RelicDef } from '../data/items';
import { MAX_LEVEL, SKILL } from '../data/skills';
import { castParams } from '../game/casts';
import { weaponDps } from '../game/damage';
import type { Drop } from '../game/field';
import { SHRINES } from '../game/field';
import { CLASS_INFO, type Game, type GameUi } from '../game/game';
import { SLOTS, offerText, type Offer } from '../game/levelup';
import { skillBonus, weaponMods, type Weapon } from '../game/loot';
import { LANDMARKS, MAP_R } from '../game/map';
import { ZERO, addMods, type Stats } from '../game/types';

const BASE = import.meta.env.BASE_URL;
export const icon = (n: string) => `${BASE}icons/${n}.webp`;
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const big = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n)));
export const weaponIcon = (w: Weapon) => icon(`wi_${w.type}_${{ common: 1, magic: 2, rare: 2, legendary: 3 }[w.rarity]}`);

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const k in props) if (k === 'style') e.style.cssText = props[k] as string; else (e as unknown as Record<string, unknown>)[k] = props[k];
  if (html) e.innerHTML = html;
  return e;
}

/** Player stats as they would be with a different weapon in hand. */
function statsWith(g: Game, w: Weapon): Stats {
  const s = { ...g.s }, minus: Stats = { ...ZERO }, plus: Stats = { ...ZERO };
  addMods(minus, weaponMods(g.weapon)); addMods(plus, weaponMods(w));
  for (const k in s) if (k !== 'more') s[k as keyof Stats] += plus[k as keyof Stats] - minus[k as keyof Stats];
  return s;
}
export const dpsOf = (g: Game, w: Weapon) => { const b = WEAPONS[w.type], n = b.pattern === 'scatter' ? 3 : b.pattern === 'twin' ? 1.5 : 1; return weaponDps(statsWith(g, w), w, { mult: n, elem: b.elem, tags: b.tags }); };

/** What a skill is and what it grows into, for reading before a run. */
export function skillCard(id: string): string {
  const d = SKILL[id];
  return `<h3>${d.name}</h3><div class="tags">${d.tags.join(', ')}</div><div>${esc(d.desc)}</div>
    <div class="tags">${d.base.cd ? `${d.base.cd}s cooldown` : 'No cooldown'}</div>
    <div class="grow"><b>Level 4</b><span>${esc(d.up[2].t)}</span><b>Level 7</b><span>${esc(d.up[5].t)}</span></div>`;
}

export function itemHtml(g: Game, w: Weapon, against?: Weapon): string {
  const b = WEAPONS[w.type], d = dpsOf(g, w), diff = against ? (d / dpsOf(g, against) - 1) * 100 : 0;
  const leg = w.legendary, owned = leg && g.bar.levels[leg.skill];
  return `<h3 class="${w.rarity}">${esc(w.name)}</h3><div class="kind">${w.rarity} ${b.name} &middot; ${b.how}</div>
    <div class="dps">${big(d)} <span style="font-size:14px">damage per second</span>${against && Math.abs(diff) >= 0.5 ? `<em class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '+' : ''}${diff.toFixed(0)}%</em>` : ''}</div>
    <ul>${w.affixes.map((a) => `<li>${esc(a.text)}${a.skill && !g.bar.levels[a.skill] ? ' <span style="color:var(--dim)">(not learned)</span>' : ''}</li>`).join('')}</ul>
    ${leg ? `<div class="power">${esc(leg.text)}</div><div class="fl">${esc(leg.flavour)}</div>${owned ? '' : `<div class="note">${SKILL[leg.skill].name} will be offered more often</div>`}` : ''}`;
}

export class Hud implements GameUi {
  root = el('div', { id: 'hud' });
  onChoose: (() => void) | null = null;
  ended: (won: boolean) => void = () => {};
  private g!: Game;
  private $: Record<string, HTMLElement> = {};
  private slots: { root: HTMLElement; cd: HTMLElement; sec: HTMLElement; lv: HTMLElement; ic: HTMLElement; stock: HTMLElement; was: boolean; sig: string }[] = [];
  private labels = new Map<Drop, HTMLElement>();
  private cur: Offer[] = []; private banning = false; private openAt = 0;
  private map: CanvasRenderingContext2D; private globe: CanvasRenderingContext2D;
  private drag: { from: number; ghost: HTMLElement } | null = null;
  private frame = 0; private hpShown = 1; private near: Drop | null = null; private place = ''; private v = new THREE.Vector3();
  private levelup = el('div', { id: 'levelup', className: 'screen hidden' });

  constructor(private host: HTMLElement) {
    this.root.innerHTML = `
      <div id="globe"><canvas width="216" height="216"></canvas><img src="${BASE}ui/ui_orb.webp" alt=""><span></span></div>
      <div id="dodge"><i></i><i></i>&nbsp;Space</div>
      <div id="buffs"></div><div id="lvl"></div><div id="bar"></div><div id="xp"><i></i></div>
      <div id="clock"><b></b><span></span></div>
      <div id="boss" class="hidden"><b></b><div><u></u><i></i></div></div>
      <canvas id="map" width="380" height="380"></canvas><div id="place"></div>
      <div id="relics"></div><div id="toasts"></div><div id="ban"></div><div id="labels"></div>
      <div id="compare" class="panel item hidden"></div><div id="tip" class="panel hidden"></div><div id="fps" class="hidden"></div>`;
    for (const id of ['globe', 'dodge', 'buffs', 'lvl', 'bar', 'xp', 'clock', 'boss', 'map', 'place', 'relics', 'toasts', 'ban', 'labels', 'compare', 'tip', 'fps']) this.$[id] = this.root.querySelector('#' + id)!;
    this.map = (this.$.map as HTMLCanvasElement).getContext('2d')!;
    this.globe = this.$.globe.querySelector('canvas')!.getContext('2d')!;
    for (let i = -1; i < SLOTS.length; i++) this.makeSlot(i);
    host.append(this.root, this.levelup);
    addEventListener('mousemove', (e) => { if (this.drag) { this.drag.ghost.style.left = e.clientX - 28 + 'px'; this.drag.ghost.style.top = e.clientY - 28 + 'px'; } });
    addEventListener('mouseup', (e) => this.drop(e));
  }

  private makeSlot(i: number) {
    const r = el('div', { className: 'slot' + (i < 0 ? ' lmb' : '') }, `<div class="ic"></div><div class="cd"></div><img class="fr" src="${BASE}ui/ui_slot.webp" alt=""><div class="sec"></div><div class="lv"></div><div class="stock"></div><div class="key">${i < 0 ? 'Left click' : { RMB: 'Right', MMB: 'Middle' }[SLOTS[i] as string] ?? SLOTS[i]}</div>`);
    const q = (c: string) => r.querySelector(c) as HTMLElement;
    this.slots.push({ root: r, ic: q('.ic'), cd: q('.cd'), sec: q('.sec'), lv: q('.lv'), stock: q('.stock'), was: true, sig: '' });
    this.$.bar.append(r);
    r.addEventListener('mouseenter', () => { if (this.drag && i >= 0) r.classList.add('over'); else this.slotTip(i, r); });
    r.addEventListener('mouseleave', () => { r.classList.remove('over'); this.$.tip.classList.add('hidden'); });
    r.addEventListener('mousedown', (e) => {
      if (i < 0 || e.button || !this.g.bar.slots[i]) return;
      const ghost = el('div', { style: `position:fixed;width:56px;height:56px;pointer-events:none;z-index:20;opacity:.9;border:1px solid var(--gold);background:url(${icon('sk_' + this.g.bar.slots[i])}) center/cover;left:${e.clientX - 28}px;top:${e.clientY - 28}px` });
      document.body.append(ghost);
      this.drag = { from: i, ghost };
      this.$.tip.classList.add('hidden');
    });
    r.dataset.slot = String(i);
  }
  private drop(e: MouseEvent) {
    if (!this.drag) return;
    const to = (e.target as HTMLElement).closest?.('.slot') as HTMLElement | null;
    this.drag.ghost.remove();
    if (to && +to.dataset.slot! >= 0) { this.g.bar.swap(this.drag.from, +to.dataset.slot!); this.hotbar(); }
    this.drag = null;
    this.root.querySelectorAll('.over').forEach((o) => o.classList.remove('over'));
  }
  private slotTip(i: number, at: HTMLElement) {
    const g = this.g, id = i < 0 ? null : g.bar.slots[i], t = this.$.tip;
    if (i >= 0 && !id) return;
    if (i < 0) t.innerHTML = `<div class="item">${itemHtml(g, g.weapon)}</div>`;
    else {
      const d = SKILL[id!], lv = g.bar.levels[id!], bonus = castParams(g, id!).lv - lv, { p } = castParams(g, id!);
      t.innerHTML = `<h3>${d.name}</h3><div class="tags">Level ${lv}${bonus ? ` <span class="magic">+${bonus}</span>` : ''} &middot; ${d.tags.join(', ')}</div><div>${esc(d.desc)}</div>
        <div class="kind" style="color:var(--dim)">${p.m ? `${Math.round(p.m * 100)}% weapon damage` : ''}${p.cd ? ` &middot; ${(p.cd / (1 + g.s.cdr / 100)).toFixed(1)}s cooldown` : ''}</div>
        ${lv < MAX_LEVEL ? `<div class="next">Next: ${esc(d.up[lv - 1].t)}</div>` : '<div class="next">Mastered</div>'}<div style="color:var(--dim);font-size:13px">Drag to another slot to rebind</div>`;
    }
    t.classList.remove('hidden');
    const b = at.getBoundingClientRect();
    t.style.left = Math.min(innerWidth - 330, Math.max(8, b.left - 130)) + 'px'; t.style.top = b.top - t.offsetHeight - 18 + 'px';
  }

  bind(g: Game) {
    this.g = g;
    for (const [, l] of this.labels) l.remove();
    this.labels.clear();
    this.$.relics.innerHTML = this.$.toasts.innerHTML = this.$.ban.innerHTML = '';
    this.levelup.classList.add('hidden'); this.$.compare.classList.add('hidden'); this.$.boss.classList.add('hidden');
    this.near = null; this.hpShown = 1; this.place = '';
    for (const s of this.slots) s.sig = '';
    this.root.classList.remove('hidden');
    this.hotbar();
  }
  show(on: boolean) { this.root.classList.toggle('hidden', !on); if (!on) this.levelup.classList.add('hidden'); }

  // ------------------------------------------------------------ GameUi
  hotbar() {
    const g = this.g;
    if (!g) return;
    this.slots.forEach((s, k) => {
      const id = k ? g.bar.slots[k - 1] : null, sig = k ? `${id}:${id && g.bar.levels[id]}` : String(g.weapon.uid);
      s.root.classList.toggle('empty', k > 0 && !id);
      s.ic.style.backgroundImage = k ? (id ? `url(${icon('sk_' + id)})` : '') : `url(${weaponIcon(g.weapon)})`;
      if (s.sig && s.sig !== sig && !s.sig.startsWith('null')) { /* level or swap */ }
      if (s.sig && s.sig !== sig && (k === 0 || id)) { s.root.classList.remove('fresh'); void s.root.offsetWidth; s.root.classList.add('fresh'); }
      s.sig = sig;
      const lv = id ? g.bar.levels[id] : 0, bonus = id ? skillBonus(g.weapon, id) + g.s.allSkills : 0;
      s.lv.textContent = id ? String(lv + bonus) : ''; s.lv.style.color = bonus ? 'var(--magic)' : '';
      if (!id) { s.cd.style.setProperty('--a', '0deg'); s.sec.textContent = s.stock.textContent = ''; }
    });
  }
  toast(title: string, sub = '', color = '#e6cfa0') {
    const t = el('div', { className: 'toast' }, `<b style="color:${color}">${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`);
    this.$.toasts.append(t);
    while (this.$.toasts.children.length > 3) this.$.toasts.firstChild!.remove();
    setTimeout(() => t.remove(), 3400);
  }
  banner(title: string, sub: string) { this.$.ban.innerHTML = `<div id="banner"><b>${esc(title)}</b><span>${esc(sub)}</span></div>`; const b = this.$.ban.firstElementChild; setTimeout(() => b?.remove(), 3600); }
  relic(r: RelicDef, n: number) { this.toast(r.name + (n > 1 ? ` \u00d7${n}` : ''), r.text, `var(--${r.rarity})`); this.loot(); }
  loot() {
    const g = this.g;
    this.$.relics.innerHTML = '';
    for (const id in g.relics) {
      const r = RELIC[id], d = el('div', { className: r.rarity, style: `background-image:url(${icon('rl_' + id)})` }, g.relics[id] > 1 ? `<b>${g.relics[id]}</b>` : '');
      d.addEventListener('mouseenter', () => { const t = this.$.tip; t.innerHTML = `<h3 class="${r.rarity}">${esc(r.name)}${g.relics[id] > 1 ? ` &times;${g.relics[id]}` : ''}</h3><div>${esc(r.text)}</div>`; t.classList.remove('hidden'); const b = d.getBoundingClientRect(); t.style.left = b.right + 14 + 'px'; t.style.top = b.top + 'px'; });
      d.addEventListener('mouseleave', () => this.$.tip.classList.add('hidden'));
      this.$.relics.append(d);
    }
  }
  offers(o: Offer[]) {
    const g = this.g, L = this.levelup;
    this.cur = o; this.banning = false; this.openAt = performance.now();
    const news = o.some((x) => x.kind === 'new');
    L.innerHTML = `<h1>Level ${g.level - g.pending + 1}</h1><div class="sub">${g.bar.full ? 'Your hands are full. Deepen what you know.' : news ? 'Choose a skill to learn or strengthen' : 'Choose a skill to strengthen'}</div><div class="cards"></div>
      <div class="row"><button class="btn" data-a="reroll">Reroll<small>${g.rerolls} left &middot; [4]</small></button>${!g.bar.full && news ? `<button class="btn" data-a="banish">Banish<small>${g.banishes} left &middot; [5]</small></button>` : ''}</div>`;
    const cards = L.querySelector('.cards')!;
    o.forEach((x, i) => {
      const c = el('button', { className: 'panel card' });
      if (x.kind === 'boon') c.innerHTML = `<div class="num">${i + 1}</div><div class="pic" style="background-image:url(${icon('ui_gold')})"></div><h2>${x.boon.name}</h2><div class="lvl upg">Boon</div><p>${x.boon.text}</p>`;
      else {
        const d = SKILL[x.id], big_ = x.level === 4 || x.level === MAX_LEVEL, leg = g.weapon.legendary?.skill === x.id, slot = g.bar.slots.indexOf(null);
        c.innerHTML = `<div class="num">${i + 1}</div><div class="pic" style="background-image:url(${icon('sk_' + x.id)})"></div><h2>${d.name}</h2>
          <div class="lvl ${x.kind === 'new' ? 'new' : 'upg'}">${x.kind === 'new' ? `New skill &middot; binds to ${{ RMB: 'right click', MMB: 'middle click' }[SLOTS[slot] as string] ?? SLOTS[slot]}` : `Level ${x.level - 1} &rarr; ${x.level}`}</div>
          <div class="pips">${Array.from({ length: MAX_LEVEL }, (_, k) => `<i class="${k < x.level - 1 ? 'on' : k === x.level - 1 ? 'nx' : ''}"></i>`).join('')}</div>
          <p class="${big_ ? 'big' : ''}">${esc(offerText(x))}</p><div class="tags">${d.tags.join(' &middot; ')}</div>${leg ? `<div class="syn">Empowered by ${esc(g.weapon.name)}</div>` : ''}`;
      }
      c.addEventListener('click', () => this.pick(i));
      c.addEventListener('mouseenter', () => g.sfx('hover', 0.25));
      cards.append(c);
    });
    L.querySelectorAll('[data-a]').forEach((b) => { (b as HTMLButtonElement).disabled = (b as HTMLElement).dataset.a === 'reroll' ? g.rerolls <= 0 : g.banishes <= 0; b.addEventListener('click', () => ((b as HTMLElement).dataset.a === 'reroll' ? this.reroll() : this.ban())); });
    L.classList.remove('hidden');
    g.audio.duck(true);
    this.onChoose?.();
  }
  private reroll() { const g = this.g; if (g.rerolls <= 0) return; g.rerolls--; g.sfx('pick', 0.5, 1.4); this.offers(g.makeOffers()); }
  private ban() { if (this.g.banishes <= 0 || !this.cur.some((o) => o.kind === 'new') || this.g.bar.full) return; this.banning = !this.banning; this.levelup.querySelectorAll('.card').forEach((c, i) => c.classList.toggle('ban', this.banning && this.cur[i].kind === 'new')); this.levelup.querySelector('.sub')!.textContent = this.banning ? 'Pick a new skill to remove from this run' : 'Choose a skill'; }
  private pick(i: number) {
    const g = this.g, o = this.cur[i];
    // A click held over from combat must not choose for the player.
    if (!o || g.phase !== 'choose' || performance.now() - this.openAt < 280) return;
    if (this.banning) { if (o.kind !== 'new') return; g.banishes--; g.banished.add(o.id); g.sfx('fire', 0.5, 1.3); this.offers(g.makeOffers()); return; }
    this.levelup.classList.add('hidden');
    g.audio.duck(false);
    g.choose(o);
  }
  /** Returns true if the key was used by the level-up screen. */
  key(code: string): boolean {
    if (this.g?.phase !== 'choose') return false;
    const n = /^(?:Digit|Numpad)([1-5])$/.exec(code);
    if (!n) return false;
    const k = +n[1];
    if (k <= 3) this.pick(k - 1); else if (k === 4) this.reroll(); else this.ban();
    return true;
  }

  // ------------------------------------------------------------ every frame
  update(cam: THREE.PerspectiveCamera, fps: number | null) {
    const g = this.g, p = g.p, set = (e: Element, t: string) => { if (e.textContent !== t) e.textContent = t; };
    this.frame++;
    this.slots.forEach((s, k) => {
      if (!k) return;
      const id = g.bar.slots[k - 1];
      if (!id) return;
      const c = p.coolFrac(id), ready = c.frac <= 0;
      s.cd.style.setProperty('--a', (c.frac * 360).toFixed(0) + 'deg');
      set(s.sec, !ready && c.left > 0.95 ? String(Math.ceil(c.left)) : '');
      set(s.stock, c.stock ? String(c.stock) : '');
      s.root.classList.toggle('off', !ready);
      if (ready && !s.was) { s.root.classList.remove('pulse'); void s.root.offsetWidth; s.root.classList.add('pulse'); }
      s.was = ready;
    });
    this.drawGlobe();
    set(this.$.globe.querySelector('span')!, `${Math.min(Math.round(p.max), Math.max(0, Math.ceil(p.hp)))}/${Math.round(p.max)}`);
    this.$.dodge.querySelectorAll('i').forEach((i, k) => i.classList.toggle('on', p.dodges > k));
    (this.$.xp.firstElementChild as HTMLElement).style.width = (g.xp / g.xpNext) * 100 + '%';
    set(this.$.lvl, `Level ${g.level}`);
    set(this.$.clock.firstElementChild!, clock(g.time)); set(this.$.clock.lastElementChild!, `${g.kills.toLocaleString()} slain`);
    const b = g.horde.bosses.find((e) => e.alive);
    this.$.boss.classList.toggle('hidden', !b);
    if (b) { set(this.$.boss.querySelector('b')!, b.def.name); const w = (b.hp / b.max) * 100 + '%'; (this.$.boss.querySelector('i') as HTMLElement).style.width = w; (this.$.boss.querySelector('u') as HTMLElement).style.width = w; }
    if (this.frame % 6 === 0) {
      const names: Record<string, string> = { bellow: 'Bellow', standard: 'Grave Standard', serenity: 'Serenity', venom: 'Venom Edge', cutthroat: 'Bloodrush', veil: 'Veiled', vault: 'Vault', ...Object.fromEntries(Object.entries(SHRINES).map(([k, s]) => [k, s.name])) };
      set(this.$.buffs, [...g.buffs].map(([k, v]) => `${names[k] ?? k} ${Math.ceil(v.t)}`).join('   \u00b7   '));
      const at = LANDMARKS.find((l) => Math.hypot(l.x - p.x, l.z - p.z) < l.r)?.name ?? 'The Flats';
      if (at !== this.place) { this.place = at; set(this.$.place, at); }
    }
    if (this.frame % 2) this.drawMap();
    this.updateLabels(cam);
    this.$.fps.classList.toggle('hidden', fps === null);
    if (fps !== null) set(this.$.fps, `${fps.toFixed(0)} fps  ${g.horde.alive} alive  ${g.view.renderer.info.render.calls} calls  ${(g.view.renderer.info.render.triangles / 1e6).toFixed(1)}M tris`);
  }

  private updateLabels(cam: THREE.PerspectiveCamera) {
    const g = this.g, live = new Set(g.field.drops);
    for (const [d, l] of this.labels) if (!live.has(d)) { l.remove(); this.labels.delete(d); }
    const placed: { x: number; y: number; w: number }[] = [];
    for (const d of [...g.field.drops].sort((a, b) => b.z - a.z)) {
      let l = this.labels.get(d);
      if (!l) {
        l = el('div', { className: `label ${d.w.rarity}` }, esc(d.w.name));
        l.addEventListener('mousedown', (e) => { e.stopPropagation(); g.field.take(d); });
        this.$.labels.append(l); this.labels.set(d, l);
      }
      this.v.set(d.x, 0.9, d.z).project(cam);
      const x = (this.v.x * 0.5 + 0.5) * innerWidth;
      let y = (-this.v.y * 0.5 + 0.5) * innerHeight;
      const off = Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05, w = l.offsetWidth || 120;
      for (let k = 0; k < 6; k++) { const o = placed.find((q) => Math.abs(q.x - x) < (q.w + w) / 2 && Math.abs(q.y - y) < 26); if (!o) break; y = o.y - 27; }
      placed.push({ x, y, w });
      l.style.display = off ? 'none' : ''; l.style.transform = `translate(${(x - w / 2).toFixed(0)}px, ${(y - 14).toFixed(0)}px)`;
      l.classList.toggle('near', d === g.field.near);
    }
    const n = g.field.near;
    if (n !== this.near) {
      this.near = n;
      this.$.compare.classList.toggle('hidden', !n);
      if (n) { this.$.compare.innerHTML = `${itemHtml(g, n.w, g.weapon)}<div class="worn"><span style="color:var(--dim)">Equipped</span>${itemHtml(g, g.weapon)}</div><div class="take">[G] or click its name to equip</div>`; if (!n.seen) { n.seen = true; g.sfx('hover', 0.4); } }
    }
  }

  private drawGlobe() {
    const g = this.g, c = this.globe, S = 216, f = Math.max(0, g.p.hp / g.p.max), t = g.time;
    this.hpShown += (f - this.hpShown) * 0.16;
    c.clearRect(0, 0, S, S);
    c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2, 0, 7); c.clip();
    c.fillStyle = '#0c0506'; c.fillRect(0, 0, S, S);
    const wave = (h: number, a: number, col: string | CanvasGradient, sp: number) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, S); for (let x = 0; x <= S; x += 8) c.lineTo(x, S * (1 - h) + Math.sin(x * 0.045 + t * sp) * a + Math.sin(x * 0.021 - t * sp * 0.6) * a); c.lineTo(S, S); c.fill(); };
    const gr = c.createLinearGradient(0, S * (1 - this.hpShown), 0, S);
    gr.addColorStop(0, '#d8261f'); gr.addColorStop(0.35, '#98110f'); gr.addColorStop(1, '#2e0405');
    wave(this.hpShown, 4, '#4d0a0a', 1.4); wave(this.hpShown - 0.015, 3.4, gr, 2.1);
    const sh = c.createRadialGradient(S * 0.36, S * 0.28, 4, S / 2, S / 2, S * 0.54);
    sh.addColorStop(0, '#ffffff52'); sh.addColorStop(0.22, '#ffffff0a'); sh.addColorStop(0.75, '#0000'); sh.addColorStop(1, '#000e');
    c.fillStyle = sh; c.fillRect(0, 0, S, S);
    if (g.p.safe > 0.4) { c.fillStyle = '#e8c56a44'; c.fillRect(0, 0, S, S); }
    c.restore();
  }

  private drawMap() {
    const g = this.g, c = this.map, S = 380, k = S / 2 / (MAP_R + 5), X = (v: number) => S / 2 + v * k;
    c.clearRect(0, 0, S, S);
    c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2, 0, 7); c.clip();
    c.fillStyle = '#0a1518'; c.fillRect(0, 0, S, S);
    c.fillStyle = '#25241f'; c.beginPath(); c.arc(S / 2, S / 2, MAP_R * k, 0, 7); c.fill();
    c.fillStyle = '#3a372e';
    for (const l of LANDMARKS) { c.beginPath(); c.arc(X(l.x), X(l.z), l.r * k * 0.8, 0, 7); c.fill(); }
    c.fillStyle = '#5a5446';
    for (const o of g.map.colliders) c.fillRect(X(o.x) - o.r * k, X(o.z) - o.r * k, o.r * k * 2, o.r * k * 2);
    c.fillStyle = '#a3302599';
    for (const e of g.horde.list) if (e.alive && !e.boss && !e.elite) c.fillRect(X(e.x) - 1.5, X(e.z) - 1.5, 3, 3);
    const dot = (x: number, z: number, r: number, col: string, ring = false) => { c.fillStyle = col; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.arc(X(x), X(z), r, 0, 7); c.fill(); if (ring) c.stroke(); };
    for (const s of g.field.shrines) if (!s.used) { const q = SHRINES[s.kind].color; c.fillStyle = `rgb(${q.map((v) => Math.min(255, v * 110)).join(',')})`; c.save(); c.translate(X(s.x), X(s.z)); c.rotate(Math.PI / 4); c.fillRect(-6, -6, 12, 12); c.strokeStyle = '#000'; c.strokeRect(-6, -6, 12, 12); c.restore(); }
    for (const q of g.field.chests) { c.fillStyle = q.grand ? '#c06bff' : '#e8b24a'; c.fillRect(X(q.x) - 6, X(q.z) - 5, 12, 10); c.strokeStyle = '#000'; c.lineWidth = 2; c.strokeRect(X(q.x) - 6, X(q.z) - 5, 12, 10); }
    for (const d of g.field.drops) dot(d.x, d.z, d.w.rarity === 'legendary' ? 7 : 4, { common: '#c9c5bb', magic: '#8aa6ff', rare: '#ffe066', legendary: '#ff8a2a' }[d.w.rarity], true);
    for (const e of g.horde.list) if (e.alive && (e.boss || e.elite)) dot(e.x, e.z, e.boss ? 10 : 6, e.boss ? '#ff2a1a' : '#ff7a4a', true);
    c.translate(X(g.p.x), X(g.p.z)); c.rotate(Math.PI - g.hero.yaw);
    c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -11); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }

  /** Skills, relics and weapon as a block of icons for the pause and end screens. */
  build(): string {
    const g = this.g;
    return `<div class="build"><div><img src="${weaponIcon(g.weapon)}" alt=""><span class="${g.weapon.rarity}">${g.weapon.rarity}</span></div>${g.bar.slots.map((id) => (id ? `<div><img src="${icon('sk_' + id)}" title="${SKILL[id].name}" alt="">${g.bar.levels[id]}</div>` : '')).join('')}</div>
      ${Object.keys(g.relics).length ? `<div class="build">${Object.entries(g.relics).map(([id, n]) => `<div style="width:42px"><img style="width:42px;height:42px" src="${icon('rl_' + id)}" title="${esc(RELIC[id].name)}: ${esc(RELIC[id].text)}" alt="">${n > 1 ? '&times;' + n : ''}</div>`).join('')}</div>` : ''}`;
  }
}
export { CLASS_INFO };
