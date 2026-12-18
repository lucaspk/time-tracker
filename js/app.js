import { now } from './clock.js';
import { recordTotalSeconds, formatHms as fmt, parseHmsInput, parseHmsString } from './time-math.js';
import { formatWeekRange as weekLabel, sundaysInYear } from './weeks.js';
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
} from './activities.js';
import {
  togglePlay,
  isRunning,
  currentWeekStart,
  activityWeekTotal,
  addTimeAdjustment,
} from './timer.js';
import { setSimulatedInstant, clearSimulation, isSimulated } from './clock.js';
import * as seed from './seed.js';
import { applyTheme, writeThemePreference, syncToggle } from './theme-prefs.js';

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];

const params = new URLSearchParams(location.search);
const DEV = params.get('dev') === '1';
const storageKey = DEV ? STORAGE_KEY_DEV : STORAGE_KEY;

let state = null;
let persistError = null;
let tickTimer = null;
let boundaryTimer = null;
let digitsEditing = false;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function persist() {
  try {
    reconcile(state, now());
    const ok = save(storageKey, state);
    if (!ok) {
      persistError = 'Não foi possível salvar. Verifique o espaço do navegador.';
      showToast(persistError, true);
      return false;
    }
    persistError = null;
    return true;
  } catch (e) {
    persistError = e.message || 'Erro ao salvar.';
    showToast(persistError, true);
    return false;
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
  const { state: loaded, error } = load(storageKey);
  if (error && !loaded) {
    showToast(error, true);
    state = emptyState();
  } else {
    state = loaded || emptyState();
  }
  reconcile(state, now());
  resolveSelection(state);
  writeThemePreference(state.preferences.theme);
  applyTheme(state.preferences.theme || 'system');
  syncToggle();
  persist();
}

function setView(view) {
  state.preferences.view = view;
  state.preferences.settingsSub = null;
  if (view === 'history') reconcile(state, now());
  render();
  persist();
}

function startTimers() {
  if (tickTimer) return;
  tickTimer = setInterval(() => {
    if (digitsEditing) return;
    if (runningActivityId(state)) {
      renderTimerDigits();
      renderActivityList();
    }
  }, 250);
  boundaryTimer = setInterval(() => {
    const before = currentWeekStart();
    reconcile(state, now());
    if (currentWeekStart() !== before) {
      render();
      persist();
    }
  }, 15000);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    reconcile(state, now());
    resolveSelection(state);
    render();
    persist();
  }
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
  $('#fs-modal').classList.add('is-open');
  $('#modal-create').textContent = mode === 'create' ? 'Criar' : 'Salvar';
  $('#modal-name').focus();
}

function closeModal() {
  $('#fs-modal').classList.remove('is-open');
}

$('#modal-cancel')?.addEventListener('click', closeModal);
$('#fs-modal')?.addEventListener('click', e => {
  if (e.target === $('#fs-modal')) closeModal();
});

