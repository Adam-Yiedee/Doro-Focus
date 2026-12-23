type PayloadLike = {
  updatedAt?: string;
};

const normalizeUsername = (value: string | null | undefined) => (
  typeof value === 'string' ? value.trim().toLowerCase() : ''
);

export const selectLocalPayloadForAccountSync = <T extends PayloadLike>(
  options: {
    activeUsername?: string | null;
    targetUsername?: string | null;
    livePayload?: T | null;
    cachedPayload?: T | null;
  },
): T | null => {
  const activeUsername = normalizeUsername(options.activeUsername);
  const targetUsername = normalizeUsername(options.targetUsername);

  if (options.livePayload && activeUsername && activeUsername === targetUsername) {
    return options.livePayload;
  }

  if (options.cachedPayload) {
    return options.cachedPayload;
  }

  return options.livePayload ?? null;
};

/**
 * How old the account data on this device is, compared with the cloud.
 * `lastApplied` is what this tab last took over from the cloud. A refresh only runs when nothing waits to be saved,
 * so the data is exactly that old, however often a running timer has rewritten the cache since.
 */
export const getStableLocalUpdatedAtForAccountRefresh = (
  cachedPayload?: PayloadLike | null,
  remotePayload?: PayloadLike | null,
  lastApplied?: PayloadLike | null,
): string | undefined => {
  if (typeof lastApplied?.updatedAt === 'string') return lastApplied.updatedAt;
  if (typeof cachedPayload?.updatedAt === 'string') return cachedPayload.updatedAt;
  if (typeof remotePayload?.updatedAt === 'string') return remotePayload.updatedAt;
  return undefined;
};

export const shouldApplyAccountSyncSnapshot = (
  syncVersionAtStart: number,
  currentSyncVersion: number,
): boolean => currentSyncVersion === syncVersionAtStart;
