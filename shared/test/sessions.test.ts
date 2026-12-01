import test from "node:test";
import assert from "node:assert/strict";
import { activity, COOL_MS, desktopActivity, extend, intentMinutes, phase, spec, startSession, timeUpText } from "@mirror/shared";

test("a game session: ask, then quiet, then time's up, then ask again after a break", () => {
  assert.equal(phase(null, "Roblox", 0), "ask");
  const s = startSession("Roblox", 30, 0);
  assert.equal(phase(s, "Roblox", 29 * 60000), "play");
  assert.equal(phase(s, "Minecraft", 29 * 60000), "ask", "another game is its own session");
  assert.equal(phase(s, "Roblox", 30 * 60000), "timeup");
  assert.equal(phase(s, "Roblox", 30 * 60000 + COOL_MS - 1), "timeup", "reopening soon after still says time's up");
  assert.equal(phase(s, "Roblox", 30 * 60000 + COOL_MS), "ask");
});
test("five more minutes, once", () => {
  const s = startSession("Roblox", 15, 0), more = extend(s, 15 * 60000);
  assert.equal(more.until, 20 * 60000);
  assert.equal(extend(more, 20 * 60000), more);
  assert.match(timeUpText("Roblox", s, 15 * 60000).text, /5 more minutes/);
  assert.doesNotMatch(timeUpText("Roblox", more, 20 * 60000).text, /5 more minutes/);
});
test("streaming gets an hour on purpose; games are recognised", () => {
  assert.equal(intentMinutes(true), 60);
  assert.equal(intentMinutes(false), spec.nudge.intentMin);
  assert.equal(activity("https://www.netflix.com/watch/1").streaming, true);
  assert.equal(activity("https://www.instagram.com/").streaming, undefined);
  assert.equal(activity("https://poki.com/en/g/subway-surfers").game, true);
  assert.equal(desktopActivity("RobloxPlayerBeta.exe", "Roblox", true).game, true);
  assert.equal(desktopActivity("steam.exe", "Steam", true).game, undefined, "the launcher is browsing, not playing");
});

test("at most three nudges an hour", async () => {
  const { nudgeBudget } = await import("@mirror/shared");
  let times: number[] = [];
  const results = [0, 60000, 120000, 180000].map((t) => { const r = nudgeBudget(times, t); times = r.times; return r.ok; });
  assert.deepEqual(results, [true, true, true, false]);
  assert.equal(nudgeBudget(times, 3600001).ok, true, "an hour after the first, one more fits");
});
