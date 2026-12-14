import CH from "../challenges.json" with { type: "json" };
import NL from "../nudge-lines.json" with { type: "json" };
import type { DevicePacket } from "./packet.ts";
import { dayKey } from "./time.ts";
import { clock, desk, hourAverages, nudgeStats, phoneUse, shiftDay, sleepCost, sleepCostText, sleepSummary, wasted, wasteKinds, window, worstBest, type DayRow, type SleepNight } from "./summary.ts";

/**
 * Every number the weekly report (reporthtml.ts) shows, from all devices' days. Pure and tested. A block with no
 * data is null and left out of the report, never shown as zero. App and site names never get here.
 */
export interface Challenge { id: string; title: string; why: string; week: string }
/** A headline number "on your usual": against the average of up to 4 weeks before (2 or more), else last week. */
export interface Big { min: number; vs: string | null; trend: number[] | null }
export interface WeekModel {
  from: string; to: string;
  study: Big; waste: Big; sleep: Big | null;
  check: { title: string; done: number; of: number } | null;
  days: { date: string; study: number; waste: number; known: boolean }[];
  best: string | null; hardest: { date: string; waste: number } | null;
  screen: { min: number; wastedPct: number } | null;
  devices: { phonePct: number; days: number } | null;
  kinds: { kind: string; pct: number }[] | null;
  worstHours: string | null;
  nights: { date: string; min: number }[]; bed: string | null; wake: string | null;
  phoneNight: { pickups: number | null; first: string | null; last: string | null } | null;
  sleepCost: string | null;
  slouchPct: number | null; breaks: number | null; blinks: number | null;
  nudges: { shown: number; back: number } | null;
  bestLine: { text: string; worked: number; shown: number } | null;
  next: Challenge;
}

/** The 7 Mirror days the report covers: the last 7 including today; on a Monday, the week that just ended (to Sunday). */
export function reportWeek(now: number): { from: string; to: string } {
  const today = dayKey(now), monday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  const to = monday ? shiftDay(today, -1) : today;
  return { from: shiftDay(to, -6), to };
}

const sum = (rows: DayRow[], f: (p: DevicePacket) => number | null | undefined) => rows.reduce((a, r) => a + (f(r.all) ?? 0), 0);
const sleepAvg = (rows: DayRow[]) => { const s = rows.map((r) => r.all.sleepMin).filter((x): x is number => x != null); return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null; };
function big(rows: DayRow[], to: string, value: (w: DayRow[]) => number | null, perDay: boolean): Big | null {
  const block = (k: number) => window(rows, to, 7, k);
  const now = value(block(0));
  if (now === null) return null;
  const before = [1, 2, 3, 4].map((k) => block(k)).filter((w) => w.length >= 4).map(value).filter((x): x is number => x !== null);
  const usual = before.length >= 2 ? before.reduce((a, b) => a + b, 0) / before.length : block(1).length >= 4 ? value(block(1)) : null;
  const word = before.length >= 2 ? "on your usual" : "on last week";
  let vs: string | null = null;
  if (usual !== null && usual > 0) {
    const diff = now - usual, pct = Math.round((100 * diff) / usual);
    vs = Math.abs(perDay ? diff / 7 : diff) < 10 ? (before.length >= 2 ? "about your usual" : "about the same as last week") : `${pct > 0 ? "+" : ""}${pct}% ${word}`;
  }
  const trend = [3, 2, 1].map((k) => block(k)).map((w) => (w.length >= 4 ? value(w) : null)).filter((x): x is number => x !== null);
  return { min: Math.round(now), vs, trend: trend.length >= 1 ? [...trend.map(Math.round), Math.round(now)] : null };
}

/** What "Studied" etc. ticked off: the last challenge, checked against this week's days. */
function check(c: Challenge, rows: DayRow[], limit: number): { done: number; of: number } | null {
  const phone = rows.map((r) => r.phone).filter((p): p is DevicePacket => !!p && p.lastUse != null);
  const laptop = rows.map((r) => r.laptop).filter((p): p is DevicePacket => !!p && p.presenceMin != null && p.presenceMin > 0);
  const n = (list: unknown[], ok: number) => (list.length ? { done: ok, of: list.length } : null);
  switch (c.id) {
    case "phoneDown23": return n(phone, phone.filter((p) => p.lastUse! <= 1140).length);
    case "underLimit": return n(rows, rows.filter((r) => (wasted(r.all) ?? 0) <= limit).length);
    case "sitUp": return n(laptop, laptop.filter((p) => (p.slouchMin ?? 0) * 100 < 30 * p.presenceMin!).length);
    case "deskBreaks": return n(laptop, laptop.filter((p) => (p.breaks ?? 0) >= 6).length);
    default: return n(rows, rows.filter((r) => (r.all.studyMin ?? 0) >= 30).length);
  }
}
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));
function pick(rows: DayRow[], limit: number, slouch: number | null, from: string): Challenge {
  const phone = rows.map((r) => r.phone).filter((p): p is DevicePacket => !!p && p.lastUse != null);
  const late = phone.filter((p) => p.lastUse! > 1140).length, over = rows.filter((r) => (wasted(r.all) ?? 0) > limit).length;
  const laptop = rows.map((r) => r.laptop).filter((p): p is DevicePacket => !!p && p.presenceMin != null && p.presenceMin >= 60);
  const fewBreaks = laptop.filter((p) => (p.breaks ?? 0) < 4).length;
  const id = late >= 3 ? "phoneDown23" : over >= 3 ? "underLimit" : slouch !== null && slouch >= 40 ? "sitUp" : laptop.length >= 3 && fewBreaks * 2 > laptop.length ? "deskBreaks" : "keepGoing";
  const c = CH.challenges.find((x) => x.id === id)!, v = { n: id === "sitUp" ? slouch ?? 0 : id === "phoneDown23" ? late : over, limit };
  return { id, title: fill(c.title, v), why: fill(c.why, v), week: shiftDay(from, 7) };
}
/** A nudge line's title without its blanks: "Back to your study?". */
const plain = (s: string) => s.replace(/\{studyLabel\}/g, "your study").replace(/\{app\}/g, "the app").replace(/\{(\w+)\}/g, "a few");

