'use strict';

(() => {
  const KEY = 'time-tracker-theme';

  function readMode() {
    try {
      const stored = localStorage.getItem(KEY);
      if (stored === 'light' || stored === 'dark') return stored;
    } catch {
      /* storage indisponível */
    }
    return 'system';
  }

  function writeMode(mode) {
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* storage indisponível */
    }
  }

  function effectiveIsDark() {
    const mode = document.documentElement.getAttribute('data-theme');
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function apply(mode) {
    const root = document.documentElement;
    root.setAttribute('data-theme', mode);
    if (mode === 'dark') root.style.colorScheme = 'dark';
    else if (mode === 'light') root.style.colorScheme = 'light';
    else root.style.colorScheme = 'light dark';
    syncToggle();
  }

  function syncToggle() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const dark = effectiveIsDark();
    btn.classList.toggle('is-dark', dark);
    btn.setAttribute('aria-checked', dark ? 'true' : 'false');
    btn.setAttribute(
      'aria-label',
      dark ? 'Tema escuro ativo — mudar para claro' : 'Tema claro ativo — mudar para escuro'
    );
  }

  function toggleTheme() {
    const next = effectiveIsDark() ? 'light' : 'dark';
    writeMode(next);
    apply(next);
  }

  function wireToggle() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    btn.addEventListener('click', toggleTheme);
    btn.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleTheme();
      }
    });
  }

  apply(readMode());

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (readMode() === 'system') apply('system');
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      wireToggle();
      syncToggle();
    });
  } else {
    wireToggle();
    syncToggle();
  }
})();