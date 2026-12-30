import { weeklyTotalSeconds, formatCompact, parseHmsInput, splitHms } from '../time-math.js';
import { createActivity, renameActivity, findActivity, activityGoalSeconds, setWeeklyGoal } from '../activities.js';
import { isRunning, addTimeAdjustment, pauseAgo } from '../timer.js';
import { ACTIVITY_ICONS, activityLook } from '../appearance.js';
import { $, $$ } from './dom.js';

export function createModals({
  getState,
  render,
  persist,
  persistDurable,
  showToast,
  openSheet,
  closeSheet,
  ui,
}) {
  let goalTargetId = null;

  /* ——— Modais ——— */
  let modalMode = 'create';
  let modalTargetId = null;

  function openNameModal(mode, activityId = null, initialName = '') {
    modalMode = mode;
    modalTargetId = activityId;
    $('#modal-title').textContent =
      mode === 'create' ? 'Nova atividade' : mode === 'rename' ? 'Editar atividade' : 'Atividade';
    $('#modal-name').value = initialName;
    const act = activityId ? findActivity(getState(), activityId) : null;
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
    const act = findActivity(getState(), activityId);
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
    if (!isRunning(getState(), activityId)) {
      showToast('A atividade não está em execução.', true);
      return;
    }
    ui.stoppedTargetId = activityId;
    openSheet('stopped');
  }

  function applyStoppedAgo(agoSeconds) {
    const id = ui.stoppedTargetId;
    if (!id) return;
    const result = pauseAgo(getState(), id, agoSeconds);
    if (!result.ok) {
      showToast(result.error, true);
      return;
    }
    ui.stoppedTargetId = null;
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
    const result = setWeeklyGoal(getState(), goalTargetId, seconds);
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
    setWeeklyGoal(getState(), goalTargetId, null);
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
      result = createActivity(getState(), name, goal);
    } else if (modalMode === 'rename') result = renameActivity(getState(), modalTargetId, name);
    else return;
    if (!result.ok) {
      $('#modal-error').textContent = result.error;
      return;
    }
    const act = findActivity(getState(), modalMode === 'create' ? result.id : modalTargetId);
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
    const rec = getState().weeklyRecords.find(r => r.id === weeklyRecordId);
    const act = rec ? findActivity(getState(), rec.activityId) : null;
    const total = rec ? weeklyTotalSeconds(getState(), rec.id) : 0;
    $('#adjust-title').textContent = act ? `Ajustar tempo de ${act.name}` : 'Ajustar tempo';
    fillAdjustFields(total);
    $('#adjust-error').textContent = '';
    $('#fs-adjust-modal').classList.add('is-open');
  }

  function updateAdjustPreview() {
    const rec = getState().weeklyRecords.find(r => r.id === adjustRecordId);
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
    const rec = getState().weeklyRecords.find(r => r.id === adjustRecordId);
    if (!rec) return;
    const current = weeklyTotalSeconds(getState(), rec.id);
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
    const result = addTimeAdjustment(getState(), adjustRecordId, delta);
    if (!result.ok) {
      $('#adjust-error').textContent = result.error;
      return;
    }
    $('#fs-adjust-modal').classList.remove('is-open');
    render();
    persistDurable();
  });

  return { openNameModal, openGoalModal, openAdjustModal, openStoppedSheet, applyStoppedAgo, closeGoalModal };
}
