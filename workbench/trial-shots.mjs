// With serve.mjs running, refresh the picker's previews from the actual walk start.
// Pass sheet ids to repeat a subset. On interruption, rerun for missing or changed rooms.
import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = 'http://127.0.0.1:' + (process.env.WORKBENCH_PORT || '8080');
const out = fileURLToPath(new URL('./trials/', import.meta.url));
const requested = process.argv.slice(2);
const ids = (await fs.readdir(new URL('./sheets/', import.meta.url)))
  .filter(f => /^trial-(?:(hall|levels|flow)-[1-4]|(shore|court|weave)-[1-9]\d*)\.json$/.test(f)).map(f => f.slice(0, -5));
if (ids.filter(id => /^trial-(hall|levels|flow)-/.test(id)).length !== 12 ||
    ![1, 5, 9, 13].every(seed => ids.includes('trial-shore-' + seed)) ||
    requested.some(id => !ids.includes(id))) throw new Error('Missing or unknown trial sheet. Check workbench/sheets.');
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  page.on('pageerror', e => { console.error(e); process.exitCode = 1; });
  for (const id of requested.length ? requested : ids) {
    await page.goto(base + '/index.html?sheet=' + id);
    await page.waitForFunction(() => window.__wb?.ready || window.__wb?.error, null, { timeout: 120000 });
    const start = await page.evaluate(() => {
      const wb = window.__wb;
      if (wb.error) throw new Error(wb.error);
      return { id: wb.room.id, pos: wb.camera.position.toArray() };
    });
    if (start.id !== id) throw new Error('Wrong trial loaded for ' + id);
    await page.waitForFunction(() => window.__wb.camera.position.y > 0);
    const capture = name => page.evaluate(view => {
      const wb = window.__wb;
      if (view !== 'main') {
        const cam = wb.room.cameras[view];
        wb.walker.lookFrom(cam.pos, cam.look);
      }
      const raw = wb.still(4);
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = 640; c.height = 360;
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.88).split(',')[1]);
        };
        img.onerror = () => reject(new Error('Could not decode frame'));
        img.src = raw;
      });
    }, name);
    const jpg = await capture('main');
    await page.keyboard.down('w');
    await page.waitForFunction(([x,,z]) => {
      const p = window.__wb.camera.position;
      return Math.hypot(p.x - x, p.z - z) > 0.35;
    }, start.pos, { timeout: 10000 });
    await page.keyboard.up('w');
    if (/^trial-(court|weave)-/.test(id)) {
      for (const view of ['deep', 'back']) {
        const image = await capture(view);
        await fs.writeFile(out + id + '-' + view + '.jpg', Buffer.from(image, 'base64'));
      }
    }
    await fs.writeFile(out + id + '.jpg', Buffer.from(jpg, 'base64'));
    console.log(id, 'walk OK', start.pos);
  }
} finally {
  await browser.close();
}
