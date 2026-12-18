// Sends noted by key, oldest forgotten first: the lines the app's own window and typed sends proved (own-window-sends.ts, typed-sends.ts).
export interface RecentSends {
  note(sendId: string): void;
  has(sendId: string | undefined): boolean;
}

export function createRecentSends(limit = 500): RecentSends {
  const ids = new Set<string>();
  return {
    note(sendId) {
      ids.delete(sendId);
      ids.add(sendId);
      for (const oldest of ids) {
        if (ids.size <= limit) break;
        ids.delete(oldest);
      }
    },
    has: (sendId) => sendId !== undefined && ids.has(sendId),
  };
}
