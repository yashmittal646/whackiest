import { spec } from "./score.ts";

/**
 * Apps you give your full attention to, like games, get a different deal from feeds: Mirror asks first how long you
 * want, stays completely quiet until then (no nudges of any kind), and when the time is up covers the app with
 * "Close it" or one "5 more minutes". Reopening it soon after shows "Time's up" again.
 * Streaming (Netflix and the like) keeps ordinary nudges, but "I'm here on purpose" lasts an hour, not 20 minutes.
 */
export const SESSION_CHOICES = [15, 30, 60, 120] as const;
export const EXTRA_MIN = 5;
/** After time is up, reopening the app within this long shows "Time's up" again instead of asking. */
export const COOL_MS = 30 * 60000;
export const STREAM_INTENT_MIN = 60;

export interface PlaySession { app: string; start: number; until: number; extended: boolean }
export type Phase = "ask" | "play" | "timeup";

/** What to do when `app` is in front: ask how long, stay quiet, or say time's up. */
export function phase(s: PlaySession | null | undefined, app: string, now: number): Phase {
  if (!s || s.app !== app) return "ask";
  if (now < s.until) return "play";
  if (now < s.until + COOL_MS) return "timeup";
  return "ask";
}
export const startSession = (app: string, minutes: number, now: number): PlaySession => ({ app, start: now, until: now + minutes * 60000, extended: false });
/** One "5 more minutes" per session. */
export const extend = (s: PlaySession, now: number): PlaySession => (s.extended ? s : { ...s, until: Math.max(s.until, now) + EXTRA_MIN * 60000, extended: true });

/** How long "I'm here on purpose" keeps scrolling nudges away: an hour for streaming, otherwise the usual. */
export const intentMinutes = (streaming: boolean): number => (streaming ? STREAM_INTENT_MIN : spec.nudge.intentMin);

/** The question and the "time's up" message, worded the same on every device. */
export const askText = (app: string) => ({ title: `Playing ${app}?`, text: "How long do you want to play? Mirror won't disturb you until then, and lets you know when the time is up." });
export function timeUpText(app: string, s: PlaySession, now: number): { title: string; text: string } {
  const mins = Math.round((s.until - s.start) / 60000);
  const back = new Date(s.until + COOL_MS).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  return now - s.until < 60000
    ? { title: "Time's up", text: `Your ${mins} minutes of ${app} are over.${s.extended ? "" : " Close it now, or take 5 more minutes to finish up."}` }
    : { title: "Time's up", text: `You've had your ${mins} minutes of ${app}. Give it a break until ${back}.` };
}
export const choiceLabel = (m: number) => (m < 60 ? `${m} min` : m === 60 ? "1 hour" : `${m / 60} hours`);

/** At most this many nudges of any kind in an hour (game questions and "time's up" don't count), so they stay worth reading. */
export const NUDGES_PER_HOUR = 3;
/** Whether one more nudge fits, given when the recent ones were shown. Returns the list to keep. */
export function nudgeBudget(times: number[], now: number): { ok: boolean; times: number[] } {
  const recent = times.filter((t) => now - t < 3600000);
  return recent.length >= NUDGES_PER_HOUR ? { ok: false, times: recent } : { ok: true, times: [...recent, now] };
}
