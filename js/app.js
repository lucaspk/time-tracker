import { now } from './clock.js';
import { formatWeekDates, formatWeekResetHint } from './weeks.js';
import { load, save, STORAGE_KEY, STORAGE_KEY_DEV, replaceState, pendingBatches } from './storage.js';
import { reconcile, runningActivityId, ensureWeeklyRecordsForWeek } from './reconcile.js';
import { resolveSelection, activeActivities } from './activities.js';
import { currentWeekStart } from './timer.js';
import { setSimulatedInstant, clearSimulation } from './clock.js';
import { applyTheme, writeThemePreference, syncToggle } from './theme-prefs.js';
import { prepareAuth, watchAuth, signInWithGoogle, getCloudUser, pullCloudState, markCloudDirty, scheduleCloudPush, flushCloudPush, cloudStatusText, cloudErrorMessage, hasOfflineSession, isNetworkOffline, restoreCloudUser, clearSessionHint } from './cloud.js';
import { registerPwa } from './pwa.js';
import * as seed from './seed.js';
import { $, $$ } from './ui/dom.js';
import { createModals } from './ui/modals.js';
import { createActivityActions } from './ui/activity-actions.js';
import { createHistory } from './ui/history.js';
import { createTimerView } from './ui/timer-view.js';
import { createSettings } from './ui/settings.js';

const params = new URLSearchParams(location.search);
const DEV = params.get('dev') === '1';
const storageKey = DEV ? STORAGE_KEY_DEV : STORAGE_KEY;

let state = null;
let persistError = null;
let syncError = null;
let cloudReady = false;
let authError = null;
let tickTimer = null;
let boundaryTimer = null;
let localWrites = Promise.resolve(true);
let stateRevision = 0;
let syncPromise = null;
let initPromise = null;
let localSaving = 0;
let lastRenderedWeek = null;
let authChecking = true;
let authGeneration = 0;

// UI modules always read the current state, including after cloud sync or backup restore.
// Only this coordinator owns persistence, authentication and the state lifecycle.
const ui = { focusMode: false, digitsEditing: false, sheetKind: null, stoppedTargetId: null };
const app = {
  getState: () => state,
  getLocalWrites: () => localWrites,
  DEV, storageKey, ui,
  render, persist, persistDurable, showToast, applyLoadedState,
  openSheet: (...args) => openSheet(...args),
  closeSheet: (...args) => closeSheet(...args),
  openNameModal: (...args) => openNameModal(...args),
  openGoalModal: (...args) => openGoalModal(...args),
  openAdjustModal: (...args) => openAdjustModal(...args),
  openStoppedSheet: (...args) => openStoppedSheet(...args),
  closeGoalModal: (...args) => closeGoalModal(...args),
  applyStoppedAgo: (...args) => applyStoppedAgo(...args),
  selectActivity: (...args) => selectActivity(...args),
  playActivity: (...args) => playActivity(...args),
  openActivityMenu: (...args) => openActivityMenu(...args),
};
const { openNameModal, openGoalModal, openAdjustModal, openStoppedSheet, applyStoppedAgo, closeGoalModal } = createModals(app);
const { selectActivity, playActivity, openActivityMenu } = createActivityActions(app);
const { setHistoryWeek, renderHistory, renderSheet, openSheet, closeSheet } = createHistory(app);
const { renderTimerDigits, renderActivityList, renderRunningBar } = createTimerView(app);
const { renderSettings } = createSettings(app);

function renderSyncStatus() {
  const badge = $('#sync-status');
  if (!badge) return;
  badge.hidden = DEV || !state;
  badge.textContent = persistError ? 'Falha ao salvar neste aparelho' : localSaving ? 'Salvando neste aparelho…' : syncError ? 'Falha ao sincronizar. Dados salvos neste aparelho.' : authChecking ? 'Verificando sessão…' : syncPromise ? 'Sincronizando…' : cloudStatusText();
  badge.classList.toggle('is-error', Boolean(persistError || syncError));
}

