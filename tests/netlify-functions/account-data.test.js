import { beforeEach, describe, expect, it, vi } from 'vitest';

const stores = new Map();

const getStoreState = (name) => {
  if (!stores.has(name)) {
    stores.set(name, new Map());
  }
  return stores.get(name);
};

const clone = (value) => structuredClone(value);

vi.mock('@netlify/blobs', () => ({
  getStore: vi.fn((name) => {
    const state = getStoreState(name);

    return {
      async get(key, options = {}) {
        if (!state.has(key)) return null;
        const value = clone(state.get(key));
        if (options?.type === 'json') return value;
        return JSON.stringify(value);
      },
      async setJSON(key, value) {
        state.set(key, clone(value));
      },
      async delete(key) {
        state.delete(key);
      },
    };
  }),
}));

const accountDataHandler = (await import('../../netlify/functions/account-data.js')).default;
const {
  buildDefaultAccountData,
  createSession,
  createUser,
  getAccountData,
  getUserByUsername,
  saveAccountData,
} = await import('../../netlify/functions/_lib/account-store.js');

const makeAuthedRequest = (token, method, body) => new Request('https://example.test/account-data', {
  method,
  headers: {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  },
  body: body ? JSON.stringify(body) : undefined,
});

describe('account-data function', () => {
  beforeEach(() => {
    stores.clear();
  });

  it('keeps Phases opt-in and retains chosen colors across account and legacy-client saves', async () => {
    const user = await createUser('PhaseUser', 'password123');
    const token = await createSession(user);
    const initial = buildDefaultAccountData(user);
    expect(initial.settings.phasesEnabled).toBe(false);
    await saveAccountData(user.id, initial);
    const phaseColors = ['#112233', '#445566', '#778899', '#AABBCC'];
    const save = await accountDataHandler(makeAuthedRequest(token, 'PUT', { accountData: {
      ...initial, settings: { ...initial.settings, phasesEnabled: true, phaseColors },
    } }));
    expect(save.status).toBe(200);
    const reloaded = await (await accountDataHandler(makeAuthedRequest(token, 'GET'))).json();
    expect(reloaded.accountData.settings).toMatchObject({ phasesEnabled: true, phaseColors });
    const { phasesEnabled, phaseColors: ignored, ...legacySettings } = reloaded.accountData.settings;
    const legacySave = await accountDataHandler(makeAuthedRequest(token, 'PUT', { accountData: {
      ...reloaded.accountData, settings: legacySettings,
    } }));
    expect(legacySave.status).toBe(200);
    const result = await legacySave.json();
    expect(result.accountData.settings).toMatchObject({ phasesEnabled: true, phaseColors });
    const disable = await accountDataHandler(makeAuthedRequest(token, 'PUT', { accountData: {
      ...result.accountData, settings: { ...result.accountData.settings, phasesEnabled: false },
    } }));
    expect(disable.status).toBe(200);
    expect((await disable.json()).accountData.settings).toMatchObject({ phasesEnabled: false, phaseColors });
  });

  it('round-trips internal timing evidence and preserves it across older-client saves', async () => {
    const user = await createUser('AuditUser', 'password123');
    const token = await createSession(user);
    const initial = buildDefaultAccountData(user);
    await saveAccountData(user.id, initial);
    const startMs = Date.parse('2026-12-03T09:00:00Z');
    const timing = {
      version: 1, diagnosticId: 'tab:1', recordedAtMs: startMs + 1500000,
      phaseStartedAtMs: startMs, phaseStartRemainingSeconds: 1500,
      expectedEndMs: startMs + 1500000, workDurationSeconds: 1500, timerPreset: 'classic',
    };
    const log = {
      type: 'work', start: new Date(startMs).toISOString(), end: new Date(startMs + 1500000).toISOString(),
      duration: 1500, reason: 'Pomodoro Complete', timing,
    };
    const diagnostic = {
      version: 1, id: 'tab:1', kind: 'activity', atMs: startMs + 1500000, buildId: 'test-build',
      monotonicMs: 1500000, sessionStartMs: startMs, timerPreset: 'classic', workDurationSeconds: 1500,
      pomodoroCount: 1,
      runtime: {
        version: 2, sourceTabId: 'tab', phase: 'running-work', updatedAtMs: startMs,
        phaseStartedAtMs: startMs, phaseStartWorkTime: 1500, phaseStartBreakTime: 0,
        phaseStartAllPauseTime: 0, phaseStartGraceTotal: 0, activityStartIso: log.start,
      },
    };
    const saved = await accountDataHandler(makeAuthedRequest(token, 'PUT', {
      accountData: { ...initial, logs: [log], timerDiagnostics: [diagnostic] },
    }));
    expect(saved.status).toBe(200);
    const reloaded = await (await accountDataHandler(makeAuthedRequest(token, 'GET'))).json();
    expect(reloaded.accountData.timerDiagnostics).toMatchObject([diagnostic]);
    expect(reloaded.accountData.logs[0].timing).toEqual(timing);
    expect(reloaded.user.lifetimeStats.totalPomos).toBe(1);

    const { timerDiagnostics, ...legacyPayload } = reloaded.accountData;
    const { timing: ignored, ...legacyLog } = log;
    const legacySave = await accountDataHandler(makeAuthedRequest(token, 'PUT', {
      accountData: { ...legacyPayload, logs: [legacyLog] },
    }));
    expect(legacySave.status).toBe(200);
    const legacyResult = await legacySave.json();
    expect(legacyResult.accountData.timerDiagnostics).toMatchObject([diagnostic]);
    expect(legacyResult.accountData.logs[0].timing).toEqual(timing);
    const removed = await accountDataHandler(makeAuthedRequest(token, 'PUT', {
      accountData: { ...legacyResult.accountData, logs: [] },
    }));
    expect(removed.status).toBe(200);
    expect((await removed.json()).accountData.logs).toEqual([]);
  });

  it('recomputes stats server-side and increments revisions on save', async () => {
    const user = await createUser('Alice', 'password123');
    const publicUser = {
      username: user.username,
      joinedAt: user.joinedAt,
      lifetimeStats: user.lifetimeStats,
    };
    const existing = buildDefaultAccountData(publicUser);
    await saveAccountData(user.id, existing);

    const token = await createSession(user);
    const response = await accountDataHandler(makeAuthedRequest(token, 'PUT', {
      accountData: {
        ...existing,
        revision: existing.revision,
        userName: 'Focus Squad',
        pastSessions: [
          {
            id: 'session-1',
            startTime: '2026-03-05T10:00:00.000Z',
            endTime: '2026-03-05T10:25:00.000Z',
            stats: {
              totalWorkMinutes: 25,
              totalBreakMinutes: 5,
              pomosCompleted: 1,
              tasksCompleted: 0,
              categoryStats: {},
            },
          },
        ],
        logs: [],
        user: {
          username: user.username,
          joinedAt: user.joinedAt,
          lifetimeStats: {
            totalFocusHours: 999,
            totalSessions: 999,
            totalPomos: 999,
            activeDays: 999,
            currentStreak: 999,
            bestStreak: 999,
            lastActiveDate: '2099-01-01',
            categoryBreakdown: { fake: 999 },
          },
        },
      },
    }));

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.accountData).toMatchObject({
      revision: 2,
      userName: 'Focus Squad',
    });
    expect(payload.user.lifetimeStats).toMatchObject({
      totalFocusHours: 25 / 60,
      totalSessionHours: 30 / 60,
      totalSessions: 1,
      totalPomos: 1,
    });

    const storedAccount = await getAccountData(user.id);
    expect(storedAccount.revision).toBe(2);

    const storedUser = await getUserByUsername('alice');
    expect(storedUser.lifetimeStats).toMatchObject({
      totalFocusHours: 25 / 60,
      totalSessionHours: 30 / 60,
      totalSessions: 1,
      totalPomos: 1,
    });
  });

  it('rejects stale writes with the latest authoritative payload', async () => {
    const user = await createUser('Bob', 'password123');
    const publicUser = {
      username: user.username,
      joinedAt: user.joinedAt,
      lifetimeStats: user.lifetimeStats,
    };
    const existing = buildDefaultAccountData(publicUser);
    await saveAccountData(user.id, existing);

    const token = await createSession(user);
    const response = await accountDataHandler(makeAuthedRequest(token, 'PUT', {
      accountData: {
        ...existing,
        revision: 0,
        userName: 'Stale Client',
      },
    }));

    expect(response.status).toBe(409);
    const payload = await response.json();
    expect(payload).toMatchObject({
      conflict: true,
      accountData: {
        revision: 1,
        userName: user.username,
      },
    });
  });

  it('rebuilds pomodoro totals from synced work logs when no session summary exists yet', async () => {
    const user = await createUser('Dana', 'password123');
    const publicUser = {
      username: user.username,
      joinedAt: user.joinedAt,
      lifetimeStats: user.lifetimeStats,
    };
    const existing = buildDefaultAccountData(publicUser);
    await saveAccountData(user.id, existing);

    const token = await createSession(user);
    const response = await accountDataHandler(makeAuthedRequest(token, 'PUT', {
      accountData: {
        ...existing,
        revision: existing.revision,
        pastSessions: [],
        logs: [
          {
            type: 'work',
            start: '2026-03-12T09:00:00.000Z',
            end: '2026-03-12T09:25:00.000Z',
            duration: 1500,
            reason: 'Pomodoro Complete',
            task: null,
            color: undefined,
            categoryId: null,
          },
        ],
      },
    }));

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.user.lifetimeStats).toMatchObject({
      totalFocusHours: 25 / 60,
      totalSessionHours: 25 / 60,
      totalSessions: 0,
      totalPomos: 1,
    });

    const storedUser = await getUserByUsername('dana');
    expect(storedUser.lifetimeStats).toMatchObject({
      totalPomos: 1,
    });
  });
});
