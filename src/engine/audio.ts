const BASE = import.meta.env.BASE_URL;
/** Minimum seconds between two plays of the same sound, so a horde does not become noise. */
const GAP: Record<string, number> = { flesh: 0.032, bone: 0.032, clang: 0.04, die: 0.05, crumble: 0.05, gib: 0.06, xp: 0.04, crit: 0.06, boom_s: 0.05, boom: 0.07, ice: 0.06, shatter: 0.06, freeze: 0.08, zap: 0.05, foebolt: 0.05, hurt: 0.1, tick_ice: 0.05, thud: 0.05 };
const LAYERS = ['ambient', 'drums', 'dread', 'boss'] as const;

/** One-shot sounds with pitch and pan, plus four music stems that fade with the action. */
export class Audio {
  ctx = new AudioContext();
  private buf: Record<string, AudioBuffer> = {};
  private last: Record<string, number> = {};
  private master: GainNode; private fx: GainNode; private music: GainNode;
  private stems: Record<string, GainNode> = {};
  private started = false; private voices = 0; private level = -1; private hold = 0;

  constructor() {
    const c = this.ctx, comp = c.createDynamicsCompressor();
    comp.threshold.value = -15; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.14;
    this.master = c.createGain(); this.fx = c.createGain(); this.music = c.createGain();
    this.fx.connect(comp); this.music.connect(comp); comp.connect(this.master); this.master.connect(c.destination);
    this.music.gain.value = 0.55;
  }
  async load() {
    const list: string[] = await fetch(BASE + 'audio/index.json').then((r) => r.json());
    await Promise.all(list.map(async (n) => { this.buf[n] = await this.ctx.decodeAudioData(await (await fetch(`${BASE}audio/${n}.ogg`)).arrayBuffer()); }));
  }
  /** Browsers only allow sound after a gesture. */
  unlock() {
    void this.ctx.resume();
    if (this.started || !this.buf.mus_ambient) return;
    this.started = true;
    const t = this.ctx.currentTime + 0.05;
    for (const l of LAYERS) {
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
      s.buffer = this.buf['mus_' + l]; s.loop = true; g.gain.value = l === 'ambient' ? 0.9 : 0;
      s.connect(g).connect(this.music); s.start(t); this.stems[l] = g;
    }
  }
  volume(master: number, music: number) { this.master.gain.value = master; this.music.gain.value = 0.62 * music; }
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
    const b = this.buf[name], t = this.ctx.currentTime;
    if (!b || this.ctx.state !== 'running' || this.voices > 46 || t - (this.last[name] ?? -9) < (GAP[name] ?? 0.02)) return;
    this.last[name] = t;
    const far = Math.max(0, Math.abs(pan) - 0.6);
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    s.buffer = b; s.playbackRate.value = Math.max(0.3, rate); g.gain.value = vol * (1 / (1 + far * 1.6)); p.pan.value = Math.max(-0.75, Math.min(0.75, pan * 0.7));
    s.connect(g).connect(p).connect(this.fx);
    this.voices++; s.onended = () => this.voices--;
    s.start();
  }
}
