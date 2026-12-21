import { now } from './clock.js';
import { weekStartForInstant, nextWeekStart, weekStartToMs } from './weeks.js';

export const SCHEMA_VERSION = 2;
export const ENTITY_STORES = ['activities', 'activityStatusEvents', 'goalChanges', 'weeklyRecords', 'sessions', 'timeAdjustments'];
export const DOCUMENT_STORES = [...ENTITY_STORES, 'settings'];
export const MAX_DOCUMENT_BYTES = 32 * 1024;

export function normalizeActivityName(name) {
  return String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

export function emptyState() {
  const weekStart = weekStartForInstant(now());
  return {
    schemaVersion: SCHEMA_VERSION,
    ...Object.fromEntries(ENTITY_STORES.map(key => [key, []])),
    preferences: { theme: 'system', selectedActivityId: null, view: 'timer', settingsSub: null,
      historyYear: +weekStart.slice(0, 4), historyWeekStart: weekStart, historyActivityId: 'all' },
  };
}

export function goalForWeek(state, activityId, weekStart) {
  const cutoff = Math.min(now(), weekStartToMs(nextWeekStart(weekStart)) - 1);
  const changes = state.goalChanges.filter(e => e.activityId === activityId && Date.parse(e.occurredAt) <= cutoff);
  changes.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || b.sequence - a.sequence);
  return changes[0]?.goalSeconds ?? null;
}

export function recordGoalSeconds(record) {
  return record?.goalSeconds ?? null;
}

export function matchingActivityIds(state, selectedId) {
  if (selectedId === 'all') return null;
  const selected = state.activities.find(a => a.id === selectedId);
  return new Set(state.activities.filter(a => a.nameKey === selected?.nameKey).map(a => a.id));
}

const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const validGoal = value => value === null || (Number.isInteger(value) && value >= 60 && value <= 604800);

const FIELDS = {
  activities: ['id', 'name', 'nameKey', 'createdAt', 'archivedAt', 'weeklyGoalSeconds', 'icon'],
  weeklyRecords: ['id', 'activityId', 'weekStart', 'totalSeconds', 'goalSeconds'],
  sessions: ['id', 'weeklyRecordId', 'startedAt', 'endedAt'],
  timeAdjustments: ['id', 'weeklyRecordId', 'adjustmentSeconds', 'createdAt'],
  activityStatusEvents: ['id', 'activityId', 'occurredAt', 'sequence', 'status'],
  goalChanges: ['id', 'activityId', 'occurredAt', 'sequence', 'goalSeconds'],
  settings: ['id', 'theme', 'selectedActivityId', 'view', 'settingsSub', 'historyYear', 'historyWeekStart', 'historyActivityId'],
};

