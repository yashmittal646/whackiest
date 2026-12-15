import test from "node:test";
import assert from "node:assert/strict";
import { breakAway, breakLeft, breakNow, breakOffer, isLocked, lockAction, lockFor, lockText, breakUntil, endBreak, kindMinutes, mergeBreaks, newTrack, startBreak, step, trackPhone, validLive } from "@mirror/shared";

const noon = new Date(2026, 11, 10, 12).getTime(), min = 60000;

test("a break lasts as long as you chose; past the day's 2 hours you still get one", () => {
  const one = startBreak([], 30, noon);
  assert.equal(breakUntil(one, noon + 29 * min), noon + 30 * min);
  assert.equal(breakUntil(one, noon + 30 * min), 0);
  assert.equal(startBreak(one, 60, noon + min), one, "already on one");
  const two = startBreak(startBreak(one, 60, noon + 60 * min), 60, noon + 180 * min);
  assert.equal(breakUntil(two, noon + 181 * min), noon + 240 * min, "the whole hour, though only 30 minutes of the 2 hours were left");
  assert.equal(breakLeft(two, noon + 300 * min), 0, "the guide still says the 2 hours are used");
  assert.equal(breakUntil(startBreak(two, 15, noon + 300 * min), noon + 300 * min), noon + 315 * min, "a guide, not a wall");
  assert.deepEqual([breakOffer([], noon), breakOffer(two, noon + 300 * min)], [30, 30], "the longest a nudge's wheel offers");
  assert.equal(breakUntil(startBreak([], 120, noon), noon), noon + 120 * min, "the app can start a two-hour break");
  assert.equal(breakLeft(two, noon + 24 * 60 * min), 120, "tomorrow is new");
});
test("ending early gives the rest back, and ends it on every device", () => {
  const here = startBreak([], 60, noon), ended = endBreak(here, noon + 10 * min);
  assert.equal(breakLeft(ended, noon + 10 * min), 110);
  assert.deepEqual(mergeBreaks(here, ended, noon + 11 * min), ended);
  assert.deepEqual(mergeBreaks([], here, noon), here);
  assert.deepEqual(mergeBreaks(here, [], noon + 5 * 86400000), []);
});
test("on a break, time-wasters don't count and study still does", () => {
  let t = newTrack();
  for (let i = 0; i < 40; i++) { const r = step(t, { now: noon + i * min, active: true, category: "shortVideo", switches: 5, slouching: null, kind: "waste", rest: true }); t = r.track; assert.equal(r.nudge, null); }
  const day = Object.values(t.days)[0]!;
  assert.deepEqual([day.screenMin, day.wasteMin ?? 0, day.doomMin], [40, 0, 0]);
  const spans = [{ pkg: "com.instagram.android#break", start: noon, end: noon + 10 * min }, { pkg: "com.instagram.android", start: noon + 10 * min, end: noon + 15 * min }];
  assert.deepEqual(kindMinutes(spans, noon, noon + 15 * min, { "com.instagram.android": "waste" }), { study: 0, waste: 5 });
  assert.equal(kindMinutes(spans, noon, noon + 10 * min, { "com.instagram.android": "study" }).study, 10);
  assert.equal(Object.values(trackPhone(spans, noon, noon + 15 * min).days)[0]!.wasteMin, 5);
});
test("breaks in a live note are checked", () => {
  const note = { live: 1, device: "phone", kind: "other", label: "", score: 0, wasteToday: 0, at: noon };
  assert.deepEqual(validLive({ ...note, breaks: [[noon, noon + min], [noon, noon - 1], [0, noon], "x", null] })!.breaks, [[noon, noon + min]]);
  assert.deepEqual(validLive({ ...note, breaks: [[noon, noon + 120 * min], [noon, noon + 121 * min]] })!.breaks, [[noon, noon + 120 * min]], "a two-hour break from the apps");
  assert.equal(validLive({ ...note, wasteAt: noon })!.wasteAt, noon);
});
test("a break ends after 2 minutes away from time-wasters on every device", () => {
  const b = startBreak([], 56, noon);
  assert.equal(breakAway(b, noon + min, [], noon + 2 * min), false, "still scrolling a minute ago");
  assert.equal(breakAway(b, noon + 10 * min, [], noon + 12 * min), true, "closed it two minutes ago");
  assert.equal(breakAway(b, noon + 10 * min, [], noon + 44 * min), true, "back 34 minutes later");
  assert.equal(breakAway(b, 0, [], noon + min), false, "just started it, nothing opened yet");
  assert.equal(breakAway(b, noon + 10 * min, [noon + 40 * min], noon + 44 * min), false, "watching on the laptop meanwhile");
  assert.equal(breakAway([], 0, [], noon + 44 * min), false, "no break");
});
test("films start a break at once; a run-out break locks one app for 25 minutes", () => {
  assert.equal(breakNow([], noon), 60);
  assert.equal(breakNow([[noon - 130 * min, noon - 10 * min]], noon), 60, "a whole hour, even past the day's 2 hours");
  assert.deepEqual([lockAction("brave.exe"), lockAction("instagram.exe")], ["min", "close"], "never close a browser: every tab would go");
  const l = lockFor("Instagram", noon);
  assert.equal(isLocked(l, "Instagram", noon + 24 * min), true);
  assert.equal(isLocked(l, "Instagram", noon + 25 * min), false, "ends at exactly until");
  assert.equal(isLocked(l, "YouTube", noon + min), false, "one app only");
  assert.equal(isLocked(null, "Instagram", noon), false);
  assert.match(lockText("Instagram", noon + 25 * min).text, /Instagram is closed until 12:25/);
});
