import type { PhaseColors } from '../types';
export const DEFAULT_PHASE_COLORS: PhaseColors;
export function normalizePhaseSettings(value: unknown): { phasesEnabled: boolean; phaseColors: PhaseColors };
