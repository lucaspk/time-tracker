import { test, expect, openSession } from './support/fixtures.js';

test.use({ serviceWorkers: 'allow' });

test('installed PWA reopens from cache on a slow network and offline at the Pages subpath', async ({ page, context }) => {
  await openSession(page);
  await expect(page.locator('#fs-app')).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });
  expect(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL)).toContain('/session/time-tracker/sw.js');
  await context.addCookies([{ name: 'focus-test-slow', value: '1', url: 'http://127.0.0.1:8768' }]);
  // Every network response now takes 10s. Cached navigation must finish sooner.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 5000 });
  await expect(page.locator('#fs-app')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#timer-digits')).toHaveText('30min');
  expect(await page.evaluate(() => window.loginFlashes)).toBe(0);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#fs-app')).toBeVisible();
  await page.evaluate(() => window.completeAuth());
  await page.waitForFunction(() => window.watchingAuth);
  await page.evaluate(() => window.publishAuth(null));
  await expect(page.locator('#fs-app')).toBeVisible();
  await expect(page.locator('#timer-digits')).toHaveText('30min');
  expect(await page.evaluate(() => window.loginFlashes)).toBe(0);
});
