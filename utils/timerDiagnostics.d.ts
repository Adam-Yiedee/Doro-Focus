import type { TimerRuntimeSnapshot, TimerPreset, LogEntry } from '../types';

export interface TimerDiagnosticEvent {
  version: 1;
  id: string;
  kind: 'phase' | 'activity' | 'checkpoint' | 'restore' | 'external-sync' | 'grace-choice' | 'settings' | 'error';
  atMs: number;
  buildId: string;
  monotonicMs: number | null;
  sessionStartMs: number | null;
  timerPreset: TimerPreset;
  workDurationSeconds: number;
  pomodoroCount: number;
  lockedTimerMode?: 'work' | 'break' | null;
  graceContext?: 'afterWork' | 'afterBreak' | null;
  runtime: TimerRuntimeSnapshot;
  nextRuntime?: TimerRuntimeSnapshot;
  activity?: { type: LogEntry['type']; startMs: number; endMs: number; durationSeconds: number };
  graceChoice?: 'work' | 'break' | 'grace';
  errorCode?: 'local-save-failed' | 'account-sync-failed' | 'invalid-persisted-state';
}

export const TIMER_DIAGNOSTICS_VERSION: 1;
export const MAX_TIMER_DIAGNOSTIC_ENTRIES: number;
export const MAX_TIMER_DIAGNOSTIC_CHARS: number;
export function normalizeTimerDiagnostics(events: unknown, maxChars?: number): TimerDiagnosticEvent[];
export function mergeTimerDiagnostics(...histories: unknown[]): TimerDiagnosticEvent[];
export function attachTimerActivityTiming(entry: LogEntry, event: TimerDiagnosticEvent): LogEntry;
export function preserveTimerLogTiming(incoming: LogEntry[], previous: LogEntry[]): LogEntry[];
