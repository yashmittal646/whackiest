import type { Break } from "./breaks.ts";
import type { Place } from "./live.ts";
import { dayStart } from "./time.ts";

/**
 * Studying off-screen (books, notes, a class): one session shared by all your devices through live notes.
 * Each device records only its own gaps (a time-waster in front, another app for 2+ minutes, study it measured
 * itself, or the camera losing you); this one pure function turns the session, every gap and your breaks into
 * running / paused / ended and the minutes that count. The phone has a copy (OffStudy.kt), checked by
 * shared/offstudy-vectors.json.
 */
export type GapWhy = "waste" | "other" | "measured" | "away";
export type Gap = [from: number, to: number | null, why: GapWhy];
/** `auto`: started by the camera. `endedAt` = since means "Not study" (nothing counts). `okAt`: last "Still studying". */
export interface OffSession { since: number; by: Place; auto?: true; endedAt?: number; okAt?: number }
/** One device's view: `d` wrote it at `at`. */
export interface OffNote { d: Place; s: OffSession; gaps: Gap[]; at: number }
export const OFF = { otherMs: 2 * 60000, longPauseMs: 20 * 60000, firstAskMs: 90 * 60000, askEveryMs: 60 * 60000, answerMs: 10 * 60000, creditMs: 10 * 60000, staleMs: 10 * 60000, maxGaps: 40 };
export type OffEnd = "stopped" | "paused" | "unanswered" | "camera" | "day";
export interface OffState { s: OffSession; running: boolean; paused: GapWhy | "break" | null; endAt: number | null; why: OffEnd | null; min: number; askAt: number | null }

const WHYS: GapWhy[] = ["waste", "other", "measured", "away"];
const min_ = (a: number | undefined, b: number | undefined) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));
const max_ = (a: number | undefined, b: number | undefined) => (a === undefined ? b : b === undefined ? a : Math.max(a, b));

/** The newest session wins; for the same session, the earliest stop and the latest "still studying". */
export function mergeSession(a: OffSession | null, b: OffSession | null): OffSession | null {
  if (!a || !b) return a ?? b;
  if (a.since !== b.since) return a.since > b.since ? a : b;
  const endedAt = min_(a.endedAt, b.endedAt), okAt = max_(a.okAt, b.okAt);
  return { since: a.since, by: a.by, ...(a.auto || b.auto ? { auto: true as const } : {}), ...(endedAt !== undefined ? { endedAt } : {}), ...(okAt !== undefined ? { okAt } : {}) };
}

/** Opens a gap for this reason, unless one is already open. */
export const addGap = (gaps: Gap[], from: number, why: GapWhy): Gap[] => (gaps.some((g) => g[1] === null && g[2] === why) ? gaps : [...gaps, [from, null, why] as Gap].slice(-OFF.maxGaps));
/** Closes every open gap (the reason ended, or the session did). */
export const closeGaps = (gaps: Gap[], at: number): Gap[] => gaps.map((g) => (g[1] === null ? [g[0], Math.max(g[0], at), g[2]] : g));
/** Closes only the gaps for these reasons. */
export const closeGap = (gaps: Gap[], at: number, why: GapWhy): Gap[] => gaps.map((g) => (g[1] === null && g[2] === why ? [g[0], Math.max(g[0], at), g[2]] : g));

const dayEnd = (t: number) => { const d = new Date(dayStart(t)); d.setDate(d.getDate() + 1); return d.getTime(); };

