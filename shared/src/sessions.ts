import { spec } from "./score.ts";

/**
 * Apps you give your full attention to, like games, get a different deal from feeds: Mirror asks first how long you
 * want, stays completely quiet until then (no nudges of any kind), and when the time is up covers the app with
 * "Close it" or one "5 more minutes". Then every game is locked for an hour (one session covers all games).
 * Streaming (Netflix and the like) keeps ordinary nudges, but "I'm here on purpose" lasts an hour, not 20 minutes.
 */
export const SESSION_CHOICES = [15, 30, 60, 120] as const;
export const EXTRA_MIN = 5;
/** After time is up, every game is locked for this long. Kotlin: Games.kt. */
export const COOL_MS = 60 * 60000;
/** "5 more minutes" is offered this long after the time is up. */
export const MORE_MS = 5 * 60000;
export const STREAM_INTENT_MIN = 60;

export interface PlaySession { app: string; start: number; until: number; extended: boolean }
export type Phase = "ask" | "play" | "timeup";

/** The session that counts, whichever game it was for: switching games doesn't buy more time. */
export const lastPlay = (plays: Record<string, PlaySession> | undefined): PlaySession | null => Object.values(plays ?? {}).sort((a, b) => b.until - a.until)[0] ?? null;
/** What to do when a game is in front: ask how long, stay quiet, or say time's up. */
export function phase(s: PlaySession | null, now: number): Phase {
  if (!s) return "ask";
  if (now < s.until) return "play";
  if (now < s.until + COOL_MS) return "timeup";
  return "ask";
}
export const startSession = (app: string, minutes: number, now: number): PlaySession => ({ app, start: now, until: now + minutes * 60000, extended: false });
export const canExtend = (s: PlaySession, now: number): boolean => !s.extended && now - s.until < MORE_MS;
/** One "5 more minutes" per session. */
export const extend = (s: PlaySession, now: number): PlaySession => (s.extended ? s : { ...s, until: Math.max(s.until, now) + EXTRA_MIN * 60000, extended: true });

/** How long "I'm here on purpose" keeps scrolling nudges away: an hour for streaming, otherwise the usual. */
export const intentMinutes = (streaming: boolean): number => (streaming ? STREAM_INTENT_MIN : spec.nudge.intentMin);

/** The question and the "time's up" message, worded the same on every device. */
export const askText = (app: string) => ({ title: `Playing ${app}?`, text: "How long do you want to play? Mirror won't disturb you until then, and lets you know when the time is up." });
export function timeUpText(s: PlaySession, now: number): { title: string; text: string } {
  const mins = Math.round((s.until - s.start) / 60000);
  const bd = new Date(s.until + COOL_MS), back = `${String(bd.getHours()).padStart(2, "0")}:${String(bd.getMinutes()).padStart(2, "0")}`;
  const m = `${mins} minute${mins === 1 ? "" : "s"}`;
  // The text follows the buttons: "5 more minutes" is offered exactly while canExtend. Kotlin: Games.kt.
  return canExtend(s, now)
    ? { title: "Time's up", text: `Your ${m} of ${s.app} are over. Close it now, or take 5 more minutes to finish up.` }
    : { title: "Time's up", text: `You've had your ${m} of ${s.app}. All games are locked until ${back}.` };
}
export const choiceLabel = (m: number) => (m < 60 ? `${m} min` : m === 60 ? "1 hour" : `${m / 60} hours`);

/** At most this many nudges of any kind in an hour (game questions and "time's up" don't count), so they stay worth reading. */
export const NUDGES_PER_HOUR = 3;
/** Whether one more nudge fits, given when the recent ones were shown. Returns the list to keep. */
export function nudgeBudget(times: number[], now: number): { ok: boolean; times: number[] } {
  const recent = times.filter((t) => now - t < 3600000);
  return recent.length >= NUDGES_PER_HOUR ? { ok: false, times: recent } : { ok: true, times: [...recent, now] };
}
