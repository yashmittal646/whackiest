import { dayKey } from "./time.ts";
import type { Activity } from "./activity.ts";
import { BROWSERS } from "./desktop.ts";
import { appName } from "./nudgetext.ts";
/**
 * "I'm on a break": for a time you choose there are no nudges or camera checks, and time-wasters don't count, on any of
 * your devices (the list travels in their live notes). Games keep their own rules. Kotlin: Breaks.kt.
 */
export type Break = [from: number, until: number];
/** Longer breaks, chosen in the apps. A nudge offers 1 to BREAK_PICK_MAX minutes on a wheel. */
export const BREAK_CHOICES = [30, 60, 90, 120];
export const BREAK_PICK_MAX = 30;
/** Breaks a day, in all. Without a ceiling, "on a break" would switch Mirror off. */
export const BREAK_DAY_MS = 120 * 60000;
/** Kept long enough for the phone's recount of the last three days. */
const KEEP_MS = 4 * 86400000;

/** When the current break ends, or 0 when you aren't on one. */
export const breakUntil = (all: Break[], now: number): number => Math.max(0, ...all.filter(([a, b]) => a <= now && now < b).map(([, b]) => b));
/** Minutes of break left today. */
export const breakLeft = (all: Break[], now: number): number => Math.max(0, Math.floor((BREAK_DAY_MS - all.filter(([a]) => dayKey(a) === dayKey(now)).reduce((n, [a, b]) => n + b - a, 0)) / 60000));
/** The longest break a nudge's wheel offers: 30 minutes, or whatever is left today (0: none, so no break button). */
export const breakOffer = (all: Break[], now: number): number => Math.min(BREAK_PICK_MAX, breakLeft(all, now));
export function startBreak(all: Break[], min: number, now: number): Break[] {
  const ms = Math.min(min, BREAK_DAY_MS / 60000, breakLeft(all, now)) * 60000;
  return breakUntil(all, now) || !(ms > 0) ? all : [...all, [now, now + ms]];
}
export const endBreak = (all: Break[], now: number): Break[] => all.map(([a, b]) => [a, a <= now && now < b ? now : b]);
/** Your breaks on every device. One ended early anywhere is ended everywhere. */
export function mergeBreaks(mine: Break[], theirs: Break[], now: number): Break[] {
  const by = new Map<number, number>();
  for (const [a, b] of [...mine, ...theirs]) if (b > now - KEEP_MS) by.set(a, Math.min(b, by.get(a) ?? b));
  return [...by].sort((x, y) => x[0] - y[0]).slice(-30);
}
/** A break ends once no device has had a time-waster in front for 2 minutes: closing it and coming back later is a new visit, not the same break. */
export const BREAK_AWAY_MS = 2 * 60000;
/** Other devices' live notes come up to a heartbeat or so late, so their last time-waster counts this much longer. */
export const NOTE_LATE_MS = 3 * 60000;
/**
 * True when the break on now should end. Ask only while this device is in use (screen on, you at the computer).
 * `mine`: when this device last had a time-waster in front; `theirs`: the same from your other devices' live notes.
 * Kotlin: Breaks.away.
 */
export function breakAway(all: Break[], mine: number, theirs: number[], now: number): boolean {
  const on = all.find(([a, b]) => a <= now && now < b);
  return !!on && now - Math.max(on[0], mine, ...theirs.map((t) => t + NOTE_LATE_MS)) >= BREAK_AWAY_MS;
}
/** Anything but study, while you're on a break. */
export const asBreak = (a: Activity): Activity => (a.kind === "study" ? a : { category: "neutral", kind: "other", label: "On a break" });
export const breakOver = { title: "Break's over", text: "Hope that helped. Time-wasters count again from now." };

/** A film or series starts a break of this length at once, with no wheel. */
export const STREAM_BREAK_MIN = 60;
export const breakNow = (all: Break[], now: number): number => Math.min(STREAM_BREAK_MIN, breakLeft(all, now));
/** When a break runs out, the one app or site in front is locked this long. Local to the device, never synced. Kotlin: Breaks.kt. */
export const LOCK_MS = 25 * 60000;
export interface Lock { key: string; until: number }
export const lockFor = (key: string, now: number): Lock => ({ key, until: now + LOCK_MS });
export const isLocked = (l: Lock | null | undefined, key: string, now: number): boolean => !!l && l.key === key && now < l.until;
/** Windows: a browser is minimised (closing it would end every tab), anything else is closed. */
export const lockAction = (exe: string): "min" | "close" => (BROWSERS[exe.toLowerCase()] ? "min" : "close");
const hhmm = (t: number) => `${String(new Date(t).getHours()).padStart(2, "0")}:${String(new Date(t).getMinutes()).padStart(2, "0")}`;
export const lockText = (name: string, until: number, shut = "closed") => ({ title: "Break's over", text: `${appName(name)} is ${shut} until ${hhmm(until)}. Time-wasters count again from now.` });
export const lockedText = (name: string, until: number) => ({ title: "Still locked", text: `${appName(name)} opens again at ${hhmm(until)}.` });
