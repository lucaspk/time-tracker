// Controllable remote boundary; app.js, IndexedDB and domain modules stay real.
const key = 'foco-semanal:session:v1';
let user = null;
let resolveAuthReady;
const authReady = new Promise(resolve => { resolveAuthReady = resolve; });
export const readSessionHint = () => JSON.parse(localStorage.getItem(key) || 'null');
export const hasOfflineSession = () => Boolean(readSessionHint());
export const clearSessionHint = () => localStorage.removeItem(key);
export const isNetworkOffline = () => navigator.onLine === false;
export const getCloudUser = () => user;
// Like the real SDK's authStateReady(), restoration waits for the initial
// identity instead of reporting an absent session while auth is still pending.
export const restoreCloudUser = async () => { await authReady; return user; };
export const prepareAuth = () => new Promise(resolve => { window.completeAuth = resolve; });
export const watchAuth = callback => {
  window.publishAuth = (next, message = null) => { user = next; resolveAuthReady(); callback(next, message); };
  window.watchingAuth = true;
};
export const signInWithGoogle = async () => {};
export const signOutCloud = async () => { clearSessionHint(); window.publishAuth(null); };
export const pullCloudState = () => {
  window.pullStarted = true;
  return new Promise((resolve, reject) => {
    window.finishPull = state => resolve({ state });
    window.failPull = () => reject(new Error('Rede indisponível no teste'));
  });
};
export const markCloudDirty = () => {};
export const scheduleCloudPush = () => {};
export const flushCloudPush = async () => true;
export const cloudStatusText = () => isNetworkOffline() ? 'Sem conexão' : 'Sincronizado';
export const cloudErrorMessage = error => error.message;
export const fetchHistoryWindow = async () => {};
export const fetchAllCloudData = async () => {};
