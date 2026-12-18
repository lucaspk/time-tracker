/** Relógio injetável (modo dev) ou Date.now() no uso normal. */
const TZ = 'America/Sao_Paulo';

let offsetMs = 0;

export function isSimulated() {
  return offsetMs !== 0 || Boolean(globalThis.__FOCO_DEV_CLOCK__);
}

export function setSimulatedInstant(isoOrMs) {
  const t = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(t)) return;
  offsetMs = t - Date.now();
  globalThis.__FOCO_DEV_CLOCK__ = true;
}

export function clearSimulation() {
  offsetMs = 0;
  delete globalThis.__FOCO_DEV_CLOCK__;
}

export function now() {
  return Date.now() + offsetMs;
}

export function nowISO() {
  return new Date(now()).toISOString();
}

export { TZ };