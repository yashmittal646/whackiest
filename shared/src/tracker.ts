import { WASTE_KINDS, type DevicePacket, type WasteKinds } from "./packet.ts";
import { doomScore, isLateNight, scoreParts, spec, type Category, type ScoreInput, type ScoreParts } from "./score.ts";
import { dayKey } from "./time.ts";

export interface Day { screenMin: number; doomMin: number; lateNightMin: number; lateDoomMin: number; hourlyDoom: number[]; switches: number; nudges: number; slouchMin?: number; presenceMin?: number; breaks?: number; blinkSum?: number; blinkChecks?: number; faceChecks?: number; focusSum?: number; drowsyChecks?: number; restlessChecks?: number; smileChecks?: number; frownChecks?: number; exprChecks?: number; studyMin?: number; wasteMin?: number; wasteKinds?: WasteKinds; nudgeBack?: number; postureNudges?: number;
  /** Off-screen study credited on this device (also inside studyMin). Never in packets: older copies reject unknown fields. */
  offMin?: number;
  /** On this device only (never in packets): study and time-waste minutes, and sure posture checks and slouches, by clock hour. */
  hourlyStudy?: number[]; hourlyWaste?: number[]; sureHours?: number[]; slouchHours?: number[] }
export interface Track {
  days: Record<string, Day>;
  /** Switch counts for the last few minutes. No sites are kept. */
  recentSwitches: number[];
  feedMin: number;
  aboveMin: number;
  lastNudge: number;
  intentUntil: number;
  score: number;
  parts: ScoreParts | null;
  /** Camera checks in a row with nobody there. Unset until someone has been seen. */
  absent?: number;
  /** Desk minutes since the last break, and when the last camera check was. */
  seat?: number;
  seen?: number;
}
/** `kind`: what Mirror sorted this minute as (study, waste...), when the device knows it. */
export interface Tick { now: number; active: boolean; category: Category; switches: number; slouching: boolean | null; kind?: "study" | "waste" | "news" | "other";
  /** You are on a break: time-wasters don't count. */
  rest?: boolean }

const KEEP_DAYS = 60;
export const hours24 = () => new Array<number>(24).fill(0);
export const newDay = (): Day => ({ screenMin: 0, doomMin: 0, lateNightMin: 0, lateDoomMin: 0, hourlyDoom: new Array<number>(24).fill(0), switches: 0, nudges: 0 });
export const newTrack = (): Track => ({ days: {}, recentSwitches: [], feedMin: 0, aboveMin: 0, lastNudge: 0, intentUntil: 0, score: 0, parts: null });

/** Off-screen study (timer, added afterwards, or confirmed): counts as study, and is kept apart as offMin. */
export const addOff = (d: Day, min: number): Day => ({ ...d, studyMin: Math.min(1440, (d.studyMin ?? 0) + min), offMin: (d.offMin ?? 0) + min });

/**
 * "This is study": the last `min` minutes counted as time-wasting move to study, so a mistake costs nothing.
 * Doom minutes come off the most recent hours first.
 */
