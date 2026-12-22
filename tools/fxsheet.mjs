/** Renders each effect alone on empty ground, for judging VFX. node tools/fxsheet.mjs out.png */
import { chromium } from 'playwright';
const out = process.argv[2] ?? 'fx.png';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 300)); });
await p.goto(process.argv[3] ?? 'http://localhost:5173/');
await p.waitForSelector('#title .btn', { timeout: 60000 });
await p.evaluate(() => {
  document.querySelector('#title').remove();
  window.harrow.start('wizard', 5);
  const g = window.game, u = g.update.bind(g);
  g.director.update = () => {}; g.phase = 'play';
  window.step = (dt, n = 1) => { for (let i = 0; i < n; i++) u(dt); };
  g.update = () => {};
  g.horde.clear();
  u(0.016);
  document.querySelector('#hud').style.display = 'none';
});
const shot = async (name, code, t) => {
  await p.evaluate(([c, t]) => {
    const g = window.game, fx = g.fx;
    fx.clear(); g.arms.clear(); g.time = 1; g.view.focus.set(0, 0, 0); g.p.x = 0; g.p.z = 0;
    new Function('g', 'fx', c)(g, fx);
    window.step(1 / 60, Math.round(t * 60));
  }, [code, t]);
  await p.waitForTimeout(90);
  return p.screenshot({ clip: { x: 760, y: 190, width: 900, height: 700 } }).then((buf) => ({ name, buf }));
};
const L = [
  ['crack glow', 'fx.decal(4,3,0,6,[3.2,1.15,.28],.8,9,true)', 0.3], ['crack dark', 'fx.decal(4,3,0,6,[.01,.01,.01],.9,9)', 0.3], ['rune', 'fx.decal(5,3,0,6,[2,1,.3],.4,9,true)', 0.3], ['frost', 'fx.decal(7,3,0,6,[.65,1.7,3],.5,9,true)', 0.3],
  ['blood', 'for(let i=0;i<4;i++)fx.decal(i,1+i*1.6,0,2.4,[.075,.004,.004],.86,9)', 0.3], ['explosion', 'fx.explosion(3,0,2.4,[3.2,1.15,.28])', 0.1], ['explosion late', 'fx.explosion(3,0,2.4,[3.2,1.15,.28])', 0.28], ['slash', 'fx.slash(1,1,0,1.57,1.4,3.4,[1.35,1.35,1.3],.25)', 0.12],
  ['slash legend', 'fx.slash(1,1,0,1.57,1.4,3.8,[3,1.2,.35],.3)', 0.14], ['ring', 'fx.ring(3,0,.4,4,[3,1.7,.45],.5,1)', 0.2], ['zone fire', 'fx.zone(3,0,3,5,[1.5,.45,.08],1.6)', 0.6], ['zone poison', 'fx.zone(3,0,3,5,[.3,.9,.1],1.8)', 0.6],
  ['chain of 40', 'for(let i=0;i<40;i++)g.arms.after(i*.012,()=>fx.explosion(3+Math.sin(i*2.4)*3,Math.cos(i*2.4)*3,2.8,[3,1.7,.45]))', 0.42],
  ['telegraph', 'fx.telegraph(3,0,3,1)', 0.5], ['pillar', 'fx.pillar(3,0,9,.6,[3.2,1.1,.2],5,1.5)', 0.4], ['frostburst', 'fx.frostburst(3,0,4)', 0.14], ['hit x6', 'for(let i=0;i<6;i++)fx.hit(1+i,1,0,1.4,[1.5,1.25,1])', 0.03],
];
const cells = [];
for (const l of L) cells.push(await shot(...l));
const html = `<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(4,480px);font:16px sans-serif;color:#ff0">${cells.map((c) => `<div style="position:relative"><img style="width:480px;display:block" src="data:image/png;base64,${c.buf.toString('base64')}"><span style="position:absolute;left:4px;top:4px">${c.name}</span></div>`).join('')}</body>`;
const q = await b.newPage({ viewport: { width: 1920, height: 1900 } });
await q.setContent(html);
await q.screenshot({ path: out });
await b.close();
