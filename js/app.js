import { now } from './clock.js';
import { weeklyTotalSeconds, formatHms as fmt, formatCompact, parseHmsInput, splitHms } from './time-math.js';
import {
  formatWeekTitle,
  formatWeekDates,
  formatWeekResetHint,
  weekNumberInYear,
  sundaysInYear,
  nextWeekStart,
  prevWeekStart,
  weekYear,
  firstSundayOfYear,
} from './weeks.js';
import {
  load,
  save,
  exportJson,
  parseImport,
  STORAGE_KEY,
  STORAGE_KEY_DEV,
  emptyState,
  loadAll,
  replaceState,
  hasHistoryWindow,
  isComplete,
  pendingBatches,
} from './storage.js';
import { reconcile, runningActivityId, getRecord, assertActivityPaused, ensureWeeklyRecordsForWeek } from './reconcile.js';
import {
  createActivity,
  renameActivity,
  archiveActivity,
  reactivateActivity,
  resolveSelection,
  activeActivities,
  archivedActivities,
  findActivity,
  validateName,
  activityGoalSeconds,
  setWeeklyGoal,
} from './activities.js';
import {
  togglePlay,
  isRunning,
  currentWeekStart,
  activityWeekTotal,
  addTimeAdjustment,
  pauseAgo,
  openSessionElapsedSeconds,
} from './timer.js';
import { setSimulatedInstant, clearSimulation, isSimulated } from './clock.js';
import * as seed from './seed.js';
import { applyTheme, writeThemePreference, syncToggle } from './theme-prefs.js';
import {
  prepareAuth,
  watchAuth,
  signInWithGoogle,
  signOutCloud,
  getCloudUser,
  pullCloudState,
  markCloudDirty,
  scheduleCloudPush,
  flushCloudPush,
  cloudStatusText,
  cloudErrorMessage,
  readSessionHint,
  hasOfflineSession,
  isNetworkOffline,
  restoreCloudUser,
  clearSessionHint,
  fetchHistoryWindow,
  fetchAllCloudData,
} from './cloud.js';
import { registerPwa } from './pwa.js';
import { recordGoalSeconds, matchingActivityIds } from './model.js';
import { ACTIVITY_ICONS, activityLook, lookStyle } from './appearance.js';

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];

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
let digitsEditing = false;
let focusMode = false;
let ringTicksReady = false;
let sheetKind = null;
let sheetShouldScroll = false;
let localWrites = Promise.resolve(true);
let stateRevision = 0;
let historyRequest = 0;
let syncPromise = null;
let initPromise = null;
let localSaving = 0;
let lastRenderedWeek = null;
let authChecking = true;
let authGeneration = 0;
let goalTargetId = null;
let stoppedTargetId = null;

const HISTORY_YEAR_MIN = 2026;
const HISTORY_YEAR_MAX = 2060;
const ICON_PLAY =
  '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const ICON_PAUSE =
  '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const ICON_PLAY_SM =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
const ICON_PAUSE_SM =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const ICON_MORE =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/></svg>';
const ICON_CHEVRON_L =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const ICON_CHEVRON_R =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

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
  sheetKind = null;
  if (view !== 'timer') focusMode = false;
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
    if (!state || digitsEditing) return;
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

/* ——— Modais ——— */
let modalMode = 'create';
let modalTargetId = null;

function openNameModal(mode, activityId = null, initialName = '') {
  modalMode = mode;
  modalTargetId = activityId;
  $('#modal-title').textContent =
    mode === 'create' ? 'Nova atividade' : mode === 'rename' ? 'Editar atividade' : 'Atividade';
  $('#modal-name').value = initialName;
  const act = activityId ? findActivity(state, activityId) : null;
  const selectedIcon = ACTIVITY_ICONS.some(option => option.id === act?.icon) ? act.icon : 'auto';
  const options = [{ id: 'auto', label: 'Automático', icon: activityLook({ name: initialName }).icon }, ...ACTIVITY_ICONS];
  $('#modal-icons').innerHTML = options.map(option => `<label class="fs-icon-option">
    <input type="radio" name="activity-icon" value="${option.id}" ${option.id === selectedIcon ? 'checked' : ''} />
    <span class="fs-icon-option__face"><span ${option.id === 'auto' ? 'id="modal-auto-icon"' : ''}>${option.icon}</span><span>${option.label}</span></span>
  </label>`).join('');
  $('#modal-error').textContent = '';
  const goalBlock = $('#modal-goal');
  if (goalBlock) goalBlock.hidden = mode !== 'create';
  const goalH = $('#modal-goal-h');
  const goalM = $('#modal-goal-m');
  if (goalH) goalH.value = '0';
  if (goalM) goalM.value = '0';
  $('#fs-modal').classList.add('is-open');
  $('#modal-create').textContent = mode === 'create' ? 'Criar' : 'Salvar';
  $('#modal-name').focus();
}

function closeModal() {
  $('#fs-modal').classList.remove('is-open');
}

function closeGoalModal() {
  $('#fs-goal-modal')?.classList.remove('is-open');
  goalTargetId = null;
}

function openGoalModal(activityId) {
  const act = findActivity(state, activityId);
  if (!act) return;
  goalTargetId = activityId;
  const goal = activityGoalSeconds(act);
  $('#goal-title').textContent = `Meta semanal: ${act.name}`;
  $('#goal-h').value = goal ? String(Math.floor(goal / 3600)) : '0';
  $('#goal-m').value = goal ? String(Math.floor((goal % 3600) / 60)) : '0';
  $('#goal-error').textContent = '';
  const removeBtn = $('#goal-remove');
  if (removeBtn) removeBtn.hidden = !goal;
  $('#fs-goal-modal').classList.add('is-open');
  $('#goal-h').focus();
}

function openStoppedSheet(activityId) {
  if (!isRunning(state, activityId)) {
    showToast('A atividade não está em execução.', true);
    return;
  }
  stoppedTargetId = activityId;
  openSheet('stopped');
}

