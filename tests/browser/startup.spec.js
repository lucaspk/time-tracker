import { test, expect, openSession, authenticate, readState } from './support/fixtures.js';

test('reopens local data before auth or cloud, without flashing login', async ({ page }) => {
  await openSession(page);
  await expect(page.locator('#fs-app')).toBeVisible();
  await expect(page.locator('#timer-activity-name')).toHaveText('Leitura');
  await expect(page.locator('#timer-digits')).toHaveText('30min');
  expect(await page.evaluate(() => Boolean(window.watchingAuth))).toBe(false);
  expect(await page.evaluate(() => window.loginFlashes)).toBe(0);

  await authenticate(page); // The cloud response remains pending.
  const staleRemote = await readState(page);
  await page.locator('#btn-play').click();
  await expect.poll(async () => (await readState(page)).sessions.filter(s => s.endedAt === null).length).toBe(1);
  await page.evaluate(state => window.finishPull(state), staleRemote);
  await expect(page.locator('#sync-status')).toHaveText('Sincronizado');
  expect((await readState(page)).sessions.filter(s => s.endedAt === null)).toHaveLength(1);
  expect(await page.evaluate(() => window.loginFlashes)).toBe(0);
});

for (const message of [null, 'Outra conta não tem acesso.']) {
  test(`returns to login when session is ${message ? 'rejected' : 'absent'}`, async ({ page }) => {
    await openSession(page);
    await expect(page.locator('#fs-app')).toBeVisible();
    await page.evaluate(() => window.completeAuth());
    await page.waitForFunction(() => window.watchingAuth);
    await page.evaluate(message => window.publishAuth(null, message), message);
    await expect(page.locator('#fs-login')).toBeVisible();
    await expect(page.locator('#fs-app')).toBeHidden();
    if (message) await expect(page.locator('#login-error')).toHaveText(message);
  });
}

test('first login waits for initial data without showing another login button', async ({ page }) => {
  await openSession(page, { hint: false });
  await expect(page.locator('#fs-login')).toBeHidden();
  await authenticate(page);
  await expect(page.locator('#fs-startup')).toBeVisible();
  await expect(page.locator('#fs-login')).toBeHidden();
  await page.evaluate(async () => {
    const storage = await import('/session/time-tracker/js/storage.js');
    window.finishPull(storage.emptyState());
  });
  await expect(page.locator('#fs-app')).toBeVisible();
  expect(await page.evaluate(() => window.loginFlashes)).toBe(0);
});

test('cloud failure leaves local timer usable and reports the sync failure', async ({ page }) => {
  await openSession(page);
  await expect(page.locator('#fs-app')).toBeVisible();
  await authenticate(page);
  await page.evaluate(() => window.failPull());
  await expect(page.locator('#sync-status')).toContainText('Falha ao sincronizar');
  await expect(page.locator('#fs-app')).toBeVisible();
  await page.locator('#btn-play').click();
  await expect.poll(async () => (await readState(page)).sessions.filter(s => s.endedAt === null).length).toBe(1);
  expect(await page.evaluate(() => window.loginFlashes)).toBe(0);
});

test('an old sync response cannot reopen the app after sign-out', async ({ page }) => {
  await openSession(page);
  await expect(page.locator('#fs-app')).toBeVisible();
  await authenticate(page);
  const remote = await readState(page);
  await page.evaluate(() => window.publishAuth(null));
  await expect(page.locator('#fs-login')).toBeVisible();
  await page.evaluate(state => window.finishPull(state), remote);
  await expect(page.locator('#sync-status')).toBeHidden();
  await expect(page.locator('#fs-login')).toBeVisible();
  await expect(page.locator('#fs-app')).toBeHidden();
});
