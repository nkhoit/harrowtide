import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

// Test the production files, not the development server. Optionally check a live URL.
const [sha, url] = process.argv.slice(2);
assert.match(sha, /^[0-9a-f]{40}$/);
const server = url ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(url ?? server.resolvedUrls.local[0]);
  await page.waitForSelector('#title .btn', { timeout: 60000 });
  assert.equal(await page.locator('#title .build').isVisible(), true, 'missing build label');
  assert.equal(await page.innerText('#title .build'), `Build ${sha.slice(0, 7)}`);
  await page.keyboard.press('Enter');
  await page.click('#select .info .btn');
  await page.waitForFunction(() => window.game?.phase === 'play');
  assert.deepEqual(errors, []);
  console.log(`Build ${sha.slice(0, 7)} reached gameplay (${await page.evaluate(() => window.game.cls)}).`);
} finally {
  await browser?.close();
  await server?.close();
}
