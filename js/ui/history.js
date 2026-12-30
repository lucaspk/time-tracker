import { now } from '../clock.js';
import { weeklyTotalSeconds, formatCompact } from '../time-math.js';
import { formatWeekTitle, formatWeekDates, weekNumberInYear, sundaysInYear, nextWeekStart, prevWeekStart, weekYear, firstSundayOfYear } from '../weeks.js';
import { load, hasHistoryWindow } from '../storage.js';
import { reconcile, assertActivityPaused } from '../reconcile.js';
import { findActivity } from '../activities.js';
import { currentWeekStart, openSessionElapsedSeconds } from '../timer.js';
import { flushCloudPush, cloudErrorMessage, isNetworkOffline, fetchHistoryWindow } from '../cloud.js';
import { recordGoalSeconds, matchingActivityIds } from '../model.js';
import { activityLook, lookStyle } from '../appearance.js';
import { $, escapeHtml, ICON_CHEVRON_L, ICON_CHEVRON_R } from './dom.js';

export function createHistory({
  getState,
  render,
  persist,
  persistDurable,
  applyLoadedState,
  showToast,
  openAdjustModal,
  applyStoppedAgo,
  getLocalWrites,
  DEV,
  storageKey,
  ui,
}) {
  const HISTORY_YEAR_MIN = 2026;
  const HISTORY_YEAR_MAX = 2060;
  let historyRequest = 0;
  let sheetShouldScroll = false;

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
        await flushCloudPush(() => getState());
        await fetchHistoryWindow(weekStart);
      } else if (!await hasHistoryWindow(storageKey, weekStart)) {
        throw new Error('Essas semanas ainda não estão disponíveis offline. Conecte para carregá-las.');
      }
      if (token !== historyRequest || getState().preferences.view !== 'history') return;
      await getLocalWrites();
      const result = await load(storageKey, { historyWeekStart: weekStart });
      applyLoadedState(result.state);
      ui.sheetKind = null;
      render();
      await persist();
    } catch (error) { showToast(cloudErrorMessage(error), true); }
    finally { if (loading && token === historyRequest) loading.hidden = true; }
  }

  function setHistoryYear(year) {
    if (year < HISTORY_YEAR_MIN || year > HISTORY_YEAR_MAX) return;
    const weeks = sundaysInYear(year);
    const current = getState().preferences.historyWeekStart;
    return setHistoryWeek(weeks.includes(current) ? current : weeks.at(-1));
  }

  function closeSheet() {
    ui.sheetKind = null;
    ui.stoppedTargetId = null;
    const sheet = $('#fs-sheet');
    if (sheet) sheet.hidden = true;
  }

  function openSheet(kind) {
    ui.sheetKind = kind;
    sheetShouldScroll = true;
    renderSheet();
  }

  $('#hist-prev')?.addEventListener('click', () => {
    setHistoryWeek(prevWeekStart(getState().preferences.historyWeekStart));
  });

  $('#hist-next')?.addEventListener('click', () => {
    setHistoryWeek(nextWeekStart(getState().preferences.historyWeekStart));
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
      getState().preferences.historyActivityId = actBtn.dataset.activity;
      ui.sheetKind = null;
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

  function historyWeekTotal(weekStart, activityId) {
    const ids = matchingActivityIds(getState(), activityId);
    return getState().weeklyRecords
      .filter(r => r.weekStart === weekStart && (!ids || ids.has(r.activityId)))
      .reduce((sum, rec) => sum + weeklyTotalSeconds(getState(), rec.id), 0);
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

  function renderHistory() {
    if (!$('#hist-total')) return;

    const weeks = sundaysInYear(getState().preferences.historyYear);
    if (!weeks.includes(getState().preferences.historyWeekStart)) {
      getState().preferences.historyWeekStart = weeks.includes(currentWeekStart())
        ? currentWeekStart()
        : weeks[weeks.length - 1];
    }

    const histWeek = getState().preferences.historyWeekStart;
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

    const records = getState().weeklyRecords.filter(r => r.weekStart === histWeek);
    const allActs = getState().activities;
    const filterId = getState().preferences.historyActivityId;
    const filterAct = filterId === 'all' ? null : findActivity(getState(), filterId);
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
      const act = findActivity(getState(), rec.activityId);
      if (!act) return null;
      const total = weeklyTotalSeconds(getState(), rec.id);
      return { act, rec, total };
    }).filter(Boolean);

    if (getState().preferences.historyActivityId !== 'all') {
      const ids = matchingActivityIds(getState(), getState().preferences.historyActivityId);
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
    if (filterBtn) filterBtn.hidden = !hasRows && getState().preferences.historyActivityId === 'all';

    const chart = $('#hist-chart');
    if (chart) {
      const chartWeeks = recentHistoryWeeks(histWeek);
      const totals = chartWeeks.map(week => historyWeekTotal(week, getState().preferences.historyActivityId));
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
        const rec = getState().weeklyRecords.find(r => r.id === btn.dataset.adjust);
        if (!rec) return;
        reconcile(getState(), now());
        if (!assertActivityPaused(getState(), rec.activityId)) {
          showToast('Pause a atividade antes de corrigir.', true);
          return;
        }
        openAdjustModal(rec.id);
      });
    });
  }

  function renderSheet() {
    const sheet = $('#fs-sheet');
    const title = $('#sheet-title');
    const body = $('#sheet-body');
    if (!sheet || !body) return;
    if (!ui.sheetKind) {
      sheet.hidden = true;
      return;
    }
    sheet.hidden = false;
    if (ui.sheetKind === 'week') {
      if (title) title.textContent = 'Semana';
      const year = getState().preferences.historyYear;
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
              const current = w === getState().preferences.historyWeekStart;
              return `<li><button type="button" data-week="${w}" class="${current ? 'is-current' : ''}" ${current ? 'aria-current="true"' : ''}>
                <span class="fs-sheet-list__title">${escapeHtml(formatWeekDates(w))}</span>
                <span class="fs-sheet-list__meta">${escapeHtml(formatWeekTitle(w))}</span>
              </button></li>`;
            })
            .join('')}
        </ul>`;
    } else if (ui.sheetKind === 'activity') {
      if (title) title.textContent = 'Atividade';
      const selected = getState().preferences.historyActivityId;
      const options = [
        { id: 'all', name: 'Todas', meta: '' },
        ...[...new Map([...getState().activities].sort((a, b) => Number(Boolean(b.archivedAt)) - Number(Boolean(a.archivedAt))).map(a => [a.nameKey, a])).values()].map(a => ({
          id: a.id,
          name: a.name,
          meta: a.archivedAt ? 'Arquivada' : '',
        })),
      ];
      body.innerHTML = `<ul class="fs-sheet-list">
        ${options
          .map(opt => {
            const current = opt.id === 'all' ? selected === 'all' : matchingActivityIds(getState(), selected)?.has(opt.id);
            return `<li><button type="button" data-activity="${escapeHtml(opt.id)}" class="${current ? 'is-current' : ''}" ${current ? 'aria-current="true"' : ''}>
              <span class="fs-sheet-list__title">${escapeHtml(opt.name)}</span>
              ${opt.meta ? `<span class="fs-sheet-list__meta">${escapeHtml(opt.meta)}</span>` : ''}
            </button></li>`;
          })
          .join('')}
      </ul>`;
    } else if (ui.sheetKind === 'stopped') {
      if (title) title.textContent = 'Quando você parou?';
      const elapsed = openSessionElapsedSeconds(getState());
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

  return { setHistoryWeek, renderHistory, renderSheet, openSheet, closeSheet };
}
