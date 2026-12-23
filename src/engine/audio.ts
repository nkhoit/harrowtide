const BASE = import.meta.env.BASE_URL;
/** Minimum seconds between two plays of the same sound, so a horde does not become noise. */
const GAP: Record<string, number> = { flesh: 0.032, bone: 0.032, clang: 0.04, die: 0.05, crumble: 0.05, gib: 0.06, xp: 0.04, crit: 0.06, boom_s: 0.05, boom: 0.07, ice: 0.06, shatter: 0.06, freeze: 0.08, zap: 0.05, foebolt: 0.05, hurt: 0.15, tick_ice: 0.05, thud: 0.05 };
/**
 * Sounds that must be heard over any fight. They bypass the crowd's compressor, never lose their voice to it,
 * and turn it down while they speak: [decibels, seconds].
 */
const CUES: Record<string, [number, number]> = {
  hurt: [5, 0.18], death: [12, 2.4], revive: [10, 1.6], level: [9, 1.1], boss: [8, 2.6], boss_die: [8, 2.2], roar: [5, 0.9], surge: [9, 1.9],
  drop_legend: [9, 1.5], drop_rare: [5, 0.6], relic: [3, 0.6], tide: [4, 1], shrine: [4, 1], victory: [0, 0], defeat: [0, 0], pick: [0, 0], hover: [0, 0], equip: [0, 0],
};
/** First to go when too many voices are running. */
const FILLER = new Set(['xp', 'step', 'thud', 'tick_ice', 'freeze']);
const LAYERS = ['ambient', 'drums', 'dread', 'boss'] as const;

/** A take other than the last one, given a random number in 0..1. */
export const nextTake = (count: number, last: number, r: number) => (count < 2 ? 0 : last < 0 ? Math.floor(r * count) : (last + 1 + Math.floor(r * (count - 1))) % count);

/** One-shot sounds with several takes, pitch and pan, plus four music stems that fade with the action. */
export class Audio {
  ctx = new AudioContext();
  private buf: Record<string, AudioBuffer[]> = {};
  private last: Record<string, number> = {};
  private took: Record<string, number> = {};
  private master: GainNode; private fx: GainNode; private dip: GainNode; private cues: GainNode; private music: GainNode;
  private stems: Record<string, GainNode> = {};
  loaded = false; failed = false;
  private started = false; private voices = 0; private level = -1; private hold = 0;
  private heavyAt = -9; private onFlesh = false; private dipEnd = 0; private dipBy = 0;