$('#modal-create')?.addEventListener('click', () => {
  const name = $('#modal-name').value;
  let result;
  if (modalMode === 'create') result = createActivity(state, name);
  else if (modalMode === 'rename') result = renameActivity(state, modalTargetId, name);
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
  $('#adjust-sign').value = '1';
  $('#adjust-error').textContent = '';
  updateAdjustPreview();
  $('#fs-adjust-modal').classList.add('is-open');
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

['adjust-h', 'adjust-m', 'adjust-s', 'adjust-sign'].forEach(id => {
  $('#' + id)?.addEventListener('input', updateAdjustPreview);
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
  persist();
});

/* ——— Ações ——— */
$('#btn-new-activity')?.addEventListener('click', () => openNameModal('create'));
$('#btn-new-activity-empty')?.addEventListener('click', () => openNameModal('create'));
$('#btn-play')?.addEventListener('click', () => {
  const id = state.preferences.selectedActivityId;
  if (!id) return;
  togglePlay(state, id);
  render();
  persist();
});

function selectActivity(id) {
  state.preferences.selectedActivityId = id;
  render();
  persist();
}

function openActivityMenu(id, anchor) {
  const act = findActivity(state, id);
  if (!act) return;
  const running = isRunning(state, id);
  const items = [
    { label: 'Renomear', action: () => openNameModal('rename', id, act.name) },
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
  if (running) items.unshift({ label: 'Em execução', action: () => {}, disabled: true });
  const menu = $('#fs-act-menu');
  menu.innerHTML = items
    .map(
      (it, i) =>
        `<button type="button" data-i="${i}" ${it.disabled ? 'disabled' : ''}>${escapeHtml(it.label)}</button>`
    )
    .join('');
  menu.dataset.activityId = id;
  menu._actions = items;
  if (anchor) {
    const r = anchor.getBoundingClientRect();
    menu.style.top = `${r.bottom + 4}px`;
    menu.style.left = `${Math.min(r.left, window.innerWidth - 200)}px`;
  }
  menu.classList.add('is-open');
  menu.hidden = false;
}

$('#fs-act-menu')?.addEventListener('click', e => {
  const btn = e.target.closest('button[data-i]');
  if (!btn) return;
  const items = $('#fs-act-menu')._actions;
  items[+btn.dataset.i]?.action();
  $('#fs-act-menu').classList.remove('is-open');
});

document.addEventListener('click', e => {
  if (!e.target.closest('.fs-act-more') && !e.target.closest('#fs-act-menu')) {
    $('#fs-act-menu')?.classList.remove('is-open');
  }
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

$('#hist-year')?.addEventListener('change', e => {
  state.preferences.historyYear = +e.target.value;
  const weeks = sundaysInYear(state.preferences.historyYear);
  if (!weeks.includes(state.preferences.historyWeekStart)) {
    state.preferences.historyWeekStart = weeks[weeks.length - 1] || currentWeekStart();
  }
  reconcile(state, now());
  render();
  persist();
});

$('#hist-week')?.addEventListener('change', e => {
  state.preferences.historyWeekStart = e.target.value;
  reconcile(state, now());
  render();
  persist();
});

$('#hist-activity')?.addEventListener('change', e => {
  state.preferences.historyActivityId = e.target.value;
  render();
  persist();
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

function renderWeekBar() {
  const ws = currentWeekStart();
  const el = $('#week-label');
  if (el) el.textContent = weekLabel(ws);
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
    persist();
  }
  renderTimerDigits();
  renderActivityList();
}

$('#timer-digits')?.addEventListener('click', () => {
  if (timerDigitsEditable()) beginDigitsEdit();
  else if (state.preferences.selectedActivityId && runningActivityId(state) === state.preferences.selectedActivityId) {
    showToast('Pause o cronômetro para corrigir o tempo.', true);
  }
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
  const editable = timerDigitsEditable();
  if (!act) {
    if (el) {
      el.textContent = '00:00:00';
      el.classList.remove('is-editable');
      el.tabIndex = -1;
    }
    if (label) label.textContent = 'Nenhuma atividade';
    return;
  }
  const total = activityWeekTotal(state, act.id, currentWeekStart());
  if (el) {
    el.textContent = fmt(total);
    el.classList.toggle('is-editable', editable);
    el.tabIndex = editable ? 0 : -1;
    el.setAttribute(
      'aria-label',
      editable
        ? `Tempo acumulado ${fmt(total)}. Toque para corrigir manualmente.`
        : `Tempo acumulado ${fmt(total)}`
    );
  }
  if (label) label.textContent = act.name;

  const playBtn = $('#btn-play');
  const running = isRunning(state, act.id);
  const anyRunning = runningActivityId(state);
  const otherRunning = anyRunning && anyRunning !== act.id;
  $('#timer-running-hint').hidden = !otherRunning;
  if (otherRunning) {
    const runAct = findActivity(state, anyRunning);
    $('#timer-running-hint').textContent = `Em execução: ${runAct?.name ?? '—'}`;
  }

  if (playBtn) {
    playBtn.setAttribute('aria-label', running ? 'Pausar' : anyRunning ? 'Iniciar' : 'Iniciar');
    playBtn.innerHTML = running
      ? '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
      : '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
  }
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
  list.innerHTML = acts
    .map(act => {
      const sel = act.id === state.preferences.selectedActivityId;
      const run = isRunning(state, act.id);
      return `<li class="fs-act-item ${sel ? 'is-selected' : ''} ${run ? 'is-running' : ''}">
        <button type="button" class="fs-act-main" data-id="${act.id}">
          <span class="fs-act-body"><span class="fs-act-name">${escapeHtml(act.name)}</span>${run ? '<span class="fs-act-badge">Rodando</span>' : ''}</span>
          <span class="fs-act-time">${fmt(activityWeekTotal(state, act.id, ws))}</span>
        </button>
        <button type="button" class="fs-icon-btn fs-act-more" data-menu="${act.id}" aria-label="Mais ações">⋯</button>
      </li>`;
    })
    .join('');

  list.querySelectorAll('.fs-act-main').forEach(btn => {
    btn.addEventListener('click', () => selectActivity(btn.dataset.id));
  });
  list.querySelectorAll('[data-menu]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      openActivityMenu(btn.dataset.menu, btn);
    });
  });
}

function renderHistory() {
  const yearSel = $('#hist-year');
  const weekSel = $('#hist-week');
  const actSel = $('#hist-activity');
  if (!yearSel) return;

  const years = [];
  for (let y = 2026; y <= 2060; y++) years.push(y);
  yearSel.innerHTML = years.map(y => `<option value="${y}" ${y === state.preferences.historyYear ? 'selected' : ''}>${y}</option>`).join('');

  const weeks = sundaysInYear(state.preferences.historyYear);
  if (!weeks.includes(state.preferences.historyWeekStart)) {
    state.preferences.historyWeekStart = weeks.includes(currentWeekStart())
      ? currentWeekStart()
      : weeks[weeks.length - 1];
  }
  weekSel.innerHTML = weeks
    .map(w => `<option value="${w}" ${w === state.preferences.historyWeekStart ? 'selected' : ''}>${weekLabel(w)}</option>`)
    .join('');

  const histWeek = state.preferences.historyWeekStart;
  const records = state.weeklyRecords.filter(r => r.weekStart === histWeek);
  const allActs = state.activities;

  actSel.innerHTML =
    `<option value="all">Todas as atividades</option>` +
    allActs
      .map(a => `<option value="${a.id}" ${state.preferences.historyActivityId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.archivedAt ? ' (arquivada)' : ''}</option>`)
      .join('');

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
  $('#hist-total').textContent = fmt(sum);

  const tbody = $('#hist-table-body');
  const mobileList = $('#hist-list');
  const empty = $('#hist-empty');
  if (empty) empty.hidden = rows.length > 0;
  const rowHtml = row =>
    `<span class="fs-hist-row__name">${escapeHtml(row.act.name)}</span><span class="fs-hist-row__time fs-num">${fmt(row.total)}</span>`;
  if (mobileList) {
    mobileList.hidden = rows.length === 0;
    mobileList.innerHTML = rows
      .map(
        r => `<li class="fs-hist-row">
          <div class="fs-hist-row__text">${rowHtml(r)}</div>
          <button type="button" class="fs-hist-row__fix" data-adjust="${r.rec.id}">Corrigir</button>
        </li>`
      )
      .join('');
    wireAdjustButtons(mobileList);
  }
  if (tbody) {
    tbody.innerHTML = rows
      .map(
        r => `<tr>
          <td>${escapeHtml(r.act.name)}</td>
          <td class="fs-num">${fmt(r.total)}</td>
          <td><button type="button" class="fs-link-btn" data-adjust="${r.rec.id}">Corrigir</button></td>
        </tr>`
      )
      .join('');
    wireAdjustButtons(tbody);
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
      <p class="fs-muted">Ativas</p>
      <ul class="fs-settings-act-list">${active.map(a => `<li><span>${escapeHtml(a.name)}</span><button type="button" data-archive="${a.id}">Arquivar</button></li>`).join('') || '<li class="fs-muted">Nenhuma</li>'}</ul>
      <p class="fs-muted" style="margin-top:20px">Arquivadas</p>
      <ul class="fs-settings-act-list">${archived.map(a => `<li><span>${escapeHtml(a.name)}</span><button type="button" data-reactivate="${a.id}">Reativar</button></li>`).join('') || '<li class="fs-muted">Nenhuma</li>'}</ul>`;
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
      <p class="fs-muted">Exporte regularmente. Os dados ficam apenas neste navegador.</p>
      <div class="fs-btn-row">
        <button type="button" class="fs-btn-primary" id="btn-export-sub">Exportar JSON</button>
        <button type="button" class="fs-btn-ghost" id="btn-import-sub">Importar JSON</button>
      </div>`;
    $('#btn-export-sub')?.addEventListener('click', () => $('#btn-export').click());
    $('#btn-import-sub')?.addEventListener('click', () => $('#btn-import').click());
  } else if (subKey === 'about') {
    $('#sub-title').textContent = 'Sobre';
    $('#sub-body').innerHTML = `<p><strong>Foco Semanal</strong> — protótipo funcional</p>
      <p class="fs-muted">Persistência em <code>${storageKey}</code>. Semana inicia domingo 00:00 (${'America/Sao_Paulo'}).</p>
      ${DEV ? '<p class="fs-dev-tag">Modo simulação — dados isolados</p>' : ''}`;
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

function render() {
  renderNav();
  renderWeekBar();
  $$('.fs-view').forEach(v => v.classList.remove('is-active'));
  $(`#view-${state.preferences.view}`)?.classList.add('is-active');

  if (state.preferences.view === 'timer') {
    renderTimerDigits();
    renderActivityList();
  }
  if (state.preferences.view === 'history') renderHistory();
  if (state.preferences.view === 'settings') renderSettings();
  renderDevPanel();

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

/* Theme toggle cycles light/dark; system from settings */
$('#theme-toggle')?.addEventListener('click', () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' ||
    (state.preferences.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const next = dark ? 'light' : 'dark';
  state.preferences.theme = next;
  writeThemePreference(next);
  applyTheme(next);
  persist();
});

wireNav();
initState();
resolveSelection(state);
render();
startTimers();