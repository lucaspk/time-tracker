import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, save, load, loadAll, replaceState, pendingBatches, cacheRemote, STORAGE_KEY_DEV } from '../js/storage.js';
import { createActivity, setWeeklyGoal } from '../js/activities.js';
import { startOrResume, pause } from '../js/timer.js';
import { drainOutbox } from '../js/sync.js';
import { seedYearOfHistory } from '../js/seed.js';

let counter = 0;
const key = () => `test-${++counter}`;
function fixture() { const state = emptyState(); const { id } = createActivity(state, 'Leitura', 10800); return { state, id }; }

test('save commits entities and queued changes together; unchanged saves do not duplicate writes', async () => {
  const db = key(); const { state } = fixture();
  await save(db, state); const batches = await pendingBatches(db);
  assert.equal(batches.length, 1);
  assert.ok(batches[0].changes.some(c => c.store === 'weeklyRecords'));
  await save(db, state); assert.equal((await pendingBatches(db)).length, 1);
  assert.equal((await load(db)).state.activities[0].name, 'Leitura');
});

test('outbox retries after a lost acknowledgement without incrementing totals twice', async () => {
  const db = key(); const { state, id } = fixture(); const originalNow = Date.now; let instant = Date.now(); Date.now = () => instant;
  try { startOrResume(state, id); instant += 600000; pause(state, id); await save(db, state); }
  finally { Date.now = originalNow; }
  const remote = new Map(); let fail = true;
  const commit = async changes => {
    for (const c of changes) remote.set(`${c.store}/${c.id}`, structuredClone(c.data));
    if (fail) { fail = false; throw new Error('Resposta perdida depois do commit'); }
  };
  await assert.rejects(drainOutbox(db, commit), /perdida/);
  assert.equal((await pendingBatches(db)).length, 1);
  await drainOutbox(db, commit);
  assert.equal((await pendingBatches(db)).length, 0);
  assert.equal([...remote.values()].find(r => 'totalSeconds' in r).totalSeconds, 600);
});

test('an edit saved while an upload is in flight is not acknowledged or lost by the old upload', async () => {
  const db = key(); const { state, id } = fixture(); await save(db, state);
  let release; let started;
  const uploading = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const remote = new Map(); let call = 0;
  const drain = drainOutbox(db, async changes => {
    if (++call === 1) { started(); await gate; }
    for (const c of changes) remote.set(`${c.store}/${c.id}`, c.data);
  });
  await uploading; setWeeklyGoal(state, id, 18000); await save(db, state); release(); await drain;
  assert.equal((await pendingBatches(db)).length, 0);
  assert.equal(remote.get(`activities/${id}`).weeklyGoalSeconds, 18000);
  assert.equal(remote.get(`weeklyRecords/${state.weeklyRecords[0].id}`).goalSeconds, 18000);
});

test('stale remote reads cannot overwrite documents with pending local edits', async () => {
  const db = key(); const { state, id } = fixture(); await save(db, state);
  await cacheRemote(db, [{ store: 'activities', data: { ...state.activities[0], name: 'Antigo', nameKey: 'antigo' } }]);
  assert.equal((await load(db)).state.activities.find(a => a.id === id).name, 'Leitura');
});

test('loading a history window is bounded and saving it preserves unloaded historical documents', async () => {
  const db = key(); const state = seedYearOfHistory(); await replaceState(db, state);
  const selected = (await load(db, { historyWeekStart: '2026-01-11' })).state;
  assert.ok(selected.weeklyRecords.length < state.weeklyRecords.length);
  assert.equal(selected.sessions.length, 0); // Normal history reads summaries, not closed sessions.
  selected.preferences.theme = 'dark'; await save(db, selected);
  const all = await loadAll(db);
  assert.equal(all.sessions.length, state.sessions.length);
  assert.equal(all.weeklyRecords.length, state.weeklyRecords.length);
});

test('an open session outside the history window is loaded with its original weekly record', async () => {
  const db = key(); const state = emptyState(); const originalNow = Date.now;
  try {
    Date.now = () => Date.parse('2026-01-04T12:00:00Z');
    const { id } = createActivity(state, 'Leitura'); startOrResume(state, id); await save(db, state);
  } finally { Date.now = originalNow; }
  const loaded = (await load(db)).state;
  assert.equal(loaded.sessions.length, 1);
  assert.ok(loaded.weeklyRecords.some(r => r.id === loaded.sessions[0].weeklyRecordId));
});

test('restore queues deletes for removed entities and normal saves never do', async () => {
  const db = key(); const { state } = fixture(); await save(db, state);
  await drainOutbox(db, async () => {});
  await replaceState(db, emptyState());
  const changes = (await pendingBatches(db)).flatMap(b => b.changes);
  assert.ok(changes.some(c => c.store === 'activities' && c.deleted));
  assert.equal((await loadAll(db)).activities.length, 0);
});

test('failed validation leaves the previous local dataset and upload queue untouched', async () => {
  const db = key(); const { state } = fixture(); await save(db, state);
  const previous = await loadAll(db); const pending = await pendingBatches(db);
  state.activities[0].name = 'x'.repeat(121);
  assert.throws(() => save(db, state), /Nome/);
  assert.deepEqual(await loadAll(db), previous);
  assert.deepEqual(await pendingBatches(db), pending);
});

test('a storage failure rolls back both local entities and queued uploads', async () => {
  const db = key(); const { state, id } = fixture(); await save(db, state);
  const previous = await loadAll(db); const pending = await pendingBatches(db);
  setWeeklyGoal(state, id, 18000);
  const add = IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add = function (...args) {
    // Fail at the upload queue, after entity writes have already been issued.
    if (this.name === 'outbox') throw new DOMException('Storage is full', 'QuotaExceededError');
    return add.apply(this, args);
  };
  try { await assert.rejects(save(db, state), { name: 'QuotaExceededError' }); }
  finally { IDBObjectStore.prototype.add = add; }
  assert.deepEqual(await loadAll(db), previous);
  assert.deepEqual(await pendingBatches(db), pending);
});

test('simulation database never queues real cloud writes', async () => {
  await replaceState(STORAGE_KEY_DEV, fixture().state);
  assert.deepEqual(await pendingBatches(STORAGE_KEY_DEV), []);
});

test('unvisited offline history is distinguished from a known empty window', async () => {
  const { hasHistoryWindow, historyWindow } = await import('../js/storage.js');
  const db = key();
  assert.equal(await hasHistoryWindow(db, '2026-12-20'), false);
  await cacheRemote(db, [], { window: historyWindow('2026-12-20') });
  assert.equal(await hasHistoryWindow(db, '2026-12-20'), true);
  assert.equal(await hasHistoryWindow(db, '2026-01-04'), false);
});

test('a slow remote read cannot undo a newer local edit even after that edit was acknowledged', async () => {
  const { readRevision } = await import('../js/storage.js');
  const db = key(); const { state, id } = fixture(); await save(db, state); await drainOutbox(db, async () => {});
  const barrier = await readRevision(db);
  const stale = structuredClone(state.activities[0]);
  setWeeklyGoal(state, id, 18000); await save(db, state); await drainOutbox(db, async () => {});
  assert.equal((await pendingBatches(db)).length, 0);
  await cacheRemote(db, [{ store: 'activities', data: stale }], { barrier });
  assert.equal((await load(db)).state.activities[0].weeklyGoalSeconds, 18000);
});
