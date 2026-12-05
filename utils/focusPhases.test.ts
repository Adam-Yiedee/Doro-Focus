import { describe, expect, it } from 'vitest';
import type { LogEntry, TimerPreset } from '../types';
import { getFocusPhase, getPhaseDayWindow, getPhaseFocusColor, getPhaseBackgroundSurface } from './focusPhases';
import { DEFAULT_PHASE_COLORS, normalizePhaseSettings } from './phaseSettings.js';
import { DEFAULT_BREAK_SURFACE, getMutedSurfaceColor } from './palette';

const settings = { timerPreset: 'classic' as TimerPreset, phasesEnabled: true };
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const startMs = local(5, 8);
const nowMs = local(6, 2, 30);
const completeAt = (endMs: number, mini = false): LogEntry => ({
  type: 'work', start: new Date(endMs - (mini ? 15 : 25) * 60_000).toISOString(),
  end: new Date(endMs).toISOString(), duration: (mini ? 15 : 25) * 60,
  reason: mini ? 'Mini-Pomodoro Complete' : 'Pomodoro Complete',
});
const complete = (index: number, mini = false) => completeAt(startMs + (index * 25 + 25) * 60_000, mini);

describe('daily focus phases', () => {
  it('keeps existing accounts disabled and validates all four color slots', () => {
    expect(normalizePhaseSettings(undefined)).toEqual({ phasesEnabled: false, phaseColors: DEFAULT_PHASE_COLORS });
    expect(normalizePhaseSettings({ phasesEnabled: 'true' }).phasesEnabled).toBe(false);
    expect(getFocusPhase({ settings: { timerPreset: 'classic' }, nowMs })).toBeNull();
    expect(normalizePhaseSettings({ phasesEnabled: true, phaseColors: ['#abc', 'red', null, '#112233'] }))
      .toEqual({ phasesEnabled: true, phaseColors: ['#AABBCC', DEFAULT_PHASE_COLORS[1], DEFAULT_PHASE_COLORS[2], '#112233'] });
  });

  it.each([
    ['classic', 0, 1], ['classic', 3, 1], ['classic', 4, 2], ['classic', 7, 2], ['classic', 8, 3],
    ['compact', 0, 1], ['compact', 4, 1], ['compact', 7, 1], ['compact', 8, 2], ['compact', 16, 3],
  ] as const)('uses the fixed daily boundary for %s at %i completions', (timerPreset, count, number) => {
    const logs = Array.from({ length: count }, (_, index) => complete(index, timerPreset === 'compact'));
    expect(getFocusPhase({ settings: { ...settings, timerPreset }, logs, nowMs })?.number).toBe(number);
  });

  it('keeps increasing the phase number while repeating four chosen colors', () => {
    const phaseColors: [string, string, string, string] = ['#112233', '#223344', '#334455', '#445566'];
    for (let number = 1; number <= 10; number += 1) {
      const logs = Array.from({ length: (number - 1) * 4 }, (_, index) => complete(index));
      expect(getFocusPhase({ settings: { ...settings, phaseColors }, logs, nowMs }))
        .toEqual({ number, color: phaseColors[(number - 1) % 4] });
    }
  });

  it('carries completions across separate sessions and ignores duplicates, partials, manual and grace time', () => {
    const logs = [completeAt(local(5, 9)), completeAt(local(5, 12)), completeAt(local(5, 17)), completeAt(local(5, 23))];
    logs.push(logs[0], { ...complete(2), source: 'manual' }, { ...complete(3), reason: 'Grace Period (Working)' },
      { ...complete(4), reason: 'Session End' });
    expect(getFocusPhase({ settings, logs, nowMs })?.number).toBe(2);
  });

  it('preserves completion units when classic and mini modes are mixed', () => {
    const logs = [complete(0), complete(1), ...Array.from({ length: 4 }, (_, index) => complete(index + 2, true))];
    expect(getFocusPhase({ settings, logs, nowMs })?.number).toBe(2);
  });

  it('does not reset at midnight and resets exactly at 3 a.m. without a new session', () => {
    const logs = Array.from({ length: 4 }, (_, index) => complete(index));
    expect(getFocusPhase({ settings, logs, nowMs: local(5, 23, 59) })?.number).toBe(2);
    expect(getFocusPhase({ settings, logs, nowMs: local(6, 0, 1) })?.number).toBe(2);
    expect(getFocusPhase({ settings, logs, nowMs: local(6, 2, 59) })?.number).toBe(2);
    expect(getFocusPhase({ settings, logs, nowMs: local(6, 3) })?.number).toBe(1);
  });

  it('assigns completions at or after 3 a.m. to the new day, including a block started before 3', () => {
    const logs = [completeAt(local(6, 2, 59)), completeAt(local(6, 3)), completeAt(local(6, 3, 25)),
      completeAt(local(6, 3, 50)), completeAt(local(6, 4, 15))];
    expect(getFocusPhase({ settings, logs, nowMs: local(6, 4, 14) })?.number).toBe(1);
    expect(getFocusPhase({ settings, logs, nowMs: local(6, 4, 15) })?.number).toBe(2);
  });

  it('uses local calendar boundaries across daylight-saving transitions', () => {
    const spring = getPhaseDayWindow(new Date(2026, 2, 7, 12).getTime());
    const autumn = getPhaseDayWindow(new Date(2026, 9, 31, 12).getTime());
    for (const range of [spring, autumn]) {
      expect(new Date(range.startMs).getHours()).toBe(3);
      expect(new Date(range.endMs).getHours()).toBe(3);
    }
    expect(new Date(spring.startMs).getDate()).toBe(7);
    expect(new Date(spring.endMs).getDate()).toBe(8);
    expect(new Date(autumn.startMs).getDate()).toBe(31);
    expect(new Date(autumn.endMs).getDate()).toBe(1);
    expect(new Date(autumn.endMs).getMonth()).toBe(10);
    if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'America/Los_Angeles') {
      expect(spring.endMs - spring.startMs).toBe(23 * 3600_000);
      expect(autumn.endMs - autumn.startMs).toBe(25 * 3600_000);
    }
  });

  it('uses the selected task color on the focus timer and the phase color without a task', () => {
    const phase = { number: 2, color: '#112233' };
    expect(getPhaseFocusColor(phase, true, '#AABBCC')).toBe('#AABBCC');
    expect(getPhaseFocusColor(phase, false, '#AABBCC')).toBe('#112233');
    expect(getPhaseFocusColor(null, false, '#AABBCC')).toBeUndefined();
  });

  it('preserves the existing break and disabled colors', () => {
    const phase = { number: 2, color: '#112233' };
    expect(getPhaseBackgroundSurface('work', '#AABBCC', phase)).toBe(getMutedSurfaceColor('#112233'));
    expect(getPhaseBackgroundSurface('break', '#AABBCC', phase)).toBe(getMutedSurfaceColor(DEFAULT_BREAK_SURFACE, DEFAULT_BREAK_SURFACE));
    expect(getPhaseBackgroundSurface('work', '#AABBCC', null)).toBe(getMutedSurfaceColor('#AABBCC'));
  });
});
