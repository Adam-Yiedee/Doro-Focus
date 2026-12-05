import { describe, expect, it } from 'vitest';
import type { LogEntry, TimerPreset } from '../types';
import { planWorkCompletions } from './workCompletion';
import { createRuntimeSnapshot, deriveRuntimeValues, TIMER_PRESETS } from './timerRuntime';
import { buildEndSessionStats } from './sessionStats';
import { getFocusTimerDisplaySeconds } from './focusTimerDisplay';
import { computeAccountInsights } from './accountInsights';
import { calculateLifetimeStatsFromData } from './lifetimeStats';
import { getFocusPhase } from './focusPhases';

const base = new Date(2026, 11, 5, 9).getTime();
const at = (minute: number) => base + minute * 60_000;
const iso = (minute: number) => new Date(at(minute)).toISOString();
const settingsFor = (timerPreset: Exclude<TimerPreset, 'custom'> = 'focus') => ({
  ...TIMER_PRESETS[timerPreset], timerPreset, twoInARowMode: false, miniPomoAutoStartBlock: 1 as const,
});
const runtimeAt = (minute = 0, workTime = 1500, activityStart = minute) => createRuntimeSnapshot({
  sourceTabId: 'test', phase: 'running-work', nowMs: at(minute), workTime, breakTime: 0,
  allPauseTime: 0, graceTotal: 0, activityStartIso: iso(activityStart),
});
const asLogs = (plan: NonNullable<ReturnType<typeof planWorkCompletions>>): LogEntry[] => plan.segments.map(segment => ({
  type: 'work', start: new Date(segment.startMs).toISOString(), end: new Date(segment.endMs).toISOString(),
  duration: segment.durationSeconds, reason: 'Pomodoro Complete',
}));

