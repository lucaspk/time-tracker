import { now } from './clock.js';
import { recordTotalSeconds, formatHms as fmt, formatCompact, parseHmsInput, parseHmsString } from './time-math.js';
import {
  formatWeekTitle,
  formatWeekDates,
  formatWeekResetHint,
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
} from './storage.js';
import { reconcile, runningActivityId, getRecord, assertActivityPaused } from './reconcile.js';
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
  readCloudMeta,
  writeCloudMeta,
  scheduleCloudPush,
  flushCloudPush,
  cloudStatusText,
  cloudErrorMessage,
} from './cloud.js';
import { registerPwa } from './pwa.js';

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];

const params = new URLSearchParams(location.search);
const DEV = params.get('dev') === '1';
const storageKey = DEV ? STORAGE_KEY_DEV : STORAGE_KEY;

let state = null;
let persistError = null;
let cloudReady = false;
let applyingRemote = false;
let authError = null;
let tickTimer = null;
let boundaryTimer = null;
let digitsEditing = false;
let sheetKind = null;
let sheetShouldScroll = false;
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

function persistLocal() {
  const ok = save(storageKey, state);
  if (!ok) {
    persistError = 'Não foi possível salvar. Verifique o espaço do navegador.';
    showToast(persistError, true);
    return false;
  }
  persistError = null;
  return true;
}

function persist({ immediate = false } = {}) {
  try {
    reconcile(state, now());
    if (!persistLocal()) return false;
    if (!DEV && cloudReady && !applyingRemote) {
      markCloudDirty();
      scheduleCloudPush(() => state, err => showToast(cloudErrorMessage(err), true), { immediate });
    }
    return true;
  } catch (e) {
    persistError = e.message || 'Erro ao salvar.';
    showToast(persistError, true);
    return false;
  }
}

function persistDurable() {
  return persist({ immediate: true });
}

function flushOnLeave() {
  if (!state) return;
  try {
    reconcile(state, now());
    persistLocal();
  } catch {
    /* keep going: local write is best-effort on leave */
  }
  if (!DEV && cloudReady) {
    flushCloudPush(() => state).catch(() => {});
  }
}

function hasLocalRecords(data) {
  return Boolean(
    data &&
      ((data.activities && data.activities.length) ||
        (data.sessions && data.sessions.length) ||
        (data.timeAdjustments && data.timeAdjustments.length))
  );
}

function applyLoadedState(next) {
  state = next;
  reconcile(state, now());
  resolveSelection(state);
  writeThemePreference(state.preferences.theme);
  applyTheme(state.preferences.theme || 'system');
  syncToggle();
}

async function syncFromCloud() {
  if (DEV || !getCloudUser() || !state) return;
  try {
    const remote = await pullCloudState();
    const meta = readCloudMeta();
    if (meta.dirty) {
      await flushCloudPush(() => state);
      return;
    }

    if (!remote) {
      if (hasLocalRecords(state)) {
        markCloudDirty();
        await flushCloudPush(() => state);
      }
      return;
    }

    applyingRemote = true;
    applyLoadedState(remote.state);
    persistLocal();
    applyingRemote = false;
    writeCloudMeta({
      updatedAt: remote.updatedAt || meta.updatedAt,
      dirty: false,
      lastSyncedAt: remote.updatedAt || meta.lastSyncedAt,
    });
  } catch (err) {
    applyingRemote = false;
    showToast(cloudErrorMessage(err), true);
  }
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

function initState() {
  const result = load(storageKey);
  if (result.error && !result.state) {
    showToast(result.error, true);
    applyLoadedState(emptyState());
  } else {
    applyLoadedState(result.state || emptyState());
  }
  persistLocal();
  if (result.recovered) showToast('Os dados locais foram recuperados do backup.');
}

function setView(view) {
  sheetKind = null;
  state.preferences.view = view;
  state.preferences.settingsSub = null;
  if (view === 'history') reconcile(state, now());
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
    }
  }, 250);
  boundaryTimer = setInterval(() => {
    if (!state) return;
    const before = currentWeekStart();
    reconcile(state, now());
    if (currentWeekStart() !== before) {
      render();
      persist();
    } else if (state.preferences.view === 'timer') {
      renderTopbar();
    }
  }, 15000);
}

