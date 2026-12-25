import { test, expect, readState } from './support/fixtures.js';

const BASE = '/time-tracker/';
const data = page => readState(page, BASE, true);

async function createReading(page) {
  await page.goto(`${BASE}?dev=1`);
  await expect(page.locator('#fs-app')).toBeVisible();
  await page.addStyleTag({ content: '#dev-panel { display: none !important; }' });
  await page.locator('#btn-new-activity-empty').click();
  await page.locator('#modal-name').fill('Leitura');
  await page.locator('#modal-goal-h').fill('3');
  await page.locator('.fs-icon-option:has(input[value="book"])').click();
  await page.locator('#modal-create').click();
  await expect(page.locator('#timer-activity-name')).toHaveText('Leitura');
}

test('create, correct seconds, start/pause and reload preserve the timer and selected icon', async ({ page }) => {
  await createReading(page);
  await page.locator('#timer-edit-btn').click();
  await page.locator('#adjust-h').fill('1');
  await page.locator('#adjust-m').fill('24');
  await page.locator('#adjust-s').fill('17');
  await page.locator('#adjust-confirm').click();
  await expect.poll(async () => (await data(page)).weeklyRecords[0].totalSeconds).toBe(5057);
  expect((await data(page)).activities[0].icon).toBe('book');

  await page.locator('#btn-play').click();
  await expect(page.locator('#timer-edit-btn')).toBeHidden();
  await expect.poll(async () => (await data(page)).sessions.filter(s => s.endedAt === null).length).toBe(1);
  await page.reload();
  await expect(page.locator('#timer-edit-btn')).toBeHidden();
  await page.addStyleTag({ content: '#dev-panel { display: none !important; }' });
  await page.locator('#btn-play').click();
  await expect(page.locator('#timer-edit-btn')).toBeVisible();
  await expect.poll(async () => (await data(page)).sessions.filter(s => s.endedAt === null).length).toBe(0);
  expect((await data(page)).weeklyRecords[0].totalSeconds).toBeGreaterThanOrEqual(5057);
});

test('history shows the weekly total and preserves the old goal after a new week', async ({ page }) => {
  await createReading(page);
  await page.locator('#timer-edit-btn').click();
  await page.locator('#adjust-h').fill('1');
  await page.locator('#adjust-confirm').click();
  await expect.poll(async () => (await data(page)).weeklyRecords[0].totalSeconds).toBe(3600);
  const { id } = (await data(page)).activities[0];
  const week = (await data(page)).weeklyRecords[0].weekStart;
  await page.locator('[data-nav="history"]:visible').click();
  await expect(page.locator('#hist-total')).toHaveText('1h');
  await expect(page.locator('.fs-hist-goal__meta')).toContainText('3h');

  // Use the app's existing dev clock to cross a week without real waiting.
  await page.evaluate(week => {
    document.querySelector('#dev-clock').value = new Date(Date.parse(`${week}T12:00:00Z`) + 8 * 86400000).toISOString().slice(0, 19);
    document.querySelector('#dev-apply-clock').click();
  }, week);
  await page.locator('[data-nav="timer"]:visible').click();
  await page.locator(`[data-menu="${id}"]`).click();
  await page.getByRole('button', { name: 'Alterar meta semanal', exact: true }).click();
  await page.locator('#goal-h').fill('5');
  await page.locator('#goal-save').click();
  await expect.poll(async () => (await data(page)).activities[0].weeklyGoalSeconds).toBe(18000);
  await page.locator('[data-nav="history"]:visible').click();
  await expect(page.locator('#hist-loading')).toBeHidden();
  await expect(page.locator('#hist-total')).toHaveText('1h');
  await expect(page.locator('.fs-hist-goal__meta')).toContainText('3h');
  expect((await data(page)).weeklyRecords.find(r => r.weekStart === week).goalSeconds).toBe(10800);
});
