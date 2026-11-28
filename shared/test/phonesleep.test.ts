import test from "node:test";
import assert from "node:assert/strict";
import { estimateSleep } from "@mirror/shared";

const t = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).getTime();
const on = (d1: number, h1: number, m1: number, d2: number, h2: number, m2: number) => ({ start: t(d1, h1, m1), end: t(d2, h2, m2) });
// Night of the 24th: phone used until 23:40, picked up at 07:10.
const night = [on(24, 22, 0, 24, 23, 40), on(25, 7, 10, 25, 7, 40)];
const to = t(26, 15);

test("the long screen-off stretch overnight is the night's sleep", () => {
  const n = estimateSleep(night, t(24, 12), to)["2026-11-24"]!;
  assert.equal(n.min, 7 * 60 + 30);
  assert.deepEqual([new Date(n.start).getHours(), new Date(n.end).getHours(), n.wakes, n.uncertain], [23, 7, 0, false]);
});
test("checking the time at 3 AM is a wake, not the end of the night", () => {
  const n = estimateSleep([...night, on(25, 3, 0, 25, 3, 4)], t(24, 12), to)["2026-11-24"]!;
  assert.equal(n.min, 7 * 60 + 30 - 4);
  assert.equal(n.wakes, 1);
});
test("scrolling for half an hour at 2 AM splits the night, and the longer part counts", () => {
  const n = estimateSleep([...night, on(25, 2, 0, 25, 2, 30)], t(24, 12), to)["2026-11-24"]!;
  assert.equal(n.min, 4 * 60 + 40); // 02:30 to 07:10
});
test("a phone left alone all evening is clipped at 21:00 and marked uncertain", () => {
  const n = estimateSleep([on(24, 18, 0, 24, 18, 30), on(25, 6, 30, 25, 7, 0)], t(24, 12), to)["2026-11-24"]!;
  assert.equal(new Date(n.start).getHours(), 21);
  assert.equal(n.min, 9 * 60 + 30);
  assert.equal(n.uncertain, true);
});
test("no long break, or a night not over yet, gives no estimate", () => {
  // 50 minutes on, 10 off, all night: never a long break.
  const busy = Array.from({ length: 20 }, (_, i) => ({ start: t(24, 18) + i * 3600000, end: t(24, 18) + i * 3600000 + 50 * 60000 }));
  assert.equal(estimateSleep(busy, t(24, 12), to)["2026-11-24"], undefined);
  assert.equal(estimateSleep(night, t(24, 12), t(25, 9))["2026-11-24"], undefined);
});
test("a quiet morning with the phone unused is not mistaken for sleep", () => {
  const n = estimateSleep([on(24, 22, 0, 24, 23, 40), on(25, 1, 0, 25, 1, 50), on(25, 7, 10, 25, 7, 40)], t(24, 12), to)["2026-11-24"]!;
  assert.equal(new Date(n.end).getHours(), 7);
});
test("bedtime fiddling and an alarm-snooze burst are awake, not asleep (real night, 27 Nov)", () => {
  const m = (h: number, mm: number) => t(h < 12 ? 28 : 27, h, mm);
  const real = [[23, 6, 23, 44], [23, 52, 0, 4], [0, 10, 0, 17], [0, 26, 0, 26], [0, 29, 0, 31], [5, 45, 5, 46], [5, 48, 5, 55], [5, 58, 6, 1], [6, 5, 6, 10], [6, 13, 6, 26], [6, 31, 6, 37], [7, 15, 7, 27]]
    .map(([a, b, c, d]) => ({ start: m(a!, b!), end: m(c!, d!) + 30000 }));
  const n = estimateSleep(real, t(27, 12), t(28, 15))["2026-11-27"]!;
  const hm = (ms: number) => new Date(ms).toTimeString().slice(0, 5);
  assert.deepEqual([hm(n.start), hm(n.end), n.wakes], ["00:31", "05:45", 0]);
});
test("no record before the log starts is not a night of sleep", () => {
  assert.equal(estimateSleep(night, t(25, 12), to)["2026-11-24"], undefined);
});