document.addEventListener('visibilitychange', () => {
  if (!state) return;
  if (document.visibilityState === 'hidden') {
    flushOnLeave();
    return;
  }
  reconcile(state, now());
  resolveSelection(state);
  persistLocal();
  render();
  syncFromCloud().then(() => {
    if (state) render();
  });
});

window.addEventListener('pagehide', flushOnLeave);
document.addEventListener('freeze', flushOnLeave);

window.addEventListener('online', () => {
  if (!state || DEV) return;
  flushCloudPush(() => state).catch(err => showToast(cloudErrorMessage(err), true));
});

window.addEventListener('storage', e => {
  if (e.key === storageKey && e.newValue) {
    try {
      const data = JSON.parse(e.newValue);
      state = data;
      reconcile(state, now());
      render();
    } catch {
      /* ignore */
    }
  }
});

/* ——— Modais ——— */
let modalMode = 'create';
let modalTargetId = null;

function openNameModal(mode, activityId = null, initialName = '') {
  modalMode = mode;
  modalTargetId = activityId;
  $('#modal-title').textContent =
    mode === 'create' ? 'Nova atividade' : mode === 'rename' ? 'Renomear atividade' : 'Atividade';
  $('#modal-name').value = initialName;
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
    result = createActivity(state, name, goal);
  } else if (modalMode === 'rename') result = renameActivity(state, modalTargetId, name);
  else return;
  if (!result.ok) {
    $('#modal-error').textContent = result.error;
    return;
  }
  closeModal();
  render();
  persist();
});

let adjustRecordId = null;

function openAdjustModal(weeklyRecordId) {
  adjustRecordId = weeklyRecordId;
  const rec = state.weeklyRecords.find(r => r.id === weeklyRecordId);
  const act = rec ? findActivity(state, rec.activityId) : null;
  const total = rec ? recordTotalSeconds(rec.id, state.sessions, state.timeAdjustments) : 0;
  $('#adjust-title').textContent = act ? `Corrigir: ${act.name}` : 'Corrigir tempo';
  $('#adjust-current').textContent = fmt(total);
  $('#adjust-h').value = '0';
  $('#adjust-m').value = '0';
  $('#adjust-s').value = '0';
  $('#adjust-error').textContent = '';
  setAdjustSign(1);
  $('#fs-adjust-modal').classList.add('is-open');
}