function persist({ immediate = false } = {}) {
  if (!state) return Promise.resolve(false);
  let snapshot;
  try { reconcile(state, now()); snapshot = structuredClone(state); }
  catch (error) { showToast(error.message, true); return Promise.resolve(false); }
  stateRevision += 1;
  localSaving += 1;
  renderSyncStatus();
  const write = localWrites.catch(() => false).then(async () => {
    try {
      await save(storageKey, snapshot);
      persistError = null;
      if (!DEV && (await pendingBatches(storageKey)).length) {
        markCloudDirty();
        if (cloudReady && getCloudUser()) scheduleCloudPush(() => state, error => { showToast(cloudErrorMessage(error), true); renderSyncStatus(); }, { immediate });
      }
      return true;
    } catch (error) {
      persistError = error.message || 'Não foi possível salvar no aparelho.';
      showToast(persistError, true);
      return false;
    } finally { localSaving -= 1; renderSyncStatus(); }
  });
  localWrites = write;
  return write;
}

function persistDurable() { return persist({ immediate: true }); }

function flushOnLeave() {
  if (!state) return;
  // Every action already saves locally; this is an additional best-effort flush.
  persistDurable().then(ok => { if (ok && !DEV && cloudReady) return flushCloudPush(() => state); }).catch(() => {});
}

function applyLoadedState(next) {
  state = next;
  reconcile(state, now());
  if (state.preferences.view === 'history' && state.preferences.historyWeekStart <= currentWeekStart()) ensureWeeklyRecordsForWeek(state, state.preferences.historyWeekStart);
  resolveSelection(state);
  writeThemePreference(state.preferences.theme);
  applyTheme(state.preferences.theme || 'system');
  syncToggle();
}

async function syncFromCloud() {
  if (DEV || !getCloudUser() || !state || isNetworkOffline()) return;
  if (syncPromise) return syncPromise;
  const uid = getCloudUser().uid;
  syncPromise = (async () => {
    syncError = null;
    try {
      if (!await localWrites) throw new Error('Salve os dados locais antes de sincronizar.');
      await flushCloudPush(() => state);
      if (!state || getCloudUser()?.uid !== uid) return;
      const revision = stateRevision;
      const remote = await pullCloudState();
      await localWrites;
      if (!state || getCloudUser()?.uid !== uid) return;
      if (remote && revision === stateRevision) applyLoadedState(remote.state);
      await persistDurable();
      await flushCloudPush(() => state);
    } catch (error) { syncError = error.message; showToast(cloudErrorMessage(error), true); }
    finally { syncPromise = null; renderSyncStatus(); }
  })();
  renderSyncStatus();
  return syncPromise;
}

function showToast(msg, isError) {
  const el = $('#fs-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('is-error', !!isError);
  el.hidden = false;
  el.classList.add('is-visible');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    el.classList.remove('is-visible');
    el.textContent = '';
    el.hidden = true;
  }, 4000);
}

async function initState() {
  if (!initPromise) initPromise = load(storageKey).then(result => applyLoadedState(result.state)).finally(() => { initPromise = null; });
  await initPromise;
}

function setView(view) {
  ui.sheetKind = null;
  if (view !== 'timer') ui.focusMode = false;
  state.preferences.view = view;
  state.preferences.settingsSub = null;
  if (view === 'history') {
    setHistoryWeek(state.preferences.historyWeekStart);
  }
  render();
  persist();
}

function startTimers() {
  if (tickTimer) return;
  tickTimer = setInterval(() => {
    if (!state || ui.digitsEditing) return;
    if (runningActivityId(state)) {
      renderTimerDigits();
      renderActivityList();
      renderRunningBar();
      renderSyncStatus();
      if (state.preferences.view === 'history') renderHistory();
    }
  }, 250);
  lastRenderedWeek = currentWeekStart();
  boundaryTimer = setInterval(() => {
    if (!state) return;
    reconcile(state, now());
    if (currentWeekStart() !== lastRenderedWeek) {
      lastRenderedWeek = currentWeekStart();
      render();
      persist();
    } else if (state.preferences.view === 'timer') {
      renderTopbar();
    }
  }, 15000);
}

document.addEventListener('visibilitychange', async () => {
  if (!state) return;
  if (document.visibilityState === 'hidden') {
    flushOnLeave();
    return;
  }
  reconcile(state, now());
  resolveSelection(state);
  await persistDurable();
  render();
  syncFromCloud().then(() => {
    if (state) render();
  });
});

window.addEventListener('pagehide', flushOnLeave);
document.addEventListener('freeze', flushOnLeave);

