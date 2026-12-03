import type { LogEntry, TimerSettings } from '../types';
import { normalizePhaseSettings } from './phaseSettings.js';
import { getSessionPomodoroCompletionStats } from './sessionStats';
import { getStandardPomodoroCountForTimer } from './pomodoroAccounting';
import { DEFAULT_BREAK_SURFACE, DEFAULT_WORK_SURFACE, getMutedSurfaceColor } from './palette';

export interface FocusPhase {
  number: number;
  color: string;
}

export const getFocusPhase = ({
  settings, pomodoroCount, logs = [], sessionStartTime,
}: {
  settings: Pick<TimerSettings, 'phasesEnabled' | 'phaseColors' | 'timerPreset'>;
  pomodoroCount: number;
  logs?: LogEntry[];
  sessionStartTime?: string | null;
}): FocusPhase | null => {
  const phaseSettings = normalizePhaseSettings(settings);
  if (!phaseSettings.phasesEnabled) return null;
  const completionStats = getSessionPomodoroCompletionStats(logs, sessionStartTime);
  // Logged units retain their original preset across mode changes. A restored
  // timer or timer-only group sync may also have completions absent locally.
  const timerCount = Number.isFinite(pomodoroCount) ? Math.max(0, Math.floor(pomodoroCount)) : 0;
  const unloggedCount = Math.max(0, timerCount - completionStats.completedLogs);
  const completed = completionStats.standardPomosCompleted
    + getStandardPomodoroCountForTimer(unloggedCount, settings);
  const index = Math.floor(completed / 4);
  return { number: index + 1, color: phaseSettings.phaseColors[index % 4] };
};

export const getPhaseFocusColor = (
  phase: FocusPhase | null,
  hasSelectedTask: boolean,
  taskColor?: string,
) => phase ? (hasSelectedTask ? taskColor : phase.color) : undefined;

export const getPhaseBackgroundSurface = (
  activeMode: 'work' | 'break',
  activeColor: string | undefined,
  phase: FocusPhase | null,
) => activeMode === 'break'
  ? getMutedSurfaceColor(DEFAULT_BREAK_SURFACE, DEFAULT_BREAK_SURFACE)
  : getMutedSurfaceColor(phase?.color || activeColor, DEFAULT_WORK_SURFACE);
