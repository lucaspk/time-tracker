import { prevWeekStart, nextWeekStart, weekStartForInstant } from './weeks.js';
import { now } from './clock.js';
import { SCHEMA_VERSION, ENTITY_STORES, DOCUMENT_STORES, emptyState, validateState, validateDocument } from './model.js';
export { SCHEMA_VERSION, emptyState, validateState } from './model.js';

export const STORAGE_KEY = 'focus-data-v2';
export const STORAGE_KEY_DEV = 'focus-data-dev-v2';
const databases = new Map();
const request = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

function openDatabase(key) {
  if (!databases.has(key)) databases.set(key, new Promise((resolve, reject) => {
    const req = indexedDB.open(key, 1);
    req.onupgradeneeded = () => {
      for (const name of DOCUMENT_STORES) {
        const store = req.result.createObjectStore(name, { keyPath: 'id' });
        if (name === 'weeklyRecords') store.createIndex('weekStart', 'weekStart');
        if (name === 'sessions') store.createIndex('open', '_open');
      }
      req.result.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
      req.result.createObjectStore('meta', { keyPath: 'id' });
    };
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => { db.close(); databases.delete(key); }; resolve(db); };
    req.onerror = () => { databases.delete(key); reject(req.error); };
    req.onblocked = () => reject(new Error('Feche outras abas do Focus para atualizar o banco local.'));
  }));
  return databases.get(key);
}

async function transaction(key, names, mode, work) {
  const db = await openDatabase(key);
  const tx = db.transaction(names, mode);
  const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error || new Error('Não foi possível salvar no aparelho.')); });
  try { const result = await work(tx); await done; return result; }
  catch (error) { try { tx.abort(); } catch {} await done.catch(() => {}); throw error; }
}

const clean = row => { if (!row) return row; const { _open, ...data } = row; return data; };
const localRow = (store, row) => store === 'sessions' ? { ...row, _open: row.endedAt === null ? 'yes' : 'no' } : row;
export function historyWindow(weekStart) {
  let first = weekStart;
  for (let i = 0; i < 7; i++) first = prevWeekStart(first);
  return { first, last: weekStart };
}

export async function load(key, { historyWeekStart } = {}) {
  return transaction(key, DOCUMENT_STORES, 'readonly', async tx => {
    const state = emptyState();
    const [activities, events, goals, settings, sessions] = await Promise.all([
      request(tx.objectStore('activities').getAll()), request(tx.objectStore('activityStatusEvents').getAll()),
      request(tx.objectStore('goalChanges').getAll()), request(tx.objectStore('settings').get('main')),
      request(tx.objectStore('sessions').index('open').getAll('yes')),
    ]);
    state.activities = activities; state.activityStatusEvents = events; state.goalChanges = goals;
    if (settings) { const { id, ...prefs } = settings; state.preferences = prefs; }
    if (historyWeekStart) { state.preferences.historyWeekStart = historyWeekStart; state.preferences.historyYear = +historyWeekStart.slice(0, 4); }
    state.sessions = sessions.map(clean);
    const current = weekStartForInstant(now());
    const ends = new Set([current, state.preferences.historyWeekStart]);
    const byId = new Map();
    for (const end of ends) {
      const { first, last } = historyWindow(end);
      const records = await request(tx.objectStore('weeklyRecords').index('weekStart').getAll(IDBKeyRange.bound(first, last)));
      for (const rec of records) byId.set(rec.id, rec);
    }
    for (const session of sessions) {
      if (!byId.has(session.weeklyRecordId)) {
        const rec = await request(tx.objectStore('weeklyRecords').get(session.weeklyRecordId));
        if (!rec) throw new Error('O registro de uma sessão aberta não está disponível. Conecte para recuperá-lo.');
        byId.set(rec.id, rec);
      }
    }
    state.weeklyRecords = [...byId.values()];
    const error = validateState(state);
    if (error) throw new Error(error);
    return { state, error: null };
  });
}

function snapshotDocuments(state) {
  const error = validateState(state);
  if (error) throw new Error(error);
  const docs = ENTITY_STORES.flatMap(store => state[store].map(data => ({ store, id: data.id, data: structuredClone(data) })));
  docs.push({ store: 'settings', id: 'main', data: structuredClone({ ...state.preferences, id: 'main' }) });
  return docs;
}

/** Local entities and their upload queue commit in the same IndexedDB transaction. */
export function save(key, state) {
  const docs = snapshotDocuments(state); // Capture now, before any awaited work.
  return transaction(key, [...DOCUMENT_STORES, 'outbox', 'meta'], 'readwrite', async tx => {
    const revision = ((await request(tx.objectStore('meta').get('revision')))?.value || 0) + 1;
    const changes = [];
    for (const doc of docs) {
      const store = tx.objectStore(doc.store);
      const previous = clean(await request(store.get(doc.id)));
      if (JSON.stringify(previous) === JSON.stringify(doc.data)) continue;
      store.put(localRow(doc.store, doc.data));
      tx.objectStore('meta').put({ id: `local:${doc.store}/${doc.id}`, value: revision });
      changes.push(doc);
    }
    if (changes.length) tx.objectStore('meta').put({ id: 'revision', value: revision });
    if (key !== STORAGE_KEY_DEV) for (let offset = 0; offset < changes.length; offset += 100) tx.objectStore('outbox').add({ changes: changes.slice(offset, offset + 100) });
    return true;
  });
}

