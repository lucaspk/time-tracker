import { emptyState } from './storage.js';
import { normalizeActivityName } from './model.js';
import { newId } from './time-math.js';
import { weekStartForInstant, weekStartToMs, nextWeekStart } from './weeks.js';
import { setSimulatedInstant, now } from './clock.js';
import { reconcile, ensureRecord } from './reconcile.js';

function addActivity(state, name, createdAt) {
  const id = newId();
  state.activities.push({ id, name, nameKey: normalizeActivityName(name), createdAt, archivedAt: null, weeklyGoalSeconds: null });
  state.activityStatusEvents.push({ id: newId(), activityId: id, sequence: 1, status: 'active', occurredAt: createdAt });
  state.goalChanges.push({ id: newId(), activityId: id, sequence: 1, occurredAt: createdAt, goalSeconds: null });
  return id;
}

export function seedEmpty() {
  return emptyState();
}

export function seedStarter() {
  const state = emptyState();
  const t = '2026-01-04T15:00:00.000Z';
  addActivity(state, 'Leitura', t);
  addActivity(state, 'Estudos', t);
  reconcile(state);
  return state;
}

export function seedManyActivities() {
  const state = emptyState();
  const t = '2026-01-04T15:00:00.000Z';
  for (let i = 1; i <= 20; i++) addActivity(state, `Atividade ${i}`, t);
  reconcile(state);
  return state;
}

export function seedYearOfHistory() {
  const state = emptyState();
  const base = weekStartToMs('2026-01-04');
  const ids = ['Leitura', 'Estudos', 'Projetos'].map((name, i) => {
    const createdAt = new Date(base - 86400000).toISOString();
    return addActivity(state, name, createdAt);
  });
  let ws = '2026-01-04';
  for (let w = 0; w < 52; w++) {
    for (const aid of ids) {
      const rec = ensureRecord(state, aid, ws);
      const start = weekStartToMs(ws) + 3600000 * (9 + (w % 3));
      const end = start + (1800 + (w % 5) * 600) * 1000;
      rec.totalSeconds = Math.floor((end - start) / 1000);
      state.sessions.push({
        id: newId(),
        weeklyRecordId: rec.id,
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(end).toISOString(),
      });
    }
    ws = nextWeekStart(ws);
  }
  reconcile(state);
  return state;
}

export function seedSaturdayBoundary() {
  const state = seedStarter();
  setSimulatedInstant('2026-01-11T02:59:50.000Z');
  const weekStart = weekStartForInstant(now());
  const id = state.activities[0].id;
  let rec = state.weeklyRecords.find(r => r.activityId === id && r.weekStart === weekStart);
  if (!rec) {
    rec = ensureRecord(state, id, weekStart);
  }
  state.sessions.push({
    id: newId(),
    weeklyRecordId: rec.id,
    startedAt: new Date(now()).toISOString(),
    endedAt: null,
  });
  return state;
}

export const SEED_LABELS = {
  empty: 'Primeiro acesso (vazio)',
  starter: 'Algumas atividades',
  many: '20 atividades',
  year: '52 semanas de histórico',
  saturday: 'Sábado 23:59:50 SP (sessão aberta)',
};