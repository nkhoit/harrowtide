/** Every enemy in the engine, alive and attacking, for visual checks. node tools/lineup.mjs out.png */
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 300)); });
await p.goto('http://localhost:5173/'); await p.waitForSelector('#title .btn', { timeout: 60000 });
await p.evaluate(() => { document.querySelector('#title').remove(); harrow.start('warrior', 5); const g = game; g.director.update = () => {}; g.u = g.update.bind(g); g.update = () => {}; document.querySelector('#hud').style.display = 'none'; });
const cells = [];
for (const k of ['shambler', 'skeleton', 'crawler', 'ghoul', 'hound', 'cultist', 'bloater', 'wraith', 'knight', 'brute', 'warden', 'brine', 'king']) for (const st of ['walk', 'attack', 'death']) {
  const boss = ['warden', 'brine', 'king'].includes(k);
  await p.evaluate(([k, st, boss]) => {
    const g = game; g.horde.clear(); g.arms.clear(); g.fx.clear(); g.horde.think = () => {}; g.horde.corpse = () => false; g.p.x = g.p.z = 0; g.view.zoom = boss ? 0.62 : 0.4;
    const e = g.horde.spawn(k, 0, -0.4); e.scale = 1; e.yaw = 0.6; e.blend = 0; e.clip = e.crowd.clips[st]; e.ct = e.clip.dur * (st === 'walk' ? 0.2 : st === 'attack' ? e.clip.hit : 0.98); if (st === 'death') e.st = 'dead';
    g.p.hero.root.visible = false; for (let i = 0; i < 50; i++) g.view.update(0.03, 0, 0); g.u(0.0001); g.view.focus.set(0, 0, 0);
  }, [k, st, boss]);
  await p.waitForTimeout(50);
  cells.push({ n: `${k} ${st}`, d: (await p.screenshot({ clip: { x: 610, y: 190, width: 700, height: 700 } })).toString('base64') });
}
const q = await b.newPage({ viewport: { width: 1890, height: 1050 } });
await q.setContent(`<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(9,210px);font:14px sans-serif;color:#ff0">${cells.map((c) => `<div style="position:relative"><img style="width:210px;display:block" src="data:image/png;base64,${c.d}"><span style="position:absolute;left:3px;top:3px">${c.n}</span></div>`).join('')}</body>`);
await q.screenshot({ path: process.argv[2] ?? 'lineup.png' }); await b.close();
