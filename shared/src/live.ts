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
  return { live: 1, device: l.device, kind: l.kind, label: l.label, score: Math.max(0, Math.min(100, Math.round(l.score))), wasteToday: Math.max(0, Math.round(l.wasteToday)), at: l.at };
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
  if (study) return `You were studying on your ${NAME[study.device]} ${ago(now, study.at)} (${study.label.replace(/^Studying: /, "")}).`;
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