window.addEventListener('online', () => {
  renderOfflineBanner();
  if (DEV) return;
  restoreCloudUser()
    .then(user => {
      if (!user) {
        if (hasOfflineSession()) {
          clearSessionHint();
          cloudReady = false;
          state = null;
          showLogin('Entre de novo para sincronizar.');
        }
        return;
      }
      if (!state) return startLocalSession().then(syncFromCloud);
      return syncFromCloud().then(() => {
        if (state) render();
      });
    })
    .catch(err => showToast(cloudErrorMessage(err), true));
});

window.addEventListener('offline', () => {
  renderOfflineBanner();
  if (state) render();
});

/* Nav */
function wireNav() {
  $$('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => setView(btn.dataset.nav));
  });
}

/* Render */
function renderNav() {
  $$('[data-nav]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.nav === state.preferences.view));
}

function renderTopbar() {
  const title = $('#top-title');
  const subtitle = $('#top-subtitle');
  if (!title) return;
  const view = state.preferences.view;
  if (view === 'timer') {
    const ws = currentWeekStart();
    title.textContent = formatWeekDates(ws);
    if (subtitle) subtitle.textContent = `Semana atual · ${formatWeekResetHint()}`;
    return;
  }
  if (view === 'history') {
    title.textContent = 'Histórico';
    if (subtitle) subtitle.textContent = '';
    return;
  }
  title.textContent = 'Ajustes';
  if (subtitle) subtitle.textContent = '';
}

function renderOfflineBanner() {
  const banner = $('#offline-banner');
  if (!banner) return;
  banner.hidden = DEV || navigator.onLine !== false;
}

function renderDevPanel() {
  const panel = $('#dev-panel');
  const banner = $('#dev-banner');
  renderOfflineBanner();
  if (panel) panel.hidden = !DEV;
  if (banner) banner.hidden = !DEV;
  if (!DEV) return;
  const dc = $('#dev-clock');
  if (dc) dc.value = new Date(now()).toISOString().slice(0, 19);
}

function showLogin(message, { status = false } = {}) {
  const startup = $('#fs-startup');
  if (startup) startup.hidden = true;
  const login = $('#fs-login');
  const app = $('#fs-app');
  const err = $('#login-error');
  const statusEl = $('#login-status');
  const googleBtn = $('#btn-google');
  if (app) app.classList.remove('is-visible');
  if (login) login.hidden = false;
  if (googleBtn) googleBtn.disabled = isNetworkOffline();
  if (statusEl) {
    statusEl.hidden = !status || !message;
    statusEl.textContent = status ? message || '' : '';
  }
  if (err) {
    if (status) err.textContent = '';
    else if (message) err.textContent = message;
    else if (isNetworkOffline()) err.textContent = 'Sem conexão. Entre uma vez com internet; depois o app funciona offline.';
    else err.textContent = '';
  }
}

function hideLogin() {
  const startup = $('#fs-startup');
  if (startup) startup.hidden = true;
  const login = $('#fs-login');
  if (login) login.hidden = true;
}

function render() {
  if (!state) return;
  hideLogin();
  const accountRow = $('#settings-account-row');
  if (accountRow) accountRow.hidden = DEV || !(getCloudUser() || (isNetworkOffline() && hasOfflineSession()));
  renderNav();
  renderTopbar();
  const app = $('#fs-app');
  app?.classList.toggle('is-focus', ui.focusMode && state.preferences.view === 'timer');
  const focusBtn = $('#btn-focus');
  const unfocusBtn = $('#btn-unfocus');
  const canFocus = state.preferences.view === 'timer' && activeActivities(state).length > 0;
  if (focusBtn) focusBtn.hidden = !canFocus || ui.focusMode;
  if (unfocusBtn) unfocusBtn.hidden = !ui.focusMode;
  $$('.fs-view').forEach(v => v.classList.remove('is-active'));
  $(`#view-${state.preferences.view}`)?.classList.add('is-active');

  if (state.preferences.view === 'timer') {
    renderTimerDigits();
    renderActivityList();
  }
  if (state.preferences.view === 'history') renderHistory();
  if (state.preferences.view === 'settings') renderSettings();
  renderRunningBar();
  renderDevPanel();
  renderSyncStatus();
  renderSheet();

  $('#fs-app')?.classList.add('is-visible');
}

/* Dev */
if (DEV) {
  $('#dev-exit')?.addEventListener('click', () => {
    location.href = location.pathname;
  });
  $('#dev-apply-clock')?.addEventListener('click', () => {
    const v = $('#dev-clock').value;
    setSimulatedInstant(v + 'Z');
    reconcile(state, now());
    render();
    persist();
  });
  $('#dev-reset-clock')?.addEventListener('click', () => {
    clearSimulation();
    reconcile(state, now());
    render();
    persist();
  });
  $$('[data-seed]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Substituir dados de simulação?')) return;
      const key = btn.dataset.seed;
      clearSimulation();
      const loaders = {
        empty: seed.seedEmpty,
        starter: seed.seedStarter,
        many: seed.seedManyActivities,
        year: seed.seedYearOfHistory,
        saturday: seed.seedSaturdayBoundary,
      };
      state = loaders[key]();
      reconcile(state, now());
      resolveSelection(state);
      await localWrites;
      await replaceState(storageKey, state);
      render();
      await persist();
    });
  });
  $('#dev-advance-30s')?.addEventListener('click', () => {
    setSimulatedInstant(now() + 30000);
    reconcile(state, now());
    render();
    persist();
  });
}

