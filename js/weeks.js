import { TZ, now } from './clock.js';

const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Data civil YYYY-MM-DD no fuso de negócio. */
export function spYmd(instant = now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(instant));
}

function spWeekdayIndex(instant) {
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(new Date(instant));
  return WD[wd] ?? 0;
}

/** Converte YYYY-MM-DD (meia-noite em SP) para epoch ms (UTC). */
export function weekStartToMs(weekStart) {
  const [y, m, d] = weekStart.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 3, 0, 0, 0);
}

/** Domingo inicial da semana que contém `instant`. */
export function weekStartForInstant(instant) {
  const ymd = spYmd(instant);
  const day = spWeekdayIndex(instant);
  const base = weekStartToMs(ymd);
  return spYmd(base - day * 86400000);
}

export function currentWeekStart() {
  return weekStartForInstant(now());
}

/** Primeiro domingo do ano civil (data YYYY-MM-DD em SP). */
export function firstSundayOfYear(year) {
  let probe = weekStartToMs(`${year}-01-01`);
  for (let i = 0; i < 7; i++) {
    if (spWeekdayIndex(probe) === 0) return spYmd(probe);
    probe += 86400000;
  }
  return `${year}-01-01`;
}

export function weekNumberInYear(weekStart) {
  const year = +weekStart.slice(0, 4);
  const first = firstSundayOfYear(year);
  const diffDays = Math.round((weekStartToMs(weekStart) - weekStartToMs(first)) / 86400000);
  if (diffDays < 0) {
    const prevYear = year - 1;
    const firstPrev = firstSundayOfYear(prevYear);
    const diffPrev = Math.round((weekStartToMs(weekStart) - weekStartToMs(firstPrev)) / 86400000);
    return Math.floor(diffPrev / 7) + 1;
  }
  return Math.floor(diffDays / 7) + 1;
}

export function weekYear(weekStart) {
  return +weekStart.slice(0, 4);
}

export function weekEndYmd(weekStart) {
  return spYmd(weekStartToMs(weekStart) + 6 * 86400000);
}

function ymdParts(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return { y, m, d, dt: new Date(Date.UTC(y, m - 1, d, 12, 0, 0)) };
}

function monthLong(ymd) {
  return ymdParts(ymd).dt.toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
}

export function formatWeekTitle(weekStart) {
  return `Semana ${weekNumberInYear(weekStart)}`;
}

/** Dias civis em SP até o próximo domingo 00:00. No domingo, retorna 7. */
export function daysUntilWeekReset(instant = now()) {
  const today = spYmd(instant);
  const next = nextWeekStart(weekStartForInstant(instant));
  return Math.round((weekStartToMs(next) - weekStartToMs(today)) / 86400000);
}

export function formatWeekResetHint(instant = now()) {
  const days = daysUntilWeekReset(instant);
  if (days === 1) return 'reinicia amanhã';
  if (days >= 7) return 'reinicia no próximo domingo';
  return `reinicia domingo (${days} dias)`;
}

export function formatWeekDates(weekStart) {
  const end = weekEndYmd(weekStart);
  const start = ymdParts(weekStart);
  const finish = ymdParts(end);
  if (start.y !== finish.y) {
    return `${start.d} de ${monthLong(weekStart)} de ${start.y} – ${finish.d} de ${monthLong(end)} de ${finish.y}`;
  }
  if (start.m !== finish.m) {
    return `${start.d} de ${monthLong(weekStart)} – ${finish.d} de ${monthLong(end)}`;
  }
  return `${start.d}–${finish.d} de ${monthLong(weekStart)}`;
}

export function formatWeekRange(weekStart) {
  return `${formatWeekTitle(weekStart)} · ${formatWeekDates(weekStart)}`;
}

/** Lista domingos (YYYY-MM-DD) do ano, semana 01 = primeiro domingo. */
export function sundaysInYear(year) {
  const out = [];
  let cur = firstSundayOfYear(year);
  const limit = weekStartToMs(`${year + 1}-01-01`) + 7 * 86400000;
  while (weekStartToMs(cur) < limit) {
    if (weekYear(cur) === year) out.push(cur);
    else if (out.length) break;
    cur = nextWeekStart(cur);
  }
  return out;
}

/** Próximo domingo após weekStart (início da semana seguinte). */
export function nextWeekStart(weekStart) {
  return spYmd(weekStartToMs(weekStart) + 7 * 86400000);
}

/** Domingo da semana anterior. */
export function prevWeekStart(weekStart) {
  return spYmd(weekStartToMs(weekStart) - 7 * 86400000);
}

/** Fronteiras entre weekStart exclusive e endMs inclusive — instantes UTC de cada domingo 00:00 SP após weekStart. */
export function weekBoundariesBetween(startMs, endMs, fromWeekStart) {
  const bounds = [];
  let ws = fromWeekStart || weekStartForInstant(startMs);
  let boundary = weekStartToMs(nextWeekStart(ws));
  while (boundary <= endMs) {
    bounds.push(boundary);
    ws = nextWeekStart(ws);
    boundary = weekStartToMs(nextWeekStart(ws));
  }
  return bounds;
}