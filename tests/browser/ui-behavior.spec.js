import { test, expect, readState } from './support/fixtures.js';

const BASE = '/time-tracker/';
const data = page => readState(page, BASE, true);
const nav = (page, view) => page.locator(`[data-nav="${view}"]:visible`).click();

async function create(page, name) {
  await page.locator('#btn-new-activity:visible, #btn-new-activity-empty:visible').first().click();
  await page.locator('#modal-name').fill(name);
  await page.locator('#modal-goal-h').fill('2');
  await page.locator('#modal-create').click();
  await expect(page.locator('#timer-activity-name')).toHaveText(name);
  return (await data(page)).activities.find(a => a.name === name).id;
}

async function menu(page, id, name) {
  await page.locator(`[data-menu="${id}"]`).click();
  await page.getByRole('button', { name, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto(`${BASE}?dev=1`);
  await expect(page.locator('#fs-app')).toBeVisible();
  await page.addStyleTag({ content: '#dev-panel { display: none !important; }' });
});

test('cancel leaves activity intact; rename, icon and goal removal survive reopening', async ({ page }) => {
  const id = await create(page, 'Leitura');
  await menu(page, id, 'Editar atividade');
  await page.locator('#modal-name').fill('Descartado');
  await page.locator('#modal-cancel').click();
  await expect(page.locator('#timer-activity-name')).toHaveText('Leitura');
  await menu(page, id, 'Editar atividade');
  await page.locator('#modal-name').fill('Escrita');
  await page.locator('.fs-icon-option:has(input[value="pencil"])').click();
  await page.locator('#modal-create').click();
  await expect(page.locator('#timer-activity-name')).toHaveText('Escrita');
  await menu(page, id, 'Alterar meta semanal');
  await page.locator('#goal-remove').click();
  await expect(page.locator('#timer-goal')).toBeHidden();
  await expect.poll(async () => (await data(page)).activities[0].icon).toBe('pencil');
  await page.reload();
  await expect(page.locator('#timer-activity-name')).toHaveText('Escrita');
  await expect(page.locator('#timer-goal')).toBeHidden();
  expect((await data(page)).activities[0].id).toBe(id);
});

test('selection and focus preserve the running activity; starting another closes the previous session', async ({ page }) => {
  const first = await create(page, 'Leitura');
  await page.locator('#btn-play').click();
  await page.evaluate(() => document.querySelector('#dev-advance-30s').click());
  await expect(page.locator('#timer-digits')).toContainText('00:00:30');
  const second = await create(page, 'Programação');
  await expect(page.locator('#running-bar-name')).toHaveText('Leitura');
  await page.locator('#btn-focus').click();
  await expect(page.locator('#fs-app')).toHaveClass(/is-focus/);
  await page.locator('#btn-unfocus').click();
  await expect(page.locator('#fs-app')).not.toHaveClass(/is-focus/);
  await page.locator('#btn-play').click();
  await expect.poll(async () => (await data(page)).sessions.filter(s => s.endedAt === null).map(s => s.weeklyRecordId)).toEqual([(await data(page)).weeklyRecords.find(r => r.activityId === second).id]);
  const snapshot = await data(page);
  const firstRecord = snapshot.weeklyRecords.find(r => r.activityId === first);
  expect(firstRecord.totalSeconds).toBeGreaterThanOrEqual(30);
  await nav(page, 'settings');
  await page.locator('#running-bar-select').click();
  await expect(page.locator('#timer-activity-name')).toHaveText('Programação');
  await page.locator('#running-bar-pause').click();
  await expect(page.locator('#fs-running-bar')).toBeHidden();
});

test('settings archive/reactivate retain time and theme survives reload', async ({ page }) => {
  const id = await create(page, 'Treino');
  await page.locator('#timer-edit-btn').click();
  await page.locator('#adjust-m').fill('15');
  await page.locator('#adjust-confirm').click();
  await nav(page, 'settings');
  await page.locator('[data-settings="theme"]').click();
  await page.locator('input[name="theme"][value="dark"]').check();
  await page.locator('#settings-back').click();
  await page.locator('[data-settings="activities"]').click();
  await page.locator(`[data-archive="${id}"]`).click();
  await expect(page.locator(`[data-reactivate="${id}"]`)).toBeVisible();
  await page.locator(`[data-reactivate="${id}"]`).click();
  await expect(page.locator(`[data-archive="${id}"]`)).toBeVisible();
  await nav(page, 'timer');
  await page.locator(`[data-id="${id}"]`).click();
  await expect(page.locator('#timer-digits')).toContainText('15');
  await page.reload();
  await nav(page, 'settings');
  await expect(page.locator('#settings-theme-label')).toHaveText('Escuro');
  expect((await data(page)).weeklyRecords[0].totalSeconds).toBe(900);
});

test('export/import round trip restores activities and totals instead of merging them', async ({ page }) => {
  await create(page, 'Leitura');
  await page.locator('#timer-edit-btn').click();
  await page.locator('#adjust-m').fill('30');
  await page.locator('#adjust-confirm').click();
  await nav(page, 'settings');
  const downloaded = page.waitForEvent('download');
  await page.locator('#btn-export-row').click();
  const download = await downloaded;
  const path = await download.path();
  await nav(page, 'timer');
  await create(page, 'Temporária');
  await nav(page, 'settings');
  page.on('dialog', dialog => dialog.message().startsWith('Substituir') ? dialog.accept() : dialog.dismiss());
  await page.locator('#import-file').setInputFiles(path);
  await expect(page.locator('#fs-toast')).toHaveText('Backup restaurado.');
  await expect.poll(async () => (await data(page)).activities.map(a => a.name)).toEqual(['Leitura']);
  await nav(page, 'timer');
  await expect(page.locator('#timer-digits')).toContainText('30');
  await expect.poll(async () => (await data(page)).preferences.view).toBe('timer');
  await page.reload();
  await expect(page.locator('#fs-app')).toBeVisible();
  await nav(page, 'timer');
  await expect(page.locator('#timer-activity-name')).toHaveText('Leitura');
  expect((await data(page)).weeklyRecords[0].totalSeconds).toBe(1800);
});

test('history filters weekly totals and editing a row updates only that activity', async ({ page }) => {
  const first = await create(page, 'Leitura');
  await page.locator('#timer-edit-btn').click();
  await page.locator('#adjust-m').fill('10');
  await page.locator('#adjust-confirm').click();
  await create(page, 'Programação');
  await page.locator('#timer-edit-btn').click();
  await page.locator('#adjust-m').fill('20');
  await page.locator('#adjust-confirm').click();
  await nav(page, 'history');
  await expect(page.locator('#hist-loading')).toBeHidden();
  await expect(page.locator('#hist-total')).toHaveText('30min');
  await page.locator('#hist-activity-btn').click();
  await page.locator(`[data-activity="${first}"]`).click();
  await expect(page.locator('#hist-total')).toHaveText('10min');
  await expect(page.locator('#hist-list > li')).toHaveCount(1);
  await page.locator('#hist-list [data-adjust]').click();
  await page.locator('#adjust-m').fill('15');
  await page.locator('#adjust-confirm').click();
  await expect(page.locator('#hist-total')).toHaveText('15min');
  await page.locator('#hist-activity-btn').click();
  await page.locator('[data-activity="all"]').click();
  await expect(page.locator('#hist-total')).toHaveText('35min');
  await page.locator('#hist-week-jump').click();
  await expect(page.locator('#sheet-title')).toHaveText('Semana');
  await page.locator('#sheet-body [data-week][aria-current="true"]').click();
  await expect(page.locator('#fs-sheet')).toBeHidden();
  await expect(page.locator('#hist-total')).toHaveText('35min');
});

test('stopped-ago sheet closes the session at the chosen time and retains the elapsed total', async ({ page }) => {
  await create(page, 'Leitura');
  await page.locator('#btn-play').click();
  await page.evaluate(() => {
    for (let i = 0; i < 20; i++) document.querySelector('#dev-advance-30s').click();
  });
  await page.locator('#timer-stopped-hint').click();
  await expect(page.locator('#sheet-title')).toHaveText('Quando você parou?');
  await page.locator('[data-ago="300"]').click();
  await expect(page.locator('#fs-sheet')).toBeHidden();
  await expect(page.locator('#timer-edit-btn')).toBeVisible();
  await expect.poll(async () => (await data(page)).weeklyRecords[0].totalSeconds).toBe(300);
  expect((await data(page)).sessions).toHaveLength(0);
});
