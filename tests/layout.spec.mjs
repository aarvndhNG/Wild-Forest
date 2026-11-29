import test from 'node:test';
import assert from 'node:assert/strict';
import { createWildForestApp } from '../server/index.js';

const VIEWPORTS = [
  { name: 'portrait-phone', width: 390, height: 844, isTouch: true },
  { name: 'landscape-phone', width: 844, height: 390, isTouch: true },
  { name: 'small-landscape', width: 667, height: 375, isTouch: true },
  { name: 'tablet', width: 1024, height: 768, isTouch: false },
];

function rectsOverlap(a, b) {
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

test('HUD elements do not overlap across phone portrait, landscape, small-landscape, and tablet', async (t) => {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    t.skip('Playwright not installed in this environment');
    return;
  }

  const { server } = createWildForestApp();
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch();

  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.isTouch,
        isMobile: vp.isTouch,
      });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.click('#btn-solo');
      await page.waitForSelector('#hud', { state: 'visible' });

      const boxes = await page.evaluate(() => {
        const ids = ['hud-top-left', 'minimap', 'survival-bars', 'hotbar', 'touch-foot-cluster', 'touch-joystick'];
        const out = {};
        for (const id of ids) {
          const el = document.getElementById(id) || document.querySelector(`.${id}`);
          if (!el) continue;
          const style = getComputedStyle(el);
          if (style.display === 'none' || el.hidden) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            out[id] = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
          }
        }
        return out;
      });

      const keys = Object.keys(boxes);
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const k1 = keys[i];
          const k2 = keys[j];
          assert.equal(
            rectsOverlap(boxes[k1], boxes[k2]),
            false,
            `${vp.name}: ${k1} overlaps ${k2}`
          );
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
