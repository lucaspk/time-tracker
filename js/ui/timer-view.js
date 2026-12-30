import { now } from '../clock.js';
import { formatHms as fmt, formatCompact, splitHms } from '../time-math.js';
import { reconcile, runningActivityId, getRecord } from '../reconcile.js';
import { activeActivities, findActivity, activityGoalSeconds } from '../activities.js';
import { isRunning, currentWeekStart, activityWeekTotal } from '../timer.js';
import { activityLook, lookStyle } from '../appearance.js';
import { $, $$, escapeHtml, ICON_PLAY, ICON_PAUSE, ICON_PLAY_SM, ICON_PAUSE_SM, ICON_MORE } from './dom.js';

export function createTimerView({
  getState,
  render,
  showToast,
  openAdjustModal,
  openStoppedSheet,
  selectActivity,
  playActivity,
  openActivityMenu,
  ui,
}) {
  let ringTicksReady = false;

  function timerDigitsEditable() {
    const id = getState().preferences.selectedActivityId;
    if (!id || !findActivity(getState(), id)) return false;
    return runningActivityId(getState()) !== id;
  }

  function openSelectedAdjust() {
    const id = getState().preferences.selectedActivityId;
    if (!id) return;
    if (!timerDigitsEditable()) {
      showToast('Pause o cronômetro para corrigir o tempo.', true);
      return;
    }
    reconcile(getState(), now());
    const rec = getRecord(getState(), id, currentWeekStart());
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
    const id = runningActivityId(getState());
    if (id) openStoppedSheet(id);
  });

  $('#btn-focus')?.addEventListener('click', () => {
    ui.focusMode = true;
    render();
  });
  $('#btn-unfocus')?.addEventListener('click', () => {
    ui.focusMode = false;
    render();
  });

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
    if (ui.digitsEditing) return;
    const id = getState().preferences.selectedActivityId;
    const act = id ? findActivity(getState(), id) : null;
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
    const total = activityWeekTotal(getState(), act.id, currentWeekStart());
    const running = isRunning(getState(), act.id);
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
    const id = runningActivityId(getState());
    const act = id ? findActivity(getState(), id) : null;
    const visible = !!act;
    if (bar) bar.hidden = !visible;
    app?.classList.toggle('has-running', visible);
    if (!visible) return;
    const name = $('#running-bar-name');
    const time = $('#running-bar-time');
    if (name) name.textContent = act.name;
    if (time) time.textContent = fmt(activityWeekTotal(getState(), act.id, currentWeekStart()));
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
    const total = activityWeekTotal(getState(), act.id, weekStart);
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
    const acts = activeActivities(getState());
    const hasActivities = acts.length > 0;
    if (empty) empty.hidden = hasActivities;
    if (content) content.hidden = !hasActivities;
    if (!list) return;
    const ws = currentWeekStart();
    const signature = acts
      .map(
        act =>
          `${act.id}:${act.name}:${act.icon || 'auto'}:${act.id === getState().preferences.selectedActivityId}:${isRunning(getState(), act.id)}:${activityGoalSeconds(act) || 0}`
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
        const sel = act.id === getState().preferences.selectedActivityId;
        const run = isRunning(getState(), act.id);
        const total = activityWeekTotal(getState(), act.id, ws);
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

  return { renderTimerDigits, renderActivityList, renderRunningBar };
}
