import type { LogEntry, TimerSettings } from '../types';
import { normalizePhaseSettings } from './phaseSettings.js';
import { getPomodoroCompletionStatsInRange } from './sessionStats';
import { DEFAULT_BREAK_SURFACE, DEFAULT_WORK_SURFACE, getMutedSurfaceColor } from './palette';

export interface FocusPhase {
  number: number;
  color: string;
}

export const getPhaseDayWindow = (nowMs: number) => {
  const start = new Date(nowMs);
  start.setHours(3, 0, 0, 0);
  if (nowMs < start.getTime()) start.setDate(start.getDate() - 1);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  end.setHours(3, 0, 0, 0);
  return { startMs: start.getTime(), endMs: end.getTime() };
};

export const getFocusPhase = ({
  settings, logs = [], nowMs = Date.now(),
}: {
  settings: Pick<TimerSettings, 'phasesEnabled' | 'phaseColors' | 'timerPreset'>;
  logs?: LogEntry[];
  nowMs?: number;
}): FocusPhase | null => {
  const phaseSettings = normalizePhaseSettings(settings);
  if (!phaseSettings.phasesEnabled) return null;
  const day = getPhaseDayWindow(nowMs);
  const completionStats = getPomodoroCompletionStatsInRange(logs, day.startMs, Math.min(day.endMs, nowMs + 1));
  const completed = completionStats.standardPomosCompleted;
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
