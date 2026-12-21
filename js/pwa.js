export function registerPwa() {
  if (!('serviceWorker' in navigator)) return;
  const path = location.pathname;
  const base = path.endsWith('/') ? path : path.replace(/[^/]+$/, '');
  const register = () => {
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {});
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}
