import { describe, expect, it } from 'vitest';
import type { LogEntry, TimerPreset } from '../types';
import { getFocusPhase, getPhaseFocusColor, getPhaseBackgroundSurface } from './focusPhases';
import { DEFAULT_PHASE_COLORS, normalizePhaseSettings } from './phaseSettings.js';
import { DEFAULT_BREAK_SURFACE, getMutedSurfaceColor } from './palette';

const settings = { timerPreset: 'classic' as TimerPreset, phasesEnabled: true };
const startMs = Date.parse('2026-12-03T09:00:00Z');
const sessionStartTime = new Date(startMs).toISOString();
const complete = (index: number, mini = false): LogEntry => ({
  type: 'work', start: new Date(startMs + index * 30 * 60_000).toISOString(),
  end: new Date(startMs + (index * 30 + (mini ? 15 : 25)) * 60_000).toISOString(),
  duration: (mini ? 15 : 25) * 60, reason: mini ? 'Mini-Pomodoro Complete' : 'Pomodoro Complete',
});

describe('opt-in focus phases', () => {
  it('keeps existing accounts disabled and validates all four color slots', () => {
    expect(normalizePhaseSettings(undefined)).toEqual({ phasesEnabled: false, phaseColors: DEFAULT_PHASE_COLORS });
    expect(normalizePhaseSettings({ phasesEnabled: 'true' }).phasesEnabled).toBe(false);
    expect(getFocusPhase({ settings: { timerPreset: 'classic' }, pomodoroCount: 40 })).toBeNull();
    const normalized = normalizePhaseSettings({ phasesEnabled: true, phaseColors: ['#abc', 'red', null, '#112233'] });
    expect(normalized).toEqual({ phasesEnabled: true, phaseColors: ['#AABBCC', DEFAULT_PHASE_COLORS[1], DEFAULT_PHASE_COLORS[2], '#112233'] });
  });

  it.each([
    ['classic', 0, 1], ['classic', 3, 1], ['classic', 4, 2], ['classic', 7, 2], ['classic', 8, 3],
    ['compact', 0, 1], ['compact', 4, 1], ['compact', 7, 1], ['compact', 8, 2], ['compact', 16, 3],
  ] as const)('uses the fixed phase boundary for %s at %i completions', (timerPreset, count, number) => {
    expect(getFocusPhase({ settings: { ...settings, timerPreset }, pomodoroCount: count })?.number).toBe(number);
  });

  it('keeps increasing the phase number while repeating four chosen colors', () => {
    const phaseColors: [string, string, string, string] = ['#112233', '#223344', '#334455', '#445566'];
    for (let number = 1; number <= 10; number += 1) {
      expect(getFocusPhase({ settings: { ...settings, phaseColors }, pomodoroCount: (number - 1) * 4 }))
        .toEqual({ number, color: phaseColors[(number - 1) % 4] });
    }
  });

  it('uses actual completion events across preset changes and ignores manual or grace time', () => {
    const logs = Array.from({ length: 8 }, (_, index) => complete(index, true));
    logs.push({ ...complete(8), reason: 'Grace Period (Working)', duration: 4 * 3600 });
    logs.push({ ...complete(9), source: 'manual' });
    logs.push({ ...complete(10), reason: 'Task/Category Switch' });
    expect(getFocusPhase({ settings, pomodoroCount: 8, logs, sessionStartTime })?.number).toBe(2);
    expect(getFocusPhase({ settings, pomodoroCount: 0, logs: [...logs, logs[0]], sessionStartTime })?.number).toBe(2);
  });

  it('resets for a new session without counting older completions', () => {
    const logs = Array.from({ length: 12 }, (_, index) => complete(index));
    const nextStart = new Date(startMs + 24 * 3600_000).toISOString();
    expect(getFocusPhase({ settings, pomodoroCount: 0, logs, sessionStartTime: nextStart })?.number).toBe(1);
  });

  it.each(['classic', 'compact'] as const)('keeps the phase stable as %s group completions begin logging locally', timerPreset => {
    const groupSettings = { ...settings, timerPreset };
    const phaseBefore = getFocusPhase({ settings: groupSettings, pomodoroCount: 8, sessionStartTime });
    const phaseAfter = getFocusPhase({ settings: groupSettings, pomodoroCount: 9, sessionStartTime,
      logs: [complete(0, timerPreset === 'compact')] });
    expect(phaseAfter?.number).toBe(phaseBefore?.number);
  });

  it('uses the selected task color on the focus timer and the phase color without a task', () => {
    const phase = { number: 2, color: '#112233' };
    expect(getPhaseFocusColor(phase, true, '#AABBCC')).toBe('#AABBCC');
    expect(getPhaseFocusColor(phase, false, '#AABBCC')).toBe('#112233');
    expect(getPhaseFocusColor(null, false, '#AABBCC')).toBeUndefined();
  });

  it('overrides only the focus background and leaves the existing break and disabled colors intact', () => {
    const phase = { number: 2, color: '#112233' };
    expect(getPhaseBackgroundSurface('work', '#AABBCC', phase)).toBe(getMutedSurfaceColor('#112233'));
    expect(getPhaseBackgroundSurface('break', '#AABBCC', phase)).toBe(getMutedSurfaceColor(DEFAULT_BREAK_SURFACE, DEFAULT_BREAK_SURFACE));
    expect(getPhaseBackgroundSurface('work', '#AABBCC', null)).toBe(getMutedSurfaceColor('#AABBCC'));
  });

  it.each([NaN, Infinity, -4])('handles invalid legacy counters safely: %s', pomodoroCount => {
    expect(getFocusPhase({ settings, pomodoroCount })?.number).toBe(1);
  });
});