async function startApp() {
  await initState();
  resolveSelection(state);
  render();
  startTimers();
  await persist();
}

async function startLocalSession() {
  if (!state) {
    await initState();
    resolveSelection(state);
  }
  cloudReady = true;
  hideLogin();
  render();
  startTimers();
  await persist();
}

async function bootCloud() {
  const googleBtn = $('#btn-google');
  googleBtn?.addEventListener('click', async () => {
    authError = null;
    const err = $('#login-error');
    if (err) err.textContent = '';
    googleBtn.disabled = true;
    try {
      await signInWithGoogle();
    } catch (e) {
      authError = e.message || 'Não foi possível entrar.';
      showLogin(authError);
    } finally {
      googleBtn.disabled = isNetworkOffline();
    }
  });

  // A previous allowed session can already use this device's data offline.
  // Restore it without waiting for auth or the network, also when online.
  // Register the auth listener after local loading settles so an absent or
  // rejected session cannot be followed by a late local render reopening it.
  const startup = await Promise.allSettled([
    hasOfflineSession() ? startLocalSession() : Promise.resolve(),
    prepareAuth(),
  ]);
  for (const result of startup) {
    if (result.status !== 'rejected') continue;
    const message = result.reason?.message || 'Não foi possível iniciar o aplicativo.';
    if (!state) showLogin(message);
    else { syncError = message; renderSyncStatus(); }
  }

  watchAuth((user, message) => {
    const generation = ++authGeneration;
    (async () => {
    authChecking = false;
    if (!user) {
      if (isNetworkOffline() && hasOfflineSession() && !message) {
        await startLocalSession();
        if (googleBtn) googleBtn.disabled = true;
        return;
      }
      if (!isNetworkOffline()) clearSessionHint();
      cloudReady = false;
      state = null;
      showLogin(message || authError);
      if (googleBtn) googleBtn.disabled = isNetworkOffline();
      return;
    }
    authError = null;
    if (googleBtn) googleBtn.disabled = true;
    if (isNetworkOffline()) {
      await startLocalSession();
      if (googleBtn) googleBtn.disabled = true;
      return;
    }
    const alreadyOpen = Boolean(state) && cloudReady;
    if (!alreadyOpen) {
      // Only the first login needs an initial remote load. Never show a login
      // button again while an authenticated session is synchronizing.
      hideLogin();
      const startup = $('#fs-startup');
      if (startup) startup.hidden = false;
    }
    if (!state) {
      await initState();
      if (generation !== authGeneration) return;
      resolveSelection(state);
    }
    await syncFromCloud();
    if (generation !== authGeneration) return;
    cloudReady = true;
    hideLogin();
    render();
    startTimers();
    if (googleBtn) googleBtn.disabled = false;
    })().catch(error => {
      if (generation !== authGeneration) return;
      if (state && cloudReady) { syncError = error.message; renderSyncStatus(); }
      else showLogin(error.message);
    });
  });
}

window.addEventListener('focus-sync-change', renderSyncStatus);
registerPwa();
wireNav();
renderOfflineBanner();
if (DEV) {
  hideLogin();
  startApp().catch(error => showLogin(error.message));
} else {
  bootCloud().catch(err => showLogin(err.message || 'Não foi possível iniciar o login.'));
}
