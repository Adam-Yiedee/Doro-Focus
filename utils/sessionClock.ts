export type SessionClockFocusWindowInput = {
  segmentStartMs: number;
  segmentEndMs: number;
  reasonCompletionWeight?: number;
  isMiniPomo?: boolean;
  isPomodoroWork?: boolean;
  resetsPomodoro?: boolean;
};

export type SessionClockBreakWindowInput = {
  segmentStartMs: number;
  segmentEndMs: number;
};

export type SessionClockCycleOverlayWindow = {
  index: number;
  startMs: number;
  endMs: number;
};

const isFiniteRange = (startMs: number, endMs: number) => (
  Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
);

export const buildSessionClockCycleOverlayWindows = ({
  focusWindows,
  sessionStartMs,
  sessionEndMs,
}: {
  focusWindows: SessionClockFocusWindowInput[];
  breakWindows: SessionClockBreakWindowInput[];
  sessionStartMs: number;
  sessionEndMs: number;
}): SessionClockCycleOverlayWindow[] => {
  if (!isFiniteRange(sessionStartMs, sessionEndMs)) return [];

  const events = focusWindows
    .filter((window) => window.isPomodoroWork !== false)
    .filter((window) => isFiniteRange(window.segmentStartMs, window.segmentEndMs))
    .map((event) => ({
      ...event,
      // A clipped unfinished fragment must not create another completion.
      reasonCompletionWeight: event.segmentEndMs > sessionEndMs ? 0 : event.reasonCompletionWeight,
      segmentStartMs: Math.max(sessionStartMs, event.segmentStartMs),
      segmentEndMs: Math.min(sessionEndMs, event.segmentEndMs),
    }))
    .filter((event) => isFiniteRange(event.segmentStartMs, event.segmentEndMs))
    .sort((left, right) => (
      left.segmentStartMs - right.segmentStartMs
      || left.segmentEndMs - right.segmentEndMs
    ));

  const overlays: SessionClockCycleOverlayWindow[] = [];
  let currentCycleStartMs: number | null = null;
  let lastCompletionEndMs = -Infinity;

  const completeCycle = (startMs: number, endMs: number) => {
    const clippedStartMs = Math.max(sessionStartMs, startMs);
    const clippedEndMs = Math.min(sessionEndMs, endMs);
    if (!isFiniteRange(clippedStartMs, clippedEndMs)) return null;

    const cycle: SessionClockCycleOverlayWindow = {
      index: overlays.length + 1,
      startMs: clippedStartMs,
      endMs: clippedEndMs,
    };
    overlays.push(cycle);
    return cycle;
  };

  events.forEach((event) => {
    if (event.segmentEndMs <= lastCompletionEndMs) return;

    if (currentCycleStartMs === null) {
      currentCycleStartMs = Math.max(lastCompletionEndMs, event.segmentStartMs);
    }

    if ((event.reasonCompletionWeight || 0) > 0) {
      completeCycle(currentCycleStartMs, event.segmentEndMs);
      lastCompletionEndMs = event.segmentEndMs;
      currentCycleStartMs = null;
    }
    if (event.resetsPomodoro) currentCycleStartMs = null;
  });

  return overlays;
};
