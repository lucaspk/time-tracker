const FALLBACK_KEY = 'time-tracker-theme';

export function applyTheme(mode) {
  const root = document.documentElement;
  const resolved = mode === 'system' ? 'system' : mode;
  root.setAttribute('data-theme', resolved === 'system' ? 'system' : resolved);
  if (resolved === 'dark') root.style.colorScheme = 'dark';
  else if (resolved === 'light') root.style.colorScheme = 'light';
  else root.style.colorScheme = 'light dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const dark = resolved === 'dark' || (resolved === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    meta.setAttribute('content', dark ? '#000000' : '#F2F2F7');
  }
  syncToggle();
}

function effectiveIsDark() {
  const mode = document.documentElement.getAttribute('data-theme');
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function syncToggle() {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  const dark = effectiveIsDark();
  btn.classList.toggle('is-dark', dark);
  btn.setAttribute('aria-checked', dark ? 'true' : 'false');
  btn.setAttribute(
    'aria-label',
    dark ? 'Tema escuro — alternar' : 'Tema claro — alternar'
  );
  const appBtn = document.getElementById('theme-toggle-app');
  if (appBtn) {
    appBtn.className = btn.className;
    appBtn.setAttribute('aria-checked', btn.getAttribute('aria-checked'));
  }
}

export function readThemePreference() {
  return 'system';
}

export function writeThemePreference(mode) {
  try {
    localStorage.setItem(FALLBACK_KEY, mode);
  } catch {
    /* ignore */
  }
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (document.documentElement.getAttribute('data-theme') === 'system') applyTheme('system');
});