export async function pendingBatches(key = STORAGE_KEY) {
  return transaction(key, ['outbox'], 'readonly', tx => request(tx.objectStore('outbox').getAll()));
}

export async function acknowledgeBatch(key, seq) {
  return transaction(key, ['outbox'], 'readwrite', tx => request(tx.objectStore('outbox').delete(seq)));
}

export async function readRevision(key) {
  return transaction(key, ['meta'], 'readonly', async tx => (await request(tx.objectStore('meta').get('revision')))?.value || 0);
}

export async function cacheRemote(key, documents, { window = null, complete = false, barrier = Number.MAX_SAFE_INTEGER } = {}) {
  for (const { store, data } of documents) validateDocument(store, data);
  return transaction(key, [...DOCUMENT_STORES, 'outbox', 'meta'], 'readwrite', async tx => {
    const pending = await request(tx.objectStore('outbox').getAll());
    const protectedKeys = new Set(pending.flatMap(batch => batch.changes.map(c => `${c.store}/${c.id}`)));
    for (const { store, data } of documents) {
      const key = `${store}/${data.id}`;
      const localRevision = (await request(tx.objectStore('meta').get(`local:${key}`)))?.value || 0;
      if (!protectedKeys.has(key) && localRevision <= barrier) tx.objectStore(store).put(localRow(store, data));
    }
    if (window) for (let week = window.first; week <= window.last; week = nextWeekStart(week)) tx.objectStore('meta').put({ id: `week:${week}`, loaded: true });
    if (complete) tx.objectStore('meta').put({ id: 'complete', loaded: true });
  });
}

export async function isComplete(key) {
  return transaction(key, ['meta'], 'readonly', async tx => Boolean((await request(tx.objectStore('meta').get('complete')))?.loaded));
}

export async function hasHistoryWindow(key, week) {
  if (key === STORAGE_KEY_DEV || await isComplete(key)) return true;
  const { first, last } = historyWindow(week);
  return transaction(key, ['meta'], 'readonly', async tx => {
    for (let cur = first; cur <= last; cur = nextWeekStart(cur)) if (!await request(tx.objectStore('meta').get(`week:${cur}`))) return false;
    return true;
  });
}

export async function loadAll(key) {
  return transaction(key, DOCUMENT_STORES, 'readonly', async tx => {
    const state = emptyState();
    for (const store of ENTITY_STORES) state[store] = (await request(tx.objectStore(store).getAll())).map(clean);
    const prefs = await request(tx.objectStore('settings').get('main'));
    if (prefs) { const { id, ...rest } = prefs; state.preferences = rest; }
    const error = validateState(state, { complete: true });
    if (error) throw new Error(error);
    return state;
  });
}

/** Explicit restore replaces the complete dataset; normal window saves never delete omitted history. */
export function replaceState(key, state) {
  const error = validateState(state, { complete: true });
  if (error) throw new Error(error);
  const docs = snapshotDocuments(state);
  return transaction(key, [...DOCUMENT_STORES, 'outbox', 'meta'], 'readwrite', async tx => {
    const revision = ((await request(tx.objectStore('meta').get('revision')))?.value || 0) + 1;
    const nextKeys = new Set(docs.map(d => `${d.store}/${d.id}`));
    const changes = [];
    for (const store of DOCUMENT_STORES) {
      const old = await request(tx.objectStore(store).getAllKeys());
      for (const id of old) if (!nextKeys.has(`${store}/${id}`)) changes.push({ store, id, deleted: true });
      tx.objectStore(store).clear();
    }
    tx.objectStore('outbox').clear(); tx.objectStore('meta').clear();
    for (const doc of docs) { tx.objectStore(doc.store).put(localRow(doc.store, doc.data)); changes.push(doc); }
    if (key !== STORAGE_KEY_DEV) for (let offset = 0; offset < changes.length; offset += 100) tx.objectStore('outbox').add({ changes: changes.slice(offset, offset + 100) });
    tx.objectStore('meta').put({ id: 'revision', value: revision });
    for (const change of changes) tx.objectStore('meta').put({ id: `local:${change.store}/${change.id}`, value: revision });
    tx.objectStore('meta').put({ id: 'complete', loaded: true });
    return true;
  });
}

export function exportJson(state) { return JSON.stringify(state, null, 2); }
export function parseImport(text) {
  const data = JSON.parse(text);
  const error = validateState(data, { complete: true });
  if (error) throw new Error(error);
  return data;
}
