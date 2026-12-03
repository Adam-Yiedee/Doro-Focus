import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../types';
import { computeAccountInsights, normalizeAccountLogWindow } from './accountInsights';
import { calculateLifetimeStatsFromData } from './lifetimeStats';
import { getAccountStatsPomodoroEquivalent, getPomodoroEquivalentWeight } from './pomodoroAccounting';
import { buildSessionClockCycleOverlayWindows } from './sessionClock';
import { buildEndSessionStats } from './sessionStats';
import { createRuntimeSnapshot, getCompletedPhaseDuration } from './timerRuntime';

const baseMs = new Date(2026, 10, 12, 6).getTime();
const iso = (minutes: number) => new Date(baseMs + minutes * 60_000).toISOString();
const entry = (start: number, minutes: number, reason: string, type: LogEntry['type'] = 'work'): LogEntry => ({
  type, start: iso(start), end: iso(start + minutes), duration: minutes * 60,
  reason, source: 'timer', categoryId: null,
});

describe('timer recording through account analytics and session clock', () => {
  it.each([11, 12, 15, 16])('keeps %i classic completions exact after repeated lock re-anchors', (count) => {
    const logs = Array.from({ length: count }, (_, index) => {
      const start = index * 30;
      const snapshot = createRuntimeSnapshot({
        sourceTabId: 'regression', phase: 'running-work', nowMs: baseMs + (start + 7) * 60_000,
        workTime: 18 * 60, breakTime: 0, allPauseTime: 0, graceTotal: 0,
      });
      const duration = getCompletedPhaseDuration({
        snapshot, mode: 'work', nowMs: baseMs + (start + 27) * 60_000,
        overflowSeconds: 2 * 60, activityStartIso: iso(start),
      });
      return { ...entry(start, 25, 'Pomodoro Complete'), duration };
    });
    const insights = computeAccountInsights({
      logs, categories: [], joinedAt: iso(0), nowMs: Date.parse(iso(count * 30)),
    });
    expect(insights.today.focusMinutes).toBeCloseTo(count * 25, 8);
    expect(insights.today.pomodoros).toBeCloseTo(count, 8);
    expect(calculateLifetimeStatsFromData([], logs, []).totalPomos).toBeCloseTo(count, 8);
  });

  it.each(['classic', 'compact'] as const)('agrees across snapshot, archive, and clock for split %s work with grace and pauses', (preset) => {
    const workMinutes = preset === 'classic' ? 25 : 15;
    const reason = preset === 'classic' ? 'Pomodoro Complete' : 'Mini-Pomodoro Complete';
    const logs = [
      entry(0, 5, 'Task/Category Switch'),
      entry(5, workMinutes - 5, reason),
      entry(workMinutes, 7, 'Grace Period (Working)'),
      entry(workMinutes + 7, 3, 'Break Complete', 'break'),
      entry(workMinutes + 10, 5, 'Timer Paused'),
      entry(workMinutes + 15, 30, 'Paused', 'allpause'),
      entry(workMinutes + 45, workMinutes - 5, reason),
      entry(2 * workMinutes + 40, 4, 'Session End'),
    ];
    const endTime = iso(2 * workMinutes + 44);
    const expectedFocus = workMinutes * 2 + 11;
    const expectedEquivalent = expectedFocus / 25;
    const stats = buildEndSessionStats({
      logs, categories: [], sessionStartTime: iso(0), sessionEndTime: endTime,
      pomodoroCount: 2, tasksCompleted: 0, settings: { timerPreset: preset, workDuration: workMinutes * 60 },
    });
    expect(stats.totalWorkMinutes).toBeCloseTo(expectedFocus, 8);
    const sessions = [{ id: 'session', startTime: iso(0), endTime, stats }];
    for (const archived of [[], sessions]) {
      const insights = computeAccountInsights({
        logs, sessions: archived, categories: [], joinedAt: iso(0), nowMs: Date.parse(endTime),
      });
      expect(insights.today.focusMinutes).toBeCloseTo(expectedFocus, 8);
      expect(insights.today.pomodoros).toBeCloseTo(expectedEquivalent, 8);
      expect(calculateLifetimeStatsFromData(archived, logs, []).totalPomos).toBeCloseTo(expectedEquivalent, 8);
    }
    expect(computeAccountInsights({
      logs: [], sessions, categories: [], joinedAt: iso(0), nowMs: Date.parse(endTime),
    }).today.pomodoros).toBeCloseTo(expectedEquivalent, 8);

    const focusWindows = logs.filter(log => log.type === 'work').map(log => {
      const window = normalizeAccountLogWindow(log)!;
      return {
        segmentStartMs: window.startMs, segmentEndMs: window.endMs,
        reasonCompletionWeight: getPomodoroEquivalentWeight(log),
        isPomodoroWork: !log.reason?.startsWith('Grace Period'),
      };
    });
    expect(buildSessionClockCycleOverlayWindows({
      focusWindows, breakWindows: [], sessionStartMs: baseMs, sessionEndMs: Date.parse(endTime),
    })).toEqual([
      { index: 1, startMs: baseMs, endMs: Date.parse(iso(workMinutes)) },
      { index: 2, startMs: Date.parse(iso(workMinutes + 10)), endMs: Date.parse(iso(2 * workMinutes + 40)) },
    ]);
  });

  it('converts twelve mini-pomodoros to 7.2 standard pomodoros, adding working grace as time', () => {
    const logs = Array.from({ length: 12 }, (_, index) => entry(index * 18, 15, 'Mini-Pomodoro Complete'));
    expect(logs.reduce((sum, log) => sum + getAccountStatsPomodoroEquivalent(log), 0)).toBeCloseTo(7.2, 8);
    logs.push(entry(213, 5, 'Grace Period (Working)'));
    expect(calculateLifetimeStatsFromData([], logs, []).totalPomos).toBeCloseTo(7.4, 8);
  });
});