export function validateDocument(store, data) {
  if (!FIELDS[store] || !data || Object.keys(data).some(key => !FIELDS[store].includes(key))) throw new Error('Campos de registro inválidos.');
  if (!data || !validId(data.id)) throw new Error('Identificador inválido.');
  if (new TextEncoder().encode(JSON.stringify(data)).length > MAX_DOCUMENT_BYTES) throw new Error('Registro muito grande. O limite do app é 32 KiB por documento.');
  if (store === 'activities') {
    if (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 120 || data.nameKey !== normalizeActivityName(data.name)) throw new Error('Nome de atividade inválido (máximo de 120 caracteres).');
    if (![null, undefined, 'book', 'pencil', 'fitness', 'code', 'study', 'work', 'music', 'health'].includes(data.icon)) throw new Error('Ícone inválido.');
    if (!validDate(data.createdAt) || !(data.archivedAt === null || validDate(data.archivedAt)) || !validGoal(data.weeklyGoalSeconds)) throw new Error('Atividade inválida.');
  } else if (store === 'settings') {
    if (data.id !== 'main' || !['timer', 'history', 'settings'].includes(data.view) || !['system', 'light', 'dark'].includes(data.theme)) throw new Error('Preferências inválidas.');
    if (!Number.isInteger(data.historyYear) || data.historyYear < 2026 || data.historyYear > 2060 || ![null, 'theme', 'activities', 'data', 'about', 'account'].includes(data.settingsSub) || !(data.selectedActivityId === null || validId(data.selectedActivityId)) || !validId(data.historyActivityId)) throw new Error('Preferências inválidas.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.historyWeekStart)) throw new Error('Semana selecionada inválida.');
  } else if (store === 'weeklyRecords') {
    if (!validId(data.activityId) || !/^\d{4}-\d{2}-\d{2}$/.test(data.weekStart) || weekStartForInstant(weekStartToMs(data.weekStart)) !== data.weekStart || data.id !== `${data.weekStart}_${data.activityId}`) throw new Error('Registro semanal inválido.');
    if (!Number.isSafeInteger(data.totalSeconds) || data.totalSeconds < 0 || data.totalSeconds > 1e12 || !validGoal(data.goalSeconds)) throw new Error('Total ou meta semanal inválido.');
  } else if (store === 'sessions') {
    if (!validId(data.weeklyRecordId) || !validDate(data.startedAt) || !(data.endedAt === null || (validDate(data.endedAt) && Date.parse(data.endedAt) >= Date.parse(data.startedAt)))) throw new Error('Sessão inválida.');
  } else if (store === 'timeAdjustments') {
    if (!validId(data.weeklyRecordId) || !Number.isSafeInteger(data.adjustmentSeconds) || Math.abs(data.adjustmentSeconds) > 1e12 || !validDate(data.createdAt)) throw new Error('Ajuste inválido.');
  } else if (store === 'activityStatusEvents' || store === 'goalChanges') {
    if (!validId(data.activityId) || !validDate(data.occurredAt) || !Number.isSafeInteger(data.sequence) || data.sequence < 1) throw new Error('Evento inválido.');
    if (store === 'activityStatusEvents' && !['active', 'archived'].includes(data.status)) throw new Error('Estado da atividade inválido.');
    if (store === 'goalChanges' && !validGoal(data.goalSeconds)) throw new Error('Mudança de meta inválida.');
  } else throw new Error('Coleção inválida.');
}

export function validateState(data, { complete = false } = {}) {
  try {
    if (data?.schemaVersion !== SCHEMA_VERSION) throw new Error('Este arquivo não usa o formato v2. Exporte um backup pela versão atual do app.');
    for (const store of ENTITY_STORES) {
      if (!Array.isArray(data[store])) throw new Error(`Campo ${store} inválido.`);
      const ids = new Set();
      for (const row of data[store]) {
        validateDocument(store, row);
        if (ids.has(row.id)) throw new Error(`Registro duplicado em ${store}.`);
        ids.add(row.id);
      }
    }
    validateDocument('settings', { ...data.preferences, id: 'main' });
    const acts = new Set(data.activities.map(a => a.id));
    const recs = new Map(data.weeklyRecords.map(r => [r.id, r]));
    for (const row of [...data.weeklyRecords, ...data.activityStatusEvents, ...data.goalChanges]) if (!acts.has(row.activityId)) throw new Error('Atividade referenciada não existe.');
    for (const row of [...data.sessions, ...data.timeAdjustments]) if (!recs.has(row.weeklyRecordId)) throw new Error('Registro semanal referenciado não existe.');
    for (const session of data.sessions) {
      const week = recs.get(session.weeklyRecordId).weekStart;
      const start = weekStartToMs(week), end = weekStartToMs(nextWeekStart(week));
      if (Date.parse(session.startedAt) < start || Date.parse(session.startedAt) >= end || (session.endedAt !== null && Date.parse(session.endedAt) > end)) throw new Error('Sessão fora de sua semana.');
    }
    if (data.sessions.filter(s => s.endedAt === null).length > 1) throw new Error('Existe mais de um cronômetro em execução.');
    if (complete) {
      const totals = new Map(data.weeklyRecords.map(r => [r.id, 0]));
      for (const session of data.sessions) if (session.endedAt !== null) totals.set(session.weeklyRecordId, totals.get(session.weeklyRecordId) + Math.floor((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 1000));
      for (const adjustment of data.timeAdjustments) totals.set(adjustment.weeklyRecordId, totals.get(adjustment.weeklyRecordId) + adjustment.adjustmentSeconds);
      for (const rec of data.weeklyRecords) if (totals.get(rec.id) < 0 || totals.get(rec.id) !== rec.totalSeconds) throw new Error(`O total da semana ${rec.weekStart} não confere com as sessões e ajustes.`);
    }
    return null;
  } catch (error) { return error.message; }
}
