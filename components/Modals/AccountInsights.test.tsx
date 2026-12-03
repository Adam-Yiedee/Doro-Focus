import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LogEntry } from '../../types';
import AccountInsights from './AccountInsights';

const baseMs = new Date(2026, 10, 12, 8).getTime();
const iso = (minutes: number) => new Date(baseMs + minutes * 60_000).toISOString();
const log = (start: number, duration: number, reason: string): LogEntry => ({
  type: 'work', start: iso(start), end: iso(start + duration), duration: duration * 60, reason,
});

afterEach(() => vi.useRealTimers());

describe('AccountInsights session clock display', () => {
  it('shows one focus-time pomodoro total for mini-pomodoros', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(iso(240)));
    const html = renderToStaticMarkup(<AccountInsights
      logs={Array.from({ length: 12 }, (_, i) => log(i * 18, 15, 'Mini-Pomodoro Complete'))}
      categories={[]} joinedAt={iso(0)} accentColor="#C86D80" isLightTheme={false}
    />);
    expect(html).toContain('7.2 pomos');
    expect(html).not.toContain('12 completed');
    expect(html).not.toContain('pomos of focus');
  });

  it('keeps long working grace in focus totals without numbering extra pomodoros', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(iso(240)));
    const html = renderToStaticMarkup(<AccountInsights logs={[
      log(0, 5, 'Task/Category Switch'), log(5, 10, 'Mini-Pomodoro Complete'),
      log(15, 35, 'Grace Period (Working)'), log(50, 15, 'Mini-Pomodoro Complete'),
    ]} categories={[]} joinedAt={iso(0)} accentColor="#C86D80" isLightTheme={false} />);
    expect(html).toContain('2.6 pomos');
    expect(html).not.toContain('2 completed');
  });

  it('uses archived focus time when individual logs are unavailable', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(iso(240)));
    const html = renderToStaticMarkup(<AccountInsights logs={[]} sessions={[{
      id: 'archive', startTime: iso(0), endTime: iso(180), stats: {
        totalWorkMinutes: 150, totalBreakMinutes: 30, pomosCompleted: 6, tasksCompleted: 0,
      },
    }]} categories={[]} joinedAt={iso(0)} accentColor="#C86D80" isLightTheme={false} />);
    expect(html).toContain('6 pomos');
    expect(html).not.toContain('0 completed');
  });
});
