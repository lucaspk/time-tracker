import { now, nowISO } from './clock.js';
import { weekStartForInstant } from './weeks.js';
import { newId } from './time-math.js';
import { normalizeActivityName } from './model.js';
import {
  ensureRecord,
  getOpenSession,
  recordForSession,
  reconcile,
  closeSession,
  runningActivityId,
} from './reconcile.js';

function nextSequence(events, id) { return events.reduce((max, e) => e.activityId === id ? Math.max(max, e.sequence) : max, 0) + 1; }

export function activeActivities(state) {
  return state.activities.filter(a => !a.archivedAt);
}

export function archivedActivities(state) {
  return state.activities.filter(a => a.archivedAt);
}

export function findActivity(state, id) {
  return state.activities.find(a => a.id === id) || null;
}

export function validateName(state, name, excludeId = null) {
  const n = name.trim();
  if (!n) return 'Informe um nome.';
  if (n.length > 120) return 'O nome pode ter até 120 caracteres.';
  const lower = normalizeActivityName(n);
  if (
    state.activities.some(a => a.id !== excludeId && normalizeActivityName(a.name) === lower && !a.archivedAt)
  ) {
    return 'Já existe uma atividade com este nome.';
  }
  return null;
}

function normalizeGoal(seconds) {
  if (seconds == null || seconds === 0) return { ok: true, value: null };
  const n = Math.floor(Number(seconds));
  if (!Number.isFinite(n) || n < 60) return { ok: false, error: 'A meta mínima é 1 minuto.' };
  if (n > 168 * 3600) return { ok: false, error: 'A meta não pode passar de 168 horas.' };
  return { ok: true, value: n };
}

export function createActivity(state, name, goalSeconds = null) {
  const err = validateName(state, name);
  if (err) return { ok: false, error: err };
  const goal = normalizeGoal(goalSeconds);
  if (!goal.ok) return goal;
  const id = newId();
  const createdAt = nowISO();
  state.activities.push({ id, name: name.trim(), nameKey: normalizeActivityName(name), createdAt, archivedAt: null, weeklyGoalSeconds: goal.value });
  state.activityStatusEvents.push({ id: newId(), activityId: id, sequence: 1, status: 'active', occurredAt: createdAt });
  state.goalChanges.push({ id: newId(), activityId: id, sequence: 1, occurredAt: createdAt, goalSeconds: goal.value });
  const weekStart = weekStartForInstant(now());
  ensureRecord(state, id, weekStart);
  state.preferences.selectedActivityId = id;
  reconcile(state);
  return { ok: true, id };
}

export function activityGoalSeconds(act) {
  const n = act?.weeklyGoalSeconds;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

export function setWeeklyGoal(state, id, seconds) {
  const act = findActivity(state, id);
  if (!act) return { ok: false, error: 'Atividade não encontrada.' };
  const goal = normalizeGoal(seconds);
  if (!goal.ok) return goal;
  reconcile(state);
  act.weeklyGoalSeconds = goal.value;
  state.goalChanges.push({ id: newId(), activityId: id, sequence: nextSequence(state.goalChanges, id), occurredAt: nowISO(), goalSeconds: goal.value });
  ensureRecord(state, id, weekStartForInstant(now())).goalSeconds = goal.value;
  return { ok: true };
}

export function renameActivity(state, id, name) {
  const act = findActivity(state, id);
  if (!act) return { ok: false, error: 'Atividade não encontrada.' };
  const err = validateName(state, name, id);
  if (err) return { ok: false, error: err };
  act.name = name.trim();
  act.nameKey = normalizeActivityName(name);
  return { ok: true };
}

function endOpenSessionForActivity(state, activityId, atMs) {
  const open = getOpenSession(state);
  if (!open) return;
  const rec = recordForSession(state, open);
  if (rec?.activityId === activityId) {
    closeSession(state, open, atMs);
  }
}

export function archiveActivity(state, id) {
  const act = findActivity(state, id);
  if (!act || act.archivedAt) return { ok: false, error: 'Atividade inválida.' };
  const at = now();
  reconcile(state, at);
  endOpenSessionForActivity(state, id, at);
  act.archivedAt = nowISO();
  state.activityStatusEvents.push({ id: newId(), activityId: id, sequence: nextSequence(state.activityStatusEvents, id), status: 'archived', occurredAt: act.archivedAt });
  if (state.preferences.selectedActivityId === id) {
    const next = activeActivities(state)[0];
    state.preferences.selectedActivityId = next?.id ?? null;
  }
  reconcile(state);
  return { ok: true };
}

export function reactivateActivity(state, id) {
  const act = findActivity(state, id);
  if (!act || !act.archivedAt) return { ok: false, error: 'Atividade inválida.' };
  const err = validateName(state, act.name, id);
  if (err) return { ok: false, error: err };
  act.archivedAt = null;
  const at = nowISO();
  state.activityStatusEvents.push({ id: newId(), activityId: id, sequence: nextSequence(state.activityStatusEvents, id), status: 'active', occurredAt: at });
  ensureRecord(state, id, weekStartForInstant(now()));
  reconcile(state);
  return { ok: true };
}

export function resolveSelection(state) {
  const running = runningActivityId(state);
  if (running) {
    state.preferences.selectedActivityId = running;
    return;
  }
  const sel = state.preferences.selectedActivityId;
  if (sel && findActivity(state, sel) && !findActivity(state, sel).archivedAt) return;
  const first = activeActivities(state)[0];
  state.preferences.selectedActivityId = first?.id ?? null;
}