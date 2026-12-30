import { now } from '../clock.js';
import { reconcile, runningActivityId, getRecord, assertActivityPaused } from '../reconcile.js';
import { archiveActivity, findActivity, activityGoalSeconds } from '../activities.js';
import { togglePlay, isRunning, currentWeekStart } from '../timer.js';
import { $, escapeHtml } from './dom.js';

export function createActivityActions({
  getState,
  render,
  persist,
  persistDurable,
  showToast,
  openNameModal,
  openGoalModal,
  openAdjustModal,
  openStoppedSheet,
  closeGoalModal,
  closeSheet,
  ui,
}) {
  /* ——— Ações ——— */
  $('#btn-new-activity')?.addEventListener('click', () => openNameModal('create'));
  $('#btn-new-activity-empty')?.addEventListener('click', () => openNameModal('create'));
  function playActivity(id) {
    if (!id) return;
    togglePlay(getState(), id);
    render();
    persistDurable();
  }

  $('#btn-play')?.addEventListener('click', () => {
    playActivity(getState().preferences.selectedActivityId);
  });

  $('#running-bar-pause')?.addEventListener('click', () => {
    const id = runningActivityId(getState());
    if (!id) return;
    togglePlay(getState(), id);
    render();
    persistDurable();
  });

  $('#running-bar-select')?.addEventListener('click', () => {
    const id = runningActivityId(getState());
    if (!id) return;
    getState().preferences.view = 'timer';
    getState().preferences.settingsSub = null;
    selectActivity(id);
  });

  function selectActivity(id) {
    getState().preferences.selectedActivityId = id;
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
    const act = findActivity(getState(), id);
    if (!act) return;
    const menu = $('#fs-act-menu');
    if (!menu.hidden && menu.dataset.activityId === id) {
      closeActivityMenu();
      return;
    }
    const running = isRunning(getState(), id);
    const items = [
      { label: 'Editar atividade', action: () => openNameModal('rename', id, act.name) },
      {
        label: activityGoalSeconds(act) ? 'Alterar meta semanal' : 'Definir meta semanal',
        action: () => openGoalModal(id),
      },
      {
        label: 'Corrigir tempo',
        action: () => {
          reconcile(getState(), now());
          const rec = getRecord(getState(), id, currentWeekStart());
          if (!rec) return;
          if (!assertActivityPaused(getState(), id)) {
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
          archiveActivity(getState(), id);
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
    if (ui.focusMode) {
      ui.focusMode = false;
      render();
      return;
    }
    if ($('#fs-goal-modal')?.classList.contains('is-open')) {
      closeGoalModal();
      return;
    }
    if (ui.sheetKind) {
      closeSheet();
      return;
    }
    closeActivityMenu();
  });

  return { selectActivity, playActivity, openActivityMenu };
}