describe('continuous work boundary accounting', () => {
  it('does not invent a completion before the boundary', () => {
    expect(planWorkCompletions({ runtime: runtimeAt(), nowMs: at(24), pomodoroCount: 0, breakTime: 0, settings: settingsFor() })).toBeNull();
  });

  it('catches up every completed block after a 90-minute browser delay and preserves its live tail', () => {
    const plan = planWorkCompletions({ runtime: runtimeAt(), nowMs: at(90), pomodoroCount: 0, breakTime: 0, settings: settingsFor() })!;
    expect(plan.segments.map(segment => [(segment.startMs - base) / 60_000, (segment.endMs - base) / 60_000]))
      .toEqual([[0, 25], [25, 50], [50, 75]]);
    expect(plan.nextPomoCount).toBe(3);
    expect(plan.nextBreakTime).toBe(15 * 60);
    expect(plan.nextActivityStartMs).toBe(at(75));
    expect(plan.nextWorkTime).toBe(10 * 60);
    expect(plan.continueWork).toBe(true);
    expect(getFocusTimerDisplaySeconds({
      logs: asLogs(plan), sessionStartTime: iso(0), nowMs: at(90), activeMode: 'work',
      timerStarted: true, isIdle: false, currentActivityStartTime: iso(75),
    })).toBe(90 * 60);
  });

  it('keeps successive catch-ups adjacent and earns long-break rewards only once', () => {
    const first = planWorkCompletions({ runtime: runtimeAt(), nowMs: at(90), pomodoroCount: 0, breakTime: 0, settings: settingsFor() })!;
    const nextRuntime = createRuntimeSnapshot({ sourceTabId: 'test', phase: 'running-work', nowMs: at(90),
      workTime: first.nextWorkTime, breakTime: first.nextBreakTime, allPauseTime: 0, graceTotal: 0, activityStartIso: iso(75) });
    expect(deriveRuntimeValues(nextRuntime, at(91)).workTime).toBe(9 * 60);
    const second = planWorkCompletions({ runtime: nextRuntime, nowMs: at(130), pomodoroCount: first.nextPomoCount,
      breakTime: first.nextBreakTime, settings: settingsFor() })!;
    expect(second.segments.map(segment => [(segment.startMs - base) / 60_000, (segment.endMs - base) / 60_000]))
      .toEqual([[75, 100], [100, 125]]);
    expect(second.nextPomoCount).toBe(5);
    expect(second.nextBreakTime).toBe(35 * 60);
    expect(second.nextWorkTime).toBe(20 * 60);
  });

  it('uses the scheduled start when a delayed-start timer is first observed much later', () => {
    const runtime = { ...runtimeAt(), updatedAtMs: at(90) };
    const plan = planWorkCompletions({ runtime, nowMs: at(90), pomodoroCount: 0, breakTime: 0, settings: settingsFor() })!;
    expect(plan.segments.map(segment => segment.endMs)).toEqual([at(25), at(50), at(75)]);
    expect(plan.nextActivityStartMs).toBe(at(75));
    expect(plan.nextWorkTime).toBe(600);
  });

  it('preserves a full block across lock re-anchors and only the unlogged tail after a task switch', () => {
    const lock = planWorkCompletions({ runtime: runtimeAt(10, 15 * 60, 0), nowMs: at(60), pomodoroCount: 0, breakTime: 0, settings: settingsFor() })!;
    expect(lock.segments[0].durationSeconds).toBe(25 * 60);
    const split = planWorkCompletions({ runtime: runtimeAt(8, 17 * 60, 8), nowMs: at(60), pomodoroCount: 0, breakTime: 0, settings: settingsFor() })!;
    expect(split.segments.map(segment => segment.durationSeconds)).toEqual([17 * 60, 25 * 60]);
    expect(8 * 60 + split.segments.reduce((sum, segment) => sum + segment.durationSeconds, 0) + 10 * 60).toBe(60 * 60);
  });

  it('stops ordinary pomodoros at grace rather than treating waiting as continuous work', () => {
    const plan = planWorkCompletions({ runtime: runtimeAt(), nowMs: at(90), pomodoroCount: 0, breakTime: 0, settings: settingsFor('classic') })!;
    expect(plan.segments).toHaveLength(1);
    expect(plan.continueWork).toBe(false);
    expect(plan.graceSeconds).toBe(65 * 60);
  });

  it('catches up a mini auto-start block and stops when that block actually ended', () => {
    const plan = planWorkCompletions({ runtime: runtimeAt(0, 900), nowMs: at(40), pomodoroCount: 0, breakTime: 0,
      settings: { ...settingsFor('compact'), twoInARowMode: true, miniPomoAutoStartBlock: 2 } })!;
    expect(plan.segments.map(segment => segment.durationSeconds)).toEqual([900, 900]);
    expect(plan.nextPomoCount).toBe(2);
    expect(plan.continueWork).toBe(false);
    expect(plan.graceSeconds).toBe(10 * 60);
  });

  it('continues locked structured focus without dropping late-tick time', () => {
    const plan = planWorkCompletions({ runtime: runtimeAt(), nowMs: at(120), pomodoroCount: 0, breakTime: 0,
      settings: settingsFor('classic'), lockedWork: true })!;
    expect(plan.nextPomoCount).toBe(4);
    expect(plan.nextBreakTime).toBe(30 * 60);
    expect(plan.nextWorkTime).toBe(5 * 60);
  });

  it('agrees across count-up, saved session, lifetime totals, and daily snapshot after saving a partial stop', () => {
    const plan = planWorkCompletions({ runtime: runtimeAt(), nowMs: at(90), pomodoroCount: 0, breakTime: 0, settings: settingsFor() })!;
    const logs = [...asLogs(plan), { type: 'work' as const, start: iso(75), end: iso(90), duration: 900, reason: 'Timer Stopped' }];
    const stats = buildEndSessionStats({ logs, categories: [], sessionStartTime: iso(0), sessionEndTime: iso(90),
      pomodoroCount: plan.nextPomoCount, settings: settingsFor(), tasksCompleted: 0 });
    expect(stats.totalWorkMinutes).toBe(90);
    expect(stats.pomosCompleted).toBe(3);
    expect(calculateLifetimeStatsFromData([{ id: 'session', startTime: iso(0), endTime: iso(90), stats }], logs, []).totalFocusHours).toBe(1.5);
    expect(computeAccountInsights({ logs, categories: [], joinedAt: iso(0), nowMs: at(100) }).today.pomodoros).toBeCloseTo(3.6, 8);
    expect(getFocusTimerDisplaySeconds({ logs, sessionStartTime: iso(0), nowMs: at(100), timerStarted: false,
      isIdle: false, activeMode: 'work', workDuration: 1500, workTime: 600 })).toBe(90 * 60);
  });

  it('preserves work around a pause without counting the pause as productive', () => {
    const plan = planWorkCompletions({ runtime: runtimeAt(55, 300), nowMs: at(63), pomodoroCount: 1, breakTime: 300, settings: settingsFor() })!;
    const logs: LogEntry[] = [
      { type: 'work', start: iso(0), end: iso(25), duration: 1500, reason: 'Pomodoro Complete' },
      { type: 'work', start: iso(25), end: iso(45), duration: 1200, reason: 'Timer Paused' },
      { type: 'allpause', start: iso(45), end: iso(55), duration: 600, reason: 'Paused' }, ...asLogs(plan),
    ];
    expect(getFocusTimerDisplaySeconds({ logs, sessionStartTime: iso(0), nowMs: at(63), timerStarted: true,
      isIdle: false, activeMode: 'work', currentActivityStartTime: iso(60) })).toBe(53 * 60);
  });

  it('attributes caught-up completions on each side of the 3 a.m. reset to their actual day', () => {
    const start = new Date(2026, 11, 5, 1).getTime();
    const now = new Date(2026, 11, 5, 5).getTime();
    const runtime = createRuntimeSnapshot({ sourceTabId: 'test', phase: 'running-work', nowMs: start, workTime: 1500,
      breakTime: 0, allPauseTime: 0, graceTotal: 0, activityStartIso: new Date(start).toISOString() });
    const plan = planWorkCompletions({ runtime, nowMs: now, pomodoroCount: 0, breakTime: 0, settings: settingsFor() })!;
    expect(plan.segments).toHaveLength(9);
    expect(getFocusPhase({ settings: { ...settingsFor(), phasesEnabled: true }, logs: asLogs(plan), nowMs: now })?.number).toBe(2);
  });
});