function applyStoppedAgo(agoSeconds) {
  const id = stoppedTargetId;
  if (!id) return;
  const result = pauseAgo(state, id, agoSeconds);
  if (!result.ok) {
    showToast(result.error, true);
    return;
  }
  stoppedTargetId = null;
  closeSheet();
  render();
  persistDurable();
  showToast(agoSeconds ? `Sessão encerrada há ${formatCompact(agoSeconds)}.` : 'Sessão pausada.');
}

$('#modal-cancel')?.addEventListener('click', closeModal);
$('#modal-name')?.addEventListener('input', () => {
  const preview = $('#modal-auto-icon');
  if (preview) preview.innerHTML = activityLook({ name: $('#modal-name').value }).icon;
});
$('#fs-modal')?.addEventListener('click', e => {
  if (e.target === $('#fs-modal')) closeModal();
});

$('#goal-cancel')?.addEventListener('click', closeGoalModal);
$('#fs-goal-modal')?.addEventListener('click', e => {
  if (e.target === $('#fs-goal-modal')) closeGoalModal();
});
$('#goal-save')?.addEventListener('click', () => {
  if (!goalTargetId) return;
  const seconds = parseHmsInput($('#goal-h').value, $('#goal-m').value, 0);
  if (seconds === null) {
    $('#goal-error').textContent = 'Informe horas de 0 a 167 e minutos de 00 a 59, sem decimais.';
    return;
  }
  const result = setWeeklyGoal(state, goalTargetId, seconds);
  if (!result.ok) {
    $('#goal-error').textContent = result.error;
    return;
  }
  closeGoalModal();
  render();
  persist();
});
$('#goal-remove')?.addEventListener('click', () => {
  if (!goalTargetId) return;
  setWeeklyGoal(state, goalTargetId, null);
  closeGoalModal();
  render();
  persist();
});

$('#modal-create')?.addEventListener('click', () => {
  const name = $('#modal-name').value;
  let result;
  if (modalMode === 'create') {
    const goal = parseHmsInput($('#modal-goal-h')?.value, $('#modal-goal-m')?.value, 0);
    if (goal === null) {
      $('#modal-error').textContent = 'Informe horas de 0 a 167 e minutos de 00 a 59, sem decimais.';
      return;
    }
    result = createActivity(state, name, goal);
  } else if (modalMode === 'rename') result = renameActivity(state, modalTargetId, name);
  else return;
  if (!result.ok) {
    $('#modal-error').textContent = result.error;
    return;
  }
  const act = findActivity(state, modalMode === 'create' ? result.id : modalTargetId);
  const icon = $('#modal-icons input:checked')?.value;
  act.icon = ACTIVITY_ICONS.some(option => option.id === icon) ? icon : null;
  closeModal();
  render();
  persist();
});

let adjustRecordId = null;

function fillAdjustFields(totalSeconds) {
  const parts = splitHms(totalSeconds);
  $('#adjust-h').value = String(parts.h).padStart(2, '0');
  $('#adjust-m').value = String(parts.m).padStart(2, '0');
  $('#adjust-s').value = String(parts.sec).padStart(2, '0');
}

function readAdjustTotal() {
  return parseHmsInput($('#adjust-h').value, $('#adjust-m').value, $('#adjust-s').value);
}

function openAdjustModal(weeklyRecordId) {
  adjustRecordId = weeklyRecordId;
  const rec = state.weeklyRecords.find(r => r.id === weeklyRecordId);
  const act = rec ? findActivity(state, rec.activityId) : null;
  const total = rec ? weeklyTotalSeconds(state, rec.id) : 0;
  $('#adjust-title').textContent = act ? `Ajustar tempo de ${act.name}` : 'Ajustar tempo';
  fillAdjustFields(total);
  $('#adjust-error').textContent = '';
  $('#fs-adjust-modal').classList.add('is-open');
}

function updateAdjustPreview() {
  const rec = state.weeklyRecords.find(r => r.id === adjustRecordId);
  if (!rec) return;
  const next = readAdjustTotal();
  $('#adjust-error').textContent = next === null ? 'Informe horas de 0 a 167 e minutos e segundos de 00 a 59, sem decimais.' : '';
}

['adjust-h', 'adjust-m', 'adjust-s'].forEach(id => {
  $('#' + id)?.addEventListener('input', updateAdjustPreview);
});
$$('#fs-adjust-modal [data-adjust-delta]').forEach(btn => {
  btn.addEventListener('click', () => {
    const total = readAdjustTotal();
    if (total === null) {
      updateAdjustPreview();
      return;
    }
    const next = Math.max(0, total + Number(btn.dataset.adjustDelta));
    if (next >= 168 * 3600) {
      $('#adjust-error').textContent = 'O máximo permitido é 167h 59min 59s.';
      return;
    }
    fillAdjustFields(next);
    updateAdjustPreview();
  });
});

$('#adjust-cancel')?.addEventListener('click', () => $('#fs-adjust-modal').classList.remove('is-open'));
$('#adjust-confirm')?.addEventListener('click', () => {
  const rec = state.weeklyRecords.find(r => r.id === adjustRecordId);
  if (!rec) return;
  const current = weeklyTotalSeconds(state, rec.id);
  const next = readAdjustTotal();
  if (next === null) {
    updateAdjustPreview();
    return;
  }
  const delta = next - current;
  if (!delta) {
    $('#fs-adjust-modal').classList.remove('is-open');
    return;
  }
  const result = addTimeAdjustment(state, adjustRecordId, delta);
  if (!result.ok) {
    $('#adjust-error').textContent = result.error;
    return;
  }
  $('#fs-adjust-modal').classList.remove('is-open');
  render();
  persistDurable();
});

/* ——— Ações ——— */
$('#btn-new-activity')?.addEventListener('click', () => openNameModal('create'));
$('#btn-new-activity-empty')?.addEventListener('click', () => openNameModal('create'));
function playActivity(id) {
  if (!id) return;
  togglePlay(state, id);
  render();
  persistDurable();
}

$('#btn-play')?.addEventListener('click', () => {
  playActivity(state.preferences.selectedActivityId);
});

$('#running-bar-pause')?.addEventListener('click', () => {
  const id = runningActivityId(state);
  if (!id) return;
  togglePlay(state, id);
  render();
  persistDurable();
});

