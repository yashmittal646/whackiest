import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appName, nudgeText, studyPhrase } from "@mirror/shared";

const v = JSON.parse(readFileSync(new URL("../nudge-vectors.json", import.meta.url), "utf8")) as { cases: { facts: Parameters<typeof nudgeText>[0]; expect: ReturnType<typeof nudgeText> }[] };
test("nudges pick the strongest line the data supports, and say only what was measured", () => {
  assert.equal(appName("A film or show"), "this");
  assert.equal(appName("YouTube: entertainment"), "this");
  assert.equal(appName("Instagram (your rule)"), "Instagram");
  assert.doesNotMatch(nudgeText({ app: "A film or show", hour: 12, minute: 0 }).text, /film or show/);
  assert.doesNotMatch(nudgeText({ app: "Instagram", hour: 12, minute: 0, limit: 60, usedToday: 60 }).title, /0 minutes left/);
  for (const c of v.cases) assert.deepEqual(nudgeText(c.facts), c.expect, JSON.stringify(c.facts));
});
test("wording rotates through the strongest lines as the day's nudges add up", () => {
  const f = { app: "Instagram", hour: 15, minute: 0, studyLabel: "Google Docs", studyMin: 20, studyAgoMin: 1, wasteToday: 50, minutesHere: 12 };
  const ids = [0, 1, 2, 3].map((n) => nudgeText({ ...f, nudgesToday: n }).id);
  assert.deepEqual(ids, ["lecture", "studyAgo", "wasteDay", "lecture"]);
});
test("study activities are named naturally", () => {
  assert.equal(studyPhrase("Learning on YouTube (Education)"), "your lecture on YouTube");
  assert.equal(studyPhrase("Studying: Google Docs"), "Google Docs");
  assert.equal(studyPhrase("Reading a PDF"), "your PDF");
});
test("messages that work for you rank higher", async () => {
  const { noteLine } = await import("@mirror/shared");
  const f = { app: "Instagram", hour: 15, minute: 0, studyLabel: "Google Docs", studyMin: 20, studyAgoMin: 1, wasteToday: 50, minutesHere: 12 };
  let stats = {};
  for (let i = 0; i < 6; i++) stats = noteLine(stats, "lecture", false);
  for (let i = 0; i < 3; i++) { stats = noteLine(stats, "wasteDay", false); stats = noteLine(stats, "wasteDay", true); }
  assert.equal(nudgeText({ ...f, stats }).id, "wasteDay", "worked 3 of 3");
  assert.equal(nudgeText({ ...f, stats: {} }).id, "lecture", "with no record, the strongest line first");
});

test("praise: words, and at most two a day", async () => {
  const { praiseText, streakText, praiseBudget } = await import("@mirror/shared");
  assert.match(praiseText("Instagram", 12).text, /left Instagram after 12 minutes/);
  assert.equal(streakText(3).title, "3 days in a row");
  let p = praiseBudget(null, "2026-12-01"); assert.ok(p.ok);
  p = praiseBudget(p.next, "2026-12-01"); assert.ok(p.ok);
  assert.equal(praiseBudget(p.next, "2026-12-01").ok, false);
  assert.equal(praiseBudget(p.next, "2026-12-02").ok, true, "a new day starts over");
});

test("a saved shayari voice (no longer offered) speaks plainly", async () => {
  const { voiceOf } = await import("@mirror/shared");
  assert.equal(voiceOf("poet"), "plain");
  assert.equal(voiceOf("friend"), "friend");
  assert.equal(voiceOf(undefined, false), "plain");
  assert.equal(voiceOf(undefined), "blunt");
});