export function offState(notes: OffNote[], breaks: Break[], now: number): OffState | null {
  const s = notes.reduce<OffSession | null>((a, n) => mergeSession(a, n.s), null);
  if (!s) return null;
  const mine = notes.filter((n) => n.s.since === s.since);
  // Gaps, with open ones running to now, or to 10 minutes after a device that went quiet last spoke.
  const spans: { from: number; to: number; why: GapWhy | "break"; open: boolean }[] = [];
  for (const n of mine) for (const [from, to, why] of n.gaps) {
    const end = to ?? (now - n.at > OFF.staleMs ? n.at + OFF.staleMs : now);
    if (end > from) spans.push({ from, to: end, why, open: to === null && end === now });
  }
  for (const [from, to] of breaks) if (to > s.since && from < now) spans.push({ from, to: Math.min(to, now), why: "break", open: from <= now && now < to });
  spans.sort((a, b) => a.from - b.from);
  const merge = (list: typeof spans) => {
    const out: { from: number; to: number }[] = [];
    for (const g of list) {
      const from = Math.max(g.from, s.since);
      if (g.to <= from) continue;
      const last = out.at(-1);
      if (last && from <= last.to) last.to = Math.max(last.to, g.to); else out.push({ from, to: g.to });
    }
    return out;
  };
  const merged = merge(spans);
  // Only time away from study ends a session: not a break, and not study measured on a screen.
  const long = merge(spans.filter((g) => g.why !== "break" && g.why !== "measured")).find((m) => m.to - m.from >= OFF.longPauseMs);
  // The earliest reason to end.
  const ends: [number, OffEnd][] = [[dayEnd(s.since), "day"]];
  if (s.endedAt !== undefined) ends.push([Math.max(s.since, s.endedAt), "stopped"]);
  if (long) ends.push([long.from, "paused"]);
  let askAt: number | null = null;
  if (s.auto) {
    const away = mine.flatMap((n) => n.gaps).filter((g) => g[2] === "away").sort((a, b) => a[0] - b[0])[0];
    if (away) ends.push([Math.max(s.since, away[0]), "camera"]);
    // The laptop that started it went quiet (asleep, closed): no camera, no evidence.
    const last = Math.max(s.since, ...mine.filter((n) => n.d === s.by).map((n) => n.at));
    if (now - last > OFF.staleMs) ends.push([last, "camera"]);
  } else {
    askAt = s.okAt !== undefined && s.okAt > s.since ? s.okAt + OFF.askEveryMs : s.since + OFF.firstAskMs;
    if (now >= askAt + OFF.answerMs) ends.push([askAt, "unanswered"]);
  }
  const first = ends.filter(([t]) => t <= now).sort((a, b) => a[0] - b[0])[0];
  const endAt = first ? first[0] : null, until = endAt ?? now;
  let ms = Math.max(0, until - s.since);
  for (const m of merged) ms -= Math.max(0, Math.min(m.to, until) - Math.max(m.from, s.since));
  const running = endAt === null;
  const cover = running ? spans.filter((g) => g.open || (g.from <= now && now < g.to)) : [];
  const paused = cover.length ? ([...WHYS, "break"] as const).find((w) => cover.some((g) => g.why === w)) ?? null : null;
  return { s, running, paused, endAt, why: first ? first[1] : null, min: Math.floor(Math.max(0, ms) / 60000), askAt: running ? askAt : null };
}

/** Minutes that may be added afterwards: 15-minute steps, at most 12 hours of off-screen study a day, never more than the day's time off screens and not asleep. */
export function canAdd(min: number, already: number, screenMin: number, sleepMin: number): number {
  const room = Math.min(min, 720 - already, 1440 - screenMin - sleepMin - already);
  return Math.max(0, Math.floor(room / 15) * 15);
}

/** Checks an offStudy part of a live note; anything odd is dropped. */
export function validOff(x: unknown): OffNote | null {
  const o = x as OffNote;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const places = ["browser", "desktop", "phone"];
  if (!o || typeof o !== "object" || !places.includes(o.d) || !o.s || !num(o.s.since) || !["browser", "desktop", "phone"].includes(o.s.by) || !num(o.at) || !Array.isArray(o.gaps)) return null;
  for (const k of ["endedAt", "okAt"] as const) if (o.s[k] !== undefined && !num(o.s[k])) return null;
  const gaps = o.gaps.slice(-OFF.maxGaps).filter((g): g is Gap => Array.isArray(g) && num(g[0]) && (g[1] === null || num(g[1])) && WHYS.includes(g[2]));
  return { d: o.d, s: { since: o.s.since, by: o.s.by, ...(o.s.auto === true ? { auto: true as const } : {}), ...(o.s.endedAt !== undefined ? { endedAt: o.s.endedAt } : {}), ...(o.s.okAt !== undefined ? { okAt: o.s.okAt } : {}) }, gaps, at: o.at };
}
