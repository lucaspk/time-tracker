import { initializeApp } from './vendor/firebase/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  setPersistence,
  browserLocalPersistence,
} from './vendor/firebase/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  doc,
  getDocFromServer,
  getDocsFromServer,
  collection,
  query,
  where,
  orderBy,
  documentId,
  startAfter,
  limit,
  writeBatch,
} from './vendor/firebase/firebase-firestore.js';
import { STORAGE_KEY, cacheRemote, historyWindow, pendingBatches, load, readRevision } from './storage.js';
import { DOCUMENT_STORES } from './model.js';
import { drainOutbox } from './sync.js';
import { currentWeekStart } from './weeks.js';
import {
  FIREBASE_CONFIG,
  ALLOWED_EMAIL,
  CLOUD_META_KEY,

} from './firebase-config.js';

export const SESSION_KEY = 'foco-semanal:session:v1';

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
let db;
try {
  db = initializeFirestore(app, { localCache: persistentLocalCache() });
} catch {
  db = getFirestore(app);
}
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

let currentUser = null;
let pushTimer = null;
let retryTimer = null;
let pushInFlight = null;
let lastPushError = null;
let retryAttempt = 0;
let pendingStateGetter = null;
let pendingErrorHandler = null;

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isNetworkOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isAllowedUser(user) {
  return Boolean(
    user &&
      user.emailVerified &&
      normalizeEmail(user.email) === normalizeEmail(ALLOWED_EMAIL)
  );
}

export function getCloudUser() {
  return currentUser;
}

export function readSessionHint() {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!raw || !raw.uid || !raw.email) return null;
    if (normalizeEmail(raw.email) !== normalizeEmail(ALLOWED_EMAIL)) return null;
    return { uid: String(raw.uid), email: normalizeEmail(raw.email) };
  } catch {
    return null;
  }
}

export function writeSessionHint(user) {
  if (!isAllowedUser(user)) return;
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      uid: user.uid,
      email: normalizeEmail(user.email),
    })
  );
}

export function clearSessionHint() {
  localStorage.removeItem(SESSION_KEY);
}

export function hasOfflineSession() {
  return Boolean(readSessionHint());
}

export function readCloudMeta() {
  try {
    const raw = JSON.parse(localStorage.getItem(CLOUD_META_KEY) || 'null');
    return {
      updatedAt: Number(raw?.updatedAt) || 0,
      dirty: Boolean(raw?.dirty),
      lastSyncedAt: Number(raw?.lastSyncedAt) || 0,
    };
  } catch {
    return { updatedAt: 0, dirty: false, lastSyncedAt: 0 };
  }
}

export function writeCloudMeta(meta) {
  localStorage.setItem(
    CLOUD_META_KEY,
    JSON.stringify({
      updatedAt: Number(meta.updatedAt) || 0,
      dirty: Boolean(meta.dirty),
      lastSyncedAt: Number(meta.lastSyncedAt) || 0,
    })
  );
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('focus-sync-change'));
}

export function markCloudDirty() {
  const meta = readCloudMeta();
  writeCloudMeta({
    updatedAt: Date.now(),
    dirty: true,
    lastSyncedAt: meta.lastSyncedAt,
  });
  return readCloudMeta();
}

function entityCollection(store) {
  if (!currentUser) throw new Error('Entre para sincronizar.');
  return collection(db, 'users', currentUser.uid, store);
}

async function readDocuments(store, constraints = []) {
  const result = [];
  let cursor = null;
  for (;;) {
    const clauses = [...constraints, orderBy(documentId()), limit(200)];
    if (cursor) clauses.push(startAfter(cursor));
    const snap = await getDocsFromServer(query(entityCollection(store), ...clauses));
    for (const row of snap.docs) result.push({ store, data: { ...row.data(), id: row.id } });
    if (snap.size < 200) break;
    cursor = snap.docs.at(-1);
  }
  return result;
}

