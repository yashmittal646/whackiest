import { WASTE_KINDS, type DevicePacket, type FaceDay, type WasteKinds } from "./packet.ts";

/**
 * The numbers behind the detailed report, from the daily records alone. Several devices of one kind (the Chrome
 * extension and the Windows app are both "laptop") add up. A device with no record that day is null, never zero.
 */
export interface DayRow { date: string; laptop: DevicePacket | null; phone: DevicePacket | null; all: DevicePacket }

const add = (a: number | null | undefined, b: number | null | undefined) => (a == null ? b ?? null : b == null ? a : a + b);
function addFace(a: FaceDay | null | undefined, b: FaceDay | null | undefined): FaceDay | null {
  if (!a) return b ?? null;
  if (!b) return a;
  const checks = a.checks + b.checks;
  return { checks, drowsy: a.drowsy + b.drowsy, restless: a.restless + b.restless, focus: Math.round((a.focus * a.checks + b.focus * b.checks) / checks), smiling: add(a.smiling, b.smiling), frowning: add(a.frowning, b.frowning) };
}
function addKinds(a: WasteKinds | null | undefined, b: WasteKinds | null | undefined): WasteKinds | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return Object.fromEntries(WASTE_KINDS.map((k) => [k, a[k] + b[k]])) as unknown as WasteKinds;
}
/** Two records added together: totals add, blink rates average, phone-only fields come from whichever has them. */
export function combine(a: DevicePacket, b: DevicePacket): DevicePacket {
  const blinks = [a.blinkPerMin, b.blinkPerMin].filter((x): x is number => x !== null);
  return {
    ...a,
    screenMin: a.screenMin + b.screenMin, doomMin: a.doomMin + b.doomMin, lateNightMin: a.lateNightMin + b.lateNightMin, lateDoomMin: a.lateDoomMin + b.lateDoomMin,
    hourlyDoom: a.hourlyDoom.map((m, h) => m + b.hourlyDoom[h]!), switches: a.switches + b.switches,
    slouchMin: add(a.slouchMin, b.slouchMin), presenceMin: add(a.presenceMin, b.presenceMin), breaks: add(a.breaks, b.breaks),
    blinkPerMin: blinks.length ? Math.round((blinks.reduce((x, y) => x + y, 0) / blinks.length) * 10) / 10 : null,
    sleepMin: a.sleepMin ?? b.sleepMin,
    studyMin: add(a.studyMin, b.studyMin), wasteMin: add(a.wasteMin, b.wasteMin), wasteKinds: addKinds(a.wasteKinds, b.wasteKinds),
    pickups: add(a.pickups, b.pickups), firstUse: a.firstUse ?? b.firstUse ?? null, lastUse: a.lastUse ?? b.lastUse ?? null,
    nudges: add(a.nudges, b.nudges), nudgeBack: add(a.nudgeBack, b.nudgeBack), face: addFace(a.face, b.face), postureNudges: add(a.postureNudges, b.postureNudges),
  };
}

/** One row per day, oldest first. */
export function dayRows(packets: DevicePacket[]): DayRow[] {
  const dates = [...new Set(packets.map((p) => p.date))].sort();
  return dates.map((date) => {
    const of = (d: DevicePacket["device"]) => packets.filter((p) => p.date === date && p.device === d).reduce<DevicePacket | null>((a, p) => (a ? combine(a, p) : p), null);
    const laptop = of("laptop"), phone = of("phone");
    return { date, laptop, phone, all: laptop && phone ? combine(laptop, phone) : (laptop ?? phone)! };
  });
}

