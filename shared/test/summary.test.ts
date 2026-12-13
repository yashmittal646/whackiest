import test from "node:test";
import assert from "node:assert/strict";
import { clock, dayRows, deviceGap, faceSummary, goalStreak, phoneUse, samplePackets, sleepSummary, week, window, worstBest, type DevicePacket } from "@mirror/shared";

const rows = dayRows(samplePackets(Date.UTC(2026, 10, 25, 12)));

test("several laptops on one day add up; a missing device stays missing", () => {
  const ps = samplePackets(Date.UTC(2026, 10, 25, 12), 1);
  const laptop = ps.find((p) => p.device === "laptop")!, second: DevicePacket = { ...laptop, doomMin: 10, hourlyDoom: [10, ...new Array<number>(23).fill(0)], screenMin: 30 };
  const [r] = dayRows([laptop, second]);
  assert.equal(r!.laptop!.doomMin, laptop.doomMin + 10);
  assert.equal(r!.phone, null);
  assert.equal(r!.all.doomMin, laptop.doomMin + 10);
});
test("weeks are counted by date, and the week before is separate", () => {
  const end = rows.at(-1)!.date, now = window(rows, end, 7), before = window(rows, end, 7, 1);
  assert.equal(now.length, 7);
  assert.equal(before.length, 7);
  assert.ok(before.at(-1)!.date < now[0]!.date);
  const w = week(now);
  assert.equal(w.doomMin, now.reduce((a, r) => a + (r.all.wasteMin ?? r.all.doomMin), 0), "time-wasters, the one wasted-time number");
  assert.ok(w.doomShare! > 0 && w.doomShare! < 100);
});
test("worst and calmest hours", () => {
  const hours = new Array<number>(24).fill(1);
  hours[23] = 30; hours[0] = 25; hours[10] = 0; hours[11] = 0;
  assert.deepEqual(worstBest(hours), { worst: 23, worstMin: 55, best: 10, bestMin: 0 });
  assert.equal(worstBest(new Array<number>(24).fill(0)), null);
});
test("device difference is shown only when it is clear", () => {
  const mk = (device: "laptop" | "phone", doom: number, date: string) => ({ ...samplePackets(Date.UTC(2026, 10, 25, 12), 1)[0]!, device, date, doomMin: doom, hourlyDoom: [doom, ...new Array<number>(23).fill(0)] });
  const days = ["2026-11-20", "2026-11-21", "2026-11-22"];
  assert.deepEqual(deviceGap(dayRows(days.flatMap((d) => [mk("laptop", 20, d), mk("phone", 60, d)]))), { more: "phone", perDay: 40, ratio: 3, days: 3 });
  assert.equal(deviceGap(dayRows(days.flatMap((d) => [mk("laptop", 40, d), mk("phone", 50, d)]))), null);
});
test("goal streak counts back from the newest day", () => {
  const g = goalStreak(rows, 10000);
  assert.equal(g.streak, rows.length);
  assert.equal(goalStreak(rows, 0).streak, 0);
});
test("phone use, face and sleep summaries", () => {
  const u = phoneUse(rows);
  assert.ok(u.pickups! > 0 && u.days > 0);
  assert.equal(clock(0), "04:00");
  assert.equal(clock(1200), "00:00");
  const f = faceSummary(rows)!;
  assert.ok(f.checks > faceSummary(rows, "phone")!.checks);
  const night = (date: string, min: number, bed: string, wake: string) => ({ date, min, from: "phone", start: new Date(`${bed}`).getTime(), end: new Date(`${wake}`).getTime() });
  const s = sleepSummary([night("2026-11-20", 420, "2026-11-20T23:30:00", "2026-11-21T06:30:00"), night("2026-11-21", 480, "2026-11-22T00:30:00", "2026-11-22T08:30:00"), night("2026-11-22", 450, "2026-11-23T00:00:00", "2026-11-23T07:30:00")])!;
  assert.equal(s.avg, 450);
  assert.equal(s.shortest.min, 420);
  assert.equal(s.avgBed, "00:00");
  assert.equal(s.avgWake, "07:30");
  assert.equal(s.bedtimeSpread, 24);
});

test("what costs you sleep: late time-wasting next to the night that followed", async () => {
  const { sleepCost, sleepCostText } = await import("@mirror/shared");
  const base = samplePackets(Date.UTC(2026, 10, 25, 12), 1).find((p) => p.device === "phone")!;
  // Six nights: three with 40 minutes on time-wasters at 00:00-01:00 and 6 h of sleep, three calm ones with 8 h.
  const ps: DevicePacket[] = [0, 1, 2, 3, 4, 5].map((i) => {
    const late = i % 2 === 0, hourlyDoom = new Array<number>(24).fill(0);
    if (late) hourlyDoom[0] = 40;
    return { ...base, date: `2026-11-1${i}`, hourlyDoom, doomMin: late ? 40 : 0, lateDoomMin: late ? 40 : 0, lateNightMin: late ? 40 : 0, sleepMin: late ? 360 : 480 };
  });
  const c = sleepCost(dayRows(ps), [])!;
  assert.deepEqual([c.late, c.calm], [{ nights: 3, sleep: 360 }, { nights: 3, sleep: 480 }]);
  assert.equal(c.worst, 0, "00:00 is the hour");
  const t = sleepCostText(c);
  assert.match(t[0]!, /3 nights with 20\+ minutes .* slept 2h 00m less/);
  assert.match(t[1]!, /00:00 to 01:00/);
  assert.equal(sleepCost(dayRows(ps.slice(0, 3)), []), null, "too few nights to say anything");
});

test("study and time-waste by hour stay on the device, and 'This is study' moves them", async () => {
  const { step, newTrack, reclaim, toPacket, dayKey } = await import("@mirror/shared");
  let t = newTrack();
  const at = new Date(2026, 11, 14, 15, 0).getTime();
  for (let i = 0; i < 10; i++) t = step(t, { now: at + i * 60000, active: true, category: "social", switches: 0, slouching: null, kind: "waste" }).track;
  for (let i = 10; i < 14; i++) t = step(t, { now: at + i * 60000, active: true, category: "neutral", switches: 0, slouching: null, kind: "study" }).track;
  const d = t.days[dayKey(at)]!;
  assert.deepEqual([d.hourlyWaste![15], d.hourlyStudy![15]], [10, 4]);
  const r = reclaim(d, 3, "social", 15);
  assert.deepEqual([r.hourlyWaste![15], r.hourlyStudy![15]], [7, 7]);
  const p = toPacket(dayKey(at), d, false, at) as unknown as Record<string, unknown>;
  assert.ok(!("hourlyStudy" in p) && !("hourlyWaste" in p), "not in synced records");
});