function preferRedirect() {
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

function authErrorMessage(error) {
  const code = error?.code || '';
  if (code === 'auth/unauthorized-domain') {
    return 'Este endereço ainda não está autorizado no Firebase.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou a janela de login. Tente de novo.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Login cancelado.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Sem conexão para entrar.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'O login com Google ainda não está ativo no Firebase.';
  }
  if (code === 'auth/internal-error' || /requested action is invalid/i.test(error?.message || '')) {
    return 'O Firebase recusou o login. Confira se este domínio está autorizado.';
  }
  return error?.message || 'Não foi possível entrar.';
}

export async function prepareAuth() {
  await setPersistence(auth, browserLocalPersistence);
  try {
    await getRedirectResult(auth);
  } catch (error) {
    const err = new Error(authErrorMessage(error));
    err.code = error?.code;
    throw err;
  }
}

export async function restoreCloudUser() {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const user = auth.currentUser;
  if (user && isAllowedUser(user)) {
    currentUser = user;
    writeSessionHint(user);
    return user;
  }
  return currentUser;
}

export function watchAuth(callback) {
  return onAuthStateChanged(auth, async user => {
    if (user && !isAllowedUser(user)) {
      const rejected = user.email || 'esta conta';
      currentUser = null;
      clearSessionHint();
      await signOut(auth);
      callback(null, `${rejected} não tem acesso.`);
      return;
    }
    currentUser = user;
    if (user) writeSessionHint(user);
    callback(user, null);
  });
}

export async function signInWithGoogle() {
  if (isNetworkOffline()) {
    throw new Error('Sem conexão para entrar.');
  }
  try {
    if (preferRedirect()) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    const result = await signInWithPopup(auth, provider);
    if (!isAllowedUser(result.user)) {
      const rejected = result.user?.email || 'Esta conta Google';
      await signOut(auth);
      throw new Error(`${rejected} não tem acesso.`);
    }
    writeSessionHint(result.user);
    return result.user;
  } catch (error) {
    if (error?.message === 'Esta conta Google não tem acesso.') throw error;
    throw new Error(authErrorMessage(error));
  }
}

export async function signOutCloud() {
  currentUser = null;
  clearSessionHint();
  await signOut(auth);
}

export async function fetchHistoryWindow(week) {
  const window = historyWindow(week);
  // Equality on a bounded list uses the built-in weekStart index; no composite index.
  const weeks = [];
  let cur = window.first;
  while (cur <= window.last) { weeks.push(cur); cur = new Date(Date.parse(cur + 'T12:00:00Z') + 7 * 86400000).toISOString().slice(0, 10); }
  const barrier = await readRevision(STORAGE_KEY);
  const documents = await readDocuments('weeklyRecords', [where('weekStart', 'in', weeks)]);
  await cacheRemote(STORAGE_KEY, documents, { window, barrier });
}

export async function pullCloudState({ historyWeekStart } = {}) {
  if (!currentUser) return null;
  const barrier = await readRevision(STORAGE_KEY);
  const documents = (await Promise.all(['activities', 'activityStatusEvents', 'goalChanges', 'settings'].map(store => readDocuments(store)))).flat();
  await cacheRemote(STORAGE_KEY, documents, { barrier });
  const local = await load(STORAGE_KEY, { historyWeekStart });
  const weeks = new Set([currentWeekStart(), historyWeekStart || local.state.preferences.historyWeekStart]);
  await Promise.all([...weeks].map(fetchHistoryWindow));
  const sessionBarrier = await readRevision(STORAGE_KEY);
  const sessions = await readDocuments('sessions', [where('endedAt', '==', null)]);
  const records = await Promise.all(sessions.map(async ({ data }) => {
    const snap = await getDocFromServer(doc(entityCollection('weeklyRecords'), data.weeklyRecordId));
    if (!snap.exists()) throw new Error('Sessão remota sem registro semanal.');
    return { store: 'weeklyRecords', data: { ...snap.data(), id: snap.id } };
  }));
  await cacheRemote(STORAGE_KEY, [...records, ...sessions], { barrier: sessionBarrier });
  return load(STORAGE_KEY, { historyWeekStart });
}

/** Full history is fetched only for explicit backup/restore, with document cursors. */
export async function fetchAllCloudData() {
  if (!currentUser || isNetworkOffline()) throw new Error('Conecte à internet para obter um backup completo.');
  for (const store of DOCUMENT_STORES) {
    const barrier = await readRevision(STORAGE_KEY);
    await cacheRemote(STORAGE_KEY, await readDocuments(store), { barrier });
  }
  await cacheRemote(STORAGE_KEY, [], { complete: true });
}

export async function pushCloudState() {
  if (!currentUser || isNetworkOffline()) return false;
  const uid = currentUser.uid;
  const commit = async changes => {
    if (currentUser?.uid !== uid) throw new Error('A sessão mudou durante a sincronização.');
    const batch = writeBatch(db);
    for (const change of changes) {
      const ref = doc(db, 'users', uid, change.store, change.id);
      if (change.deleted) batch.delete(ref);
      else batch.set(ref, change.data);
    }
    await batch.commit();
  };
  // Also catch a batch saved in the final acknowledgement/empty-queue gap.
  do { await drainOutbox(STORAGE_KEY, commit); } while ((await pendingBatches(STORAGE_KEY)).length);
  const dirty = (await pendingBatches(STORAGE_KEY)).length > 0;
  lastPushError = null;
  writeCloudMeta({ updatedAt: Date.now(), dirty, lastSyncedAt: Date.now() });
  retryAttempt = 0;
  return !dirty;
}

function scheduleRetry() {
  if (!pendingStateGetter || retryTimer) return;
  const delay = Math.min(30000, 1000 * 2 ** retryAttempt);
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    flushCloudPush(pendingStateGetter).catch(error => {
      lastPushError = error;
      pendingErrorHandler?.(error);
      scheduleRetry();
    });
  }, delay);
}

