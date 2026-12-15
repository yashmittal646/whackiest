import { dayKey } from "./time.ts";
import { BREAK_DAY_MS, type Break } from "./breaks.ts";
import { validOff, type OffNote } from "./offstudy.ts";
/**
 * Live status: each device's "what I'm doing now", so the others can react. It travels encrypted in the same
 * table as daily records, one fixed slot per kind of device, and only the latest note is kept.
 */
export type Place = "browser" | "desktop" | "phone";
export type LiveKind = "study" | "waste" | "news" | "other" | "away";
export interface Live {
  live: 1;
  device: Place;
  kind: LiveKind;
  /** A kind of activity ("Instagram", "Learning on YouTube"), never a page or video title. */
  label: string;
  score: number;
  /** Minutes on time-wasters today on this device, so another device can say how long you were away. */
  wasteToday: number;
  /** Mirror on Windows is checking posture with the camera (the extension then leaves posture to it). */
  posture?: 1;
  /** When this device last nudged you about scrolling, so another device doesn't nudge at the same moment. */
  nudgedAt?: number;
  /** The day this device said your daily limit was reached, so others don't say it again. */
  limitDay?: string;
  /** Minutes studying today on this device, so each app can show your study across all devices. */
  studyToday?: number;
  /** When this device's camera last saw you at the desk (a time, nothing else), so the other laptop app keeps counting study while you read. */
  seenAt?: number;
  /** Your breaks in the last few days (start and end times), so a break on one device is a break on all. */
  breaks?: Break[];
  /** When a time-waster was last in front on this device (a time, nothing else), so a break ends only once you've left them on all. */
  wasteAt?: number;
  /** The off-screen study session this device knows, with its own pauses (offstudy.ts). */
  offStudy?: OffNote;
  at: number;
}

export const PLACES: Place[] = ["browser", "desktop", "phone"];
export const LIVE_FRESH_MS = 10 * 60000;
/** A device should republish at least this often while in use, so others know it's still current. */
export const LIVE_HEARTBEAT_MS = 2 * 60000;
const NAME: Record<Place, string> = { browser: "laptop", desktop: "computer", phone: "phone" };

/** Checks a decrypted note; anything odd is ignored rather than trusted. */
export function validLive(x: unknown): Live | null {
  const l = x as Live;
  if (!l || l.live !== 1 || !PLACES.includes(l.device) || !["study", "waste", "news", "other", "away"].includes(l.kind)) return null;
  if (typeof l.label !== "string" || l.label.length > 80 || !Number.isFinite(l.score) || !Number.isFinite(l.at) || !Number.isFinite(l.wasteToday)) return null;
  return { live: 1, device: l.device, kind: l.kind, label: l.label, score: Math.max(0, Math.min(100, Math.round(l.score))), wasteToday: Math.max(0, Math.round(l.wasteToday)), at: l.at, ...(l.posture === 1 ? { posture: 1 as const } : {}), ...(Number.isFinite(l.nudgedAt) ? { nudgedAt: l.nudgedAt } : {}), ...(typeof l.limitDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(l.limitDay) ? { limitDay: l.limitDay } : {}), ...(Number.isFinite(l.studyToday) ? { studyToday: Math.max(0, Math.round(l.studyToday!)) } : {}), ...(Number.isFinite(l.seenAt) ? { seenAt: l.seenAt } : {}), ...(Array.isArray(l.breaks) ? { breaks: l.breaks.filter((b) => Array.isArray(b) && Number.isFinite(b[0]) && b[1] >= b[0] && b[1] - b[0] <= BREAK_DAY_MS).slice(-30).map((b): Break => [b[0], b[1]]) } : {}), ...(validOff(l.offStudy) ? { offStudy: validOff(l.offStudy)! } : {}), ...(Number.isFinite(l.wasteAt) ? { wasteAt: l.wasteAt } : {}) };
}

/** Another device nudged you in the last 2 minutes: this one holds back. */
export const NUDGE_SHARE_MS = 2 * 60000;
/** A note dated further ahead than this (a fast clock) is ignored, or it would silence the other devices. */
const NUDGE_SHARE_MS_SKEW = 30000;
export const nudgedElsewhere = (me: Place, all: Live[], now: number): boolean => all.some((l) => l.device !== me && l.nudgedAt !== undefined && l.nudgedAt - now < NUDGE_SHARE_MS_SKEW && now - l.nudgedAt < NUDGE_SHARE_MS);
/**
 * Your time-wasting today on every device (this one's own count, others from their live notes) has just reached
 * your limit, and no device has said so today. Returns the words, or null.
 */
