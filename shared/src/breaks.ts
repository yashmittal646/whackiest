import { dayKey } from "./time.ts";
import type { Activity } from "./activity.ts";
/**
 * "I'm on a break": for a time you choose there are no nudges or camera checks, and time-wasters don't count, on any of
 * your devices (the list travels in their live notes). Games keep their own rules. Kotlin: Breaks.kt.
 */
export type Break = [from: number, until: number];
export const BREAK_CHOICES = [15, 30, 60];
/** Breaks a day, in all. Without a ceiling, "on a break" would switch Mirror off. */
export const BREAK_DAY_MS = 120 * 60000;
/** Kept long enough for the phone's recount of the last three days. */
const KEEP_MS = 4 * 86400000;

/** When the current break ends, or 0 when you aren't on one. */
export const breakUntil = (all: Break[], now: number): number => Math.max(0, ...all.filter(([a, b]) => a <= now && now < b).map(([, b]) => b));
/** Minutes of break left today. */
export const breakLeft = (all: Break[], now: number): number => Math.max(0, Math.floor((BREAK_DAY_MS - all.filter(([a]) => dayKey(a) === dayKey(now)).reduce((n, [a, b]) => n + b - a, 0)) / 60000));
export function startBreak(all: Break[], min: number, now: number): Break[] {
  const ms = Math.min(min, 60, breakLeft(all, now)) * 60000;
  return breakUntil(all, now) || !(ms > 0) ? all : [...all, [now, now + ms]];
}
export const endBreak = (all: Break[], now: number): Break[] => all.map(([a, b]) => [a, a <= now && now < b ? now : b]);
/** Your breaks on every device. One ended early anywhere is ended everywhere. */
export function mergeBreaks(mine: Break[], theirs: Break[], now: number): Break[] {
  const by = new Map<number, number>();
  for (const [a, b] of [...mine, ...theirs]) if (b > now - KEEP_MS) by.set(a, Math.min(b, by.get(a) ?? b));
  return [...by].sort((x, y) => x[0] - y[0]).slice(-30);
}
/** Anything but study, while you're on a break. */
export const asBreak = (a: Activity): Activity => (a.kind === "study" ? a : { category: "neutral", kind: "other", label: "On a break" });
export const breakOver = { title: "Break's over", text: "Hope that helped. Time-wasters count again from now." };