function setAdjustSign(sign) {
  const value = String(sign);
  const input = $('#adjust-sign');
  if (input) input.value = value;
  $$('#fs-adjust-modal [data-sign]').forEach(btn => {
    const on = btn.dataset.sign === value;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  updateAdjustPreview();
}

function updateAdjustPreview() {
  const rec = state.weeklyRecords.find(r => r.id === adjustRecordId);
  if (!rec) return;
  const total = recordTotalSeconds(rec.id, state.sessions, state.timeAdjustments);
  const sign = +$('#adjust-sign').value;
  const delta = sign * parseHmsInput($('#adjust-h').value, $('#adjust-m').value, $('#adjust-s').value);
  $('#adjust-result').textContent = fmt(Math.max(0, total + delta));
  $('#adjust-error').textContent = total + delta < 0 ? 'O total ficaria negativo.' : '';
}

['adjust-h', 'adjust-m', 'adjust-s'].forEach(id => {
  $('#' + id)?.addEventListener('input', updateAdjustPreview);
});
$$('#fs-adjust-modal [data-sign]').forEach(btn => {
  btn.addEventListener('click', () => setAdjustSign(btn.dataset.sign));
});

$('#adjust-cancel')?.addEventListener('click', () => $('#fs-adjust-modal').classList.remove('is-open'));
$('#adjust-confirm')?.addEventListener('click', () => {
  const sign = +$('#adjust-sign').value;
  const delta = sign * parseHmsInput($('#adjust-h').value, $('#adjust-m').value, $('#adjust-s').value);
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
    { label: 'Renomear', action: () => openNameModal('rename', id, act.name) },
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

function setHistoryWeek(weekStart) {
  const { first, last } = historyWeekBounds();
  if (weekStart < first || weekStart > last) return;
  state.preferences.historyWeekStart = weekStart;
  state.preferences.historyYear = weekYear(weekStart);
  sheetKind = null;
  reconcile(state, now());
  render();
  persist();
}

function setHistoryYear(year) {
  if (year < HISTORY_YEAR_MIN || year > HISTORY_YEAR_MAX) return;
  state.preferences.historyYear = year;
  const weeks = sundaysInYear(year);
  if (!weeks.includes(state.preferences.historyWeekStart)) {
    state.preferences.historyWeekStart = weeks[weeks.length - 1] || currentWeekStart();
  }
  reconcile(state, now());
  render();
  persist();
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
$('#btn-export')?.addEventListener('click', () => {
  reconcile(state, now());
  const blob = new Blob([exportJson(state)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `foco-semanal-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('#btn-import')?.addEventListener('click', () => $('#import-file').click());

$('#import-file')?.addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const data = parseImport(text);
    if (
      !confirm(
        'Substituir todos os dados atuais pelo conteúdo do arquivo? Recomendamos exportar antes.'
      )
    )
      return;
    if (confirm('Exportar uma cópia dos dados atuais agora?')) $('#btn-export').click();
    state = data;
    reconcile(state, now());
    resolveSelection(state);
    applyTheme(state.preferences.theme);
    render();
    persist();
    showToast('Dados importados.');
  } catch (err) {
    showToast(err.message || 'Arquivo inválido.', true);
  }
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
    if (subtitle) subtitle.textContent = `${formatWeekTitle(ws)} · ${formatWeekResetHint()}`;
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

function beginDigitsEdit() {
  const id = state.preferences.selectedActivityId;
  if (!id || !timerDigitsEditable()) {
    if (id && runningActivityId(state) === id) {
      showToast('Pause o cronômetro para corrigir o tempo.', true);
    }
    return;
  }
  reconcile(state, now());
  const total = activityWeekTotal(state, id, currentWeekStart());
  const p = $('#timer-digits');
  const input = $('#timer-digits-input');
  if (!p || !input) return;
  digitsEditing = true;
  input.value = fmt(total);
  p.hidden = true;
  input.hidden = false;
  const hint = $('#timer-edit-hint');
  if (hint) hint.hidden = true;
  input.focus();
  input.select();
}

function endDigitsEdit(commit) {
  if (!digitsEditing) return;
  digitsEditing = false;
  const input = $('#timer-digits-input');
  const p = $('#timer-digits');
  input.hidden = true;
  p.hidden = false;

  if (!commit) {
    renderTimerDigits();
    return;
  }

  const id = state.preferences.selectedActivityId;
  if (!id) {
    renderTimerDigits();
    return;
  }
  const parsed = parseHmsString(input.value);
  if (parsed === null) {
    showToast('Use o formato HH:MM:SS.', true);
    renderTimerDigits();
    return;
  }
  const rec = getRecord(state, id, currentWeekStart());
  if (!rec) {
    showToast('Registro da semana não encontrado.', true);
    renderTimerDigits();
    return;
  }
  const current = activityWeekTotal(state, id, currentWeekStart());
  const delta = parsed - current;
  if (delta !== 0) {
    const result = addTimeAdjustment(state, rec.id, delta);
    if (!result.ok) {
      showToast(result.error, true);
      renderTimerDigits();
      return;
    }
    persistDurable();
  }
  renderTimerDigits();
  renderActivityList();
}

function requestDigitsEdit() {
  if (timerDigitsEditable()) beginDigitsEdit();
  else if (state.preferences.selectedActivityId && runningActivityId(state) === state.preferences.selectedActivityId) {
    showToast('Pause o cronômetro para corrigir o tempo.', true);
  }
}

$('#timer-digits')?.addEventListener('click', requestDigitsEdit);
$('#timer-edit-hint')?.addEventListener('click', requestDigitsEdit);
$('#timer-stopped-hint')?.addEventListener('click', () => {
  const id = runningActivityId(state);
  if (id) openStoppedSheet(id);
});

$('#timer-digits')?.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && timerDigitsEditable()) {
    e.preventDefault();
    beginDigitsEdit();
  }
});

$('#timer-digits-input')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    endDigitsEdit(true);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    endDigitsEdit(false);
  }
});

$('#timer-digits-input')?.addEventListener('blur', () => {
  if (digitsEditing) endDigitsEdit(true);
});

function renderTimerDigits() {
  if (digitsEditing) return;
  const id = state.preferences.selectedActivityId;
  const act = id ? findActivity(state, id) : null;
  const el = $('#timer-digits');
  const label = $('#timer-activity-name');
  const status = $('#timer-status');
  const hint = $('#timer-edit-hint');
  const editable = timerDigitsEditable();
  if (!act) {
    if (el) {
      el.textContent = '0m';
      el.classList.remove('is-editable');
      el.tabIndex = -1;
    }
    if (label) label.textContent = 'Nenhuma atividade';
    if (status) status.hidden = true;
    if (hint) hint.hidden = true;
    const stoppedHintEmpty = $('#timer-stopped-hint');
    if (stoppedHintEmpty) stoppedHintEmpty.hidden = true;
    return;
  }
  const total = activityWeekTotal(state, act.id, currentWeekStart());
  const running = isRunning(state, act.id);
  const display = running ? fmt(total) : formatCompact(total);
  if (el) {
    el.textContent = display;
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

  const playBtn = $('#btn-play');
  const stoppedHint = $('#timer-stopped-hint');
  if (status) status.hidden = !running;
  if (hint) hint.hidden = !editable || digitsEditing;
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
        `${act.id}:${act.name}:${act.id === state.preferences.selectedActivityId}:${isRunning(state, act.id)}:${activityGoalSeconds(act) || 0}`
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
      return `<li class="fs-act-item ${sel ? 'is-selected' : ''} ${run ? 'is-running' : ''} ${goal ? 'has-goal' : ''}">
        <button type="button" class="fs-act-play ${run ? 'is-running' : ''}" data-play="${act.id}" aria-label="${run ? 'Pausar' : 'Iniciar'} ${escapeHtml(act.name)}"><span class="fs-act-play__face">${run ? ICON_PAUSE_SM : ICON_PLAY_SM}</span></button>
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
      : 'Todas';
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
    const total = recordTotalSeconds(rec.id, state.sessions, state.timeAdjustments);
    return { act, rec, total };
  }).filter(Boolean);

  if (state.preferences.historyActivityId !== 'all') {
    rows = rows.filter(r => r.act.id === state.preferences.historyActivityId);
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

  const mobileList = $('#hist-list');
  const empty = $('#hist-empty');
  if (empty) empty.hidden = rows.length > 0;
  if (mobileList) {
    mobileList.hidden = rows.length === 0;
    mobileList.innerHTML = rows
      .map(
        r => `<li class="fs-hist-row">
          <button type="button" class="fs-hist-row__btn" data-adjust="${r.rec.id}" aria-label="Corrigir ${escapeHtml(r.act.name)}">
            <span class="fs-hist-row__name">${escapeHtml(r.act.name)}</span>
            <span class="fs-hist-row__time fs-num">${formatCompact(r.total)}</span>
          </button>
        </li>`
      )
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
      <p class="fs-muted">No iPhone, abra no Safari, toque em Compartilhar e escolha Adicionar à Tela de Início.</p>
      ${DEV ? '<p class="fs-dev-tag">Modo simulação — dados isolados</p>' : ''}`;
  } else if (subKey === 'account') {
    const user = getCloudUser();
    $('#sub-title').textContent = 'Conta';
    $('#sub-body').innerHTML = `
      <p>${escapeHtml(user?.email || 'Não conectado')}</p>
      <p class="fs-muted" id="cloud-status">${escapeHtml(cloudStatusText())}</p>
      <div class="fs-btn-row">
        <button type="button" class="fs-btn-ghost" id="btn-sign-out">Sair</button>
      </div>`;
    $('#btn-sign-out')?.addEventListener('click', async () => {
      try {
        await flushCloudPush(() => state);
      } catch (err) {
        showToast(cloudErrorMessage(err), true);
      }
      await signOutCloud();
    });
  }
}

function renderDevPanel() {
  const panel = $('#dev-panel');
  const banner = $('#dev-banner');
  if (panel) panel.hidden = !DEV;
  if (banner) banner.hidden = !DEV;
  if (!DEV) return;
  const dc = $('#dev-clock');
  if (dc) dc.value = new Date(now()).toISOString().slice(0, 19);
}

function showLogin(message, { status = false } = {}) {
  const login = $('#fs-login');
  const app = $('#fs-app');
  const err = $('#login-error');
  const statusEl = $('#login-status');
  if (app) app.classList.remove('is-visible');
  if (login) login.hidden = false;
  if (statusEl) {
    statusEl.hidden = !status || !message;
    statusEl.textContent = status ? message || '' : '';
  }
  if (err) err.textContent = status ? '' : message || '';
}

function hideLogin() {
  const login = $('#fs-login');
  if (login) login.hidden = true;
}

function render() {
  if (!state) return;
  hideLogin();
  const accountRow = $('#settings-account-row');
  if (accountRow) accountRow.hidden = DEV || !getCloudUser();
  renderNav();
  renderTopbar();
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
      ...state.activities.map(a => ({
        id: a.id,
        name: a.name,
        meta: a.archivedAt ? 'Arquivada' : '',
      })),
    ];
    body.innerHTML = `<ul class="fs-sheet-list">
      ${options
        .map(opt => {
          const current = opt.id === selected || (opt.id === 'all' && selected === 'all');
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
    btn.addEventListener('click', () => {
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
      render();
      persist();
    });
  });
  $('#dev-advance-30s')?.addEventListener('click', () => {
    setSimulatedInstant(now() + 30000);
    reconcile(state, now());
    render();
    persist();
  });
}

function startApp() {
  initState();
  resolveSelection(state);
  render();
  startTimers();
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
      googleBtn.disabled = false;
    }
  });

  try {
    await prepareAuth();
  } catch (e) {
    showLogin(e.message || 'Não foi possível concluir o login.');
  }

  watchAuth(async (user, message) => {
    if (!user) {
      cloudReady = false;
      state = null;
      showLogin(message || authError);
      if (googleBtn) googleBtn.disabled = false;
      return;
    }
    authError = null;
    if (googleBtn) googleBtn.disabled = true;
    showLogin('Sincronizando…', { status: true });
    if (!state) {
      initState();
      resolveSelection(state);
    }
    await syncFromCloud();
    cloudReady = true;
    hideLogin();
    render();
    startTimers();
    if (googleBtn) googleBtn.disabled = false;
  });
}

registerPwa();
wireNav();
if (DEV) {
  hideLogin();
  startApp();
} else {
  showLogin('');
  bootCloud().catch(err => showLogin(err.message || 'Não foi possível iniciar o login.'));
}