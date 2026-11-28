/**
 * When a device should sync: every 10 minutes normally, straight away at moments that matter (handled by
 * each app), and after failures wait 1, 2, 4, 8... up to 30 minutes so a dead network isn't hammered.
 */
export const SYNC_EVERY_MS = 10 * 60000;
export function syncDue(s: { lastSync: number; failures?: number; lastTry?: number }, now: number): boolean {
  if (!s.failures) return now - s.lastSync >= SYNC_EVERY_MS;
  return now - (s.lastTry ?? 0) >= Math.min(30, 2 ** (s.failures - 1)) * 60000;
}
