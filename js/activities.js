import { now, nowISO } from './clock.js';
import { weekStartForInstant } from './weeks.js';
import { newId } from './time-math.js';
import {
  activityActiveAt,
  ensureRecord,
  getOpenSession,
  recordForSession,
  reconcile,
  runningActivityId,
} from './reconcile.js';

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
  const lower = n.toLowerCase();
  if (
    state.activities.some(a => a.id !== excludeId && a.name.trim().toLowerCase() === lower && !a.archivedAt)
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
  state.activities.push({ id, name: name.trim(), createdAt, archivedAt: null, weeklyGoalSeconds: goal.value });
  state.activityStatusEvents.push({ activityId: id, status: 'active', occurredAt: createdAt });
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
  act.weeklyGoalSeconds = goal.value;
  return { ok: true };
}

export function renameActivity(state, id, name) {
  const act = findActivity(state, id);
  if (!act) return { ok: false, error: 'Atividade não encontrada.' };
  const err = validateName(state, name, id);
  if (err) return { ok: false, error: err };
  act.name = name.trim();
  return { ok: true };
}

function endOpenSessionForActivity(state, activityId, atMs) {
  const open = getOpenSession(state);
  if (!open) return;
  const rec = recordForSession(state, open);
  if (rec?.activityId === activityId) {
    open.endedAt = new Date(atMs).toISOString();
  }
}

export function archiveActivity(state, id) {
  const act = findActivity(state, id);
  if (!act || act.archivedAt) return { ok: false, error: 'Atividade inválida.' };
  const at = now();
  endOpenSessionForActivity(state, id, at);
  act.archivedAt = nowISO();
  state.activityStatusEvents.push({ activityId: id, status: 'archived', occurredAt: act.archivedAt });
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
  state.activityStatusEvents.push({ activityId: id, status: 'active', occurredAt: at });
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