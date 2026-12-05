import { describe, expect, it } from 'vitest';
import { buildSessionClockCycleOverlayWindows } from './sessionClock';

const baseMs = Date.parse('2026-07-29T09:00:00');
const atMinute = (minute: number) => baseMs + (minute * 60_000);

const focus = (
  startMinute: number,
  endMinute: number,
  completed = false,
  isMiniPomo = false,
) => ({
  segmentStartMs: atMinute(startMinute),
  segmentEndMs: atMinute(endMinute),
  reasonCompletionWeight: completed ? (isMiniPomo ? 0.5 : 1) : 0,
  isMiniPomo,
});

const rest = (startMinute: number, endMinute: number) => ({
  segmentStartMs: atMinute(startMinute),
  segmentEndMs: atMinute(endMinute),
});

const buildCycles = (
  focusWindows: ReturnType<typeof focus>[],
  breakWindows: ReturnType<typeof rest>[],
  endMinute = 120,
) => buildSessionClockCycleOverlayWindows({
  focusWindows,
  breakWindows,
  sessionStartMs: atMinute(0),
  sessionEndMs: atMinute(endMinute),
}).map((cycle) => ({
  index: cycle.index,
  startMinute: (cycle.startMs - baseMs) / 60_000,
  endMinute: (cycle.endMs - baseMs) / 60_000,
}));

describe('buildSessionClockCycleOverlayWindows', () => {
  it('starts a fresh numbered interval after a timer reset', () => {
    const overlays = buildSessionClockCycleOverlayWindows({
      focusWindows: [{ ...focus(0, 10), resetsPomodoro: true }, focus(10, 35, true)],
      breakWindows: [], sessionStartMs: atMinute(0), sessionEndMs: atMinute(40),
    });
    expect(overlays).toEqual([{ index: 1, startMs: atMinute(10), endMs: atMinute(35) }]);
  });
  it('starts a completed pomo at the first split work segment', () => {
    expect(buildCycles([
      focus(0, 8),
      focus(8, 25, true),
    ], [])).toEqual([
      { index: 1, startMinute: 0, endMinute: 25 },
    ]);
  });

  it('includes breaks that happen before an in-progress pomo completes', () => {
    expect(buildCycles([
      focus(0, 10),
      focus(15, 25, true),
    ], [
      rest(10, 15),
    ])).toEqual([
      { index: 1, startMinute: 0, endMinute: 25 },
    ]);
  });

  it('ends a numbered pomo at focus completion rather than the following break', () => {
    expect(buildCycles([
      focus(0, 25, true),
      focus(45, 70, true),
    ], [
      rest(25, 35),
    ])).toEqual([
      { index: 1, startMinute: 0, endMinute: 25 },
      { index: 2, startMinute: 45, endMinute: 70 },
    ]);
  });

  it('excludes the final break from the last numbered pomo', () => {
    expect(buildCycles([
      focus(0, 25, true),
    ], [
      rest(25, 32),
    ])).toEqual([
      { index: 1, startMinute: 0, endMinute: 25 },
    ]);
  });

  it('does not invent completions from long partial work or wall time across pauses', () => {
    expect(buildCycles([focus(0, 10), focus(70, 75, true), focus(80, 120)], [])).toEqual([
      { index: 1, startMinute: 0, endMinute: 75 },
    ]);
  });

  it('does not attach grace or manual focus to the next numbered pomo', () => {
    expect(buildSessionClockCycleOverlayWindows({
      focusWindows: [
        focus(0, 25, true),
        { ...focus(25, 60), isPomodoroWork: false },
        focus(65, 90, true),
        { ...focus(90, 120), isPomodoroWork: false },
      ],
      breakWindows: [], sessionStartMs: atMinute(0), sessionEndMs: atMinute(120),
    })).toEqual([
      { index: 1, startMs: atMinute(0), endMs: atMinute(25) },
      { index: 2, startMs: atMinute(65), endMs: atMinute(90) },
    ]);
  });

  it('does not count duplicate completions or completions outside the session', () => {
    expect(buildCycles([
      focus(0, 25, true), focus(0, 25, true), focus(30, 55, true),
    ], [], 40)).toEqual([{ index: 1, startMinute: 0, endMinute: 25 }]);
  });

  it('numbers completed mini-pomodoros once each using their recorded boundaries', () => {
    expect(buildCycles([focus(0, 5), focus(5, 15, true, true), focus(18, 33, true, true)], [])).toEqual([
      { index: 1, startMinute: 0, endMinute: 15 },
      { index: 2, startMinute: 18, endMinute: 33 },
    ]);
  });
});
