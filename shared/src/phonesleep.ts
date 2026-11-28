import { dayKey } from "./time.ts";

/** A stretch with the phone's screen on, from Android's own record of screen events. */
export interface ScreenOn { start: number; end: number }
/** One night as Mirror estimates it from the phone alone. */
export interface Night { min: number; start: number; end: number; wakes: number; uncertain: boolean }

const MIN = 60000, HOUR = 60 * MIN;
// A night is looked for between 18:00 and 14:00 the next day.
const WINDOW_START = 18, WINDOW_END = 14;
/** A screen-on shorter than this (checking the time, an alarm) doesn't end the night; it's counted as a wake. */
export const BLIP_MIN = 10;
/** The main sleep must be at least this long. */
const MIN_NIGHT = 3 * HOUR;
/** Sleep before this hour is unusual; a phone untouched since the evening is clipped here and marked uncertain. */
const EARLIEST = 21;
/** Sleep must begin before this hour the next morning; a quiet morning with the phone unused is not sleep. */
const LATEST_START = 6;
/** After a brief check, this long with the screen off again means you went back to sleep. */
const RESLEEP = 30 * MIN;

const at = (ms: number, days: number, hour: number) => { const d = new Date(ms); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.getTime(); };

/**
 * Estimates each night's sleep from when the phone's screen was off. This is time away from the phone, not
 * sleep itself: lying awake without the phone counts as asleep. `from` is where the screen log begins; nights
 * it doesn't fully cover, or still in progress at `to`, are left out.
 */
export function estimateSleep(screen: ScreenOn[], from: number, to: number): Record<string, Night> {
  const out: Record<string, Night> = {};
  const on = [...screen].filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  // Each evening from the day before `from` up to the day of `to`.
  // Only nights the screen log fully covers: before `from` there is no record, which is not the same as screen off.
  let first = at(from, 0, WINDOW_START);
  if (first < from) first = at(from, 1, WINDOW_START);
  for (let evening = first; evening < to; evening = at(evening, 1, WINDOW_START)) {
    const end = at(evening, 1, WINDOW_END);
    if (end > to) break; // the night isn't over yet
    // Screen-on stretches in the window, clipped to it.
    const inside = on.filter((s) => s.end > evening && s.start < end).map((s) => ({ start: Math.max(s.start, evening), end: Math.min(s.end, end) }));
    // Screen-off gaps between them.
    const gaps: { start: number; end: number }[] = [];
    let cursor = evening;
    for (const s of inside) { if (s.start > cursor) gaps.push({ start: cursor, end: s.start }); cursor = Math.max(cursor, s.end); }
    if (end > cursor) gaps.push({ start: cursor, end });
    // The core of the night is the longest stretch with no screen use at all, starting before morning.
    const latest = at(evening, 1, LATEST_START);
    const core = gaps.map((g, i) => ({ ...g, i })).filter((g) => g.start < latest).sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    if (!core) continue;
    // A brief check joins the night only if you clearly went back to sleep after it (a long screen-off stretch
    // on the far side). A burst of quick checks at bedtime or on waking is being awake, not sleeping.
    const best = { start: core.start, end: core.end, awake: 0, wakes: 0, length: 0 };
    for (let j = core.i + 1; j < gaps.length; j++) {
      const blip = gaps[j]!.start - gaps[j - 1]!.end;
      if (blip > BLIP_MIN * MIN || gaps[j]!.end - gaps[j]!.start < RESLEEP) break;
      best.end = gaps[j]!.end; best.awake += blip; best.wakes++;
    }
    for (let j = core.i - 1; j >= 0; j--) {
      const blip = gaps[j + 1]!.start - gaps[j]!.end;
      if (blip > BLIP_MIN * MIN || gaps[j]!.end - gaps[j]!.start < RESLEEP) break;
      best.start = gaps[j]!.start; best.awake += blip; best.wakes++;
    }
    best.length = best.end - best.start - best.awake;
    if (!best || best.length < MIN_NIGHT) continue;
    // A block that began in the early evening means the phone was put down, not that you slept from then.
    const earliest = at(evening, 0, EARLIEST), uncertain = best.start < earliest;
    const start = Math.max(best.start, earliest);
    const min = Math.round((best.end - start - best.awake) / MIN);
    if (min * MIN < MIN_NIGHT) continue;
    out[dayKey(at(evening, 0, 12))] = { min: Math.min(min, 1440), start, end: best.end, wakes: best.wakes, uncertain };
  }
  return out;
}
