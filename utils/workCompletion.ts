import type { TimerRuntimeSnapshot, TimerSettings } from '../types';
import { computeWorkCompletion, createRuntimeSnapshot, shouldAutoStartTwoInARowFocus } from './timerRuntime';

export interface CompletedWorkSegment {
  startMs: number;
  endMs: number;
  durationSeconds: number;
  runtime: TimerRuntimeSnapshot;
  pomodoroCount: number;
}

export const planWorkCompletions = ({
  runtime, activityStartMs, nowMs, pomodoroCount, breakTime, settings, lockedWork = false,
  overflowSeconds = 0,
}: {
  runtime: TimerRuntimeSnapshot;
  activityStartMs?: number | null;
  nowMs: number;
  pomodoroCount: number;
  breakTime: number;
  settings: Pick<TimerSettings, 'timerPreset' | 'workDuration' | 'shortBreakDuration' | 'longBreakDuration' | 'longBreakInterval' | 'twoInARowMode'>
    & Partial<Pick<TimerSettings, 'miniPomoAutoStartBlock'>>;
  lockedWork?: boolean;
  overflowSeconds?: number;
}) => {
  if (!Number.isFinite(nowMs)) return null;
  const duration = Number.isFinite(settings.workDuration) && settings.workDuration > 0 ? Math.max(1, settings.workDuration) : 1500;
  const anchoredEnd = runtime.phase === 'running-work' && runtime.phaseStartedAtMs !== null
    && Number.isFinite(runtime.phaseStartedAtMs) && Number.isFinite(runtime.phaseStartWorkTime)
    ? runtime.phaseStartedAtMs + Math.max(0, runtime.phaseStartWorkTime) * 1000 : NaN;
  let endMs = Number.isFinite(anchoredEnd) ? anchoredEnd : nowMs - Math.max(0, overflowSeconds) * 1000;
  if (endMs > nowMs) return null;
  const savedStart = runtime.activityStartIso ? Date.parse(runtime.activityStartIso) : NaN;
  let startMs = typeof activityStartMs === 'number' && Number.isFinite(activityStartMs) ? activityStartMs
    : Number.isFinite(savedStart) ? savedStart
      : runtime.phaseStartedAtMs ?? endMs - duration * 1000;
  startMs = Math.min(startMs, endMs);
  let nextCount = Number.isFinite(pomodoroCount) ? Math.max(0, Math.floor(pomodoroCount)) : 0;
  let nextBreakTime = Number.isFinite(breakTime) ? breakTime : 0;
  let segmentRuntime = runtime;
  let totalRewardSeconds = 0;
  const segments: CompletedWorkSegment[] = [];
  let completion: ReturnType<typeof computeWorkCompletion>;
  let continueWork: boolean;

  do {
    completion = computeWorkCompletion(nextCount, nextBreakTime, settings);
    nextCount = completion.nextPomoCount;
    nextBreakTime = completion.nextBreakTime;
    totalRewardSeconds += completion.reward;
    segments.push({ startMs, endMs, durationSeconds: Math.max(0, (endMs - startMs) / 1000), runtime: segmentRuntime, pomodoroCount: nextCount });
    continueWork = settings.timerPreset === 'focus' || lockedWork || shouldAutoStartTwoInARowFocus(nextCount, settings);
    if (!continueWork) break;
    startMs = endMs;
    segmentRuntime = createRuntimeSnapshot({
      sourceTabId: runtime.sourceTabId, phase: 'running-work', nowMs: startMs,
      workTime: duration, breakTime: nextBreakTime, graceTotal: 0, allPauseTime: 0,
      activityStartIso: new Date(startMs).toISOString(),
    });
    endMs = startMs + duration * 1000;
  } while (endMs <= nowMs);

  const lastEndMs = segments[segments.length - 1].endMs;
  return {
    segments,
    completion: completion!,
    continueWork: continueWork!,
    nextPomoCount: nextCount,
    nextBreakTime,
    totalRewardSeconds,
    nextWorkTime: continueWork! ? Math.max(0, (endMs - nowMs) / 1000) : 0,
    nextActivityStartMs: continueWork! ? lastEndMs : null,
    graceSeconds: continueWork! ? 0 : Math.max(0, (nowMs - lastEndMs) / 1000),
  };
};
