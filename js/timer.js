import { now } from './clock.js';
import { weekStartForInstant } from './weeks.js';
import { newId } from './time-math.js';
import {
  ensureRecord,
  getOpenSession,
  recordForSession,
  reconcile,
  runningActivityId,
} from './reconcile.js';
import { recordTotalSeconds } from './time-math.js';

export function currentWeekStart() {
  return weekStartForInstant(now());
}

export function activityWeekTotal(state, activityId, weekStart, atMs = now()) {
  const rec = state.weeklyRecords.find(r => r.activityId === activityId && r.weekStart === weekStart);
  if (!rec) return 0;
  return recordTotalSeconds(rec.id, state.sessions, state.timeAdjustments, atMs);
}

function closeOpen(state, atMs) {
  const open = getOpenSession(state);
  if (open) open.endedAt = new Date(atMs).toISOString();
}

export function startOrResume(state, activityId) {
  const at = now();
  reconcile(state, at);
  if (runningActivityId(state) === activityId && getOpenSession(state)) {
    return { ok: true };
  }
  closeOpen(state, at);
  const weekStart = weekStartForInstant(at);
  const rec = ensureRecord(state, activityId, weekStart);
  state.sessions.push({
    id: newId(),
    weeklyRecordId: rec.id,
    startedAt: new Date(at).toISOString(),
    endedAt: null,
  });
  state.preferences.selectedActivityId = activityId;
  reconcile(state, at);
  return { ok: true };
}

export function pause(state, activityId) {
  const at = now();
  reconcile(state, at);
  const running = runningActivityId(state);
  if (running !== activityId) return { ok: true };
  closeOpen(state, at);
  reconcile(state, at);
  return { ok: true };
}

export function togglePlay(state, activityId) {
  reconcile(state);
  if (runningActivityId(state) === activityId) {
    return pause(state, activityId);
  }
  return startOrResume(state, activityId);
}

export function isRunning(state, activityId) {
  return runningActivityId(state) === activityId;
}

export function addTimeAdjustment(state, weeklyRecordId, deltaSeconds) {
  const rec = state.weeklyRecords.find(r => r.id === weeklyRecordId);
  if (!rec) return { ok: false, error: 'Registro não encontrado.' };
  const current = recordTotalSeconds(rec.id, state.sessions, state.timeAdjustments);
  if (current + deltaSeconds < 0) return { ok: false, error: 'O total não pode ficar negativo.' };
  if (runningActivityId(state) === rec.activityId) {
    return { ok: false, error: 'Pause a atividade antes de corrigir o tempo.' };
  }
  const open = getOpenSession(state);
  if (open && recordForSession(state, open)?.activityId === rec.activityId) {
    return { ok: false, error: 'Pause a atividade antes de corrigir o tempo.' };
  }
  state.timeAdjustments.push({
    id: newId(),
    weeklyRecordId,
    adjustmentSeconds: deltaSeconds,
    createdAt: new Date().toISOString(),
  });
  return { ok: true };
}