export function weeklyModel(all: DayRow[], nights: SleepNight[], now: number, o: { lastChallenge?: Challenge | null; stats?: Record<string, [number, number]>; limit?: number } = {}): WeekModel {
  const { from, to } = reportWeek(now), limit = o.limit ?? 60;
  const rows = window(all, to, 7);
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(from, i));
  const days = dates.map((date) => { const r = rows.find((x) => x.date === date); return { date, study: r?.all.studyMin ?? 0, waste: r ? wasted(r.all) ?? 0 : 0, known: !!r }; });
  const known = days.filter((d) => d.known);
  const screen = sum(rows, (p) => p.screenMin), wasteAll = sum(rows, (p) => wasted(p));
  const both = rows.filter((r) => r.laptop && r.phone);
  const ph = both.reduce((a, r) => a + (wasted(r.phone) ?? 0), 0), lap = both.reduce((a, r) => a + (wasted(r.laptop) ?? 0), 0);
  const kinds = wasteKinds(rows), kindTotal = kinds ? Object.values(kinds).reduce((a, b) => a + b, 0) : 0;
  const wb = worstBest(hourAverages(rows)), hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
  const week = nights.filter((n) => n.date >= from && n.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const s = sleepSummary(week), pu = phoneUse(rows), d = desk(rows, "laptop"), ns = nudgeStats(rows);
  const cost = sleepCost(all.filter((r) => r.date <= to), nights.filter((n) => n.date <= to));
  const lines = NL.lines as { id: string; title: string }[];
  const best = Object.entries(o.stats ?? {}).filter(([id, [shown]]) => shown >= 3 && lines.some((l) => l.id === id)).sort((a, b) => b[1][1] / b[1][0] - a[1][1] / a[1][0])[0];
  const last = o.lastChallenge && o.lastChallenge.week === from ? o.lastChallenge : null, done = last ? check(last, rows, limit) : null;
  return {
    from, to,
    study: big(all, to, (w) => (w.length ? sum(w, (p) => p.studyMin) : null), true) ?? { min: 0, vs: null, trend: null },
    waste: big(all, to, (w) => (w.length ? sum(w, (p) => wasted(p)) : null), true) ?? { min: 0, vs: null, trend: null },
    sleep: big(all, to, sleepAvg, false),
    check: last && done ? { title: last.title, ...done } : null,
    days,
    best: known.length >= 2 ? [...known].sort((a, b) => a.waste - b.waste)[0]!.date : null,
    hardest: known.length >= 2 ? (({ date, waste }) => ({ date, waste }))([...known].sort((a, b) => b.waste - a.waste)[0]!) : null,
    screen: screen ? { min: screen, wastedPct: Math.round((100 * wasteAll) / screen) } : null,
    devices: both.length >= 3 && ph + lap > 0 ? { phonePct: Math.round((100 * ph) / (ph + lap)), days: both.length } : null,
    kinds: kinds && kindTotal ? Object.entries(kinds).filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([kind, m]) => ({ kind, pct: Math.round((100 * m) / kindTotal) })) : null,
    worstHours: wb && wb.worstMin > 0 ? `${hh(wb.worst)}–${hh(wb.worst + 2)}` : null,
    nights: week.map((n) => ({ date: n.date, min: n.min })), bed: s?.avgBed ?? null, wake: s?.avgWake ?? null,
    phoneNight: pu.days ? { pickups: pu.pickups, first: pu.first === null ? null : clock(pu.first), last: pu.last === null ? null : clock(pu.last) } : null,
    sleepCost: cost ? sleepCostText(cost)[0] ?? null : null,
    slouchPct: d?.slouchPct ?? null, breaks: d?.breaks ?? null, blinks: d?.blinks ?? null,
    nudges: ns && ns.shown ? { shown: ns.shown, back: ns.worked } : null,
    bestLine: best ? { text: plain(lines.find((l) => l.id === best[0])!.title), shown: best[1][0], worked: best[1][1] } : null,
    next: pick(rows, limit, d?.slouchPct ?? null, from),
  };
}
