import { newId } from './time-math.js';
import { weekStartForInstant } from './weeks.js';
import { now, nowISO } from './clock.js';

export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'foco-semanal:v1';
export const STORAGE_KEY_DEV = 'foco-semanal:dev:v1';
const LEGACY_KEY = 'foco-semanal-v1';

function backupKey(key) {
  return `${key}:bak`;
}

export function emptyState() {
  const weekStart = weekStartForInstant(now());
  return {
    schemaVersion: SCHEMA_VERSION,
    activities: [],
    activityStatusEvents: [],
    weeklyRecords: [],
    sessions: [],
    timeAdjustments: [],
    preferences: {
      theme: 'system',
      selectedActivityId: null,
      view: 'timer',
      settingsSub: null,
      historyYear: new Date().getFullYear(),
      historyWeekStart: weekStart,
      historyActivityId: 'all',
    },
  };
}

export function validateState(data) {
  if (!data || data.schemaVersion !== SCHEMA_VERSION) return 'Versão de schema inválida.';
  if (!Array.isArray(data.activities)) return 'Campo activities inválido.';
  if (!Array.isArray(data.weeklyRecords)) return 'Campo weeklyRecords inválido.';
  if (!Array.isArray(data.sessions)) return 'Campo sessions inválido.';
  const actIds = new Set(data.activities.map(a => a.id));
  for (const r of data.weeklyRecords) {
    if (!actIds.has(r.activityId)) return 'Registro semanal órfão.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.weekStart)) return 'weekStart inválido.';
  }
  const recIds = new Set(data.weeklyRecords.map(r => r.id));
  for (const s of data.sessions) {
    if (!recIds.has(s.weeklyRecordId)) return 'Sessão órfã.';
    if (s.endedAt !== null && Date.parse(s.endedAt) < Date.parse(s.startedAt))
      return 'Sessão com duração negativa.';
  }
  for (const a of data.timeAdjustments) {
    if (!recIds.has(a.weeklyRecordId)) return 'Ajuste órfão.';
  }
  const open = data.sessions.filter(s => s.endedAt === null);
  if (open.length > 1) return 'Múltiplas sessões abertas.';
  return null;
}

function migrateLegacy(raw) {
  if (!raw.weeks) return null;
  const state = emptyState();
  const names = new Map();
  for (const weekKey of Object.keys(raw.weeks)) {
    const w = raw.weeks[weekKey];
    for (const a of w.activities || []) {
      if (!names.has(a.name.toLowerCase())) {
        const id = newId();
        const createdAt = nowISO();
        state.activities.push({ id, name: a.name, createdAt, archivedAt: null, weeklyGoalSeconds: null });
        state.activityStatusEvents.push({
          activityId: id,
          status: 'active',
          occurredAt: createdAt,
        });
        names.set(a.name.toLowerCase(), id);
      }
    }
  }
  return state;
}

function parseStored(raw) {
  const data = JSON.parse(raw);
  if (data.weeks) {
    const migrated = migrateLegacy(data);
    if (migrated) return { state: migrated, error: null, migrated: true };
  }
  if (!data.preferences) data.preferences = emptyState().preferences;
  if (Array.isArray(data.activities)) {
    for (const act of data.activities) {
      const n = act.weeklyGoalSeconds;
      act.weeklyGoalSeconds = Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    }
  }
  const err = validateState(data);
  if (err) return { state: null, error: err };
  return { state: data, error: null };
}

export function load(key) {
  try {
    let raw = localStorage.getItem(key);
    if (!raw && key === STORAGE_KEY) {
      raw = localStorage.getItem(LEGACY_KEY);
    }
    if (!raw) {
      const bak = localStorage.getItem(backupKey(key));
      if (bak) {
        const recovered = parseStored(bak);
        if (recovered.state) return { ...recovered, recovered: true };
      }
      return { state: emptyState(), error: null };
    }
    const parsed = parseStored(raw);
    if (parsed.state) return parsed;
    const bak = localStorage.getItem(backupKey(key));
    if (bak) {
      const recovered = parseStored(bak);
      if (recovered.state) return { ...recovered, recovered: true };
    }
    return parsed;
  } catch {
    try {
      const bak = localStorage.getItem(backupKey(key));
      if (bak) {
        const recovered = parseStored(bak);
        if (recovered.state) return { ...recovered, recovered: true };
      }
    } catch {
      /* ignore backup parse errors */
    }
    return { state: null, error: 'Não foi possível ler os dados salvos.' };
  }
}

export function save(key, state) {
  const err = validateState(state);
  if (err) throw new Error(err);
  try {
    const previous = localStorage.getItem(key);
    if (previous) localStorage.setItem(backupKey(key), previous);
    localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch (e) {
    return false;
  }
}

export function exportJson(state) {
  return JSON.stringify(state, null, 2);
}

export function parseImport(text) {
  const data = JSON.parse(text);
  if (Array.isArray(data.activities)) {
    for (const act of data.activities) {
      const n = act.weeklyGoalSeconds;
      act.weeklyGoalSeconds = Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    }
  }
  const err = validateState(data);
  if (err) throw new Error(err);
  return data;
}