  constructor() {
    const c = this.ctx, comp = c.createDynamicsCompressor(), crowd = c.createGain(), guard = c.createWaveShaper();
    comp.threshold.value = -15; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.14;
    // Straight through up to 0.75, then a soft ceiling, so nothing can clip however much is going on.
    guard.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = i / 2048 - 1, a = Math.abs(x); return a < 0.75 ? x : Math.sign(x) * (0.75 + 0.23 * Math.tanh((a - 0.75) / 0.23)); });
    this.master = c.createGain(); this.fx = c.createGain(); this.dip = c.createGain(); this.cues = c.createGain(); this.music = c.createGain();
    this.fx.connect(this.dip).connect(comp); this.music.connect(comp);
    comp.connect(crowd).connect(guard); this.cues.connect(guard); guard.connect(this.master).connect(c.destination);
    // The compressor lifts everything by several dB, so the cues that skip it are raised to match.
    crowd.gain.value = 0.8; this.cues.gain.value = 1.4; this.music.gain.value = 0.68;
  }
  async load() {
    const get = async (f: string) => (await fetch(`${BASE}audio/${f}.ogg`)).arrayBuffer();
    const [takes, pack]: [Record<string, [number, number][]>, ArrayBuffer] = await Promise.all([fetch(BASE + 'audio/index.json').then((r) => r.json()), get('sfx')]);
    await Promise.all([
      ...LAYERS.map(async (l) => { this.buf['mus_' + l] = [await this.ctx.decodeAudioData(await get('mus_' + l))]; }),
      ...Object.entries(takes).map(async ([n, spans]) => { this.buf[n] = await Promise.all(spans.map(([at, size]) => this.ctx.decodeAudioData(pack.slice(at, at + size)))); }),
    ]);
    this.loaded = true;
  }
  /** Browsers only allow sound after a gesture. iOS also takes it away for a call or the lock screen, and gives it back the same way. */
  unlock() {
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    if (this.started || !this.buf.mus_ambient) return;
    this.started = true;
    const t = this.ctx.currentTime + 0.05;
    for (const l of LAYERS) {
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
      s.buffer = this.buf['mus_' + l][0]; s.loop = true; g.gain.value = l === 'ambient' ? 0.9 : 0;
      s.connect(g).connect(this.music); s.start(t); this.stems[l] = g;
    }
  }
  volume(master: number, music: number) { this.master.gain.value = master; this.music.gain.value = 0.76 * music; }
  /** 0 calm, 1 skirmish, 2 swarm, 3 boss. Rises at once, falls after a few seconds. */
  intensity(n: number, force = false) {
    const t = this.ctx.currentTime;
    if (!this.started || (n < this.level && !force && t < this.hold) || n === this.level) return;
    if (n > this.level) this.hold = t + 7;
    this.level = n;
    const v: Record<string, number> = { ambient: n === 3 ? 0.4 : 0.9, drums: [0, 0.6, 0.85, 0.7][n], dread: [0, 0, 0.7, 0.5][n], boss: n === 3 ? 0.95 : 0 };
    for (const l of LAYERS) this.stems[l].gain.setTargetAtTime(v[l], t, n > 0 ? 0.8 : 2);
  }
  /** The final mix as a stream, for recording. */
  stream() { const d = this.ctx.createMediaStreamDestination(); this.master.connect(d); return d.stream; }
  duck(on: boolean) { this.fx.gain.setTargetAtTime(on ? 0.25 : 1, this.ctx.currentTime, 0.08); }

  play(name: string, vol = 1, rate = 1, pan = 0) {
    // Background whirr, such as a flight of thrown axes, must not use up the voices of real blows.
    const t = this.ctx.currentTime, cue = CUES[name], faint = vol < 0.25, gap = Math.max(GAP[name] ?? 0.02, faint ? 0.07 : 0);
    if (!this.buf[name] || this.ctx.state !== 'running' || t - (this.last[name] ?? -9) < gap) return;
    if (!cue && this.voices > (faint || FILLER.has(name) ? 26 : 46)) return;
    this.last[name] = t;
    this.voice(name, vol, rate, pan);
    if (cue?.[0]) this.dipFor(cue[0], cue[1]);
    else this.weigh(name, vol, rate, pan);
  }

  /** Extra layers for the blows that should land hardest, at most one set every 90 ms so a crowd stays legible. */
  private weigh(name: string, vol: number, rate: number, pan: number) {
    const t = this.ctx.currentTime, R = Math.random;
    if (name === 'flesh' || name === 'bone' || name === 'clang') this.onFlesh = name === 'flesh';
    if (name === 'slam') { this.voice('rock', vol * 0.8, rate + 0.1, pan); return; }
    if (name === 'meteor' || (name === 'boom' && vol >= 0.8)) { this.voice('rock', vol * 0.5, rate, pan); return; }
    const hit = name === 'flesh' || name === 'bone' || name === 'clang';
    if (!(name === 'gib' || name === 'crit' || (name === 'crumble' && vol > 0.5) || (hit && vol > 0.6)) || t - this.heavyAt < 0.09) return;
    this.heavyAt = t;
    this.voice('slam', vol * 0.42, 1.45 + R() * 0.2, pan);
    if (this.onFlesh && name !== 'gib' && name !== 'crumble') this.voice('gib', vol * 0.4, 1.1 + R() * 0.2, pan);
  }

  private dipFor(db: number, sec: number) {
    const t = this.ctx.currentTime, g = this.dip.gain;
    if (t < this.dipEnd && db < this.dipBy) return; // a graze must not end the hush around a legendary
    this.dipEnd = t + sec; this.dipBy = db;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(10 ** (-db / 20), t, 0.012);
    g.setTargetAtTime(1, t + sec, 0.2);
  }

  private voice(name: string, vol: number, rate: number, pan: number) {
    const takes = this.buf[name];
    if (!takes?.length) return;
    const k = (this.took[name] = nextTake(takes.length, this.took[name] ?? -1, Math.random())), far = Math.max(0, Math.abs(pan) - 0.6);
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    s.buffer = takes[k]; s.playbackRate.value = Math.max(0.3, rate);
    g.gain.value = (vol * (takes.length > 1 ? 0.9 + Math.random() * 0.2 : 1)) / (1 + far * 1.6);
    p.pan.value = Math.max(-0.75, Math.min(0.75, pan * 0.7));
    s.connect(g).connect(p).connect(CUES[name] ? this.cues : this.fx);
    this.voices++; s.onended = () => this.voices--;
    s.start();
  }
}
