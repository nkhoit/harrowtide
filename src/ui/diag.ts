import type { Assets } from '../engine/assets';
import type { Audio } from '../engine/audio';
import type { BlackBox } from '../engine/blackbox';
import { HOME, IOS, TOUCH } from '../engine/device';
import type { View } from '../engine/view';
import { clock, el } from './hud';

/** iOS keeps an old system version in what it tells pages, but Safari's own version is true, and the two have matched since iOS 26. */
function system(): string {
  const ua = navigator.userAgent, os = /(?:iPhone OS|CPU OS|Mac OS X|Android) ([\d_.]+)/.exec(ua)?.[1].replace(/_/g, '.'), safari = /Version\/([\d.]+)/.exec(ua)?.[1];
  const kind = /iPhone/.test(ua) ? 'iPhone' : IOS ? 'iPad' : /Android/.test(ua) ? 'Android' : navigator.platform;
  return `${kind}, ${IOS ? 'iOS' : 'system'} ${os ?? '?'}${IOS ? (safari ? `, Safari ${safari}` : ' as reported') : ''}`;
}
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

/** Everything needed to judge a phone from one screenshot. */
export class Diag {
  private box = el('div', { id: 'diag', className: 'hidden' });
  private times: number[] = []; private work = 0; private n = 0; private next = 0; private gpu = '';
  on = false;
  constructor(host: HTMLElement, private p: { view: View; assets: Assets; audio: Audio; black: BlackBox; build: string; state: () => string }) { host.append(this.box); }
  show(on: boolean) { this.on = on; this.box.classList.toggle('hidden', !on); }

  /** Once per frame, with the time since the last one and the time spent on it, in milliseconds. */
  frame(gap: number, work: number) {
    if (!this.on) return;
    this.times.push(gap); this.work += work; this.n++;
    const now = performance.now();
    if (now < this.next) return;
    this.next = now + 1000;
    const { view, assets, audio, black, build, state } = this.p, t = [...this.times].sort((a, b) => b - a), total = t.reduce((a, b) => a + b, 0), r = view.renderer, gl = r.getContext(), c = r.domElement;
    if (!this.gpu) { const x = gl.getExtension('WEBGL_debug_renderer_info'); this.gpu = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); }
    const b = black.broken, f = black.fault, tex = assets.megabytes, targets = view.megabytes;
    const rows: [string, string][] = [
      ['Device', `${system()}${HOME ? ', from home screen' : ', in browser'}`],
      ['Screen', `${screen.width}\u00d7${screen.height} at ${devicePixelRatio}x, page ${innerWidth}\u00d7${innerHeight}`],
      ['Build', `${build}${TOUCH ? '' : ', desktop mode'}`],
      ['Drawn at', `${c.width}\u00d7${c.height}, ${view.quality}`],
      ['Frames', `${Math.round((t.length * 1000) / total)} per second, slowest ${Math.round(t[0])} ms, script ${(this.work / this.n).toFixed(1)} ms`],
      ['Memory', `about ${Math.round(tex + targets)} MB on the GPU (textures ${Math.round(tex)}, screen ${Math.round(targets)}), ${r.info.memory.textures} textures`],
      ['GPU', this.gpu.slice(0, 60)],
      ['Sound', `${audio.ctx.state}, ${audio.loaded ? 'files loaded' : audio.failed ? 'cannot play these files' : 'loading'}`],
      ['Now', state()],
      ['Last visit', b ? `ended unexpectedly ${ago(b.at)}: ${b.cls} at ${clock(b.time)}, ${b.hidden ? 'in the background' : 'on screen'}, build ${b.build}` : 'closed normally'],
      ['Last error', f ? `${f.text} (${ago(f.at)}, build ${f.build})` : 'none'],
    ];
    this.box.replaceChildren(...rows.flatMap(([k, v]) => [el('b', { textContent: k }), el('span', { textContent: v })]));
    this.times.length = 0; this.work = this.n = 0;
  }
}