/** Minutes on time-wasters: the one "wasted time" number. Older days without it fall back to doom-scrolling minutes. */
export const wasted = (p: DevicePacket | null | undefined): number | null => (p ? p.wasteMin ?? p.doomMin : null);

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const total = (rows: DayRow[], f: (p: DevicePacket) => number | null | undefined) => { const v = rows.map((r) => f(r.all)).filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
/** Moves a day key by whole days. */
export const shiftDay = (date: string, days: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
/** The `n` days ending on `end` (a day key); with `back` = 1, the `n` days before those. */
export function window(rows: DayRow[], end: string, n: number, back = 0): DayRow[] {
  const last = shiftDay(end, -back * n), first = shiftDay(last, -(n - 1));
  return rows.filter((r) => r.date >= first && r.date <= last);
}

export interface Week { days: number; screenMin: number | null; doomMin: number | null; lateMin: number | null; sleepAvg: number | null; doomShare: number | null; studyMin: number | null; wasteMin: number | null }
/** Totals for a run of days. Sleep is an average of the nights measured. */
export function week(rows: DayRow[]): Week {
  const screen = total(rows, (p) => p.screenMin), doom = total(rows, (p) => wasted(p));
  const sleep = avg(rows.map((r) => r.all.sleepMin).filter((x): x is number => x !== null));
  return {
    days: rows.length, screenMin: screen, doomMin: doom, lateMin: total(rows, (p) => p.lateNightMin),
    sleepAvg: sleep === null ? null : Math.round(sleep), doomShare: screen ? Math.round((100 * (doom ?? 0)) / screen) : null,
    studyMin: total(rows, (p) => p.studyMin), wasteMin: total(rows, (p) => p.wasteMin),
  };
}

/** Change against the week before, in percent, when both are known and the earlier one isn't tiny. */
export const change = (now: number | null, before: number | null) => (now === null || before === null || before < 10 ? null : Math.round((100 * (now - before)) / before));

/** Average doom minutes per clock hour over these days (all devices). */
export function hourAverages(rows: DayRow[]): number[] {
  return Array.from({ length: 24 }, (_, h) => avg(rows.map((r) => r.all.hourlyDoom[h]!)) ?? 0);
}
/** The two-hour stretch with most doom-scrolling, and the calmest two hours between 08:00 and 23:00. */
export function worstBest(hours: number[]): { worst: number; worstMin: number; best: number; bestMin: number } | null {
  if (!hours.some((m) => m > 0)) return null;
  const pair = (h: number) => hours[h]! + hours[(h + 1) % 24]!;
  let worst = 0, best = 8;
  for (let h = 0; h < 24; h++) if (pair(h) > pair(worst)) worst = h;
  for (let h = 8; h <= 21; h++) if (pair(h) < pair(best)) best = h;
  return { worst, worstMin: Math.round(pair(worst)), best, bestMin: Math.round(pair(best)) };
}

/** Which device takes more doom-scrolling, only when the difference is clear: 1.5 times or more, and 15 minutes a day or more. */
export function deviceGap(rows: DayRow[]): { more: "laptop" | "phone"; perDay: number; ratio: number; days: number } | null {
  const both = rows.filter((r) => r.laptop && r.phone);
  if (both.length < 3) return null;
  const l = avg(both.map((r) => r.laptop!.doomMin))!, p = avg(both.map((r) => r.phone!.doomMin))!;
  const hi = Math.max(l, p), lo = Math.min(l, p);
  if (hi - lo < 15 || hi < 1.5 * lo) return null;
  return { more: p > l ? "phone" : "laptop", perDay: Math.round(hi - lo), ratio: lo ? Math.round((hi / lo) * 10) / 10 : Infinity, days: both.length };
}

/** Days in a row, up to the newest, with time-wasting within your limit; and how many of these days were. */
export function goalStreak(rows: DayRow[], limit: number): { streak: number; under: number; days: number } {
  let streak = 0;
  for (const r of [...rows].reverse()) { if (wasted(r.all)! <= limit) streak++; else break; }
  return { streak, under: rows.filter((r) => wasted(r.all)! <= limit).length, days: rows.length };
}

export function wasteKinds(rows: DayRow[]): WasteKinds | null {
  return rows.reduce<WasteKinds | null>((a, r) => addKinds(a, r.all.wasteKinds), null);
}

/** Minutes after 04:00 as a clock time. */
export const clock = (m: number) => { const t = (m + 240) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };

export function phoneUse(rows: DayRow[]): { pickups: number | null; first: number | null; last: number | null; pastMidnight: number; days: number } {
  const ph = rows.map((r) => r.phone).filter((p): p is DevicePacket => p !== null && p.pickups != null);
  const m = (f: (p: DevicePacket) => number | null | undefined) => { const a = avg(ph.map(f).filter((x): x is number => x != null)); return a === null ? null : Math.round(a); };
  // lastUse counts from 04:00, so 1200 is midnight.
  return { pickups: m((p) => p.pickups), first: m((p) => p.firstUse), last: m((p) => p.lastUse), pastMidnight: ph.filter((p) => (p.lastUse ?? 0) >= 1200).length, days: ph.length };
}

export function nudgeStats(rows: DayRow[]): { shown: number; worked: number } | null {
  const shown = total(rows, (p) => p.nudges), worked = total(rows, (p) => p.nudgeBack);
  return shown === null ? null : { shown, worked: worked ?? 0 };
}

/** Posture and desk numbers per device, from the camera checks. */
export function desk(rows: DayRow[], device: "laptop" | "phone"): { minutes: number; slouchPct: number | null; breaks: number | null; blinks: number | null } | null {
  const ps = rows.map((r) => r[device]).filter((p): p is DevicePacket => p !== null && p.presenceMin !== null && p.presenceMin > 0);
  if (!ps.length) return null;
  const minutes = ps.reduce((a, p) => a + p.presenceMin!, 0), slouch = ps.reduce((a, p) => a + (p.slouchMin ?? 0), 0);
  const blinks = avg(ps.map((p) => p.blinkPerMin).filter((x): x is number => x !== null));
  return { minutes, slouchPct: minutes >= 10 ? Math.round((100 * slouch) / minutes) : null, breaks: device === "laptop" ? ps.reduce((a, p) => a + (p.breaks ?? 0), 0) : null, blinks: blinks === null ? null : Math.round(blinks * 10) / 10 };
}

/** App or tab switches per hour of screen time: a sign of scattered attention. */
export function restlessness(rows: DayRow[], device: "laptop" | "phone"): number | null {
  const ps = rows.map((r) => r[device]).filter((p): p is DevicePacket => p !== null);
  const screen = ps.reduce((a, p) => a + p.screenMin, 0);
  return screen >= 60 ? Math.round((ps.reduce((a, p) => a + p.switches, 0) / screen) * 60) : null;
}

/** Eyes and face, combined across phone and laptop (or one device), as shares of the checks. */
export function faceSummary(rows: DayRow[], device: "laptop" | "phone" | null = null): { checks: number; drowsyPct: number; restlessPct: number; focus: number; smilingPct: number | null; frowningPct: number | null } | null {
  const f = rows.reduce<FaceDay | null>((a, r) => addFace(a, device ? r[device]?.face : r.all.face), null);
  if (!f || f.checks < 3) return null;
  const pct = (n: number) => Math.round((100 * n) / f.checks);
  return { checks: f.checks, drowsyPct: pct(f.drowsy), restlessPct: pct(f.restless), focus: f.focus, smilingPct: f.smiling === null ? null : pct(f.smiling), frowningPct: f.frowning === null ? null : pct(f.frowning) };
}

/** Sleep nights with their exact times when known: average, shortest, longest and how much bedtime moves. */
export interface SleepNight { date: string; min: number; start?: number; end?: number; from: string }
export function sleepSummary(nights: SleepNight[]): { avg: number; shortest: SleepNight; longest: SleepNight; bedtimeSpread: number | null; avgBed: string | null; avgWake: string | null } | null {
  if (!nights.length) return null;
  const sorted = [...nights].sort((a, b) => a.min - b.min);
  // Times as minutes after 18:00, so nights that cross midnight average properly.
  const since6 = (t: number) => { const d = new Date(t); return ((d.getHours() * 60 + d.getMinutes()) - 18 * 60 + 1440) % 1440; };
  const beds = nights.filter((n) => n.start !== undefined).map((n) => since6(n.start!)), wakes = nights.filter((n) => n.end !== undefined).map((n) => since6(n.end!));
  const at = (m: number | null) => (m === null ? null : clock(Math.round(m) + 18 * 60 - 240));
  const mean = avg(beds);
  const spread = beds.length >= 3 && mean !== null ? Math.round(Math.sqrt(avg(beds.map((b) => (b - mean) ** 2))!)) : null;
  return { avg: Math.round(avg(nights.map((n) => n.min))!), shortest: sorted[0]!, longest: sorted.at(-1)!, bedtimeSpread: spread, avgBed: at(mean), avgWake: at(avg(wakes)) };
}

/** The Sunday summary: the week in three lines, against the week before, with the best and worst day. */
export function weeklyText(rows: DayRow[], end: string): { title: string; text: string } | null {
  const now = window(rows, end, 7), before = window(rows, end, 7, 1);
  if (now.length < 3) return null;
  const w = week(now), b = week(before), hmm = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
  const vs = b.days >= 4 ? change((w.doomMin ?? 0) / w.days, (b.doomMin ?? 0) / b.days) : null;
  const byDay = now.map((r) => ({ date: r.date, m: wasted(r.all) ?? 0 })).sort((x, y) => x.m - y.m);
  const name = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "long" });
  const lines = [
    `${hmm(w.doomMin ?? 0)} on time-wasters${vs !== null ? ` (${vs > 0 ? "up" : "down"} ${Math.abs(vs)}% on last week)` : ""}${w.studyMin ? `, ${hmm(w.studyMin)} studying` : ""}.`,
    w.sleepAvg ? `Sleep: ${hmm(w.sleepAvg)} a night.` : "",
    `Best day: ${name(byDay[0]!.date)} (${hmm(byDay[0]!.m)}). Worst: ${name(byDay.at(-1)!.date)} (${hmm(byDay.at(-1)!.m)}).`,
  ].filter(Boolean);
  return { title: vs !== null && vs < 0 ? "Your week: better than last" : "Your week", text: lines.join(" ") };
}
