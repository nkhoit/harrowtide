import * as THREE from 'three';
import { GEAR, GEAR_SLOTS, MATERIAL, RELIC, WEAPONS, type RelicDef } from '../data/items';
import { MAX_LEVEL, SKILL } from '../data/skills';
import { TOUCH } from '../engine/device';
import { averageHit, damageRating, isJunk, statsOf, survivalRating, type Comparison } from '../game/build';
import { castParams } from '../game/casts';
import { armourCut } from '../game/damage';
import type { Drop } from '../game/field';
import { SHRINES } from '../game/field';
import { CLASS_INFO, type Game, type GameUi } from '../game/game';
import { SLOTS, nextText, type Offer } from '../game/levelup';
import { attackOf, bonuses, skillBonus, worn, type Item } from '../game/loot';
import { LANDMARKS, MAP_R } from '../game/map';
import type { TouchUi } from './touch';

const BASE = import.meta.env.BASE_URL;
export const icon = (n: string) => `${BASE}icons/${n}.webp`;
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const big = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n)));
export const itemIcon = (i: Item) => {
  const tier = { common: 1, magic: 2, rare: 2, legendary: 3 }[i.rarity];
  if (i.slot === 'weapon') return icon(`wi_${i.type}_${tier}`);
  if (i.legendary) return icon('lg_' + i.legendary.id);
  return icon(i.slot === 'amulet' || i.slot === 'ring' ? `it_${i.slot}_${{ common: 1, magic: 2, rare: 3, legendary: 3 }[i.rarity]}` : `it_${i.slot}_${i.material}_${Math.min(2, tier)}`);
};
const keyName = (i: number) => ({ RMB: 'Right', MMB: 'Middle' })[SLOTS[i] as string] ?? SLOTS[i];
/** Skill text speaks of a cursor, which a phone does not have. */
const say = (s: string) => esc(TOUCH ? s.replace(/the cursor/g, 'your target') : s);
const pips = (level: number, next = false) => `<div class="pips">${Array.from({ length: MAX_LEVEL }, (_, k) => `<i class="${k < level ? 'on' : next && k === level ? 'nx' : ''}"></i>`).join('')}</div>`;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const k in props) if (k === 'style') e.style.cssText = props[k] as string; else (e as unknown as Record<string, unknown>)[k] = props[k];
  if (html) e.innerHTML = html;
  return e;
}

/** Everything an item does, in full. */
export function itemHtml(g: Game, i: Item): string {
  const leg = i.legendary, lost = (skill?: string) => (skill && !g.bar.levels[skill] ? ' <span class="dim">(not learned)</span>' : '');
  const noun = i.slot === 'weapon' ? WEAPONS[i.type].name : GEAR[i.slot].name.toLowerCase(), lines = bonuses(i), extra = lines.length - i.affixes.length;
  return `<h3 class="${i.rarity}">${esc(i.name)}</h3><div class="kind">${i.rarity} ${noun}</div>
    ${i.slot === 'weapon' ? `<div class="dps">${big(i.damage)} <span>damage, ${i.aps.toFixed(1)} attacks per second</span></div><div class="${i.twist ? 'twist' : 'kind'}">${attackOf(i).how}</div>` : ''}
    <ul>${lines.map((t, k) => `<li${k < extra ? ' class="base"' : ''}>${esc(t)}${k < extra ? '' : lost(i.affixes[k - extra].skill)}</li>`).join('')}</ul>
    ${leg ? `<div class="power">${esc(leg.text)}</div><div class="fl">${esc(leg.flavour)}</div>${g.bar.levels[leg.skill] ? '' : `<div class="note">${SKILL[leg.skill].name} will be offered more often</div>`}` : ''}`;
}

/** What a skill is and what it grows into, for reading before a run. */
export function skillCard(id: string): string {
  const d = SKILL[id];
  return `<h3>${d.name}</h3><div class="tags">${d.tags.join(', ')}</div><div>${say(d.desc)}</div>
    <div class="tags">${d.base.cd ? `${d.base.cd}s cooldown` : 'No cooldown'}</div>
    <div class="grow"><b>Level 4</b><span>${esc(d.up[2].t)}</span><b>Level 7</b><span>${esc(d.up[5].t)}</span></div>`;
}