$('#running-bar-select')?.addEventListener('click', () => {
  const id = runningActivityId(state);
  if (!id) return;
  state.preferences.view = 'timer';
  state.preferences.settingsSub = null;
  selectActivity(id);
});

function selectActivity(id) {
  state.preferences.selectedActivityId = id;
  render();
  persist();
}

function closeActivityMenu() {
  const menu = $('#fs-act-menu');
  if (!menu) return;
  menu.classList.remove('is-open');
  menu.hidden = true;
}

function openActivityMenu(id, anchor) {
  const act = findActivity(state, id);
  if (!act) return;
  const menu = $('#fs-act-menu');
  if (!menu.hidden && menu.dataset.activityId === id) {
    closeActivityMenu();
    return;
  }
  const running = isRunning(state, id);
  const items = [
    { label: 'Editar atividade', action: () => openNameModal('rename', id, act.name) },
    {
      label: activityGoalSeconds(act) ? 'Alterar meta semanal' : 'Definir meta semanal',
      action: () => openGoalModal(id),
    },
    {
      label: 'Corrigir tempo',
      action: () => {
        reconcile(state, now());
        const rec = getRecord(state, id, currentWeekStart());
        if (!rec) return;
        if (!assertActivityPaused(state, id)) {
          showToast('Pause a atividade antes de corrigir.', true);
          return;
        }
        openAdjustModal(rec.id);
      },
    },
    {
      label: 'Arquivar',
      action: () => {
        if (!confirm(`Arquivar "${act.name}"?`)) return;
        archiveActivity(state, id);
        render();
        persist();
      },
    },
  ];
  if (running) {
    items.unshift({ label: 'Parei há…', action: () => openStoppedSheet(id) });
    items.unshift({ label: 'Em execução', action: () => {}, disabled: true });
  }
  menu.innerHTML = items
    .map(
      (it, i) =>
        `<button type="button" data-i="${i}" ${it.disabled ? 'disabled' : ''}>${escapeHtml(it.label)}</button>`
    )
    .join('');
  menu.dataset.activityId = id;
  menu._actions = items;
  menu.hidden = false;
  menu.classList.add('is-open');
  if (anchor) {
    const r = anchor.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 180;
    const menuHeight = menu.offsetHeight || 160;
    const left = Math.max(8, Math.min(r.right - menuWidth, window.innerWidth - menuWidth - 8));
    const below = r.bottom + 4;
    const top = below + menuHeight > window.innerHeight - 8 ? Math.max(8, r.top - menuHeight - 4) : below;
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
  }
}

$('#fs-act-menu')?.addEventListener('click', e => {
  const btn = e.target.closest('button[data-i]');
  if (!btn || btn.disabled) return;
  const items = $('#fs-act-menu')._actions;
  const action = items[+btn.dataset.i]?.action;
  closeActivityMenu();
  action?.();
});

document.addEventListener('click', e => {
  if (!e.target.closest('.fs-act-more') && !e.target.closest('#fs-act-menu')) {
    closeActivityMenu();
  }
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('#fs-adjust-modal')?.classList.contains('is-open')) {
    $('#fs-adjust-modal').classList.remove('is-open');
    return;
  }
  if (focusMode) {
    focusMode = false;
    render();
    return;
  }
  if ($('#fs-goal-modal')?.classList.contains('is-open')) {
    closeGoalModal();
    return;
  }
  if (sheetKind) {
    closeSheet();
    return;
  }
  closeActivityMenu();
});

/* Nav */
function wireNav() {
  $$('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => setView(btn.dataset.nav));
  });
}

$('#settings-back')?.addEventListener('click', () => {
  state.preferences.settingsSub = null;
  render();
  persist();
});

function historyWeekBounds() {
  const first = firstSundayOfYear(HISTORY_YEAR_MIN);
  const lastWeeks = sundaysInYear(HISTORY_YEAR_MAX);
  return { first, last: lastWeeks[lastWeeks.length - 1] };
}

async function setHistoryWeek(weekStart) {
  const { first, last } = historyWeekBounds();
  if (weekStart < first || weekStart > last) return;
  const token = ++historyRequest;
  const loading = $('#hist-loading');
  if (loading) { loading.hidden = false; loading.textContent = 'Carregando semanas…'; }
  try {
    if (!await persistDurable()) throw new Error('Não foi possível salvar antes de trocar a semana.');
    if (!DEV && !isNetworkOffline()) {
      await flushCloudPush(() => state);
      await fetchHistoryWindow(weekStart);
    } else if (!await hasHistoryWindow(storageKey, weekStart)) {
      throw new Error('Essas semanas ainda não estão disponíveis offline. Conecte para carregá-las.');
    }
    if (token !== historyRequest || state.preferences.view !== 'history') return;
    await localWrites;
    const result = await load(storageKey, { historyWeekStart: weekStart });
    applyLoadedState(result.state);
    sheetKind = null;
    render();
    await persist();
  } catch (error) { showToast(cloudErrorMessage(error), true); }
  finally { if (loading && token === historyRequest) loading.hidden = true; }
}

function setHistoryYear(year) {
  if (year < HISTORY_YEAR_MIN || year > HISTORY_YEAR_MAX) return;
  const weeks = sundaysInYear(year);
  const current = state.preferences.historyWeekStart;
  return setHistoryWeek(weeks.includes(current) ? current : weeks.at(-1));
}

function closeSheet() {
  sheetKind = null;
  stoppedTargetId = null;
  const sheet = $('#fs-sheet');
  if (sheet) sheet.hidden = true;
}

function openSheet(kind) {
  sheetKind = kind;
  sheetShouldScroll = true;
  renderSheet();
}

$('#hist-prev')?.addEventListener('click', () => {
  setHistoryWeek(prevWeekStart(state.preferences.historyWeekStart));
});

$('#hist-next')?.addEventListener('click', () => {
  setHistoryWeek(nextWeekStart(state.preferences.historyWeekStart));
});

$('#hist-this-week')?.addEventListener('click', () => {
  setHistoryWeek(currentWeekStart());
});

