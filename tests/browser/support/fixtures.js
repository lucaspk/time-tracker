import { test as base, expect } from '@playwright/test';

// Every browser context has fresh storage. Unexpected JS errors fail the test.
export const test = base.extend({
  page: async ({ page, context }, use) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // No test is allowed to reach Google or the production Firebase project.
    await context.route('https://**/*', route => route.abort());
    await use(page);
    expect(errors).toEqual([]);
  },
});
export { expect };
export const SESSION_BASE = '/session/time-tracker/';
export const OWNER = { uid: 'test-owner', email: 'lucassdyas9@gmail.com', emailVerified: true };

export async function readState(page, base = SESSION_BASE, dev = false) {
  return page.evaluate(async ({ base, dev }) => {
    const storage = await import(`${base}js/storage.js`);
    return (await storage.load(dev ? storage.STORAGE_KEY_DEV : storage.STORAGE_KEY)).state;
  }, { base, dev });
}

export async function openSession(page, { hint = true } = {}) {
  await page.goto(`${SESSION_BASE}__setup`);
  if (hint) await page.evaluate(async ({ base, owner }) => {
    const storage = await import(`${base}js/storage.js`);
    const activities = await import(`${base}js/activities.js`);
    const timer = await import(`${base}js/timer.js`);
    const state = storage.emptyState();
    const { id } = activities.createActivity(state, 'Leitura', 10800);
    timer.addTimeAdjustment(state, state.weeklyRecords[0].id, 1800);
    state.preferences.selectedActivityId = id;
    await storage.save(storage.STORAGE_KEY, state);
    localStorage.setItem('foco-semanal:session:v1', JSON.stringify(owner));
  }, { base: SESSION_BASE, owner: OWNER });
  await page.addInitScript(() => {
    window.loginFlashes = 0;
    new MutationObserver(() => {
      const login = document.querySelector('#fs-login');
      if (login && !login.hidden) window.loginFlashes += 1;
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  });
  await page.goto(SESSION_BASE);
}

export async function authenticate(page) {
  await page.evaluate(() => window.completeAuth());
  await page.waitForFunction(() => window.watchingAuth);
  await page.evaluate(owner => window.publishAuth(owner), OWNER);
  await page.waitForFunction(() => window.pullStarted);
}
