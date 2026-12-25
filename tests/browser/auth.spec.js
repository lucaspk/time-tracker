import { test, expect } from './support/fixtures.js';

test.beforeEach(async ({ page }) => {
  await page.goto('/auth/time-tracker/__setup');
  await page.evaluate(async () => {
    const cloud = await import('/auth/time-tracker/js/cloud.js');
    window.cloud = cloud;
    await cloud.prepareAuth();
    cloud.watchAuth(user => { window.signedIn = user?.uid || null; });
    document.querySelector('#login').onclick = () => {
      window.loginResult = null;
      cloud.signInWithGoogle().then(user => { window.loginResult = { uid: user.uid }; })
        .catch(error => { window.loginResult = { error: error.message }; });
    };
  });
});

test('login uses a popup in the click gesture and retains the allowed session', async ({ page }) => {
  await page.locator('#login').click();
  await expect.poll(() => page.evaluate(() => window.loginResult)).toEqual({ uid: 'fake-owner' });
  expect(await page.evaluate(() => ({ calls: window.popupCalls, gesture: window.activeGesture, hint: window.cloud.readSessionHint().uid })))
    .toEqual({ calls: 1, gesture: true, hint: 'fake-owner' });
});

test('blocked popup has actionable guidance, and unauthorized accounts are rejected', async ({ page }) => {
  await page.evaluate(() => { window.mockError = 'auth/popup-blocked'; });
  await page.locator('#login').click();
  await expect.poll(() => page.evaluate(() => window.loginResult?.error)).toContain('Permita pop-ups');
  await page.evaluate(() => {
    window.mockError = null;
    window.mockUser = { uid: 'other', email: 'other@example.com', emailVerified: true };
  });
  await page.locator('#login').click();
  await expect.poll(() => page.evaluate(() => window.loginResult?.error)).toContain('não tem acesso');
  expect(await page.evaluate(() => window.signedIn)).toBeNull();
  expect(await page.evaluate(() => window.cloud.readSessionHint())).toBeNull();
});
