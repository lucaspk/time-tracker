import { now as clockNow } from './clock.js';

export function durationSeconds(startMs, endMs) {
  return Math.max(0, Math.floor((endMs - startMs) / 1000));
}

export function formatHms(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map(n => String(n).padStart(2, '0')).join(':');
}

/** Totais acumulados: 4h 20min, 5min, 30s. */
export function formatCompact(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0 && m > 0) return `${h}h ${m}min`;
  if (h > 0) return `${h}h`;
  if (m > 0) return `${m}min`;
  if (sec > 0) return `${sec}s`;
  return '0min';
}

export function splitHms(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  return {
    h: Math.floor(s / 3600),
    m: Math.floor((s % 3600) / 60),
    sec: s % 60,
  };
}

export function parseHmsInput(h, m, sec) {
  const fields = [h, m, sec].map(value => String(value ?? ''));
  if (!/^\d*$/.test(fields[0]) || !fields.slice(1).every(value => /^(?:[0-5]?\d)?$/.test(value))) return null;
  const [hi, mi, si] = fields.map(Number);
  if (hi > 167) return null;
  const total = hi * 3600 + mi * 60 + si;
  return Number.isSafeInteger(total) ? total : null;
}

/** Interpreta "HH:MM:SS", "MM:SS" ou "H:M:S" (horas podem passar de 24). */
export function parseHmsString(text) {
  const t = String(text).trim();
  if (!t) return null;
  const parts = t.split(':');
  if (parts.length > 3 || parts.length < 1) return null;
  if (!parts.every(p => /^\d+$/.test(p.trim()))) return null;
  if (parts.length === 1) return parseHmsInput(0, 0, parts[0]);
  if (parts.length === 2) return parseHmsInput(0, parts[0], parts[1]);
  return parseHmsInput(parts[0], parts[1], parts[2]);
}

/** Total em segundos de um registro semanal. */
export function recordTotalSeconds(recordId, sessions, adjustments, atMs = clockNow()) {
  let total = 0;
  for (const s of sessions) {
    if (s.weeklyRecordId !== recordId) continue;
    const end = s.endedAt ? Date.parse(s.endedAt) : atMs;
    const start = Date.parse(s.startedAt);
    if (Number.isFinite(start) && Number.isFinite(end)) total += durationSeconds(start, end);
  }
  for (const a of adjustments) {
    if (a.weeklyRecordId === recordId) total += a.adjustmentSeconds;
  }
  return Math.max(0, total);
}

export function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `id-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}
/** Resumo persistido de sessões encerradas + ajustes, acrescido só da sessão aberta. */
export function weeklyTotalSeconds(state, recordId, atMs = clockNow()) {
  const rec = state.weeklyRecords.find(r => r.id === recordId);
  if (!rec) return 0;
  return Math.max(0, rec.totalSeconds + state.sessions.filter(s => s.weeklyRecordId === recordId && s.endedAt === null)
    .reduce((sum, s) => sum + durationSeconds(Date.parse(s.startedAt), atMs), 0));
}