const VERDICT: Record<Comparison['verdict'], [mark: string, word: string]> = { upgrade: ['\u25b2', 'Upgrade'], downgrade: ['\u25bc', 'Downgrade'], trade: ['\u25c6', 'Trade-off'], even: ['=', 'No real change'] };
/** The verdict first, big enough to read mid-fight; what makes it up below. */
export function compareHtml(g: Game, i: Item, c: Comparison): string {
  const old = g.gear[i.slot], [mark, word] = VERDICT[c.verdict], show = c.lines.slice(0, c.gains || c.loses ? 4 : 6);
  const pct = (v: number, what: string) => { const n = Math.round(Math.abs(v)); return `<div class="${n ? (v > 0 ? 'up' : 'down') : 'dim'}"><b>${n ? (v > 0 ? '+' : '\u2212') + n + '%' : '\u00b10'}</b>${what}</div>`; };
  return `<div class="verdict v-${c.verdict}"><b>${mark} ${word}</b><span>${GEAR[i.slot].name}</span></div>
    <div class="two">${pct(c.damage, 'damage')}${pct(c.survival, 'survival')}</div>
    ${c.gains ? `<div class="power"><b>New power</b> ${esc(c.gains.text)}${g.bar.levels[c.gains.skill] ? '' : ` <span class="dim">(${SKILL[c.gains.skill].name} not learned)</span>`}</div>` : ''}
    ${c.loses ? `<div class="power gone"><b>Loses</b> ${esc(c.loses.text)}</div>` : ''}
    <ul>${show.map((l) => `<li class="${l.good === null ? 'twist' : l.good ? 'up' : 'down'}">${esc(TOUCH ? l.text.replace('Left click', 'Attack') : l.text)}</li>`).join('')}${c.lines.length > show.length ? `<li class="dim">and ${c.lines.length - show.length} smaller</li>` : ''}</ul>
    <div class="pair"><span class="${i.rarity}">${esc(i.name)}</span>${old ? ` for <span class="${old.rarity}">${esc(old.name)}</span>` : ''}</div>
    <div class="take">${TOUCH ? 'Swap' : '<kbd>G</kbd> swap'}</div>`;
}

export class Hud implements GameUi {
  root = el('div', { id: 'hud' });
  onChoose: (() => void) | null = null;
  ended: (won: boolean) => void = () => {};
  touch: TouchUi | null = null;
  private g!: Game;
  private $: Record<string, HTMLElement> = {};
  private slots: { root: HTMLElement; cd: HTMLElement; sec: HTMLElement; lv: HTMLElement; ic: HTMLElement; stock: HTMLElement; was: boolean; sig: string }[] = [];
  private labels = new Map<Drop, HTMLElement>();
  private cur: Offer[] = []; private banning = false; private openAt = 0;
  private map: CanvasRenderingContext2D; private globe: CanvasRenderingContext2D;
  private drag: { from: number; ghost: HTMLElement } | null = null;
  private frame = 0; private hpShown = 1; private near: Drop | null = null; private nearRev = -1; private place = ''; private v = new THREE.Vector3();
  private levelup = el('div', { id: 'levelup', className: 'screen hidden' });

  constructor(private host: HTMLElement) {
    this.root.innerHTML = `
      <div id="globe"><canvas width="216" height="216"></canvas><img src="${BASE}ui/ui_orb.webp" alt=""><span></span></div>
      <div id="dodge"><i></i><i></i>${TOUCH ? `<img src="${icon('sk_dodge')}" alt="Dodge">` : '&nbsp;Space'}</div>
      <div id="buffs"></div><div id="lvl"></div><div id="bar"></div><div id="xp"><i></i></div>
      <div id="clock"><b></b><span></span></div>
      <div id="boss" class="hidden"><b></b><div><u></u><i></i></div></div>
      <canvas id="map" width="380" height="380"></canvas><div id="place"></div>
      <div id="relics"></div><div id="toasts"></div><div id="ban"></div><div id="labels"></div>
      <div id="compare" class="item hidden"></div><div id="tip" class="panel hidden"></div><div id="fps" class="hidden"></div>`;
    for (const id of ['globe', 'dodge', 'buffs', 'lvl', 'bar', 'xp', 'clock', 'boss', 'map', 'place', 'relics', 'toasts', 'ban', 'labels', 'compare', 'tip', 'fps']) this.$[id] = this.root.querySelector('#' + id)!;
    this.map = (this.$.map as HTMLCanvasElement).getContext('2d')!;
    this.globe = this.$.globe.querySelector('canvas')!.getContext('2d')!;
    for (let i = -1; i < SLOTS.length; i++) this.makeSlot(i);
    host.append(this.root, this.levelup);
    addEventListener(TOUCH ? 'pointermove' : 'mousemove', (e) => {
      if (!this.drag) return;
      this.drag.ghost.style.left = e.clientX - 28 + 'px'; this.drag.ghost.style.top = e.clientY - 28 + 'px';
      // A finger keeps its first target, so what it is over has to be looked up.
      if (TOUCH) { const at = this.under(e); this.sheetEl.querySelectorAll('.skill').forEach((r) => r.classList.toggle('over', r === at)); }
    });
    addEventListener(TOUCH ? 'pointerup' : 'mouseup', (e) => this.drop(e));
    if (TOUCH) addEventListener('pointercancel', () => { this.drag?.ghost.remove(); this.drag = null; });
  }