$('#hist-week-jump')?.addEventListener('click', () => openSheet('week'));
$('#hist-activity-btn')?.addEventListener('click', () => openSheet('activity'));
$('#sheet-close')?.addEventListener('click', closeSheet);
$('#sheet-backdrop')?.addEventListener('click', closeSheet);

$('#sheet-body')?.addEventListener('click', e => {
  const weekBtn = e.target.closest('[data-week]');
  if (weekBtn) {
    setHistoryWeek(weekBtn.dataset.week);
    return;
  }
  const yearBtn = e.target.closest('[data-year]');
  if (yearBtn) {
    setHistoryYear(+yearBtn.dataset.year);
    return;
  }
  const actBtn = e.target.closest('[data-activity]');
  if (actBtn) {
    state.preferences.historyActivityId = actBtn.dataset.activity;
    sheetKind = null;
    render();
    persist();
    return;
  }
  const agoBtn = e.target.closest('[data-ago]');
  if (agoBtn) {
    applyStoppedAgo(+agoBtn.dataset.ago);
    return;
  }
  if (e.target.closest('#stopped-custom-apply')) {
    const minutes = Math.max(0, parseInt($('#stopped-custom-min')?.value, 10) || 0);
    if (!minutes) {
      showToast('Informe quantos minutos atrás você parou.', true);
      return;
    }
    applyStoppedAgo(minutes * 60);
  }
});

/* Export / import */
async function completeBackup() {
  if (!await persistDurable()) throw new Error('Não foi possível salvar os dados locais.');
  if (!DEV && !isNetworkOffline()) { await flushCloudPush(() => state); await fetchAllCloudData(); }
  else if (!DEV && !await isComplete(storageKey)) throw new Error('Conecte à internet para exportar todo o histórico, incluindo semanas não carregadas.');
  await localWrites;
  return loadAll(storageKey);
}

