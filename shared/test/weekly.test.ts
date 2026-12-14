import test from "node:test";
import assert from "node:assert/strict";
import { dayRows, reportWeek, samplePackets, shiftDay, weeklyModel, type DevicePacket } from "@mirror/shared";

const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
const base = samplePackets(at(14, 12), 1)[0]!;
/** One day's packet with only what the test sets (no posture, no face). */
const day = (date: string, device: "phone" | "laptop", o: Partial<DevicePacket> = {}): DevicePacket => ({
  ...base, date, device, screenMin: 200, doomMin: 0, lateNightMin: 0, lateDoomMin: 0, hourlyDoom: new Array<number>(24).fill(0), switches: 10,
  slouchMin: null, presenceMin: null, breaks: null, blinkPerMin: null, sleepMin: null, face: null, postureNudges: null, studyMin: 0, wasteMin: 0, wasteKinds: null,
  nudges: 0, nudgeBack: 0, pickups: null, firstUse: null, lastUse: null, ...o,
});
const weeks = (to: string, n: number, f: (date: string, week: number) => DevicePacket[]) =>
  Array.from({ length: n * 7 }, (_, i) => shiftDay(to, -i)).flatMap((d, i) => f(d, Math.floor(i / 7)));

test("the report's week: the last 7 days, or on a Monday the week that just ended", () => {
  assert.deepEqual(reportWeek(at(13, 20)), { from: "2026-12-07", to: "2026-12-13" });
  assert.deepEqual(reportWeek(at(14, 3)), { from: "2026-12-07", to: "2026-12-13" }, "Monday before 04:00 is still Sunday");
  assert.deepEqual(reportWeek(at(14, 9)), { from: "2026-12-07", to: "2026-12-13" }, "Monday morning: last week");
  assert.deepEqual(reportWeek(at(16, 12)), { from: "2026-12-10", to: "2026-12-16" });
});

test("on your usual: against the weeks before; small changes read as about your usual", () => {
  // This week 80 min of study a day, the 4 weeks before 40 a day.
  const rows = dayRows(weeks("2026-12-13", 5, (d, w) => [day(d, "phone", { studyMin: w === 0 ? 80 : 40 })]));
  const m = weeklyModel(rows, [], at(13, 20));
  assert.equal(m.study.min, 560);
  assert.equal(m.study.vs, "+100% on your usual");
  assert.equal(m.study.trend?.length, 4, "three weeks before and this one");
  const flat = dayRows(weeks("2026-12-13", 3, (d) => [day(d, "phone", { studyMin: 40 })]));
  assert.equal(weeklyModel(flat, [], at(13, 20)).study.vs, "about your usual");
});

test("a brand-new user: no usual, no lines, no challenge check, and the report still builds", () => {
  const m = weeklyModel(dayRows([day("2026-12-12", "phone", { studyMin: 30 }), day("2026-12-13", "phone")]), [], at(13, 20));
  assert.equal(m.study.vs, null);
  assert.equal(m.study.trend, null);
  assert.equal(m.check, null);
  assert.equal(m.days.length, 7);
  assert.deepEqual(m.days.map((d) => d.known), [false, false, false, false, false, true, true]);
  assert.equal(m.next.id, "keepGoing");
});

test("phone only: laptop blocks are left out", () => {
  const m = weeklyModel(dayRows(weeks("2026-12-13", 1, (d) => [day(d, "phone", { wasteMin: 30, doomMin: 30, hourlyDoom: [15, ...new Array<number>(22).fill(0), 15] })])), [], at(13, 20));
  assert.deepEqual([m.slouchPct, m.breaks, m.blinks, m.devices], [null, null, null, null]);
  assert.equal(m.worstHours, "23:00–01:00");
  assert.equal(m.screen?.wastedPct, 15);
});

test("last week's challenge is checked; this week's picked from the data", () => {
  const rows = dayRows(weeks("2026-12-13", 1, (d, ) => [day(d, "phone", { lastUse: ["2026-12-07", "2026-12-08", "2026-12-09"].includes(d) ? 1250 : 1100 })]));
  const m = weeklyModel(rows, [], at(13, 20), { lastChallenge: { id: "phoneDown23", title: "Phone down by 23:00", why: "", week: "2026-12-07" } });
  assert.deepEqual(m.check, { title: "Phone down by 23:00", done: 4, of: 7 });
  assert.equal(m.next.id, "phoneDown23", "3 late nights");
  assert.equal(m.next.week, "2026-12-14");
  const over = dayRows(weeks("2026-12-13", 1, (d) => [day(d, "phone", { wasteMin: 90, doomMin: 90, hourlyDoom: [...new Array<number>(23).fill(0), 90] })]));
  assert.equal(weeklyModel(over, [], at(13, 20), { limit: 60 }).next.title, "Time-wasters under 60 minutes a day");
  assert.equal(weeklyModel(rows, [], at(13, 20), { lastChallenge: { id: "phoneDown23", title: "x", why: "", week: "2026-11-30" } }).check, null, "an older challenge isn't checked");
});

test("the words that worked: only after 3 showings; blanks filled in plainly", () => {
  const rows = dayRows(weeks("2026-12-13", 1, (d) => [day(d, "phone")]));
  assert.equal(weeklyModel(rows, [], at(13, 20), { stats: { lecture: [2, 2] } }).bestLine, null);
  assert.deepEqual(weeklyModel(rows, [], at(13, 20), { stats: { lecture: [4, 3] } }).bestLine, { text: "Back to your study?", shown: 4, worked: 3 });
});
