import LINES from "../nudge-lines.json" with { type: "json" };

/**
 * What Mirror knows when it nudges, from your own data. Anything unknown is left out, and lines that need it aren't
 * used. The phone builds the same message in Kotlin (NudgeText.kt) from the same nudge-lines.json, checked by
 * nudge-vectors.json.
 */
export interface NudgeFacts {
  app: string;
  /** Minutes in a row on this time-waster so far. */
  minutesHere?: number | null;
  /** Minutes on time-wasters today. */
  wasteToday?: number | null;
  /** What you were studying before (a short name, like "your lecture on YouTube"), how long, and how long ago. */
  studyLabel?: string | null;
  studyMin?: number | null;
  studyAgoMin?: number | null;
  /** Your daily doom-scrolling limit, and how much of it is used today. */
  limit?: number | null;
  usedToday?: number | null;
  /** Local time, and last night's sleep. */
  hour: number;
  minute: number;
  sleepMin?: number | null;
  /** What your other devices were doing ("Your laptop was on a lecture 2 minutes ago."). */
  elsewhere?: string | null;
  /** What has worked for you: per line id, [times shown, times it sent you back to study within 3 minutes]. */
  stats?: Record<string, [number, number]> | null;
  /** Tough love: also use the blunt lines. Older setting; `voice` wins when given. */
  blunt?: boolean;
  /** The nudge voice: plain, blunt (tough love) or friend (casual Hinglish). */
  voice?: Voice;
  /** How many nudges today so far: rotates the wording. */
  nudgesToday?: number | null;
}
/** The shared line list, also handed to the phone's watcher. */
export const NUDGE_LINES = LINES;
/** How nudges speak, chosen in each app's settings. */
export type Voice = "plain" | "blunt" | "friend";
export const VOICES: [Voice, string][] = [["plain", "Plain"], ["blunt", "Tough love"], ["friend", "Friend (Hinglish)"]];
/** A saved voice: before voices, the tough-love switch decided; a voice no longer offered (shayari, removed 2026-12-14) is plain. */
export const voiceOf = (saved: unknown, blunt?: unknown): Voice =>
  saved === undefined || saved === null ? (blunt === false ? "plain" : "blunt") : VOICES.some(([v]) => v === saved) ? (saved as Voice) : "plain";
interface Line { id: string; tone?: string; needs: Record<string, number>; title: string; text: string }

/** Descriptions ("A film or show", "YouTube: entertainment") are not names: a nudge says "this" for them. Kotlin: NudgeText.appName. */
export const appName = (label: string): string => (!label || /^(A film or show|Looks like entertainment|YouTube: |Browsing YouTube|A video |Watching a video|Shopping)/.test(label) ? "this" : label.replace(/ \(your rule\)$/, ""));
const hm = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);

/** The derived values a line can use, as text, or null when unknown. */
export function nudgeFields(f: NudgeFacts): Record<string, string | number | null> {
  const late = f.hour >= 23 || f.hour < 4;
  const left = f.limit != null && f.usedToday != null && f.usedToday <= f.limit && f.limit - f.usedToday <= 15 ? f.limit - f.usedToday : null;
  const over = f.limit != null && f.usedToday != null && f.usedToday > f.limit ? f.usedToday - f.limit : null;
  const ago = f.studyAgoMin == null ? null : f.studyAgoMin < 2 ? "a moment ago" : `${f.studyAgoMin} minutes ago`;
  return {
    app: appName(f.app), minutesHere: f.minutesHere ?? null, wasteToday: f.wasteToday ?? null,
    studyLabel: f.studyLabel || null, studyMin: f.studyLabel ? f.studyMin ?? null : null, studyAgo: f.studyLabel ? ago : null,
    limit: f.limit ?? null, usedToday: f.usedToday ?? null, left, over,
    late: late ? 1 : null, clock: `${String(f.hour).padStart(2, "0")}:${String(f.minute).padStart(2, "0")}`,
    sleepMin: f.sleepMin ?? null, sleep: f.sleepMin != null ? hm(f.sleepMin) : null,
    elsewhere: f.elsewhere || null, lectures: f.wasteToday != null ? (f.wasteToday >= 75 ? `as long as ${Math.round(f.wasteToday / 45)} lectures` : "as long as a lecture") : null,
  };
}

