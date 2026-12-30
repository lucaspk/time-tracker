import { load, exportJson, parseImport, loadAll, replaceState, isComplete } from '../storage.js';
import { archiveActivity, reactivateActivity, activeActivities, archivedActivities } from '../activities.js';
import { applyTheme, writeThemePreference } from '../theme-prefs.js';
import { signOutCloud, getCloudUser, markCloudDirty, flushCloudPush, cloudStatusText, cloudErrorMessage, readSessionHint, isNetworkOffline, fetchAllCloudData } from '../cloud.js';
import { $, $$, escapeHtml } from './dom.js';

export function createSettings({
  getState,
  render,
  persist,
  persistDurable,
  applyLoadedState,
  showToast,
  getLocalWrites,
  DEV,
  storageKey,
}) {
  $('#btn-export-row')?.addEventListener('click', () => $('#btn-export').click());
  $('#btn-import-row')?.addEventListener('click', () => $('#btn-import').click());

  $('#settings-back')?.addEventListener('click', () => {
    getState().preferences.settingsSub = null;
    render();
    persist();
  });

  /* Export / import */
  async function completeBackup() {
    if (!await persistDurable()) throw new Error('Não foi possível salvar os dados locais.');
    if (!DEV && !isNetworkOffline()) { await flushCloudPush(() => getState()); await fetchAllCloudData(); }
    else if (!DEV && !await isComplete(storageKey)) throw new Error('Conecte à internet para exportar todo o histórico, incluindo semanas não carregadas.');
    await getLocalWrites();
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
      if (!DEV) { markCloudDirty(); await flushCloudPush(() => getState()); }
      showToast('Backup restaurado.');
    } catch (error) { showToast(error.message || 'Arquivo inválido.', true); }
  });

  function renderSettings() {
    const main = $('#settings-main');
    const sub = $('#settings-sub');
    const subKey = getState().preferences.settingsSub;
    main?.classList.toggle('is-active', !subKey);
    sub?.classList.toggle('is-active', !!subKey);

    $$('[data-settings]').forEach(btn => {
      btn.onclick = () => {
        getState().preferences.settingsSub = btn.dataset.settings;
        render();
        persist();
      };
    });

    const themeLabel = $('#settings-theme-label');
    if (themeLabel) {
      const t = getState().preferences.theme;
      themeLabel.textContent = t === 'light' ? 'Claro' : t === 'dark' ? 'Escuro' : 'Sistema';
    }
    const actCount = $('#settings-act-count');
    if (actCount) actCount.textContent = String(activeActivities(getState()).length);
    const aboutBlurb = $('#settings-about-blurb');
    if (aboutBlurb) {
      aboutBlurb.textContent = DEV
        ? 'Modo simulação. Os dados ficam só neste navegador. A troca de semana acontece aos domingos.'
        : 'Focus. Com rede, os dados sincronizam com a sua conta Google. Sem rede, o tempo continua neste aparelho. A troca de semana acontece aos domingos.';
    }

    if (subKey === 'theme') {
      $('#sub-title').textContent = 'Tema';
      const t = getState().preferences.theme;
      $('#sub-body').innerHTML = `
        <fieldset class="fs-theme-fieldset">
          <label class="fs-radio"><input type="radio" name="theme" value="light" ${t === 'light' ? 'checked' : ''}/> Claro</label>
          <label class="fs-radio"><input type="radio" name="theme" value="dark" ${t === 'dark' ? 'checked' : ''}/> Escuro</label>
          <label class="fs-radio"><input type="radio" name="theme" value="system" ${t === 'system' ? 'checked' : ''}/> Sistema</label>
        </fieldset>`;
      $('#sub-body').querySelectorAll('input[name="theme"]').forEach(inp => {
        inp.addEventListener('change', () => {
          getState().preferences.theme = inp.value;
          writeThemePreference(inp.value);
          applyTheme(inp.value);
          persist();
        });
      });
    } else if (subKey === 'activities') {
      $('#sub-title').textContent = 'Atividades';
      const active = activeActivities(getState());
      const archived = archivedActivities(getState());
    $('#sub-body').innerHTML = `
        <p class="fs-panel-title">Ativas</p>
        <ul class="fs-group fs-settings-act-list">${active.map(a => `<li><span>${escapeHtml(a.name)}</span><button type="button" data-archive="${a.id}">Arquivar</button></li>`).join('') || '<li class="fs-muted">Nenhuma</li>'}</ul>
        <p class="fs-panel-title">Arquivadas</p>
        <ul class="fs-group fs-settings-act-list">${archived.map(a => `<li><span>${escapeHtml(a.name)}</span><button type="button" data-reactivate="${a.id}">Reativar</button></li>`).join('') || '<li class="fs-muted">Nenhuma</li>'}</ul>`;
      $('#sub-body').querySelectorAll('[data-archive]').forEach(btn => {
        btn.addEventListener('click', () => {
          archiveActivity(getState(), btn.dataset.archive);
          render();
          persist();
        });
      });
      $('#sub-body').querySelectorAll('[data-reactivate]').forEach(btn => {
        btn.addEventListener('click', () => {
          const r = reactivateActivity(getState(), btn.dataset.reactivate);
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
          if (!await flushCloudPush(() => getState())) { showToast('Conecte e sincronize os registros antes de sair.', true); return; }
        } catch (err) {
          showToast(cloudErrorMessage(err), true);
          return;
        }
        await signOutCloud();
      });
    }
  }

  return { renderSettings };
}
