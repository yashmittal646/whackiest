import test from "node:test";
import assert from "node:assert/strict";
import { addFace, newTrack, samplePackets, step, toPacket, validatePacket, type FaceState } from "@mirror/shared";

const base = () => samplePackets(Date.UTC(2026, 10, 20, 12), 1)[0]!;

test("older records without the new fields still validate", () => {
  assert.equal(validatePacket(base()).ok, true);
});
test("new fields are checked", () => {
  const ok = { ...base(), studyMin: 30, wasteMin: 40, wasteKinds: { shortVideo: 10, social: 20, video: 5, browse: 5, news: 0 }, pickups: 80, firstUse: 200, lastUse: 1200, nudges: 4, nudgeBack: 2, face: { checks: 10, drowsy: 2, restless: 1, focus: 70, smiling: 3, frowning: null } };
  assert.equal(validatePacket(ok).ok, true);
  assert.equal(validatePacket({ ...ok, nudgeBack: 5 }).ok, false, "more successes than nudges");
  assert.equal(validatePacket({ ...ok, wasteKinds: { shortVideo: 1 } }).ok, false);
  assert.equal(validatePacket({ ...ok, face: { ...ok.face, drowsy: 11 } }).ok, false);
  assert.equal(validatePacket({ ...ok, lastUse: 2000 }).ok, false);
  const newer = validatePacket({ ...ok, somethingElse: 1 });
  assert.ok(newer.ok && !("somethingElse" in newer.packet), "a newer Mirror's extra fields are dropped, not refused");
});
test("a day records study and waste minutes by kind, nudges, and face results", () => {
  const t0 = new Date(2026, 10, 20, 10, 0).getTime();
  let track = newTrack();
  for (let i = 0; i < 3; i++) track = step(track, { now: t0 + i * 60000, active: true, category: "neutral", switches: 0, slouching: null, kind: "study" }).track;
  for (let i = 3; i < 5; i++) track = step(track, { now: t0 + i * 60000, active: true, category: "shortVideo", switches: 0, slouching: null, kind: "waste" }).track;
  track = step(track, { now: t0 + 5 * 60000, active: true, category: "browse", switches: 0, slouching: null, kind: "waste" }).track;
  const f: FaceState = { drowsy: true, focus: 0.5, restless: false, tooClose: false, expression: "smiling" } as FaceState;
  track = addFace(track, t0, f);
  const [date, day] = Object.entries(track.days)[0]!;
  const p = toPacket(date, day, false, t0);
  assert.equal(p.studyMin, 3);
  assert.equal(p.wasteMin, 3);
  assert.deepEqual(p.wasteKinds, { shortVideo: 2, social: 0, video: 0, browse: 1, news: 0 });
  assert.deepEqual(p.face, { checks: 1, drowsy: 1, restless: 0, focus: 50, smiling: 1, frowning: 0 });
  assert.equal(validatePacket(p).ok, true);
});
