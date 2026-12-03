import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PHASE_COLORS } from '../utils/phaseSettings.js';
import { getMutedSurfaceColor } from '../utils/palette';

const context = vi.hoisted(() => ({ value: {} as any }));
vi.mock('../context/TimerContext', () => ({ useTimer: () => context.value }));
import Tasks from './Tasks';
import TimerDisplay from './TimerDisplay';

beforeEach(() => {
  context.value = {
    settings: {
      timerPreset: 'classic', workDuration: 1500, shortBreakDuration: 300,
      longBreakDuration: 900, longBreakInterval: 4, twoInARowMode: false,
      miniPomoAutoStartBlock: 1, miniPomoAutoStartSoundEnabled: true,
      disableBlur: true, themeMode: 'dark', phasesEnabled: true, phaseColors: DEFAULT_PHASE_COLORS,
    },
    tasks: [], categories: [], logs: [], pomodoroCount: 4, workTime: 1500, breakTime: 300,
    activeMode: 'work', isIdle: false, timerStarted: true, graceOpen: false, graceContext: null,
    allPauseActive: false, focusFlipPauseActive: false, activeTask: null, activeColor: undefined,
    focusPhase: { number: 2, color: DEFAULT_PHASE_COLORS[1] },
    sessionStartTime: new Date().toISOString(), showCompletedTasks: false,
    focusTimerDisplayOffsetSeconds: 0,
  };
});

describe('Phases rendering', () => {
  it('places the phase above Time Finished using the existing counter number style', () => {
    const html = renderToStaticMarkup(<Tasks />);
    expect(html).toContain('aria-label="Phase 2"');
    expect(html.indexOf('aria-label="Phase 2"')).toBeLessThan(html.indexOf('time finished'));
    expect(html).toContain('font-mono font-bold text-white/80">2</span>');
  });

  it('omits the indicator when the feature is disabled', () => {
    context.value.focusPhase = null;
    context.value.settings.phasesEnabled = false;
    expect(renderToStaticMarkup(<Tasks />)).not.toContain('aria-label="Phase');
  });

  it.each(['classic', 'focus'])('keeps the selected task color on the %s focus timer', timerPreset => {
    context.value.settings.timerPreset = timerPreset;
    context.value.activeTask = { name: 'Selected task', color: '#112233' };
    context.value.activeColor = '#112233';
    const html = renderToStaticMarkup(<TimerDisplay />);
    expect(html).toContain(`background-color:${getMutedSurfaceColor('#112233')}`);
  });

  it('uses the phase color on the focus timer when no task is selected', () => {
    expect(renderToStaticMarkup(<TimerDisplay />)).toContain(`background-color:${getMutedSurfaceColor(DEFAULT_PHASE_COLORS[1])}`);
  });
});