/**
 * The nudge, from the strongest line your data supports. The first nudge of the day gets the strongest line; later
 * ones rotate among the top three, so the words change.
 */
export function nudgeText(f: NudgeFacts): { title: string; text: string; id: string } {
  const v = nudgeFields(f);
  const voice = f.voice ?? (f.blunt ? "blunt" : "plain");
  const all = (LINES.lines as Line[]).filter((l) => (!l.tone || l.tone === voice) && Object.entries(l.needs).every(([k, min]) => {
    const x = v[k];
    return x !== null && x !== undefined && (typeof x !== "number" || x >= min);
  }));
  // Tough love mixes in with the plain lines; a friend speaks in their own words whenever one fits.
  // Their catch-all line ("Ek second ruk") has no facts, so it comes last: a line that uses your data beats it.
  const spec = all.filter((l) => Object.keys(l.needs).length), own = spec.filter((l) => l.tone === "friend");
  const fits = voice !== "friend" ? all : own.length ? own : spec.length ? spec : all.filter((l) => l.tone === "friend");
  // Lines that have sent you back to study rank higher. Each starts as an even bet, (worked + 1) / (shown + 2), so new
  // ones still get tried; the original strength order is a small tie-break.
  const rate = (l: Line, i: number) => { const [shown, worked] = f.stats?.[l.id] ?? [0, 0]; return (worked + 1) / (shown + 2) + (0.05 * (fits.length - i)) / fits.length; };
  const ranked = f.stats ? fits.map((l, i) => ({ l, r: rate(l, i) })).sort((a, b) => b.r - a.r).map((x) => x.l) : fits;
  const pick = ranked[(f.nudgesToday ?? 0) % Math.min(3, ranked.length)]!;
  // Sentences start with a capital even when they start with a filled-in name ("your lecture…").
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? "")).replace(/\b1 minutes\b/g, "1 minute").replace(/(^|[.?!] )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
  return { title: fill(pick.title), text: fill(pick.text), id: pick.id };
}

/** How a study activity is named in a nudge: "Learning on YouTube (Education)" becomes "your lecture on YouTube". */
export function studyPhrase(label: string): string {
  if (/^Learning on YouTube/.test(label)) return "your lecture on YouTube";
  if (label === "Reading a PDF") return "your PDF";
  if (label === "Watching a lecture file") return "your lecture video";
  if (label === "A course or study page") return "your course";
  if (label === "Reading study material" || label === "A study video") return "what you were reading";
  const m = /^Studying: (.+)$/.exec(label);
  return m ? m[1]! : label || "your work";
}

/** Adds one nudge (and later, whether it worked) to the per-line record. */
export function noteLine(stats: Record<string, [number, number]>, id: string, worked: boolean): Record<string, [number, number]> {
  const [shown, w] = stats[id] ?? [0, 0];
  return { ...stats, [id]: worked ? [shown, w + 1] : [shown + 1, w] };
}

// ---- Praise: the other half of tough love --------------------------------------------------------------
/** At most this many praise notes a day, so they stay worth something. */
export const PRAISE_PER_DAY = 2;
/** You left a time-waster for study on your own, without a nudge. */
export const praiseText = (app: string, minutes: number) => ({ title: "Nice. You did that yourself.", text: `You left ${appName(app)} after ${minutes} minute${minutes === 1 ? "" : "s"} and went back to work, no nudge needed. That's the whole habit.` });
/** Days in a row within your limit, up to yesterday. */
export const streakText = (days: number) => ({ title: `${days} day${days === 1 ? "" : "s"} in a row`, text: `${days === 1 ? "Yesterday you stayed" : `You've stayed`} within your daily limit. Keep it going today.` });
/** Whether a praise note fits today; returns the count to keep. */
export function praiseBudget(p: { day: string; count: number } | null | undefined, today: string): { ok: boolean; next: { day: string; count: number } } {
  const count = p?.day === today ? p.count : 0;
  return count >= PRAISE_PER_DAY ? { ok: false, next: { day: today, count } } : { ok: true, next: { day: today, count: count + 1 } };
}