function downloadBackup(data) {
  const blob = new Blob([exportJson(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `focus-v2-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#btn-export')?.addEventListener('click', async () => {
  try { downloadBackup(await completeBackup()); }
  catch (error) { showToast(error.message, true); }
});
$('#btn-import')?.addEventListener('click', () => $('#import-file').click());
$('#import-file')?.addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  try {
    const data = parseImport(await file.text());
    if (!confirm('Substituir todos os dados atuais pelo conteúdo do arquivo?')) return;
    if (!DEV && isNetworkOffline()) throw new Error('Conecte à internet antes de restaurar um backup.');
    const before = await completeBackup();
    if (confirm('Exportar uma cópia dos dados atuais antes de substituir?')) downloadBackup(before);
    await replaceState(storageKey, data);
    const result = await load(storageKey);
    applyLoadedState(result.state);
    render();
    await persistDurable();
    if (!DEV) { markCloudDirty(); await flushCloudPush(() => state); }
    showToast('Backup restaurado.');
  } catch (error) { showToast(error.message || 'Arquivo inválido.', true); }
});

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

function timerDigitsEditable() {
  const id = state.preferences.selectedActivityId;
  if (!id || !findActivity(state, id)) return false;
  return runningActivityId(state) !== id;
}

function openSelectedAdjust() {
  const id = state.preferences.selectedActivityId;
  if (!id) return;
  if (!timerDigitsEditable()) {
    showToast('Pause o cronômetro para corrigir o tempo.', true);
    return;
  }
  reconcile(state, now());
  const rec = getRecord(state, id, currentWeekStart());
  if (!rec) {
    showToast('Registro da semana não encontrado.', true);
    return;
  }
  openAdjustModal(rec.id);
}

function requestDigitsEdit() {
  openSelectedAdjust();
}

$('#timer-digits')?.addEventListener('click', requestDigitsEdit);
$('#timer-edit-btn')?.addEventListener('click', requestDigitsEdit);
$('#timer-stopped-hint')?.addEventListener('click', () => {
  const id = runningActivityId(state);
  if (id) openStoppedSheet(id);
});

$('#btn-focus')?.addEventListener('click', () => {
  focusMode = true;
  render();
});
$('#btn-unfocus')?.addEventListener('click', () => {
  focusMode = false;
  render();
});

$('#btn-export-row')?.addEventListener('click', () => $('#btn-export').click());
$('#btn-import-row')?.addEventListener('click', () => $('#btn-import').click());

function ensureRingTicks() {
  const group = $('#timer-ring-ticks');
  if (!group || ringTicksReady) return;
  const ticks = [];
  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const inner = i % 5 === 0 ? 118 : 122;
    const outer = 132;
    const x1 = 140 + Math.cos(angle) * inner;
    const y1 = 140 + Math.sin(angle) * inner;
    const x2 = 140 + Math.cos(angle) * outer;
    const y2 = 140 + Math.sin(angle) * outer;
    ticks.push(`<line class="fs-ring__tick" data-tick="${i}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"></line>`);
  }
  group.innerHTML = ticks.join('');
  ringTicksReady = true;
}

function paintRing(total, goal) {
  ensureRingTicks();
  const ratio = goal > 0 ? Math.min(1, total / goal) : 0;
  const onCount = Math.round(ratio * 60);
  $$('#timer-ring-ticks .fs-ring__tick').forEach((tick, i) => {
    tick.classList.toggle('is-on', goal > 0 && i < onCount);
  });
}

function formatTimerFace(total, running) {
  if (running) return fmt(total);
  const { h, m } = splitHms(total);
  if (h > 0) {
    return `<span>${h}</span><span class="fs-timer-digits__unit">h</span><span>${String(m).padStart(2, '0')}</span><span class="fs-timer-digits__unit">min</span>`;
  }
  if (m > 0) return `<span>${m}</span><span class="fs-timer-digits__unit">min</span>`;
  return `<span>${formatCompact(total)}</span>`;
}

function renderTimerDigits() {
  if (digitsEditing) return;
  const id = state.preferences.selectedActivityId;
  const act = id ? findActivity(state, id) : null;
  const el = $('#timer-digits');
  const label = $('#timer-activity-name');
  const status = $('#timer-status');
  const pencil = $('#timer-edit-btn');
  const goalEl = $('#timer-goal');
  const iconEl = $('#timer-icon');
  const editable = timerDigitsEditable();
  if (!act) {
    if (el) {
      el.textContent = '0min';
      el.classList.remove('is-editable');
      el.tabIndex = -1;
    }
    if (label) label.textContent = 'Nenhuma atividade';
    if (status) status.hidden = true;
    if (pencil) pencil.hidden = true;
    if (goalEl) goalEl.hidden = true;
    const stoppedHintEmpty = $('#timer-stopped-hint');
    if (stoppedHintEmpty) stoppedHintEmpty.hidden = true;
    paintRing(0, 0);
    return;
  }
  const total = activityWeekTotal(state, act.id, currentWeekStart());
  const running = isRunning(state, act.id);
  const goal = activityGoalSeconds(act);
  const look = activityLook(act);
  if (el) {
    el.innerHTML = formatTimerFace(total, running);
    el.classList.toggle('is-editable', editable);
    el.tabIndex = editable ? 0 : -1;
    el.setAttribute(
      'aria-label',
      editable
        ? `Tempo acumulado ${fmt(total)}. Corrigir tempo da semana.`
        : `Tempo acumulado ${fmt(total)}`
    );
  }
  if (label) label.textContent = act.name;
  if (iconEl) {
    iconEl.innerHTML = look.icon;
    iconEl.style.cssText = lookStyle(act.id);
  }
  if (goalEl) {
    if (goal) {
      const pct = Math.round((total / goal) * 100);
      goalEl.hidden = false;
      goalEl.textContent = `Meta de ${formatCompact(goal)} · ${pct}%`;
    } else {
      goalEl.hidden = true;
      goalEl.textContent = '';
    }
  }
  paintRing(total, goal);

  const playBtn = $('#btn-play');
  const stoppedHint = $('#timer-stopped-hint');
  if (status) status.hidden = !running;
  if (pencil) pencil.hidden = !editable;
  if (stoppedHint) stoppedHint.hidden = !running;

  if (playBtn) {
    playBtn.setAttribute('aria-label', running ? 'Pausar' : 'Iniciar');
    playBtn.classList.toggle('fs-round-btn--primary', !running);
    playBtn.classList.toggle('fs-round-btn--pause', running);
    playBtn.innerHTML = running ? ICON_PAUSE : ICON_PLAY;
  }
}

function renderRunningBar() {
  const bar = $('#fs-running-bar');
  const app = $('#fs-app');
  const id = runningActivityId(state);
  const act = id ? findActivity(state, id) : null;
  const visible = !!act;
  if (bar) bar.hidden = !visible;
  app?.classList.toggle('has-running', visible);
  if (!visible) return;
  const name = $('#running-bar-name');
  const time = $('#running-bar-time');
  if (name) name.textContent = act.name;
  if (time) time.textContent = fmt(activityWeekTotal(state, act.id, currentWeekStart()));
}

function goalProgress(total, goal) {
  const pct = goal > 0 ? Math.min(100, (total / goal) * 100) : 0;
  let meta;
  if (total > goal) meta = `de ${formatCompact(goal)} · +${formatCompact(total - goal)}`;
  else if (total === goal) meta = `de ${formatCompact(goal)} · meta atingida`;
  else meta = `de ${formatCompact(goal)} · faltam ${formatCompact(goal - total)}`;
  return { pct, meta };
}

function paintActivityProgress(row, act, weekStart) {
  const total = activityWeekTotal(state, act.id, weekStart);
  const timeEl = row.querySelector('.fs-act-time');
  if (timeEl) timeEl.textContent = formatCompact(total);
  const goal = activityGoalSeconds(act);
  if (!goal) return;
  const { pct, meta } = goalProgress(total, goal);
  const fill = row.querySelector('.fs-act-goal__fill');
  const metaEl = row.querySelector('.fs-act-goal__meta');
  if (fill) fill.style.width = `${pct}%`;
  if (metaEl) metaEl.textContent = meta;
}

function historyWeekTotal(weekStart, activityId) {
  const ids = matchingActivityIds(state, activityId);
  return state.weeklyRecords
    .filter(r => r.weekStart === weekStart && (!ids || ids.has(r.activityId)))
    .reduce((sum, rec) => sum + weeklyTotalSeconds(state, rec.id), 0);
}

function recentHistoryWeeks(selectedWeek) {
  const { first } = historyWeekBounds();
  const weeks = [];
  let cur = selectedWeek;
  for (let i = 0; i < 8 && cur >= first; i++) {
    weeks.unshift(cur);
    cur = prevWeekStart(cur);
  }
  return weeks;
}

function renderActivityList() {
  const list = $('#activity-list');
  const empty = $('#timer-empty');
  const content = $('#timer-content');
  const acts = activeActivities(state);
  const hasActivities = acts.length > 0;
  if (empty) empty.hidden = hasActivities;
  if (content) content.hidden = !hasActivities;
  if (!list) return;
  const ws = currentWeekStart();
  const signature = acts
    .map(
      act =>
        `${act.id}:${act.name}:${act.icon || 'auto'}:${act.id === state.preferences.selectedActivityId}:${isRunning(state, act.id)}:${activityGoalSeconds(act) || 0}`
    )
    .join('|');
  if (list.dataset.sig === signature) {
    acts.forEach(act => {
      const row = list.querySelector(`[data-id="${act.id}"]`)?.closest('.fs-act-item');
      if (row) paintActivityProgress(row, act, ws);
    });
    return;
  }
  list.dataset.sig = signature;
  list.innerHTML = acts
    .map(act => {
      const sel = act.id === state.preferences.selectedActivityId;
      const run = isRunning(state, act.id);
      const total = activityWeekTotal(state, act.id, ws);
      const goal = activityGoalSeconds(act);
      const progress = goal ? goalProgress(total, goal) : null;
      const look = activityLook(act);
      return `<li class="fs-act-item ${sel ? 'is-selected' : ''} ${run ? 'is-running' : ''} ${goal ? 'has-goal' : ''}" style="${lookStyle(act.id)}">
        <button type="button" class="fs-act-play ${run ? 'is-running' : ''}" data-play="${act.id}" aria-label="${run ? 'Pausar' : 'Iniciar'} ${escapeHtml(act.name)}"><span class="fs-act-play__face">${run ? ICON_PAUSE_SM : ICON_PLAY_SM}</span></button>
        <span class="fs-act-icon" aria-hidden="true">${look.icon}</span>
        <button type="button" class="fs-act-main ${goal ? 'has-goal' : ''}" data-id="${act.id}">
          <span class="fs-act-body"><span class="fs-act-name">${escapeHtml(act.name)}</span>${run ? '<span class="fs-act-dot" aria-hidden="true"></span>' : ''}</span>
          <span class="fs-act-time fs-num">${formatCompact(total)}</span>
          ${
            progress
              ? `<span class="fs-act-goal"><span class="fs-act-goal__bar" aria-hidden="true"><span class="fs-act-goal__fill" style="width:${progress.pct}%"></span></span><span class="fs-act-goal__meta">${escapeHtml(progress.meta)}</span></span>`
              : ''
          }
        </button>
        <button type="button" class="fs-icon-btn fs-act-more" data-menu="${act.id}" aria-label="Mais ações">${ICON_MORE}</button>
      </li>`;
    })
    .join('');

  list.querySelectorAll('.fs-act-main').forEach(btn => {
    btn.addEventListener('click', () => selectActivity(btn.dataset.id));
  });
  list.querySelectorAll('[data-play]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      playActivity(btn.dataset.play);
    });
  });
  list.querySelectorAll('[data-menu]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      openActivityMenu(btn.dataset.menu, btn);
    });
  });
}

function renderHistory() {
  if (!$('#hist-total')) return;

  const weeks = sundaysInYear(state.preferences.historyYear);
  if (!weeks.includes(state.preferences.historyWeekStart)) {
    state.preferences.historyWeekStart = weeks.includes(currentWeekStart())
      ? currentWeekStart()
      : weeks[weeks.length - 1];
  }

  const histWeek = state.preferences.historyWeekStart;
  const { first, last } = historyWeekBounds();
  const titleEl = $('#hist-week-title');
  const datesEl = $('#hist-week-dates');
  if (datesEl) datesEl.textContent = formatWeekDates(histWeek);
  if (titleEl) titleEl.textContent = formatWeekTitle(histWeek);
  const prevBtn = $('#hist-prev');
  const nextBtn = $('#hist-next');
  if (prevBtn) prevBtn.disabled = histWeek <= first;
  if (nextBtn) nextBtn.disabled = histWeek >= last;
  const thisWeekBtn = $('#hist-this-week');
  if (thisWeekBtn) thisWeekBtn.hidden = histWeek === currentWeekStart();

  const records = state.weeklyRecords.filter(r => r.weekStart === histWeek);
  const allActs = state.activities;
  const filterId = state.preferences.historyActivityId;
  const filterAct = filterId === 'all' ? null : findActivity(state, filterId);
  const filterLabel = $('#hist-activity-label');
  const filterBtn = $('#hist-activity-btn');
  if (filterLabel) {
    filterLabel.textContent = filterAct
      ? `${filterAct.name}${filterAct.archivedAt ? ' · arquivada' : ''}`
      : 'Todas as atividades';
  }
  if (filterBtn) {
    filterBtn.setAttribute(
      'aria-label',
      filterAct ? `Filtrar por atividade, ${filterAct.name}` : 'Filtrar por atividade, todas'
    );
  }

  let rows = records.map(rec => {
    const act = findActivity(state, rec.activityId);
    if (!act) return null;
    const total = weeklyTotalSeconds(state, rec.id);
    return { act, rec, total };
  }).filter(Boolean);

  if (state.preferences.historyActivityId !== 'all') {
    const ids = matchingActivityIds(state, state.preferences.historyActivityId);
    rows = rows.filter(r => ids.has(r.act.id));
  }

  rows.sort((a, b) => a.act.name.localeCompare(b.act.name, 'pt-BR'));

  const sum = rows.reduce((n, r) => n + r.total, 0);
  const hasRows = rows.length > 0;
  const totalEl = $('#hist-total');
  const totalLabel = $('#hist-total-label');
  const totalBlock = $('#hist-total-block');
  if (totalEl) {
    totalEl.textContent = formatCompact(sum);
    totalEl.hidden = !hasRows;
  }
  if (totalLabel) totalLabel.hidden = !hasRows;
  if (totalBlock) totalBlock.classList.toggle('is-empty', !hasRows);
  if (filterBtn) filterBtn.hidden = !hasRows && state.preferences.historyActivityId === 'all';

  const chart = $('#hist-chart');
  if (chart) {
    const chartWeeks = recentHistoryWeeks(histWeek);
    const totals = chartWeeks.map(week => historyWeekTotal(week, state.preferences.historyActivityId));
    const max = Math.max(1, ...totals);
    chart.style.setProperty('--chart-weeks', chartWeeks.length);
    const caption = $('#hist-chart-caption');
    if (caption) caption.textContent = chartWeeks.length === 1 ? '1 semana' : `${chartWeeks.length} semanas recentes`;
    chart.innerHTML = chartWeeks
      .map((week, i) => {
        const height = Math.max(4, Math.round((totals[i] / max) * 120));
        const selected = week === histWeek;
        const description = `${formatWeekTitle(week)} de ${weekYear(week)}, ${formatWeekDates(week)}: ${formatCompact(totals[i])}`;
        return `<button type="button" class="fs-week-chart__col${selected ? ' is-selected' : ''}" data-week="${week}" title="${escapeHtml(description)}" aria-label="${escapeHtml(description)}" aria-pressed="${selected ? 'true' : 'false'}">
          <span class="fs-week-chart__bar" style="height:${height}px"></span>
          <span class="fs-week-chart__label">S${weekNumberInYear(week)}</span>
        </button>`;
      })
      .join('');
    chart.querySelectorAll('[data-week]').forEach(btn => {
      btn.addEventListener('click', () => setHistoryWeek(btn.dataset.week));
    });
  }

  const progressTitle = $('#hist-progress-title');
  if (progressTitle) progressTitle.hidden = rows.length === 0;

  const mobileList = $('#hist-list');
  const empty = $('#hist-empty');
  if (empty) empty.hidden = rows.length > 0;
  if (mobileList) {
    mobileList.hidden = rows.length === 0;
    const weekMax = Math.max(1, ...rows.map(r => r.total));
    mobileList.innerHTML = rows
      .map(r => {
        const look = activityLook(r.act);
        const goal = recordGoalSeconds(r.rec);
        const pct = goal ? Math.min(100, (r.total / goal) * 100) : Math.min(100, (r.total / weekMax) * 100);
        return `<li class="fs-hist-row" style="${lookStyle(r.act.id)}">
          <button type="button" class="fs-hist-row__btn" data-adjust="${r.rec.id}" aria-label="Corrigir ${escapeHtml(r.act.name)}">
            <span class="fs-act-icon" aria-hidden="true">${look.icon}</span>
            <span class="fs-hist-row__body">
              <span class="fs-hist-row__name">${escapeHtml(r.act.name)}</span>
              <span class="fs-hist-goal__bar" aria-hidden="true"><span class="fs-hist-goal__fill" style="width:${pct}%"></span></span>
              ${goal ? `<span class="fs-hist-goal__meta">Meta de ${formatCompact(goal)} · ${Math.round(r.total / goal * 100)}%</span>` : ''}
            </span>
            <span class="fs-hist-row__time fs-num">${formatCompact(r.total)}</span>
          </button>
        </li>`;
      })
      .join('');
    wireAdjustButtons(mobileList);
  }
}

function wireAdjustButtons(root) {
  root.querySelectorAll('[data-adjust]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rec = state.weeklyRecords.find(r => r.id === btn.dataset.adjust);
      if (!rec) return;
      reconcile(state, now());
      if (!assertActivityPaused(state, rec.activityId)) {
        showToast('Pause a atividade antes de corrigir.', true);
        return;
      }
      openAdjustModal(rec.id);
    });
  });
}

function renderSettings() {
  const main = $('#settings-main');
  const sub = $('#settings-sub');
  const subKey = state.preferences.settingsSub;
  main?.classList.toggle('is-active', !subKey);
  sub?.classList.toggle('is-active', !!subKey);

  $$('[data-settings]').forEach(btn => {
    btn.onclick = () => {
      state.preferences.settingsSub = btn.dataset.settings;
      render();
      persist();
    };
  });

  const themeLabel = $('#settings-theme-label');
  if (themeLabel) {
    const t = state.preferences.theme;
    themeLabel.textContent = t === 'light' ? 'Claro' : t === 'dark' ? 'Escuro' : 'Sistema';
  }
  const actCount = $('#settings-act-count');
  if (actCount) actCount.textContent = String(activeActivities(state).length);
  const aboutBlurb = $('#settings-about-blurb');
  if (aboutBlurb) {
    aboutBlurb.textContent = DEV
      ? 'Modo simulação. Os dados ficam só neste navegador. A troca de semana acontece aos domingos.'
      : 'Focus. Com rede, os dados sincronizam com a sua conta Google. Sem rede, o tempo continua neste aparelho. A troca de semana acontece aos domingos.';
  }

  if (subKey === 'theme') {
    $('#sub-title').textContent = 'Tema';
    const t = state.preferences.theme;
    $('#sub-body').innerHTML = `
      <fieldset class="fs-theme-fieldset">
        <label class="fs-radio"><input type="radio" name="theme" value="light" ${t === 'light' ? 'checked' : ''}/> Claro</label>
        <label class="fs-radio"><input type="radio" name="theme" value="dark" ${t === 'dark' ? 'checked' : ''}/> Escuro</label>
        <label class="fs-radio"><input type="radio" name="theme" value="system" ${t === 'system' ? 'checked' : ''}/> Sistema</label>
      </fieldset>`;
    $('#sub-body').querySelectorAll('input[name="theme"]').forEach(inp => {
      inp.addEventListener('change', () => {
        state.preferences.theme = inp.value;
        writeThemePreference(inp.value);
        applyTheme(inp.value);
        persist();
      });
    });
  } else if (subKey === 'activities') {
    $('#sub-title').textContent = 'Atividades';
    const active = activeActivities(state);
    const archived = archivedActivities(state);
  $('#sub-body').innerHTML = `
      <p class="fs-panel-title">Ativas</p>
      <ul class="fs-group fs-settings-act-list">${active.map(a => `<li><span>${escapeHtml(a.name)}</span><button type="button" data-archive="${a.id}">Arquivar</button></li>`).join('') || '<li class="fs-muted">Nenhuma</li>'}</ul>
      <p class="fs-panel-title">Arquivadas</p>
      <ul class="fs-group fs-settings-act-list">${archived.map(a => `<li><span>${escapeHtml(a.name)}</span><button type="button" data-reactivate="${a.id}">Reativar</button></li>`).join('') || '<li class="fs-muted">Nenhuma</li>'}</ul>`;
    $('#sub-body').querySelectorAll('[data-archive]').forEach(btn => {
      btn.addEventListener('click', () => {
        archiveActivity(state, btn.dataset.archive);
        render();
        persist();
      });
    });
    $('#sub-body').querySelectorAll('[data-reactivate]').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = reactivateActivity(state, btn.dataset.reactivate);
        if (!r.ok) showToast(r.error, true);
        render();
        persist();
      });
    });
  } else if (subKey === 'data') {
    $('#sub-title').textContent = 'Dados';
    $('#sub-body').innerHTML = `
      <p class="fs-muted">${DEV ? 'Modo simulação: os dados ficam só neste navegador.' : 'Os dados sincronizam com a sua conta Google. Exporte um JSON se quiser uma cópia extra.'}</p>
      <div class="fs-btn-row">
        <button type="button" class="fs-btn-primary" id="btn-export-sub">Exportar JSON</button>
        <button type="button" class="fs-btn-ghost" id="btn-import-sub">Importar JSON</button>
      </div>`;
    $('#btn-export-sub')?.addEventListener('click', () => $('#btn-export').click());
    $('#btn-import-sub')?.addEventListener('click', () => $('#btn-import').click());
  } else if (subKey === 'about') {
    $('#sub-title').textContent = 'Sobre';
    $('#sub-body').innerHTML = `<p><strong>Focus</strong></p>
      <p class="fs-muted">${DEV ? `Persistência em <code>${storageKey}</code>.` : 'Login com Google e sincronização no Firebase.'} Semana inicia domingo 00:00 (${'America/Sao_Paulo'}).</p>
      <p class="fs-muted">Com rede, os dados sincronizam com a sua conta Google. Sem rede, o tempo continua neste aparelho e sobe quando a conexão volta.</p>
      <p class="fs-muted">No iPhone, abra no Safari, toque em Compartilhar e escolha Adicionar à Tela de Início.</p>
      ${DEV ? '<p class="fs-dev-tag">Modo simulação — dados isolados</p>' : ''}`;
  } else if (subKey === 'account') {
    const user = getCloudUser();
    const hint = readSessionHint();
    $('#sub-title').textContent = 'Conta';
    $('#sub-body').innerHTML = `
      <p>${escapeHtml(user?.email || hint?.email || 'Não conectado')}</p>
      <p class="fs-muted" id="cloud-status">${escapeHtml(cloudStatusText())}</p>
      <div class="fs-btn-row">
        <button type="button" class="fs-btn-ghost" id="btn-sign-out">Sair</button>
      </div>`;
    $('#btn-sign-out')?.addEventListener('click', async () => {
      try {
        if (!await persistDurable()) return;
        if (!await flushCloudPush(() => state)) { showToast('Conecte e sincronize os registros antes de sair.', true); return; }
      } catch (err) {
        showToast(cloudErrorMessage(err), true);
        return;
      }
      await signOutCloud();
    });
  }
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
  app?.classList.toggle('is-focus', focusMode && state.preferences.view === 'timer');
  const focusBtn = $('#btn-focus');
  const unfocusBtn = $('#btn-unfocus');
  const canFocus = state.preferences.view === 'timer' && activeActivities(state).length > 0;
  if (focusBtn) focusBtn.hidden = !canFocus || focusMode;
  if (unfocusBtn) unfocusBtn.hidden = !focusMode;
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

function renderSheet() {
  const sheet = $('#fs-sheet');
  const title = $('#sheet-title');
  const body = $('#sheet-body');
  if (!sheet || !body) return;
  if (!sheetKind) {
    sheet.hidden = true;
    return;
  }
  sheet.hidden = false;
  if (sheetKind === 'week') {
    if (title) title.textContent = 'Semana';
    const year = state.preferences.historyYear;
    const weeks = sundaysInYear(year);
    body.innerHTML = `
      <div class="fs-sheet-year">
        <button type="button" data-year="${year - 1}" aria-label="Ano anterior" ${year <= HISTORY_YEAR_MIN ? 'disabled' : ''}>${ICON_CHEVRON_L}</button>
        <span class="fs-sheet-year__value">${year}</span>
        <button type="button" data-year="${year + 1}" aria-label="Próximo ano" ${year >= HISTORY_YEAR_MAX ? 'disabled' : ''}>${ICON_CHEVRON_R}</button>
      </div>
      <ul class="fs-sheet-list">
        ${weeks
          .map(w => {
            const current = w === state.preferences.historyWeekStart;
            return `<li><button type="button" data-week="${w}" class="${current ? 'is-current' : ''}" ${current ? 'aria-current="true"' : ''}>
              <span class="fs-sheet-list__title">${escapeHtml(formatWeekDates(w))}</span>
              <span class="fs-sheet-list__meta">${escapeHtml(formatWeekTitle(w))}</span>
            </button></li>`;
          })
          .join('')}
      </ul>`;
  } else if (sheetKind === 'activity') {
    if (title) title.textContent = 'Atividade';
    const selected = state.preferences.historyActivityId;
    const options = [
      { id: 'all', name: 'Todas', meta: '' },
      ...[...new Map([...state.activities].sort((a, b) => Number(Boolean(b.archivedAt)) - Number(Boolean(a.archivedAt))).map(a => [a.nameKey, a])).values()].map(a => ({
        id: a.id,
        name: a.name,
        meta: a.archivedAt ? 'Arquivada' : '',
      })),
    ];
    body.innerHTML = `<ul class="fs-sheet-list">
      ${options
        .map(opt => {
          const current = opt.id === 'all' ? selected === 'all' : matchingActivityIds(state, selected)?.has(opt.id);
          return `<li><button type="button" data-activity="${escapeHtml(opt.id)}" class="${current ? 'is-current' : ''}" ${current ? 'aria-current="true"' : ''}>
            <span class="fs-sheet-list__title">${escapeHtml(opt.name)}</span>
            ${opt.meta ? `<span class="fs-sheet-list__meta">${escapeHtml(opt.meta)}</span>` : ''}
          </button></li>`;
        })
        .join('')}
    </ul>`;
  } else if (sheetKind === 'stopped') {
    if (title) title.textContent = 'Quando você parou?';
    const elapsed = openSessionElapsedSeconds(state);
    const presets = [5, 10, 15, 20, 30, 60].filter(min => min * 60 <= elapsed);
    body.innerHTML = `
      <ul class="fs-sheet-list">
        <li><button type="button" data-ago="0">
          <span class="fs-sheet-list__title">Agora</span>
        </button></li>
        ${presets
          .map(
            min => `<li><button type="button" data-ago="${min * 60}">
              <span class="fs-sheet-list__title">Há ${min} min</span>
            </button></li>`
          )
          .join('')}
      </ul>
      <div class="fs-stopped-custom">
        <label>Outro intervalo (min)
          <input type="number" id="stopped-custom-min" min="1" inputmode="numeric" />
        </label>
        <button type="button" id="stopped-custom-apply">Aplicar</button>
      </div>`;
  }
  if (sheetShouldScroll) {
    sheetShouldScroll = false;
    requestAnimationFrame(() => {
      body.querySelector('.is-current')?.scrollIntoView({ block: 'center' });
    });
  }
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
