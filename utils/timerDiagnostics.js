// Shared by the browser and account API. Diagnostics never affect credited time.
export const TIMER_DIAGNOSTICS_VERSION = 1;
export const MAX_TIMER_DIAGNOSTIC_ENTRIES = 2000;
export const MAX_TIMER_DIAGNOSTIC_CHARS = 400_000;
const phases = new Set(['idle', 'running-work', 'running-break', 'all-pause', 'grace']);
const kinds = new Set(['phase', 'activity', 'checkpoint', 'restore', 'external-sync', 'grace-choice', 'settings', 'error']);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const timestamp = value => finite(value) && value >= 0 ? value : null;

const cleanRuntime = value => {
  if (!value || !phases.has(value.phase)) return null;
  if (![value.updatedAtMs, value.phaseStartWorkTime, value.phaseStartBreakTime,
    value.phaseStartAllPauseTime, value.phaseStartGraceTotal].every(finite)) return null;
  return {
    version: 2,
    sourceTabId: typeof value.sourceTabId === 'string' ? value.sourceTabId.slice(0, 80) : '',
    phase: value.phase,
    updatedAtMs: value.updatedAtMs,
    phaseStartedAtMs: timestamp(value.phaseStartedAtMs),
    phaseStartWorkTime: value.phaseStartWorkTime,
    phaseStartBreakTime: value.phaseStartBreakTime,
    phaseStartAllPauseTime: value.phaseStartAllPauseTime,
    phaseStartGraceTotal: value.phaseStartGraceTotal,
    activityStartIso: typeof value.activityStartIso === 'string' && Number.isFinite(Date.parse(value.activityStartIso))
      ? new Date(value.activityStartIso).toISOString() : null,
  };
};

const cleanEvent = value => {
  if (!value || value.version !== TIMER_DIAGNOSTICS_VERSION || !kinds.has(value.kind)
    || typeof value.id !== 'string' || !value.id || value.id.length > 120 || timestamp(value.atMs) === null) return null;
  const runtime = cleanRuntime(value.runtime);
  if (!runtime) return null;
  const event = {
    version: TIMER_DIAGNOSTICS_VERSION, id: value.id, kind: value.kind, atMs: value.atMs,
    buildId: typeof value.buildId === 'string' ? value.buildId.slice(0, 80) : 'unknown',
    monotonicMs: timestamp(value.monotonicMs),
    sessionStartMs: timestamp(value.sessionStartMs),
    timerPreset: ['classic', 'compact', 'focus', 'custom'].includes(value.timerPreset) ? value.timerPreset : 'custom',
    workDurationSeconds: finite(value.workDurationSeconds) ? value.workDurationSeconds : 0,
    pomodoroCount: finite(value.pomodoroCount) ? value.pomodoroCount : 0,
    lockedTimerMode: ['work', 'break'].includes(value.lockedTimerMode) ? value.lockedTimerMode : null,
    graceContext: ['afterWork', 'afterBreak'].includes(value.graceContext) ? value.graceContext : null,
    runtime,
  };
  const nextRuntime = cleanRuntime(value.nextRuntime);
  if (nextRuntime) event.nextRuntime = nextRuntime;
  const activity = value.activity;
  if (activity && ['work', 'break', 'allpause', 'grace'].includes(activity.type)
    && [activity.startMs, activity.endMs, activity.durationSeconds].every(finite)) {
    event.activity = {
      type: activity.type, startMs: activity.startMs, endMs: activity.endMs,
      durationSeconds: activity.durationSeconds,
    };
  }
  if (['work', 'break', 'grace'].includes(value.graceChoice)) event.graceChoice = value.graceChoice;
  if (['local-save-failed', 'account-sync-failed', 'invalid-persisted-state'].includes(value.errorCode)) event.errorCode = value.errorCode;
  return event;
};

export const normalizeTimerDiagnostics = (events, maxChars = MAX_TIMER_DIAGNOSTIC_CHARS) => {
  const byId = new Map();
  for (const raw of Array.isArray(events) ? events : []) {
    const event = cleanEvent(raw);
    if (event) byId.set(event.id, event);
  }
  const ordered = [...byId.values()].sort((a, b) => a.atMs - b.atMs || a.id.localeCompare(b.id));
  const budget = Math.min(MAX_TIMER_DIAGNOSTIC_CHARS, Math.max(0, Number(maxChars) || 0));
  let chars = 2;
  const kept = [];
  for (let index = ordered.length - 1; index >= 0 && kept.length < MAX_TIMER_DIAGNOSTIC_ENTRIES; index -= 1) {
    const cost = JSON.stringify(ordered[index]).length + (kept.length > 0 ? 1 : 0);
    if (chars + cost > budget) break;
    kept.push(ordered[index]);
    chars += cost;
  }
  return kept.reverse();
};

export const mergeTimerDiagnostics = (...histories) => normalizeTimerDiagnostics(histories.flatMap(history => (
  Array.isArray(history) ? history : []
)));

export const attachTimerActivityTiming = (entry, event) => {
  if (entry.source === 'manual' || entry.type === 'task-complete' || entry.timing) return entry;
  const runtime = event.runtime;
  const remaining = runtime.phase === 'running-work' ? runtime.phaseStartWorkTime
    : runtime.phase === 'running-break' ? runtime.phaseStartBreakTime : 0;
  return {
    ...entry,
    timing: {
      version: 1, diagnosticId: event.id, recordedAtMs: event.atMs,
      phaseStartedAtMs: runtime.phaseStartedAtMs,
      phaseStartRemainingSeconds: remaining,
      expectedEndMs: runtime.phaseStartedAtMs !== null && (runtime.phase === 'running-work' || runtime.phase === 'running-break')
        ? runtime.phaseStartedAtMs + remaining * 1000 : null,
      workDurationSeconds: event.workDurationSeconds,
      timerPreset: event.timerPreset,
    },
  };
};

// An older client may save an unchanged log without its new timing metadata.
// Keep that evidence without bringing back entries the user actually removed.
export const preserveTimerLogTiming = (incoming, previous) => {
  const key = entry => `${entry.type}:${entry.start}:${entry.end}:${entry.duration}`;
  const timingByKey = new Map((Array.isArray(previous) ? previous : [])
    .filter(entry => entry?.timing).map(entry => [key(entry), entry.timing]));
  return (Array.isArray(incoming) ? incoming : []).map(entry => (
    entry && !entry.timing && timingByKey.has(key(entry))
      ? { ...entry, timing: timingByKey.get(key(entry)) } : entry
  ));
};