export function scheduleCloudPush(getState, onError, { immediate = false } = {}) {
  if (!currentUser) return;
  pendingStateGetter = getState;
  pendingErrorHandler = onError;
  clearTimeout(pushTimer);
  const run = () => {
    if (!currentUser) return;
    if (isNetworkOffline()) {
      lastPushError = null;
      return;
    }
    pushInFlight = pushCloudState(getState())
      .catch(error => {
        lastPushError = error;
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('focus-sync-change'));
        onError?.(error);
        scheduleRetry();
      })
      .finally(() => {
        pushInFlight = null;
      });
  };
  if (immediate) run();
  else pushTimer = setTimeout(run, 400);
}

export async function flushCloudPush(getState) {
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
  retryTimer = null;
  if (pushInFlight) await pushInFlight;
  if (!currentUser) return false;
  const meta = readCloudMeta();
  if (!(await pendingBatches(STORAGE_KEY)).length) return true;
  if (isNetworkOffline()) return false;
  pendingStateGetter = getState;
  try {
    await pushCloudState(getState());
    return true;
  } catch (error) {
    lastPushError = error;
    scheduleRetry();
    throw error;
  }
}

export function cloudStatusText() {
  if (!currentUser && !(isNetworkOffline() && hasOfflineSession())) return 'Não conectado';
  if (isNetworkOffline()) {
    return 'Sem conexão. Os dados ficam neste aparelho até voltar a rede.';
  }
  if (lastPushError) return 'Falha ao sincronizar';
  const meta = readCloudMeta();
  if (meta.dirty) return 'Salvando…';
  return 'Sincronizado com a sua conta Google';
}

export function cloudErrorMessage(error) {
  const code = error?.code || '';
  if (code === 'permission-denied') {
    return 'O Firestore recusou o acesso. Confira as regras e o e-mail autorizado.';
  }
  if (code === 'unavailable' || code === 'auth/network-request-failed') {
    return 'Sem conexão com o Firebase. Os dados locais continuam neste aparelho.';
  }
  return error?.message || 'Não foi possível sincronizar.';
}