  private makeSlot(i: number) {
    const r = el('div', { className: 'slot' + (i < 0 ? ' lmb' : '') }, `<div class="ic"></div><div class="cd"></div><img class="fr" src="${BASE}ui/ui_slot.webp" alt=""><div class="sec"></div><div class="lv"></div><div class="stock"></div><div class="key">${i < 0 ? 'Left click' : keyName(i)}</div>`);
    const q = (c: string) => r.querySelector(c) as HTMLElement;
    this.slots.push({ root: r, ic: q('.ic'), cd: q('.cd'), sec: q('.sec'), lv: q('.lv'), stock: q('.stock'), was: true, sig: '' });
    this.$.bar.append(r);
    r.dataset.slot = String(i);
    if (TOUCH) return;
    r.addEventListener('mouseenter', () => { if (this.drag && i >= 0) r.classList.add('over'); else this.slotTip(i, r); });
    r.addEventListener('mouseleave', () => { r.classList.remove('over'); this.$.tip.classList.add('hidden'); });
    r.addEventListener('mousedown', (e) => { if (i >= 0) this.grab(e, i); });
  }
  /** Start dragging the skill in slot `i`, from the hotbar or the pause screen. */
  private grab(e: MouseEvent, i: number) {
    if (e.button || !this.g.bar.slots[i]) return;
    const ghost = el('div', { style: `position:fixed;width:56px;height:56px;pointer-events:none;z-index:20;opacity:.9;border:1px solid var(--gold);background:url(${icon('sk_' + this.g.bar.slots[i])}) center/cover;left:${e.clientX - 28}px;top:${e.clientY - 28}px` });
    document.body.append(ghost);
    this.drag = { from: i, ghost };
    this.$.tip.classList.add('hidden');
  }
  private under(e: MouseEvent) { return (TOUCH ? document.elementFromPoint(e.clientX, e.clientY) : (e.target as HTMLElement))?.closest?.('[data-slot]') as HTMLElement | null; }
  private drop(e: MouseEvent) {
    if (!this.drag) return;
    const to = this.under(e);
    this.drag.ghost.remove();
    if (to && +to.dataset.slot! >= 0) { this.g.bar.swap(this.drag.from, +to.dataset.slot!); this.hotbar(); this.fillSheet(); }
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
        <div class="next">${lv < MAX_LEVEL ? `Next: ${esc(nextText(id!, lv + bonus))}` : 'Mastered'}</div><div class="dim" style="font-size:13px">Drag to another slot to rebind</div>`;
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
      s.ic.style.backgroundImage = k ? (id ? `url(${icon('sk_' + id)})` : '') : `url(${itemIcon(g.weapon)})`;
      if (s.sig && s.sig !== sig && (k === 0 || id)) { s.root.classList.remove('fresh'); void s.root.offsetWidth; s.root.classList.add('fresh'); }
      s.sig = sig;
      const lv = id ? g.bar.levels[id] : 0, bonus = id ? skillBonus(g.gear, id) + g.s.allSkills : 0;
      s.lv.textContent = id ? String(lv + bonus) : ''; s.lv.style.color = bonus ? 'var(--magic)' : '';
      if (!id) { s.cd.style.setProperty('--a', '0deg'); s.sec.textContent = s.stock.textContent = ''; }
    });
    this.touch?.layout(g.bar);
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
      if (!TOUCH) d.addEventListener('mouseenter', () => { const t = this.$.tip; t.innerHTML = `<h3 class="${r.rarity}">${esc(r.name)}${g.relics[id] > 1 ? ` &times;${g.relics[id]}` : ''}</h3><div>${esc(r.text)}</div>`; t.classList.remove('hidden'); const b = d.getBoundingClientRect(); t.style.left = b.right + 14 + 'px'; t.style.top = b.top + 'px'; });
      d.addEventListener('mouseleave', () => this.$.tip.classList.add('hidden'));
      this.$.relics.append(d);
    }
  }
  offers(o: Offer[]) {
    const g = this.g, L = this.levelup;
    this.cur = o; this.banning = false; this.openAt = performance.now();
    const news = o.some((x) => x.kind === 'new');
    L.innerHTML = `<h1>Level ${g.level - g.pending + 1}</h1><div class="sub">${g.bar.full ? 'Your hands are full. Deepen what you know.' : news ? 'Choose a skill to learn or strengthen' : 'Choose a skill to strengthen'}</div><div class="cards"></div>
      <div class="row"><button class="btn" data-a="reroll">Reroll<small>${g.rerolls} left${TOUCH ? '' : ' &middot; [4]'}</small></button>${!g.bar.full && news ? `<button class="btn" data-a="banish">Banish<small>${g.banishes} left${TOUCH ? '' : ' &middot; [5]'}</small></button>` : ''}</div>`;
    const cards = L.querySelector('.cards')!;
    o.forEach((x, i) => {
      const c = el('button', { className: 'panel card' });
      if (x.kind === 'boon') c.innerHTML = `<div class="num">${i + 1}</div><div class="pic" style="background-image:url(${icon('ui_gold')})"></div><h2>${x.boon.name}</h2><div class="lvl upg">Boon</div><p>${x.boon.text}</p>`;
      else {
        const d = SKILL[x.id], to = x.level + skillBonus(g.gear, x.id) + g.s.allSkills, big_ = x.kind === 'up' && (to === 4 || to === MAX_LEVEL), leg = worn(g.gear).find((w) => w.legendary?.skill === x.id), slot = g.bar.slots.indexOf(null);
        c.innerHTML = `<div class="num">${i + 1}</div><div class="pic" style="background-image:url(${icon('sk_' + x.id)})"></div><h2>${d.name}</h2>
          <div class="lvl ${x.kind === 'new' ? 'new' : 'upg'}">${x.kind === 'new' ? TOUCH ? 'New skill' : `New skill &middot; binds to ${{ RMB: 'right click', MMB: 'middle click' }[SLOTS[slot] as string] ?? SLOTS[slot]}` : `Level ${x.level - 1} &rarr; ${x.level}`}</div>
          ${pips(x.level - 1, true)}
          <p class="${big_ ? 'big' : ''}">${x.kind === 'new' ? say(d.desc) : esc(nextText(x.id, to - 1))}</p><div class="tags">${d.tags.join(' &middot; ')}</div>${leg ? `<div class="syn">Empowered by ${esc(leg.name)}</div>` : ''}`;
      }
      c.addEventListener('click', () => this.pick(i));
      if (!TOUCH) c.addEventListener('mouseenter', () => g.sfx('hover', 0.25));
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
    if (!o || g.phase !== 'choose' || performance.now() - this.openAt < (TOUCH ? 450 : 280)) return;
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
        l = el('div');
        if (!TOUCH) l.addEventListener('mousedown', (e) => { e.stopPropagation(); g.field.take(d); });
        this.$.labels.append(l); this.labels.set(d, l);
      }
      const near = d === g.field.near, sig = `${d.rev}${near}`;
      if (l.dataset.sig !== sig) {
        // Arrows say from a distance whether an item is worth walking to. Worse ones shrink to a mark until they are underfoot.
        const bare = !g.gear[d.i.slot], junk = isJunk(d.cmp) && !near, v = bare ? 'upgrade' : d.cmp.verdict;
        l.dataset.sig = sig;
        l.className = `label ${d.i.rarity}${near ? ' near' : ''}${junk ? ' junk' : ''}`;
        l.innerHTML = junk ? '' : `<i class="v-${v}">${v === 'even' ? '' : VERDICT[v][0]}</i>${esc(d.i.name)}`;
      }
      this.v.set(d.x, 0.9, d.z).project(cam);
      const x = (this.v.x * 0.5 + 0.5) * innerWidth;
      let y = (-this.v.y * 0.5 + 0.5) * innerHeight;
      const off = Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05, w = l.offsetWidth || 12;
      for (let k = 0; k < 6; k++) { const o = placed.find((q) => Math.abs(q.x - x) < (q.w + w) / 2 && Math.abs(q.y - y) < 26); if (!o) break; y = o.y - 27; }
      placed.push({ x, y, w });
      l.style.display = off ? 'none' : ''; l.style.transform = `translate(${(x - w / 2).toFixed(0)}px, ${(y - 14).toFixed(0)}px)`;
    }
    const n = g.field.near;
    if (n !== this.near || (n && n.rev !== this.nearRev)) {
      const box = this.$.compare;
      // Beside the hero, on the item's side and clear of its label. It stays put while shown, so the text never jumps.
      if (n && n !== this.near) {
        const l = this.labels.get(n)!.getBoundingClientRect(), left = n.x < g.p.x, mid = innerWidth / 2;
        box.classList.toggle('left', left);
        box.style.setProperty('--off', `${Math.min(mid - 300, Math.max(170, (left ? mid - l.left : l.right - mid) + 12)).toFixed(0)}px`);
      }
      this.near = n; this.nearRev = n?.rev ?? -1;
      box.classList.toggle('hidden', !n);
      if (n) { box.innerHTML = compareHtml(g, n.i, n.cmp); if (!n.seen) { n.seen = true; g.sfx('hover', 0.4); } }
    }
  }

  /** A tap on the comparison card or on an item's name swaps. Names are small, so the nearest one within a fingertip counts. */
  tap(x: number, y: number) {
    const off = (e: HTMLElement) => { const b = e.getBoundingClientRect(); return Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)); };
    if (this.near && off(this.$.compare) < 8) { this.g.field.take(this.near); return; }
    let best: Drop | null = null, bd = 18;
    for (const [d, l] of this.labels) if (l.style.display !== 'none' && off(l) < bd) { bd = off(l); best = d; }
    if (best) this.g.field.take(best);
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
    const g = this.g, c = this.map, S = 380, k = S / 2 / (MAP_R + 5), X = (v: number) => S / 2 + v * k, m = this.touch ? 1.7 : 1;
    c.clearRect(0, 0, S, S);
    c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2, 0, 7); c.clip();
    c.fillStyle = '#0a1518'; c.fillRect(0, 0, S, S);
    c.fillStyle = '#25241f'; c.beginPath(); c.arc(S / 2, S / 2, MAP_R * k, 0, 7); c.fill();
    c.fillStyle = '#3a372e';
    for (const l of LANDMARKS) { c.beginPath(); c.arc(X(l.x), X(l.z), l.r * k * 0.8, 0, 7); c.fill(); }
    c.fillStyle = '#5a5446';
    for (const o of g.map.colliders) c.fillRect(X(o.x) - o.r * k, X(o.z) - o.r * k, o.r * k * 2, o.r * k * 2);
    c.fillStyle = '#a3302599';
    for (const e of g.horde.list) if (e.alive && !e.boss && !e.elite) c.fillRect(X(e.x) - 1.5 * m, X(e.z) - 1.5 * m, 3 * m, 3 * m);
    const dot = (x: number, z: number, r: number, col: string, ring = false) => { c.fillStyle = col; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.arc(X(x), X(z), r * m, 0, 7); c.fill(); if (ring) c.stroke(); };
    for (const s of g.field.shrines) if (!s.used) { const q = SHRINES[s.kind].color; c.fillStyle = `rgb(${q.map((v) => Math.min(255, v * 110)).join(',')})`; c.save(); c.translate(X(s.x), X(s.z)); c.rotate(Math.PI / 4); c.scale(m, m); c.fillRect(-6, -6, 12, 12); c.strokeStyle = '#000'; c.strokeRect(-6, -6, 12, 12); c.restore(); }
    for (const q of g.field.chests) { c.fillStyle = q.grand ? '#c06bff' : '#e8b24a'; c.fillRect(X(q.x) - 6 * m, X(q.z) - 5 * m, 12 * m, 10 * m); c.strokeStyle = '#000'; c.lineWidth = 2; c.strokeRect(X(q.x) - 6 * m, X(q.z) - 5 * m, 12 * m, 10 * m); }
    for (const d of g.field.drops) if (!isJunk(d.cmp)) dot(d.x, d.z, d.i.legendary ? 7 : 4, { common: '#c9c5bb', magic: '#8aa6ff', rare: '#ffe066', legendary: '#ff8a2a' }[d.i.rarity], true);
    for (const e of g.horde.list) if (e.alive && (e.boss || e.elite)) dot(e.x, e.z, e.boss ? 10 : 6, e.boss ? '#ff2a1a' : '#ff7a4a', true);
    c.translate(X(g.p.x), X(g.p.z)); c.rotate(Math.PI - g.hero.yaw); c.scale(m, m);
    c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -11); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }

  // ------------------------------------------------------------ pause and end screens
  private sheetEl = el('div', { className: 'sheet' });
  /** Gear, skills and totals for the pause screen. Skills can be dragged to other keys. */
  sheet() { this.fillSheet(); return this.sheetEl; }
  fillSheet() {
    const g = this.g, s = g.s, S = this.sheetEl, w = g.weapon, near = g.field.near, stand = statsOf(g.build);
    const gear = GEAR_SLOTS.map((k) => { const i = g.gear[k]; return i ? `<div class="gear item ${k}"><img src="${itemIcon(i)}" alt=""><div>${itemHtml(g, i)}</div></div>`
      : `<div class="gear item none"><img src="${icon(k === 'amulet' || k === 'ring' ? `it_${k}_1` : `it_${k}_${MATERIAL[g.cls]}_1`)}" alt=""><div><h3>${GEAR[k].name}</h3><div class="kind">Empty. ${GEAR[k].about}</div></div></div>`; }).join('');
    const T = this.touch, keyed = (i: number, id: string | null) => (!T ? `<kbd>${keyName(i)}</kbd>` : id ? `<button class="btn auto${T.isAuto(id) ? ' on' : ''}" data-auto="${id}">Auto ${T.isAuto(id) ? 'on' : 'off'}</button>` : '');
    const skills = g.bar.slots.map((id, i) => {
      if (!id) return `<div class="skill none" data-slot="${i}"><span class="ic"></span><div>${keyed(i, id)} <span class="dim">Empty</span></div></div>`;
      const d = SKILL[id], lv = g.bar.levels[id], c = castParams(g, id), p = c.p, up = c.lv - lv, cd = p.cd / (1 + s.cdr / 100);
      const facts = [p.m ? `hits for ${big(averageHit(s, w, { mult: p.m, elem: d.elem, tags: d.tags }))}` : '', cd ? `${cd.toFixed(1)}s cooldown` : '', d.tags.includes('area') && p.r ? `${p.r.toFixed(1)}m reach` : '', d.tags.includes('duration') && p.d ? `lasts ${p.d.toFixed(1)}s` : ''].filter(Boolean);
      return `<div class="skill" data-slot="${i}"><img class="ic" src="${icon('sk_' + id)}" alt="" draggable="false"><div><h3>${d.name}</h3>${keyed(i, id)}<span class="lvl">Level ${lv}${up ? ` <span class="magic">+${up}</span>` : ''}</span>${pips(lv)}
        <p>${say(d.desc)}</p><div class="facts">${facts.join(' &middot; ')}</div><div class="next">${lv < MAX_LEVEL ? `Next: ${esc(nextText(id, c.lv))}` : 'Mastered'}</div></div></div>`;
    }).join('');
    const row = (n: string, v: string | number, show: unknown = v) => (show ? `<dt>${n}</dt><dd>${v}</dd>` : ''), pc = (n: string, v: number) => row(n, `${v > 0 ? '+' : ''}${Math.round(v)}%`, Math.round(v));
    const totals = `<div class="two big"><div><b>${big(damageRating(g.build, stand))}</b>damage</div><div><b>${big(survivalRating(g.build, stand))}</b>survival</div></div>
      <dl>${row('Life', `${Math.min(Math.round(g.p.max), Math.ceil(g.p.hp))} / ${Math.round(g.p.max)}`)}${row('Armour', `${Math.round(s.armour)} (${Math.round(armourCut(s.armour) * 100)}% less damage taken)`, s.armour)}${row('Life per second', (1.2 + s.regen + g.p.max * 0.004).toFixed(1))}${row('Life per kill', s.onKill.toFixed(1), s.onKill)}${row('Leech', s.leech.toFixed(1) + '%', s.leech)}${pc('Movement speed', s.move)}${pc('Dodge recovery', s.dodge)}
      ${pc('Damage', s.dmg)}${pc('More damage', s.more)}${pc('Physical damage', s.phys)}${pc('Fire damage', s.fire)}${pc('Cold damage', s.cold)}${pc('Lightning damage', s.lightning)}${pc('Poison damage', s.poison)}${pc('Melee damage', s.melee)}${pc('Projectile damage', s.projectile)}${pc('Area damage', s.area)}${pc('Summon damage', s.summon)}${pc('Ailment damage', s.ailment)}
      ${pc('Attack and cast speed', s.aspd)}${pc('Cooldown recovery', s.cdr)}${row('Critical chance', `${Math.min(100, Math.round(w.crit + s.crit))}%`)}${row('Critical damage', `\u00d7${(1.5 + s.critMult / 100).toFixed(2)}`)}${pc('Area of effect', s.aoe)}${pc('Skill duration', s.duration)}${row('Extra projectiles', s.proj)}${row('Extra pierce', s.pierce)}${pc('Skill repeat chance', s.echo)}
      ${pc('Chance to bleed', s.cBleed)}${pc('Chance to ignite', s.cIgnite)}${pc('Chance to chill', s.cChill)}${pc('Chance to shock', s.cShock)}${pc('Chance to poison', s.cPoison)}${pc('Luck', s.luck)}${pc('Experience', s.xp)}${pc('Pickup radius', s.pickup)}</dl>`;
    const relics = Object.entries(g.relics).map(([id, n]) => `<li><img src="${icon('rl_' + id)}" alt=""><span><b class="${RELIC[id].rarity}">${esc(RELIC[id].name)}${n > 1 ? ` &times;${n}` : ''}</b>${esc(RELIC[id].text)}</span></li>`).join('');
    S.innerHTML = `<section class="gears"><h2>Worn</h2>${near ? `<div class="feet"><div class="item">${itemHtml(g, near.i)}</div><div class="item">${compareHtml(g, near.i, near.cmp)}</div></div>` : ''}<div class="grid">${gear}</div></section>
      <section class="skills"><h2>Skills <small>${T ? 'drag a picture to change places' : 'drag to change keys'}</small></h2>${skills}</section>
      <section class="totals"><h2>Totals</h2>${totals}${relics ? `<h2>Relics</h2><ul class="relics">${relics}</ul>` : ''}</section>`;
    if (T) {
      S.querySelectorAll<HTMLElement>('.skill img.ic').forEach((r) => r.addEventListener('pointerdown', (e) => { e.preventDefault(); this.grab(e, +(r.parentElement as HTMLElement).dataset.slot!); }));
      S.querySelectorAll<HTMLElement>('[data-auto]').forEach((b) => b.addEventListener('click', () => { T.setAuto(b.dataset.auto!, !T.isAuto(b.dataset.auto!)); this.hotbar(); this.fillSheet(); }));
      S.querySelector('.feet')?.addEventListener('click', () => { if (g.field.near) { g.field.take(g.field.near); this.fillSheet(); } });
      return;
    }
    S.querySelectorAll<HTMLElement>('.skill').forEach((r) => {
      r.addEventListener('mousedown', (e) => { e.preventDefault(); this.grab(e, +r.dataset.slot!); });
      r.addEventListener('mouseenter', () => { if (this.drag) r.classList.add('over'); });
      r.addEventListener('mouseleave', () => r.classList.remove('over'));
    });
  }
  /** Gear, skills and relics as rows of icons for the end screen. */
  build(): string {
    const g = this.g;
    return `<div class="build">${worn(g.gear).map((i) => `<div><img class="${i.rarity}" src="${itemIcon(i)}" title="${esc(i.name)}: ${esc(bonuses(i).join(', '))}" alt=""></div>`).join('')}</div>
      <div class="build">${g.bar.slots.map((id) => (id ? `<div><img src="${icon('sk_' + id)}" title="${SKILL[id].name}" alt="">${g.bar.levels[id]}</div>` : '')).join('')}</div>
      ${Object.keys(g.relics).length ? `<div class="build">${Object.entries(g.relics).map(([id, n]) => `<div style="width:42px"><img style="width:42px;height:42px" src="${icon('rl_' + id)}" title="${esc(RELIC[id].name)}: ${esc(RELIC[id].text)}" alt="">${n > 1 ? '&times;' + n : ''}</div>`).join('')}</div>` : ''}`;
  }
}
export { CLASS_INFO };