export function reclaim(d: Day, min: number, category: Category, hour: number): Day {
  const n = JSON.parse(JSON.stringify(d)) as Day, m = Math.max(0, Math.min(Math.round(min), n.wasteMin ?? 0));
  n.wasteMin = (n.wasteMin ?? 0) - m;
  n.studyMin = (n.studyMin ?? 0) + m;
  const k = category as keyof WasteKinds;
  if (n.wasteKinds && k in n.wasteKinds) n.wasteKinds[k] = Math.max(0, n.wasteKinds[k] - m);
  let move = m;
  for (let h = hour; move > 0 && h >= 0 && n.hourlyWaste; h--) {
    const take = Math.min(move, n.hourlyWaste[h] ?? 0);
    n.hourlyWaste[h]! -= take; n.hourlyStudy ??= hours24(); n.hourlyStudy[h]! += take; move -= take;
  }
  let left = Math.min(m, n.doomMin);
  n.doomMin -= left;
  for (let h = hour; left > 0 && h >= 0; h--) { const take = Math.min(left, n.hourlyDoom[h] ?? 0); n.hourlyDoom[h]! -= take; left -= take; }
  return n;
}
/** Advance one minute. Pure, so the same code runs on the real and demo clocks. */
export function step(prev: Track, t: Tick): { track: Track; nudge: "doom" | "combined" | null } {
  if (t.rest) t = { ...t, category: "neutral", kind: t.kind === "study" ? "study" : "other" };
  const s = JSON.parse(JSON.stringify(prev)) as Track;
  s.recentSwitches = [...s.recentSwitches, t.active ? t.switches : 0].slice(-spec.windowMin);
  const onFeed = t.active && t.category !== "neutral";
  // Decay rather than reset, so one glance at a document does not erase an hour of scrolling.
  s.feedMin = onFeed ? Math.min(s.feedMin + 1, spec.duration.fullAtMin) : Math.max(0, s.feedMin - 3);
  if (!t.active) { s.score = 0; s.parts = null; s.aboveMin = 0; return { track: s, nudge: null }; }

  const hour = new Date(t.now).getHours();
  const input: ScoreInput = { category: t.category, hour, feedMin: s.feedMin, slouching: t.slouching, switchesPerMin: s.recentSwitches.reduce((a, b) => a + b, 0) / spec.windowMin };
  s.score = doomScore(input);
  s.parts = scoreParts(input);

  // Time you said was on purpose still counts as screen time, but not as doom-scrolling.
  const doom = s.score >= spec.nudge.threshold && t.now >= s.intentUntil && !t.rest;
  const late = isLateNight(hour);
  const key = dayKey(t.now);
  const d = (s.days[key] ??= newDay());
  d.screenMin++;
  d.switches += t.switches;
  if (t.kind === "study") { d.studyMin = (d.studyMin ?? 0) + 1; (d.hourlyStudy ??= hours24())[hour]!++; }
  if (t.kind === "waste") {
    d.wasteMin = (d.wasteMin ?? 0) + 1;
    (d.hourlyWaste ??= hours24())[hour]!++;
    const k = t.category as keyof WasteKinds;
    if ((WASTE_KINDS as readonly string[]).includes(k)) { d.wasteKinds ??= { shortVideo: 0, social: 0, video: 0, browse: 0, news: 0 }; d.wasteKinds[k]++; }
  }
  if (late) d.lateNightMin++;
  if (doom) { d.doomMin++; d.hourlyDoom[hour]!++; if (late) d.lateDoomMin++; }
  for (const old of Object.keys(s.days).sort().slice(0, -KEEP_DAYS)) delete s.days[old];

  s.aboveMin = doom ? s.aboveMin + 1 : 0;
  const ready = s.aboveMin >= spec.nudge.sustainMin.laptop && t.now >= s.intentUntil && t.now - s.lastNudge >= spec.nudge.cooldownMin * 60000;
  if (!ready) return { track: s, nudge: null };
  s.lastNudge = t.now;
  d.nudges++;
  return { track: s, nudge: t.slouching === true ? "combined" : "doom" };
}

export function toPacket(date: string, d: Day, demo: boolean, generatedAt: number, device: DevicePacket["device"] = "laptop"): DevicePacket {
  // Face results stay on this laptop: they are not part of the shared packet.
  const { screenMin, doomMin, lateNightMin, lateDoomMin, hourlyDoom, switches } = d;
  const f = d.faceChecks ? { checks: d.faceChecks, drowsy: d.drowsyChecks ?? 0, restless: d.restlessChecks ?? 0, focus: Math.round(((d.focusSum ?? 0) / d.faceChecks) * 100),
    smiling: d.exprChecks ? d.smileChecks ?? 0 : null, frowning: d.exprChecks ? d.frownChecks ?? 0 : null } : null;
  return {
    v: 1, device, date, generatedAt, demo, screenMin, doomMin, lateNightMin, lateDoomMin, hourlyDoom, switches,
    slouchMin: d.slouchMin ?? null, presenceMin: d.presenceMin ?? null, breaks: d.breaks ?? null, blinkPerMin: d.blinkChecks ? Math.round((d.blinkSum! / d.blinkChecks) * 10) / 10 : null, sleepMin: null,
    studyMin: d.studyMin ?? null, wasteMin: d.wasteMin ?? null, wasteKinds: d.wasteKinds ?? null, nudges: d.nudges, nudgeBack: Math.min(d.nudgeBack ?? 0, d.nudges), face: f, postureNudges: d.postureNudges ?? null,
  };
}
