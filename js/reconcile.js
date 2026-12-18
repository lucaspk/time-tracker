import { now } from './clock.js';
import { weekStartForInstant, nextWeekStart, weekStartToMs } from './weeks.js';
import { newId } from './time-math.js';

export function activityActiveAt(state, activityId, instantMs) {
  const events = state.activityStatusEvents
    .filter(e => e.activityId === activityId)
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
  let active = false;
  for (const e of events) {
    if (Date.parse(e.occurredAt) > instantMs) break;
    active = e.status === 'active';
  }
  return active;
}

export function getRecord(state, activityId, weekStart) {
  return state.weeklyRecords.find(r => r.activityId === activityId && r.weekStart === weekStart) || null;
}

export function ensureRecord(state, activityId, weekStart) {
  let rec = getRecord(state, activityId, weekStart);
  if (!rec) {
    rec = { id: newId(), activityId, weekStart };
    state.weeklyRecords.push(rec);
  }
  return rec;
}

export function getOpenSession(state) {
  return state.sessions.find(s => s.endedAt === null) || null;
}

export function recordForSession(state, session) {
  return state.weeklyRecords.find(r => r.id === session.weeklyRecordId) || null;
}

export function runningActivityId(state) {
  const open = getOpenSession(state);
  if (!open) return null;
  const rec = recordForSession(state, open);
  return rec?.activityId ?? null;
}

function closeSession(session, endMs) {
  session.endedAt = new Date(endMs).toISOString();
}

function createOpenSession(state, recordId, startMs) {
  const s = {
    id: newId(),
    weeklyRecordId: recordId,
    startedAt: new Date(startMs).toISOString(),
    endedAt: null,
  };
  state.sessions.push(s);
  return s;
}

export function ensureWeeklyRecordsForWeek(state, weekStart) {
  const instant = weekStartToMs(weekStart);
  for (const act of state.activities) {
    if (activityActiveAt(state, act.id, instant)) ensureRecord(state, act.id, weekStart);
  }
}

function earliestWeekStart(state) {
  const cur = weekStartForInstant(now());
  let min = cur;
  for (const r of state.weeklyRecords) {
    if (weekStartToMs(r.weekStart) < weekStartToMs(min)) min = r.weekStart;
  }
  for (const act of state.activities) {
    const ws = weekStartForInstant(Date.parse(act.createdAt));
    if (weekStartToMs(ws) < weekStartToMs(min)) min = ws;
  }
  return min;
}

export function fillMissingWeeks(state, endMs = now()) {
  const cur = weekStartForInstant(endMs);
  let walk = earliestWeekStart(state);
  while (weekStartToMs(walk) <= weekStartToMs(cur)) {
    ensureWeeklyRecordsForWeek(state, walk);
    walk = nextWeekStart(walk);
  }
}

export function splitOpenSessionAtBoundaries(state, endMs = now()) {
  let open = getOpenSession(state);
  while (open) {
    const startMs = Date.parse(open.startedAt);
    const rec = recordForSession(state, open);
    if (!rec) {
      closeSession(open, endMs);
      break;
    }
    const boundary = weekStartToMs(nextWeekStart(rec.weekStart));
    if (boundary > endMs) break;
    if (boundary <= startMs) {
      closeSession(open, endMs);
      break;
    }
    const actId = rec.activityId;
    closeSession(open, boundary);
    if (!activityActiveAt(state, actId, boundary)) {
      open = null;
      break;
    }
    const newWeek = nextWeekStart(rec.weekStart);
    ensureWeeklyRecordsForWeek(state, newWeek);
    const newRec = ensureRecord(state, actId, newWeek);
    open = createOpenSession(state, newRec.id, boundary);
  }
}

export function reconcile(state, atMs = now()) {
  splitOpenSessionAtBoundaries(state, atMs);
  fillMissingWeeks(state, atMs);
  const opens = state.sessions.filter(s => !s.endedAt);
  if (opens.length > 1) {
    opens.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    for (let i = 1; i < opens.length; i++) closeSession(opens[i], Date.parse(opens[i].startedAt));
  }
}

export function assertActivityPaused(state, activityId) {
  const runId = runningActivityId(state);
  return runId !== activityId;
}