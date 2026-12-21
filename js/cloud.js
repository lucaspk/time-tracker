import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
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
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  doc,
  getDoc,
  setDoc,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { parseImport } from './storage.js';
import {
  FIREBASE_CONFIG,
  ALLOWED_EMAIL,
  CLOUD_META_KEY,
  FIRESTORE_COLLECTION,
} from './firebase-config.js';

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

function stateDoc(uid) {
  return doc(db, FIRESTORE_COLLECTION, uid);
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

export function watchAuth(callback) {
  return onAuthStateChanged(auth, async user => {
    if (user && !isAllowedUser(user)) {
      const rejected = user.email || 'esta conta';
      currentUser = null;
      await signOut(auth);
      callback(null, `${rejected} não tem acesso.`);
      return;
    }
    currentUser = user;
    callback(user, null);
  });
}

export async function signInWithGoogle() {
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
    return result.user;
  } catch (error) {
    if (error?.message === 'Esta conta Google não tem acesso.') throw error;
    throw new Error(authErrorMessage(error));
  }
}

export async function signOutCloud() {
  currentUser = null;
  await signOut(auth);
}

export async function pullCloudState() {
  if (!currentUser) return null;
  const snap = await getDoc(stateDoc(currentUser.uid));
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  if (typeof data.payload !== 'string') {
    throw new Error('Os dados remotos estão em um formato inválido.');
  }
  return {
    state: parseImport(data.payload),
    updatedAt: Number(data.updatedAt) || 0,
  };
}

export async function pushCloudState(state) {
  if (!currentUser) return false;
  const meta = readCloudMeta();
  const updatedAt = meta.updatedAt || Date.now();
  await setDoc(stateDoc(currentUser.uid), {
    payload: JSON.stringify(state),
    updatedAt,
    email: normalizeEmail(currentUser.email),
  });
  writeCloudMeta({ updatedAt, dirty: false, lastSyncedAt: updatedAt });
  lastPushError = null;
  retryAttempt = 0;
  return true;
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
    pushInFlight = pushCloudState(getState())
      .catch(error => {
        lastPushError = error;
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
  if (!meta.dirty) return true;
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
  if (!currentUser) return 'Não conectado';
  if (lastPushError) return 'Falha ao sincronizar';
  const meta = readCloudMeta();
  if (meta.dirty) return 'Salvando…';
  if (!navigator.onLine) return 'Sem conexão. Os dados ficam neste aparelho até voltar a rede.';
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
