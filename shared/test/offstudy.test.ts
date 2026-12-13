import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { offState, mergeSession, addGap, closeGaps, canAdd, validLive, validatePacket, samplePackets, type OffNote, type OffSession } from "@mirror/shared";

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();
const MIN = 60000;
const note = (s: OffSession, gaps: OffNote["gaps"] = [], noteAt = at(23, 59), d: OffNote["d"] = "desktop"): OffNote => ({ d, s, gaps, at: noteAt });
const s10: OffSession = { since: at(10), by: "desktop" };

test("a plain session counts its minutes", () => {
  const r = offState([note(s10)], [], at(11))!;
  assert.deepEqual([r.running, r.paused, r.min, r.endAt], [true, null, 60, null]);
});
test("a time-waster pauses it while it's in front, and those minutes don't count", () => {
  const open = offState([note(s10, [[at(10, 30), null, "waste"]])], [], at(10, 40))!;
  assert.deepEqual([open.running, open.paused, open.min], [true, "waste", 30]);
  const back = offState([note(s10, [[at(10, 30), at(10, 40), "waste"]])], [], at(11))!;
  assert.deepEqual([back.paused, back.min], [null, 50]);
});
test("a pause of 20 minutes or more ends the session where it began", () => {
  const r = offState([note(s10, [[at(10, 30), at(10, 55), "other"]])], [], at(11, 30))!;
  assert.deepEqual([r.running, r.endAt, r.why, r.min], [false, at(10, 30), "paused", 30]);
});
test("gaps from two devices and a break overlapping are counted once", () => {
  const laptop = note(s10, [[at(10, 10), at(10, 20), "waste"]]), phone = note({ ...s10 }, [[at(10, 15), at(10, 25), "measured"]], at(23, 59), "phone");
  const r = offState([laptop, phone], [[at(10, 20), at(10, 30)]], at(11))!;
  assert.deepEqual([r.running, r.min], [true, 40], "a 20-minute stretch of break and screen study doesn't end it");
  const study = offState([note(s10, [[at(10, 10), at(10, 40), "measured"]])], [], at(11))!;
  assert.deepEqual([study.running, study.min], [true, 30], "half an hour on a PDF: screen study, not off-screen, and the session goes on");
});
test("check-ins: unanswered ends it at the question; an answer moves the next one an hour on", () => {
  const r = offState([note(s10)], [], at(13))!;
  assert.deepEqual([r.running, r.endAt, r.why, r.min], [false, at(11, 30), "unanswered", 90]);
  const ok = offState([note({ ...s10, okAt: at(11, 35) })], [], at(12))!;
  assert.deepEqual([ok.running, ok.askAt], [true, at(12, 35)]);
  const asking = offState([note(s10)], [], at(11, 35))!;
  assert.deepEqual([asking.running, asking.askAt], [true, at(11, 30)], "within the 10 minutes to answer");
});
test("an auto-started session ends when the camera loses you, and has no check-ins", () => {
  const auto: OffSession = { since: at(10), by: "desktop", auto: true };
  const r = offState([note(auto, [[at(10, 50), null, "away"]])], [], at(11))!;
  assert.deepEqual([r.running, r.endAt, r.why, r.min], [false, at(10, 50), "camera", 50]);
  assert.equal(offState([note(auto)], [], at(12, 30))!.running, true);
  const asleep = offState([note(auto, [], at(11)), note(auto, [], at(12), "phone")], [], at(12))!;
  assert.deepEqual([asleep.running, asleep.endAt, asleep.why], [false, at(11), "camera"], "the laptop slept: no camera, no evidence");
});
test("it ends at 04:00, the end of the Mirror day", () => {
  const late: OffSession = { since: new Date(2026, 11, 15, 3, 30).getTime(), by: "phone", okAt: new Date(2026, 11, 15, 3, 45).getTime() };
  const r = offState([note(late, [], new Date(2026, 11, 15, 5).getTime())], [], new Date(2026, 11, 15, 5).getTime())!;
  assert.deepEqual([r.running, r.endAt, r.why, r.min], [false, new Date(2026, 11, 15, 4).getTime(), "day", 30]);
});
test("a gap left open by a device that went quiet closes 10 minutes after its last note", () => {
  const r = offState([note(s10, [[at(10, 5), null, "waste"]], at(10, 5), "phone"), note(s10, [], at(10, 30))], [], at(10, 30))!;
  assert.deepEqual([r.running, r.min], [true, 20]);
});
test("stop, and two starts: the newest session wins; for the same session the earliest stop", () => {
  assert.equal(mergeSession(s10, { since: at(10, 1), by: "phone" })!.since, at(10, 1));
  const m = mergeSession({ ...s10, endedAt: at(11) }, { ...s10, endedAt: at(10, 50), okAt: at(10, 40) })!;
  assert.deepEqual([m.endedAt, m.okAt], [at(10, 50), at(10, 40)]);
  const r = offState([note({ ...s10, endedAt: at(10, 45) })], [], at(12))!;
  assert.deepEqual([r.running, r.why, r.min], [false, "stopped", 45]);
  assert.equal(offState([note({ ...s10, endedAt: at(10) })], [], at(12))!.min, 0, "Not study removes it all");
});
test("gaps open once per reason and close together", () => {
  let g = addGap([], at(10), "waste");
  g = addGap(g, at(10, 1), "waste");
  assert.equal(g.length, 1);
  g = closeGaps(addGap(g, at(10, 2), "other"), at(10, 5));
  assert.deepEqual(g, [[at(10), at(10, 5), "waste"], [at(10, 2), at(10, 5), "other"]]);
});
test("adding afterwards: 15-minute steps, at most 12 hours, never more than the time off screens and asleep", () => {
  assert.equal(canAdd(120, 0, 900, 420), 120);
  assert.equal(canAdd(120, 30, 900, 420), 90);
  assert.equal(canAdd(100, 0, 0, 0), 90);
  assert.equal(canAdd(120, 700, 0, 0), 15);
});
test("live notes keep a valid offStudy and drop a bad one", () => {
  const base = { live: 1, device: "phone", kind: "other", label: "", score: 0, wasteToday: 0, at: at(10) };
  const good = validLive({ ...base, offStudy: { d: "phone", s: s10, gaps: [[at(10), null, "waste"]], at: at(10) } })!;
  assert.equal(good.offStudy?.s.since, at(10));
  assert.equal(validLive({ ...base, offStudy: { s: { since: "x" }, gaps: [] } })!.offStudy, undefined);
});
test("records with a field this version doesn't know are read, without that field", () => {
  const p = { ...samplePackets(at(12), 1)[0]!, offMin: 30 } as unknown;
  const v = validatePacket(p);
  assert.ok(v.ok);
  assert.ok(v.ok && !("offMin" in v.packet));
});
test("the phone's copy agrees with these rules (shared vectors)", () => {
  const v = JSON.parse(readFileSync(new URL("../offstudy-vectors.json", import.meta.url), "utf8")) as { cases: { notes: OffNote[]; breaks: [number, number][]; now: number; expect: unknown }[] };
  assert.ok(v.cases.length >= 8);
  for (const c of v.cases) assert.deepEqual(offState(c.notes, c.breaks, c.now), c.expect);
});
