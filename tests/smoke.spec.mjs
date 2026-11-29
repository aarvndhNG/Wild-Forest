import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

let test, expect;
try {
  ({ test, expect } = await import('@playwright/test'));
} catch {
  console.log('Playwright not installed — skipping smoke test.');
  process.exit(0);
}

const PORT = 4173;
const BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;

let serverProc = null;
let viteProc = null;

test.beforeAll(async () => {
  if (!process.env.BASE_URL) {
    serverProc = spawn('node', ['server/index.js'], {
      env: { ...process.env, PORT: '3000' },
      stdio: 'ignore',
    });
    viteProc = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
      shell: true,
      stdio: 'ignore',
    });
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(BASE_URL);
        if (res.ok) break;
      } catch {}
      await delay(250);
    }
  }
});

test.afterAll(() => {
  serverProc?.kill();
  viteProc?.kill();
});

test('Offline Explore: walk + drive motorbike, bicycle, boat with 0 pageerrors and advancing clock', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.click('#btn-solo');
  await page.waitForFunction(() => Boolean(window.__wf_debug?.controllerState), null, { timeout: 15000 });

  const initialClock = await page.evaluate(() => window.__wf_debug.clockText);

  // Hold W and verify walk animation (not stuck in jump)
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(550);
  const walkAnim = await page.evaluate(() => window.__wf_debug.avatarAnim);
  await page.keyboard.up('KeyW');
  expect(walkAnim).toBe('walk');

  // Test entering and driving each vehicle type for 3 seconds
  for (const vType of ['motorbike', 'bicycle', 'boat']) {
    const veh = await page.evaluate((t) => window.__wf_debug.vehicles.find((v) => v.type === t), vType);
    expect(veh).toBeTruthy();

    // Move player next to vehicle and step in
    await page.evaluate((v) => window.__wf_debug.moveTo(v.x - 1.2, v.z), veh);
    await page.waitForTimeout(100);
    await page.keyboard.press('KeyF');
    await page.waitForTimeout(150);

    const enteredId = await page.evaluate(() => window.__wf_debug.localVehicleId);
    expect(enteredId).toBe(veh.id);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(3000);
    await page.keyboard.up('KeyW');

    await page.keyboard.press('KeyF');
    await page.waitForTimeout(150);
  }

  const endClock = await page.evaluate(() => window.__wf_debug.clockText);
  expect(pageErrors).toEqual([]);
  expect(endClock).not.toBe(initialClock);
});
