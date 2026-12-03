import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../types';
import {
  attachTimerActivityTiming, mergeTimerDiagnostics, normalizeTimerDiagnostics,
  preserveTimerLogTiming, MAX_TIMER_DIAGNOSTIC_CHARS, MAX_TIMER_DIAGNOSTIC_ENTRIES,
  type TimerDiagnosticEvent,
} from './timerDiagnostics.js';
import { createRuntimeSnapshot } from './timerRuntime';
import { computeAccountInsights } from './accountInsights';

const baseMs = Date.parse('2026-12-03T09:00:00Z');
const event = (id = 'tab:1', atMs = baseMs): TimerDiagnosticEvent => ({
  version: 1, id, kind: 'activity', atMs, buildId: 'test-build', monotonicMs: 1000,
  sessionStartMs: baseMs, timerPreset: 'classic', workDurationSeconds: 1500, pomodoroCount: 1,
  runtime: createRuntimeSnapshot({
    sourceTabId: 'tab', phase: 'running-work', nowMs: baseMs + 10 * 60_000,
    workTime: 15 * 60, breakTime: 0, graceTotal: 0, allPauseTime: 0,
    activityStartIso: new Date(baseMs).toISOString(),
  }),
});
const log: LogEntry = {
  type: 'work', start: new Date(baseMs).toISOString(), end: new Date(baseMs + 25 * 60_000).toISOString(),
  duration: 25 * 60, reason: 'Pomodoro Complete',
};

describe('timer diagnostic evidence', () => {
  it('retains an independent expiry boundary even if a saved duration is incorrect', () => {
    const recorded = attachTimerActivityTiming({ ...log, duration: 15 * 60 }, event());
    expect(recorded.timing?.expectedEndMs).toBe(baseMs + 25 * 60_000);
    expect((recorded.timing!.expectedEndMs! - Date.parse(recorded.start)) / 1000).toBe(25 * 60);
    expect(recorded.duration).toBe(15 * 60); // evidence never silently changes credit
    expect(recorded.timing?.phaseStartRemainingSeconds).toBe(15 * 60);
  });

  it('round-trips phase anchors, clock samples, grace choices and build versions', () => {
    const history = [event(), {
      ...event('tab:2', baseMs + 1), kind: 'grace-choice' as const,
      graceContext: 'afterWork' as const, graceChoice: 'work' as const,
      nextRuntime: event().runtime,
    }];
    expect(normalizeTimerDiagnostics(JSON.parse(JSON.stringify(history)))).toMatchObject(history);
  });

  it('merges account and tab histories by immutable event ID in timestamp order', () => {
    const first = event('a', baseMs);
    const second = event('b', baseMs + 1);
    expect(mergeTimerDiagnostics([second, first], [first, event('c', baseMs + 2)]).map(item => item.id))
      .toEqual(['a', 'b', 'c']);
  });

  it('rejects corrupt data and strips unrelated fields from diagnostic payloads', () => {
    const result = normalizeTimerDiagnostics([
      null, {}, { ...event(), version: 999 }, { ...event(), atMs: Infinity },
      { ...event(), unexpectedSecret: 'discard-me', runtime: { ...event().runtime, password: 'discard-me' } },
    ]);
    expect(result).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('discard-me');
  });

  it('bounds recent evidence by serialized size and entry count', () => {
    const events = Array.from({ length: MAX_TIMER_DIAGNOSTIC_ENTRIES + 10 }, (_, index) => event(String(index), baseMs + index));
    const result = normalizeTimerDiagnostics(events);
    expect(result.length).toBeLessThanOrEqual(MAX_TIMER_DIAGNOSTIC_ENTRIES);
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(MAX_TIMER_DIAGNOSTIC_CHARS);
    expect(result[result.length - 1]?.id).toBe(String(events.length - 1));
    expect(normalizeTimerDiagnostics(events, 1)).toEqual([]);
  });

  it('preserves timing across legacy saves without resurrecting deleted activity', () => {
    const recorded = attachTimerActivityTiming(log, event());
    expect(preserveTimerLogTiming([log], [recorded])[0].timing).toEqual(recorded.timing);
    expect(preserveTimerLogTiming([], [recorded])).toEqual([]);
    expect(preserveTimerLogTiming([{ ...log, duration: 123 }], [recorded])[0].timing).toBeUndefined();
  });

  it('does not change credited statistics or add countdown expiry to grace work', () => {
    const timed = attachTimerActivityTiming(log, event());
    const input = { categories: [], joinedAt: log.start, nowMs: baseMs + 60 * 60_000 };
    expect(computeAccountInsights({ ...input, logs: [timed] }).today)
      .toEqual(computeAccountInsights({ ...input, logs: [log] }).today);
    const grace = attachTimerActivityTiming(log, {
      ...event(), runtime: { ...event().runtime, phase: 'grace' },
    });
    expect(grace.timing?.expectedEndMs).toBeNull();
    expect(attachTimerActivityTiming({ ...log, source: 'manual' }, event()).timing).toBeUndefined();
  });
});