/** This device's minutes plus what your other devices reported for the same day. */
export function allToday(me: Place, all: Live[], mine: number, day: string, field: "wasteToday" | "studyToday"): number {
  return Math.round(mine + all.filter((l) => l.device !== me && dayKey(l.at) === day).reduce((a, l) => a + (l[field] ?? 0), 0));
}
/**
 * Reading, or writing on paper, means no typing: a study window still counts while a camera saw you at the desk this
 * recently. Camera checks run every minute and notes are republished every 2, hence 4 minutes.
 */
export const SEEN_MS = 4 * 60000;
/** The latest time a camera on this laptop saw you: yours, or the other laptop app's (the phone's camera doesn't count). */
export const deskSeen = (me: Place, all: Live[], mine: number): number => Math.max(mine, ...all.filter((l) => l.device !== me && l.device !== "phone").map((l) => l.seenAt ?? 0));
export function limitReached(me: Place, all: Live[], mine: number, limit: number, day: string, toldDay: string | undefined): { title: string; text: string; total: number } | null {
  if (limit < 1 || toldDay === day || all.some((l) => l.device !== me && l.limitDay === day)) return null;
  const total = allToday(me, all, mine, day, "wasteToday");
  if (total < limit) return null;
  const h = (m: number) => (m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`);
  return { title: "Daily limit reached", text: `${h(total)} on time-wasters today across your devices: that's your daily limit of ${h(limit)}. Anything more is over it.`, total };
}
const ago = (now: number, at: number) => { const m = Math.max(0, Math.round((now - at) / 60000)); return m < 1 ? "just now" : `${m} min ago`; };
const others = (me: Place, all: Live[], now: number) => all.filter((l) => l.device !== me && now - l.at < LIVE_FRESH_MS);

/**
 * What to add to a nudge when you arrive at a time-waster, given what your other devices were doing.
 * "You were learning on your laptop 2 min ago (Learning on YouTube)." Null when there's nothing to say.
 */
export function crossContext(me: Place, all: Live[], now: number): string | null {
  const o = others(me, all, now);
  const study = o.filter((l) => l.kind === "study").sort((a, b) => b.at - a.at)[0];
  if (study) return `You were studying on your ${NAME[study.device]} ${ago(now, study.at)} (${study.label.replace(/^Studying: /, "").replace(/ \(.*\)$/, "")}).`;
  const waste = o.find((l) => l.kind === "waste" && now - l.at < 3 * 60000);
  if (waste) return `Your ${NAME[waste.device]} is on ${waste.label} too: two screens at once.`;
  return null;
}

/**
 * Said when you come back to this device after a while away: how long the other devices spent on time-wasters
 * meanwhile. `before` is what they'd reported when you left.
 */
export function welcomeBack(me: Place, before: Live[], now: Live[], at: number): string | null {
  let minutes = 0, where: string[] = [];
  for (const l of others(me, now, at)) {
    const was = before.find((b) => b.device === l.device)?.wasteToday ?? l.wasteToday;
    const extra = l.wasteToday - was;
    if (extra >= 5) { minutes += extra; where.push(NAME[l.device]); }
  }
  where = [...new Set(where)];
  return minutes ? `Welcome back. You spent ${minutes} min on time-wasters on your ${where.join(" and ")} while you were away.` : null;
}

/** One line per other device for the widget, popup and website: "Phone · Instagram · 1 min ago". */
export function liveLines(me: Place | null, all: Live[], now: number): string[] {
  return all.filter((l) => l.device !== me).sort((a, b) => PLACES.indexOf(a.device) - PLACES.indexOf(b.device)).map((l) => {
    const stale = now - l.at >= LIVE_FRESH_MS || l.kind === "away";
    const what = stale ? "away" : l.label || (l.kind === "other" ? "nothing Mirror sorts" : l.kind);
    return `${NAME[l.device][0]!.toUpperCase()}${NAME[l.device].slice(1)} · ${what} · ${ago(now, l.at)}`;
  });
}
