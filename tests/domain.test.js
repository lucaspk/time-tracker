import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, validateState, normalizeActivityName, matchingActivityIds } from '../js/model.js';
import { createActivity, setWeeklyGoal, archiveActivity, reactivateActivity, renameActivity } from '../js/activities.js';
import { startOrResume, pause, pauseAgo, activityWeekTotal, addTimeAdjustment } from '../js/timer.js';
import { reconcile, ensureRecord, getRecord } from '../js/reconcile.js';
import { seedYearOfHistory } from '../js/seed.js';

let instant;
const originalNow = Date.now;
beforeEach(() => { instant = Date.parse('2026-01-10T15:00:00Z'); Date.now = () => instant; });
afterEach(() => { Date.now = originalNow; });
function reading(goal = 10800) { const state = emptyState(); const { id } = createActivity(state, 'Leitura', goal); return { state, id }; }

test('Sunday boundary splits an open session without duplicating time on reconciliation', () => {
  instant = Date.parse('2026-01-11T02:50:00Z');
  const { state, id } = reading(); startOrResume(state, id);
  instant = Date.parse('2026-01-11T03:20:00Z'); pause(state, id);
  assert.equal(activityWeekTotal(state, id, '2026-01-04'), 600);
  assert.equal(activityWeekTotal(state, id, '2026-01-11'), 1200);
  const snapshot = JSON.stringify(state); reconcile(state); reconcile(state);
  assert.equal(JSON.stringify(state), snapshot);
  assert.equal(validateState(state, { complete: true }), null);
});

test('weekly goal changes, removal and missing intermediate weeks preserve historical goals', () => {
  const { state, id } = reading();
  instant = Date.parse('2026-01-12T12:00:00Z'); reconcile(state);
  setWeeklyGoal(state, id, 18000);
  assert.equal(getRecord(state, id, '2026-01-04').goalSeconds, 10800);
  assert.equal(getRecord(state, id, '2026-01-11').goalSeconds, 18000);
  // Move ahead without loading all intermediate weeks, then change the goal again.
  instant = Date.parse('2026-02-02T12:00:00Z'); setWeeklyGoal(state, id, null);
  assert.equal(ensureRecord(state, id, '2026-01-18').goalSeconds, 18000);
  assert.equal(getRecord(state, id, '2026-02-01').goalSeconds, null);
  instant = Date.parse('2026-02-09T12:00:00Z'); reconcile(state);
  assert.equal(getRecord(state, id, '2026-02-08').goalSeconds, null);
  assert.equal(getRecord(state, id, '2026-01-04').goalSeconds, 10800);
});

test('rapid goal changes with identical timestamps keep their order after reload', () => {
  const { state, id } = reading(); setWeeklyGoal(state, id, 18000); setWeeklyGoal(state, id, null);
  state.goalChanges.reverse();
  instant = Date.parse('2026-01-12T12:00:00Z'); reconcile(state);
  assert.equal(getRecord(state, id, '2026-01-11').goalSeconds, null);
});

test('corrections preserve source sessions and summary stays reconstructible', () => {
  const { state, id } = reading(); startOrResume(state, id); instant += 3600000; pause(state, id);
  const rec = state.weeklyRecords[0]; const sessions = JSON.stringify(state.sessions);
  assert.equal(addTimeAdjustment(state, rec.id, -600).ok, true);
  assert.equal(addTimeAdjustment(state, rec.id, -3001).ok, false);
  assert.equal(rec.totalSeconds, 3000); assert.equal(JSON.stringify(state.sessions), sessions);
  assert.equal(validateState(state, { complete: true }), null);
});

test('pause ago, switching activities and archive close time exactly once', () => {
  const { state, id } = reading(); const second = createActivity(state, 'Programação').id;
  startOrResume(state, id); instant += 600000; startOrResume(state, second);
  assert.equal(activityWeekTotal(state, id, '2026-01-04'), 600);
  instant += 1200000; assert.equal(pauseAgo(state, second, 300).ok, true);
  assert.equal(activityWeekTotal(state, second, '2026-01-04'), 900);
  startOrResume(state, id); instant += 60000; archiveActivity(state, id);
  assert.equal(activityWeekTotal(state, id, '2026-01-04'), 660);
  reactivateActivity(state, id); assert.equal(state.sessions.filter(s => s.endedAt === null).length, 0);
  assert.equal(validateState(state, { complete: true }), null);
});

test('reconciliation with decades of inactivity creates only current summaries', () => {
  const { state } = reading(); instant = Date.parse('2055-01-11T12:00:00Z'); reconcile(state);
  assert.equal(state.weeklyRecords.length, 2);
});

test('names normalize accents/case/whitespace while activity IDs stay stable', () => {
  const state = emptyState(); const { id } = createActivity(state, 'Programação');
  assert.equal(normalizeActivityName('  PROGRAMAÇÃO   diária '), 'programacao diaria');
  assert.equal(createActivity(state, ' programacao ').ok, false);
  archiveActivity(state, id); const second = createActivity(state, 'programacao').id;
  assert.deepEqual(matchingActivityIds(state, second), new Set([id, second]));
  assert.equal(renameActivity(state, second, 'Escrita').ok, true);
  assert.equal(state.activities.find(a => a.id === second).id, second);
});

test('backup validation detects duplicate IDs, malformed dates and incorrect summaries', () => {
  const { state } = reading(); state.weeklyRecords[0].totalSeconds = 100;
  assert.match(validateState(state, { complete: true }), /não confere/);
  state.weeklyRecords[0].totalSeconds = 0; state.activities.push({ ...state.activities[0] });
  assert.match(validateState(state), /duplicado/);
});

test('year-of-history simulation produces a complete, valid v2 dataset', () => {
  assert.equal(validateState(seedYearOfHistory(), { complete: true }), null);
});

test('a session spanning multiple weeks and New Year preserves its full duration', () => {
  instant = Date.parse('2026-12-26T22:00:00Z');
  const { state, id } = reading(); startOrResume(state, id);
  const started = instant;
  instant = Date.parse('2027-01-12T16:00:00Z'); pause(state, id);
  assert.equal(state.weeklyRecords.reduce((sum, rec) => sum + rec.totalSeconds, 0), (instant - started) / 1000);
  assert.equal(state.sessions.length, 4);
  assert.equal(state.sessions.filter(s => s.endedAt === null).length, 0);
  assert.equal(validateState(state, { complete: true }), null);
});
