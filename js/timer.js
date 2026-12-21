import { now } from './clock.js';
import { weekStartForInstant } from './weeks.js';
import { newId } from './time-math.js';
import {
  ensureRecord,
  getOpenSession,
  recordForSession,
  reconcile,
  closeSession,
  runningActivityId,
} from './reconcile.js';
import { weeklyTotalSeconds } from './time-math.js';

export function currentWeekStart() {
  return weekStartForInstant(now());
}

export function activityWeekTotal(state, activityId, weekStart, atMs = now()) {
  const rec = state.weeklyRecords.find(r => r.activityId === activityId && r.weekStart === weekStart);
  if (!rec) return 0;
  return weeklyTotalSeconds(state, rec.id, atMs);
}

function closeOpen(state, atMs) {
  const open = getOpenSession(state);
  if (open) closeSession(state, open, atMs);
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

export function openSessionElapsedSeconds(state, atMs = now()) {
  const open = getOpenSession(state);
  if (!open) return 0;
  return Math.max(0, Math.floor((atMs - Date.parse(open.startedAt)) / 1000));
}

/** Encerra a sessão aberta em um instante passado, para o caso de ter esquecido de pausar. */
export function pauseAgo(state, activityId, agoSeconds) {
  const at = now();
  reconcile(state, at);
  if (runningActivityId(state) !== activityId) {
    return { ok: false, error: 'A atividade não está em execução.' };
  }
  const open = getOpenSession(state);
  if (!open) return { ok: false, error: 'Nenhuma sessão em andamento.' };
  const ago = Math.max(0, Math.floor(Number(agoSeconds) || 0));
  const start = Date.parse(open.startedAt);
  const end = at - ago * 1000;
  if (end < start) {
    return { ok: false, error: 'A sessão começou depois disso.' };
  }
  closeSession(state, open, end);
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
  const current = weeklyTotalSeconds(state, rec.id);
  if (current + deltaSeconds < 0) return { ok: false, error: 'O total não pode ficar negativo.' };
  if (runningActivityId(state) === rec.activityId) {
    return { ok: false, error: 'Pause a atividade antes de corrigir o tempo.' };
  }
  const open = getOpenSession(state);
  if (open && recordForSession(state, open)?.activityId === rec.activityId) {
    return { ok: false, error: 'Pause a atividade antes de corrigir o tempo.' };
  }
  if (!Number.isSafeInteger(deltaSeconds) || Math.abs(deltaSeconds) > 1e12 || current + deltaSeconds > 1e12) return { ok: false, error: 'Ajuste fora do limite permitido.' };
  rec.totalSeconds += deltaSeconds;
  state.timeAdjustments.push({
    id: newId(),
    weeklyRecordId,
    adjustmentSeconds: deltaSeconds,
    createdAt: new Date(now()).toISOString(),
  });
  return { ok: true };
}